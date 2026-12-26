import express from 'express';
import { db, withTransaction } from '../config/db.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';
import { nextDocumentNumber } from '../services/sequenceService.js';
import { createBalancedJournalEntry } from '../services/accountingService.js';

const router = express.Router();
router.use(requireAuth);
router.use(requireRoles(ROLES.ADMIN, ROLES.ACCOUNTANT));

router.get('/employees', async (_req, res) => {
  const employees = (
    await db.query(
      `SELECT e.*, c.name AS cave_name
       FROM employees e
       LEFT JOIN caves c ON c.id = e.cave_id
       ORDER BY e.full_name`
    )
  ).rows;
  res.json({ employees });
});

router.post('/employees', async (req, res) => {
  const fullName = String(req.body.full_name || '').trim();
  const position = String(req.body.position || '').trim();
  if (!fullName || !position) {
    return res.status(400).json({ error: 'Nom complet et poste obligatoires.' });
  }
  const code = `EMP-${Date.now().toString().slice(-5)}`;
  const employee = await db.queryOne(
    `INSERT INTO employees (employee_code, full_name, position, cave_id, phone, base_salary_xof)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [
      code,
      fullName,
      position,
      req.body.cave_id ? Number(req.body.cave_id) : null,
      req.body.phone || '',
      Number(req.body.base_salary_xof || 0),
    ]
  );
  await logAudit(null, {
    req,
    action: 'EMPLOYEE_CREATED',
    entityType: 'employees',
    entityId: employee.id,
    summary: `Employé ajouté : ${employee.full_name} (${employee.position}).`,
  });
  res.status(201).json({ employee });
});

router.get('/payslips', async (_req, res) => {
  const payslips = (
    await db.query(
      `SELECT p.*, e.full_name AS employee_name, e.position, c.name AS cave_name, ca.name AS account_name
       FROM payslips p
       JOIN employees e ON e.id = p.employee_id
       LEFT JOIN caves c ON c.id = e.cave_id
       LEFT JOIN cash_accounts ca ON ca.id = p.cash_account_id
       ORDER BY p.created_at DESC LIMIT 120`
    )
  ).rows;
  res.json({ payslips });
});

router.post('/payslips', async (req, res) => {
  try {
    const employeeId = Number(req.body.employee_id);
    const periodMonth = String(req.body.period_month || new Date().toISOString().slice(0, 7));
    const bonus = Math.max(0, Number(req.body.bonus_xof || 0));
    const advance = Math.max(0, Number(req.body.advance_deduction_xof || 0));
    const socialTax = Math.max(0, Number(req.body.social_tax_deduction_xof || 0));
    const otherDed = Math.max(0, Number(req.body.other_deduction_xof || 0));
    const cashAccountId = req.body.cash_account_id ? Number(req.body.cash_account_id) : null;

    const payslip = await withTransaction(async (tx) => {
      const emp = await tx.queryOne(`SELECT * FROM employees WHERE id = $1`, [employeeId]);
      if (!emp) throw new Error('Employé introuvable.');
      const base = Number(emp.base_salary_xof);
      const net = Math.max(0, Math.round(base + bonus - advance - socialTax - otherDed));
      const slipNo = await nextDocumentNumber(tx, 'PAI', 'RH');

      const created = await tx.queryOne(
        `INSERT INTO payslips
         (payslip_number, employee_id, period_month, base_salary_xof, bonus_xof,
          advance_deduction_xof, social_tax_deduction_xof, other_deduction_xof, net_pay_xof,
          status, cash_account_id, paid_at, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'PAID',$10,NOW(),$11)
         RETURNING *`,
        [slipNo, employeeId, periodMonth, base, bonus, advance, socialTax, otherDed, net, cashAccountId, req.user.id]
      );

      if (cashAccountId && net > 0) {
        await tx.query(
          `UPDATE cash_accounts SET balance_xof = balance_xof - $1 WHERE id = $2`,
          [net, cashAccountId]
        );
        await createBalancedJournalEntry(tx, {
          journalCode: 'OD',
          caveCode: 'RH',
          caveId: emp.cave_id,
          label: `Salaire ${periodMonth} - ${emp.full_name}`,
          refType: 'PAYSLIP',
          refId: created.id,
          userId: req.user.id,
          lines: [
            { accountCode: '661', debit: net, credit: 0 },
            { accountCode: '571', debit: 0, credit: net },
          ],
        });
      }

      await logAudit(tx, {
        req,
        caveId: emp.cave_id,
        action: 'PAYSLIP_PAID',
        entityType: 'payslips',
        entityId: created.id,
        summary: `Bulletin de paie ${slipNo} (${periodMonth}) pour ${emp.full_name} : ${net} FCFA net.`,
      });
      return created;
    });

    res.status(201).json({ payslip });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
