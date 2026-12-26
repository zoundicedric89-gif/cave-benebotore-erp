import express from 'express';
import { db } from '../config/db.js';
import {
  generateJti,
  getClientIp,
  hashPassword,
  parseDeviceLabel,
  PUBLIC_REQUESTABLE_ROLES,
  ROLES,
  ROLE_LABELS,
  signToken,
  verifyPassword,
} from '../services/authService.js';
import { logAudit } from '../services/auditService.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 7; // 7 jours

router.get('/meta', async (_req, res) => {
  const company = await db.queryOne(
    `SELECT name, legal_form, country, city, currency, secef_mode FROM company_settings WHERE id = 1`
  );
  const caves = (
    await db.query(`SELECT id, code, name, city FROM caves WHERE is_active = $1 ORDER BY is_headquarters DESC, name`, [true])
  ).rows;
  res.json({
    company,
    caves,
    requestableRoles: PUBLIC_REQUESTABLE_ROLES.map((r) => ({
      value: r,
      label: ROLE_LABELS[r],
    })),
  });
});

/**
 * INSCRIPTION PUBLIQUE (lien partageable aux employés).
 * SÉCURITÉ :
 * - Impossible de s'inscrire comme OWNER_DIRECTOR ou ADMIN.
 * - Tout compte inscrit passe OBLIGATOIREMENT en statut PENDING (en attente)
 *   jusqu'à validation manuelle par le Propriétaire / Directeur Général.
 */
router.post('/register', async (req, res) => {
  try {
    const fullName = String(req.body.full_name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim();
    const password = String(req.body.password || '');
    const requestedRoleRaw = String(req.body.requested_role || ROLES.CASHIER);
    const requestedRole = PUBLIC_REQUESTABLE_ROLES.includes(requestedRoleRaw)
      ? requestedRoleRaw
      : ROLES.CASHIER;
    const caveId = req.body.cave_id ? Number(req.body.cave_id) : null;

    if (fullName.length < 3) {
      return res.status(400).json({ error: 'Veuillez renseigner votre nom complet.' });
    }
    if (!email.includes('@')) {
      return res.status(400).json({ error: 'Adresse email invalide.' });
    }
    if (password.length < 8) {
      return res.status(400).json({
        error: 'Le mot de passe doit contenir au moins 8 caractères.',
      });
    }

    const exists = await db.queryOne(`SELECT id FROM users WHERE email = $1`, [email]);
    if (exists) {
      return res.status(409).json({ error: 'Un compte existe déjà avec cet email.' });
    }

    let validCaveId = null;
    if (caveId && Number.isFinite(caveId)) {
      const cave = await db.queryOne(`SELECT id FROM caves WHERE id = $1 AND is_active = $2`, [caveId, true]);
      if (cave) validCaveId = cave.id;
    }

    const created = await db.queryOne(
      `INSERT INTO users (full_name, email, phone, password_hash, role, requested_role, status, cave_id)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7)
       RETURNING id, full_name, email, requested_role, status`,
      [fullName, email, phone, hashPassword(password), ROLES.CASHIER, requestedRole, validCaveId]
    );

    await logAudit(null, {
      req,
      user: { id: created.id, full_name: created.full_name, role: 'PENDING' },
      caveId: validCaveId,
      action: 'USER_REGISTERED_PENDING',
      entityType: 'users',
      entityId: created.id,
      summary: `Nouvelle demande d'inscription employé : ${created.full_name} (${created.email}) - rôle souhaité : ${ROLE_LABELS[requestedRole]}.`,
    });

    res.status(201).json({
      message:
        'Votre inscription est enregistrée. Par sécurité, seul le Propriétaire / Directeur Général peut activer votre compte et vous attribuer votre cave.',
      user: created,
    });
  } catch (err) {
    console.error('[REGISTER_ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de l\'inscription.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email et mot de passe requis.' });
    }

    const user = await db.queryOne(
      `SELECT u.*, c.code AS cave_code, c.name AS cave_name
       FROM users u
       LEFT JOIN caves c ON c.id = u.cave_id
       WHERE u.email = $1`,
      [email]
    );

    if (!user) {
      return res.status(401).json({ error: 'Identifiants incorrects.' });
    }

    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      return res.status(423).json({
        error: 'Compte temporairement verrouillé après plusieurs échecs. Réessayez plus tard.',
      });
    }

    const ok = verifyPassword(password, user.password_hash);
    if (!ok) {
      const nextAttempts = Number(user.failed_attempts || 0) + 1;
      const lockUntil =
        nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      await db.query(
        `UPDATE users SET failed_attempts = $1, locked_until = $2 WHERE id = $3`,
        [nextAttempts, lockUntil, user.id]
      );
      return res.status(401).json({ error: 'Identifiants incorrects.' });
    }

    if (user.status === 'PENDING') {
      return res.status(403).json({
        error:
          'Votre compte est en attente de validation par le Propriétaire / Directeur Général.',
      });
    }
    if (user.status !== 'ACTIVE') {
      return res.status(403).json({
        error: 'Votre compte est suspendu ou refusé. Contactez le Directeur Général.',
      });
    }

    const jti = generateJti();
    const expiresAt = new Date(Date.now() + SESSION_DURATION_MS).toISOString();
    const ip = getClientIp(req);
    const ua = String(req.headers['user-agent'] || '');
    const deviceLabel = parseDeviceLabel(ua);

    await db.query(
      `INSERT INTO user_sessions (user_id, token_jti, ip_address, user_agent, device_label, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [user.id, jti, ip, ua, deviceLabel, expiresAt]
    );

    await db.query(
      `UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = $1`,
      [user.id]
    );

    const token = signToken({
      sub: user.id,
      jti,
      role: user.role,
      exp: Date.now() + SESSION_DURATION_MS,
    });

    await logAudit(null, {
      req,
      user,
      caveId: user.cave_id,
      action: 'LOGIN',
      entityType: 'user_sessions',
      summary: `Connexion réussie de ${user.full_name} (${ROLE_LABELS[user.role]}) depuis ${deviceLabel}.`,
    });

    res.json({
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        role_label: ROLE_LABELS[user.role] || user.role,
        status: user.status,
        cave_id: user.cave_id,
        cave_code: user.cave_code,
        cave_name: user.cave_name,
        isOwner: user.role === ROLES.OWNER_DIRECTOR,
      },
    });
  } catch (err) {
    console.error('[LOGIN_ERROR]', err);
    res.status(500).json({ error: 'Erreur lors de la connexion.' });
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  await db.query(
    `UPDATE user_sessions SET revoked_at = NOW(), revoked_by = $1 WHERE id = $2`,
    [req.user.id, req.sessionId]
  );
  await logAudit(null, {
    req,
    action: 'LOGOUT',
    entityType: 'user_sessions',
    entityId: req.sessionId,
    summary: `Déconnexion de ${req.user.full_name}.`,
  });
  res.json({ message: 'Déconnexion effectuée.' });
});

router.get('/me', requireAuth, async (req, res) => {
  const company = await db.queryOne(`SELECT * FROM company_settings WHERE id = 1`);
  const caves = (
    await db.query(
      req.user.isOwner ||
        [ROLES.ADMIN, ROLES.ACCOUNTANT, ROLES.AUDITOR].includes(req.user.role)
        ? `SELECT id, code, name, city, address, phone, is_headquarters, is_active FROM caves WHERE is_active = $1 ORDER BY is_headquarters DESC, name`
        : `SELECT id, code, name, city, address, phone, is_headquarters, is_active FROM caves WHERE id = $1`,
      req.user.isOwner ||
        [ROLES.ADMIN, ROLES.ACCOUNTANT, ROLES.AUDITOR].includes(req.user.role)
        ? [true]
        : [req.user.cave_id || -1]
    )
  ).rows;

  res.json({
    user: {
      ...req.user,
      role_label: ROLE_LABELS[req.user.role] || req.user.role,
    },
    company,
    caves,
  });
});

router.post('/change-password', requireAuth, async (req, res) => {
  const currentPassword = String(req.body.current_password || '');
  const newPassword = String(req.body.new_password || '');
  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'Le nouveau mot de passe doit faire au moins 8 caractères.' });
  }
  const user = await db.queryOne(`SELECT password_hash FROM users WHERE id = $1`, [req.user.id]);
  if (!verifyPassword(currentPassword, user.password_hash)) {
    return res.status(400).json({ error: 'Mot de passe actuel incorrect.' });
  }
  await db.query(`UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, [
    hashPassword(newPassword),
    req.user.id,
  ]);
  await logAudit(null, {
    req,
    action: 'PASSWORD_CHANGED',
    entityType: 'users',
    entityId: req.user.id,
    summary: `${req.user.full_name} a modifié son mot de passe.`,
  });
  res.json({ message: 'Mot de passe mis à jour avec succès.' });
});

export default router;
