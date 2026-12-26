import express from 'express';
import { db } from '../config/db.js';
import { requireAuth, requireOwner, requireRoles } from '../middleware/auth.js';
import { ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';

const router = express.Router();
router.use(requireAuth);

router.get('/tax-rules', async (_req, res) => {
  const taxRules = (await db.query(`SELECT * FROM tax_rules ORDER BY tax_family, code`)).rows;
  res.json({ taxRules });
});

router.put('/tax-rules/:id', requireOwner, async (req, res) => {
  const id = Number(req.params.id);
  const prev = await db.queryOne(`SELECT * FROM tax_rules WHERE id = $1`, [id]);
  if (!prev) return res.status(404).json({ error: 'Règle fiscale introuvable.' });

  const updated = await db.queryOne(
    `UPDATE tax_rules
     SET rate_percent = $1, fixed_amount_xof = $2, is_active = $3, notes = $4, updated_by = $5, updated_at = NOW()
     WHERE id = $6 RETURNING *`,
    [
      Number(req.body.rate_percent ?? prev.rate_percent),
      Number(req.body.fixed_amount_xof ?? prev.fixed_amount_xof),
      req.body.is_active !== undefined ? Boolean(req.body.is_active) : prev.is_active,
      req.body.notes ?? prev.notes,
      req.user.id,
      id,
    ]
  );

  await logAudit(null, {
    req,
    action: 'TAX_RULE_UPDATED',
    entityType: 'tax_rules',
    entityId: id,
    summary: `Règle fiscale ${updated.code} mise à jour : ${updated.rate_percent}% (active=${updated.is_active}).`,
    oldData: { rate: prev.rate_percent, active: prev.is_active },
    newData: { rate: updated.rate_percent, active: updated.is_active },
  });

  res.json({ taxRule: updated });
});

router.get(
  '/journal',
  requireRoles(ROLES.ADMIN, ROLES.ACCOUNTANT, ROLES.AUDITOR),
  async (_req, res) => {
    const entries = (
      await db.query(
        `SELECT je.*, c.name AS cave_name, u.full_name AS user_name
         FROM journal_entries je
         LEFT JOIN caves c ON c.id = je.cave_id
         LEFT JOIN users u ON u.id = je.created_by
         ORDER BY je.created_at DESC
         LIMIT 100`
      )
    ).rows;
    const lines = (
      await db.query(
        `SELECT jl.*, a.code AS account_code, a.name AS account_name
         FROM journal_lines jl
         JOIN accounts a ON a.id = jl.account_id`
      )
    ).rows;
    res.json({
      entries: entries.map((e) => ({
        ...e,
        lines: lines.filter((l) => l.journal_entry_id === e.id),
      })),
    });
  }
);

router.get(
  '/trial-balance',
  requireRoles(ROLES.ADMIN, ROLES.ACCOUNTANT, ROLES.AUDITOR),
  async (_req, res) => {
    const rows = (
      await db.query(
        `SELECT a.id, a.code, a.name, a.account_class, a.account_type,
                COALESCE(SUM(jl.debit_xof), 0) AS total_debit,
                COALESCE(SUM(jl.credit_xof), 0) AS total_credit
         FROM accounts a
         LEFT JOIN journal_lines jl ON jl.account_id = a.id
         GROUP BY a.id, a.code, a.name, a.account_class, a.account_type
         ORDER BY a.code`
      )
    ).rows;
    res.json({
      balance: rows.map((r) => ({
        ...r,
        total_debit: Number(r.total_debit),
        total_credit: Number(r.total_credit),
        solde_debiteur: Math.max(0, Number(r.total_debit) - Number(r.total_credit)),
        solde_crediteur: Math.max(0, Number(r.total_credit) - Number(r.total_debit)),
      })),
    });
  }
);

export default router;
