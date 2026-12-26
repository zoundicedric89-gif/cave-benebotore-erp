import express from 'express';
import { db } from '../config/db.js';
import { ROLE_LABELS, ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';
import { requireAuth, requireOwner, requireRoles } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

/**
 * LISTE COMPLÈTE DES COMPTES (Exclusif Propriétaire / Directeur Général)
 */
router.get('/users', requireOwner, async (_req, res) => {
  const users = (
    await db.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.requested_role, u.status,
              u.cave_id, c.name AS cave_name, c.code AS cave_code,
              u.last_login_at, u.created_at, u.approved_at,
              (SELECT COUNT(*) FROM user_sessions s
               WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW()) AS active_sessions
       FROM users u
       LEFT JOIN caves c ON c.id = u.cave_id
       ORDER BY
         CASE u.status WHEN 'PENDING' THEN 0 WHEN 'ACTIVE' THEN 1 WHEN 'SUSPENDED' THEN 2 ELSE 3 END,
         u.created_at DESC`
    )
  ).rows;

  res.json({
    users: users.map((u) => ({
      ...u,
      active_sessions: Number(u.active_sessions || 0),
      role_label: ROLE_LABELS[u.role] || u.role,
      requested_role_label: ROLE_LABELS[u.requested_role] || u.requested_role,
    })),
    assignableRoles: Object.entries(ROLE_LABELS)
      .filter(([code]) => code !== ROLES.OWNER_DIRECTOR)
      .map(([value, label]) => ({ value, label })),
  });
});

/**
 * APPROUVER / MODIFIER UN COMPTE EMPLOYÉ (Exclusif Propriétaire / Directeur Général)
 * Impossible de promouvoir quelqu'un OWNER_DIRECTOR (garanti unique).
 */
router.patch('/users/:id', requireOwner, async (req, res) => {
  const targetId = Number(req.params.id);
  const target = await db.queryOne(`SELECT * FROM users WHERE id = $1`, [targetId]);
  if (!target) {
    return res.status(404).json({ error: 'Utilisateur introuvable.' });
  }
  if (target.role === ROLES.OWNER_DIRECTOR) {
    return res.status(400).json({
      error: 'Le compte Propriétaire / Directeur Général est protégé et ne peut pas être rétrogradé ou suspendu.',
    });
  }

  const allowedRoles = Object.values(ROLES).filter((r) => r !== ROLES.OWNER_DIRECTOR);
  const newRole = allowedRoles.includes(req.body.role) ? req.body.role : target.role;
  const allowedStatus = ['PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED'];
  const newStatus = allowedStatus.includes(req.body.status) ? req.body.status : target.status;
  const newCaveId =
    req.body.cave_id === null || req.body.cave_id === ''
      ? null
      : req.body.cave_id !== undefined
      ? Number(req.body.cave_id)
      : target.cave_id;

  const isGlobal = [ROLES.ADMIN, ROLES.ACCOUNTANT, ROLES.AUDITOR].includes(newRole);
  if (newStatus === 'ACTIVE' && !isGlobal && !newCaveId) {
    return res.status(400).json({
      error: 'Veuillez affecter une cave à cet employé avant d\'activer son compte.',
    });
  }

  const updated = await db.queryOne(
    `UPDATE users
     SET role = $1, status = $2, cave_id = $3,
         approved_by = CASE WHEN $2 = 'ACTIVE' THEN $4 ELSE approved_by END,
         approved_at = CASE WHEN $2 = 'ACTIVE' THEN NOW() ELSE approved_at END,
         updated_at = NOW()
     WHERE id = $5
     RETURNING id, full_name, email, role, status, cave_id`,
    [newRole, newStatus, newCaveId, req.user.id, targetId]
  );

  // Si suspendu ou rejeté : déconnexion immédiate de toutes ses sessions
  if (newStatus === 'SUSPENDED' || newStatus === 'REJECTED') {
    await db.query(
      `UPDATE user_sessions SET revoked_at = NOW(), revoked_by = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
      [req.user.id, targetId]
    );
  }

  await logAudit(null, {
    req,
    caveId: newCaveId,
    action: 'USER_UPDATED_BY_OWNER',
    entityType: 'users',
    entityId: targetId,
    summary: `Mise à jour du compte ${target.full_name} : statut ${target.status} → ${newStatus}, rôle ${target.role} → ${newRole}.`,
    oldData: { role: target.role, status: target.status, cave_id: target.cave_id },
    newData: { role: newRole, status: newStatus, cave_id: newCaveId },
  });

  res.json({ user: updated, message: 'Compte utilisateur mis à jour.' });
});

/**
 * VOIR TOUS LES COMPTES ACTUELLEMENT CONNECTÉS (Exclusif Propriétaire / DG)
 */
router.get('/sessions', requireOwner, async (_req, res) => {
  const sessions = (
    await db.query(
      `SELECT s.id, s.user_id, s.ip_address, s.device_label, s.created_at, s.last_seen_at, s.expires_at, s.revoked_at,
              u.full_name, u.email, u.role, u.status,
              c.name AS cave_name, c.code AS cave_code
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN caves c ON c.id = u.cave_id
       WHERE s.revoked_at IS NULL AND s.expires_at > NOW()
       ORDER BY s.last_seen_at DESC`
    )
  ).rows;

  res.json({
    sessions: sessions.map((s) => ({
      ...s,
      role_label: ROLE_LABELS[s.role] || s.role,
    })),
  });
});

/**
 * DÉCONNECTER UNE SESSION À DISTANCE (Exclusif Propriétaire / DG)
 */
router.post('/sessions/:id/revoke', requireOwner, async (req, res) => {
  const sessionId = Number(req.params.id);
  const target = await db.queryOne(
    `SELECT s.id, s.user_id, u.full_name FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.id = $1`,
    [sessionId]
  );
  if (!target) {
    return res.status(404).json({ error: 'Session introuvable.' });
  }
  await db.query(
    `UPDATE user_sessions SET revoked_at = NOW(), revoked_by = $1 WHERE id = $2`,
    [req.user.id, sessionId]
  );
  await logAudit(null, {
    req,
    action: 'SESSION_REVOKED',
    entityType: 'user_sessions',
    entityId: sessionId,
    summary: `Le Directeur Général a déconnecté à distance la session de ${target.full_name}.`,
  });
  res.json({ message: `Session de ${target.full_name} déconnectée.` });
});

/**
 * Paramètres de l'entreprise
 */
router.get('/company', async (_req, res) => {
  const company = await db.queryOne(`SELECT * FROM company_settings WHERE id = 1`);
  res.json({ company });
});

router.put('/company', requireOwner, async (req, res) => {
  const { name, address, city, phone, email, ifu, rccm, tax_regime, invoice_footer } = req.body;
  const updated = await db.queryOne(
    `UPDATE company_settings
     SET name = $1, address = $2, city = $3, phone = $4, email = $5,
         ifu = $6, rccm = $7, tax_regime = $8, invoice_footer = $9, updated_at = NOW()
     WHERE id = 1
     RETURNING *`,
    [
      name || 'CAVE BENEBOTORE PALING-WENDE SARL',
      address || '',
      city || 'Ouagadougou',
      phone || '',
      email || '',
      ifu || '',
      rccm || '',
      tax_regime || 'Réel Normal (à valider par expert-comptable)',
      invoice_footer || '',
    ]
  );
  await logAudit(null, {
    req,
    action: 'COMPANY_SETTINGS_UPDATED',
    entityType: 'company_settings',
    entityId: 1,
    summary: 'Mise à jour des informations légales de la société.',
  });
  res.json({ company: updated });
});

/**
 * Sauvegarde logique JSON téléchargeable à la demande (Exclusif Propriétaire / DG)
 */
router.get('/backup/export', requireOwner, async (req, res) => {
  const tables = [
    'company_settings',
    'caves',
    'fiscal_years',
    'tax_rules',
    'categories',
    'packaging_types',
    'products',
    'customers',
    'suppliers',
    'stock_balances',
    'stock_movements',
    'packaging_balances',
    'packaging_movements',
    'packaging_incidents',
    'purchases',
    'purchase_items',
    'invoices',
    'invoice_items',
    'cash_accounts',
    'payments',
    'expenses',
    'accounts',
    'journal_entries',
    'journal_lines',
    'employees',
    'payslips',
  ];
  const dump = {
    exported_at: new Date().toISOString(),
    company: 'CAVE BENEBOTORE PALING-WENDE SARL',
    exported_by: req.user.email,
    tables: {},
  };
  for (const t of tables) {
    dump.tables[t] = (await db.query(`SELECT * FROM ${t}`)).rows;
  }

  await logAudit(null, {
    req,
    action: 'BACKUP_EXPORTED',
    entityType: 'system',
    summary: 'Export de sauvegarde complète JSON généré par le Directeur Général.',
  });

  const filename = `backup_cave_benebotore_${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(JSON.stringify(dump, null, 2));
});

/**
 * Historique complet d'audit (lecture seule immuable)
 */
router.get(
  '/audit-logs',
  requireRoles(ROLES.ADMIN, ROLES.AUDITOR, ROLES.ACCOUNTANT),
  async (req, res) => {
    const limit = Math.min(Number(req.query.limit || 150), 500);
    const search = String(req.query.search || '').trim();
    const action = String(req.query.action || '').trim();
    const params = [];
    const where = [];

    if (search) {
      params.push(`%${search}%`);
      where.push(`(summary ILIKE $${params.length} OR user_name ILIKE $${params.length})`);
    }
    if (action) {
      params.push(action);
      where.push(`action = $${params.length}`);
    }
    params.push(limit);

    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const logs = (
      await db.query(
        `SELECT a.*, c.name AS cave_name
         FROM audit_logs a
         LEFT JOIN caves c ON c.id = a.cave_id
         ${whereClause}
         ORDER BY a.created_at DESC
         LIMIT $${params.length}`,
        params
      )
    ).rows;

    res.json({ logs });
  }
);

export default router;
