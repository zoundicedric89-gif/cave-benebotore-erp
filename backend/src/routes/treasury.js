import express from 'express';
import { db, withTransaction } from '../config/db.js';
import { canAccessCave, requireAuth, requireRoles, resolveScopedCaveId } from '../middleware/auth.js';
import { ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';
import { nextDocumentNumber } from '../services/sequenceService.js';
import { createBalancedJournalEntry } from '../services/accountingService.js';

const router = express.Router();
router.use(requireAuth);

router.get('/accounts', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const accounts = (
    await db.query(
      caveId && caveId > 0
        ? `SELECT ca.*, c.name AS cave_name FROM cash_accounts ca LEFT JOIN caves c ON c.id = ca.cave_id WHERE ca.cave_id = $1 OR ca.cave_id IS NULL ORDER BY ca.account_type, ca.name`
        : `SELECT ca.*, c.name AS cave_name FROM cash_accounts ca LEFT JOIN caves c ON c.id = ca.cave_id ORDER BY ca.account_type, ca.name`,
      caveId && caveId > 0 ? [caveId] : []
    )
  ).rows;
  res.json({ accounts });
});

router.get('/payments', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const params = [];
  let where = '';
  if (caveId && caveId > 0) {
    params.push(caveId);
    where = `WHERE p.cave_id = $1`;
  }

  const payments = (
    await db.query(
      `SELECT p.*, c.name AS cave_name, ca.name AS account_name,
              cu.name AS customer_name, s.name AS supplier_name,
              i.invoice_number, u.full_name AS user_name
       FROM payments p
       JOIN caves c ON c.id = p.cave_id
       JOIN cash_accounts ca ON ca.id = p.cash_account_id
       LEFT JOIN customers cu ON cu.id = p.customer_id
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN invoices i ON i.id = p.invoice_id
       LEFT JOIN users u ON u.id = p.created_by
       ${where}
       ORDER BY p.created_at DESC LIMIT 150`,
      params
    )
  ).rows;
  res.json({ payments });
});

/**
 * ENCAISSEMENT CLIENT ou PAIEMENT FOURNISSEUR
 * Actualise automatiquement la dette client/fournisseur, la facture et le solde caisse !
 */
router.post(
  '/payments',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.CASHIER, ROLES.ACCOUNTANT),
  async (req, res) => {
    try {
      const direction = req.body.direction === 'OUT' ? 'OUT' : 'IN';
      const caveId = Number(req.body.cave_id || req.user.cave_id);
      if (!canAccessCave(req, caveId)) {
        return res.status(403).json({ error: 'Accès refusé à cette cave.' });
      }
      const cashAccountId = Number(req.body.cash_account_id);
      const amount = Math.round(Number(req.body.amount_xof || 0));
      const customerId = req.body.customer_id ? Number(req.body.customer_id) : null;
      const supplierId = req.body.supplier_id ? Number(req.body.supplier_id) : null;
      const invoiceId = req.body.invoice_id ? Number(req.body.invoice_id) : null;

      if (!cashAccountId || amount <= 0) {
        return res.status(400).json({ error: 'Compte de trésorerie et montant (>0) requis.' });
      }

      const payment = await withTransaction(async (tx) => {
        const cave = await tx.queryOne(`SELECT * FROM caves WHERE id = $1`, [caveId]);
        const account = await tx.queryOne(`SELECT * FROM cash_accounts WHERE id = $1 FOR UPDATE`, [cashAccountId]);
        if (!account) throw new Error('Compte de trésorerie introuvable.');

        const prefix = direction === 'IN' ? 'REC' : 'DEC';
        const receiptNo = await nextDocumentNumber(tx, prefix, cave?.code || 'GLB');

        const created = await tx.queryOne(
          `INSERT INTO payments
           (receipt_number, direction, cave_id, cash_account_id, customer_id, supplier_id, invoice_id,
            payment_method, reference_ext, amount_xof, note, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           RETURNING *`,
          [
            receiptNo,
            direction,
            caveId,
            cashAccountId,
            customerId,
            supplierId,
            invoiceId,
            req.body.payment_method || 'CASH',
            req.body.reference_ext || '',
            amount,
            req.body.note || '',
            req.user.id,
          ]
        );

        const delta = direction === 'IN' ? amount : -amount;
        await tx.query(
          `UPDATE cash_accounts SET balance_xof = balance_xof + $1 WHERE id = $2`,
          [delta, cashAccountId]
        );

        if (direction === 'IN' && customerId) {
          await tx.query(
            `UPDATE customers SET balance_due_xof = CASE WHEN balance_due_xof - $1 < 0 THEN 0 ELSE balance_due_xof - $1 END WHERE id = $2`,
            [amount, customerId]
          );
        }

        if (direction === 'IN' && invoiceId) {
          const inv = await tx.queryOne(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [invoiceId]);
          if (inv) {
            const newPaid = Number(inv.amount_paid_xof) + amount;
            const newDue = Math.max(0, Number(inv.total_ttc_xof) - newPaid);
            const newStatus = newDue === 0 ? 'PAID' : 'PARTIAL';
            await tx.query(
              `UPDATE invoices SET amount_paid_xof = $1, balance_due_xof = $2, payment_status = $3 WHERE id = $4`,
              [newPaid, newDue, newStatus, invoiceId]
            );
          }
        }

        if (direction === 'OUT' && supplierId) {
          await tx.query(
            `UPDATE suppliers SET balance_due_xof = CASE WHEN balance_due_xof - $1 < 0 THEN 0 ELSE balance_due_xof - $1 END WHERE id = $2`,
            [amount, supplierId]
          );
        }

        const cashLedgerCode =
          account.account_type === 'BANK'
            ? '521'
            : account.account_type === 'MOBILE_MONEY'
            ? '585'
            : '571';

        await createBalancedJournalEntry(tx, {
          journalCode: 'TR',
          caveCode: cave?.code || 'GLB',
          caveId,
          label: `${direction === 'IN' ? 'Encaissement' : 'Décaissement'} ${receiptNo}`,
          refType: 'PAYMENT',
          refId: created.id,
          userId: req.user.id,
          lines:
            direction === 'IN'
              ? [
                  { accountCode: cashLedgerCode, debit: amount, credit: 0 },
                  { accountCode: '411', debit: 0, credit: amount },
                ]
              : [
                  { accountCode: '401', debit: amount, credit: 0 },
                  { accountCode: cashLedgerCode, debit: 0, credit: amount },
                ],
        });

        await logAudit(tx, {
          req,
          caveId,
          action: direction === 'IN' ? 'PAYMENT_RECEIVED' : 'PAYMENT_SENT',
          entityType: 'payments',
          entityId: created.id,
          summary: `${receiptNo} : ${amount} FCFA via ${req.body.payment_method || 'CASH'}. Dette actualisée.`,
        });

        return created;
      });

      res.status(201).json({ payment, message: 'Paiement enregistré et dette actualisée.' });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

// Dépenses
router.get('/expenses', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const params = [];
  let where = '';
  if (caveId && caveId > 0) {
    params.push(caveId);
    where = `WHERE e.cave_id = $1`;
  }
  const expenses = (
    await db.query(
      `SELECT e.*, c.name AS cave_name, ca.name AS account_name, u.full_name AS user_name
       FROM expenses e
       JOIN caves c ON c.id = e.cave_id
       JOIN cash_accounts ca ON ca.id = e.cash_account_id
       LEFT JOIN users u ON u.id = e.created_by
       ${where}
       ORDER BY e.created_at DESC LIMIT 120`,
      params
    )
  ).rows;
  res.json({ expenses });
});

router.post(
  '/expenses',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.ACCOUNTANT),
  async (req, res) => {
    try {
      const caveId = Number(req.body.cave_id || req.user.cave_id);
      if (!canAccessCave(req, caveId)) {
        return res.status(403).json({ error: 'Accès refusé à cette cave.' });
      }
      const cashAccountId = Number(req.body.cash_account_id);
      const amount = Math.round(Number(req.body.amount_xof || 0));
      const category = String(req.body.category || 'Exploitation').trim();
      const description = String(req.body.description || '').trim();
      if (!cashAccountId || amount <= 0 || !description) {
        return res.status(400).json({ error: 'Compte, montant et motif obligatoires.' });
      }

      const expense = await withTransaction(async (tx) => {
        const cave = await tx.queryOne(`SELECT * FROM caves WHERE id = $1`, [caveId]);
        const expNo = await nextDocumentNumber(tx, 'DEP', cave?.code || 'GLB');
        const created = await tx.queryOne(
          `INSERT INTO expenses (expense_number, cave_id, cash_account_id, category, description, amount_xof, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [expNo, caveId, cashAccountId, category, description, amount, req.user.id]
        );
        await tx.query(
          `UPDATE cash_accounts SET balance_xof = balance_xof - $1 WHERE id = $2`,
          [amount, cashAccountId]
        );
        await logAudit(tx, {
          req,
          caveId,
          action: 'EXPENSE_CREATED',
          entityType: 'expenses',
          entityId: created.id,
          summary: `Dépense ${expNo} (${category}) : ${amount} FCFA — ${description}`,
        });
        return created;
      });

      res.status(201).json({ expense });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

// Clôtures Z de caisse
router.get('/closings', async (_req, res) => {
  const closings = (
    await db.query(
      `SELECT cc.*, c.name AS cave_name, ca.name AS account_name, u.full_name AS closed_by_name
       FROM cash_closings cc
       JOIN caves c ON c.id = cc.cave_id
       JOIN cash_accounts ca ON ca.id = cc.cash_account_id
       LEFT JOIN users u ON u.id = cc.closed_by
       ORDER BY cc.created_at DESC LIMIT 60`
    )
  ).rows;
  res.json({ closings });
});

router.post(
  '/closings',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.CASHIER, ROLES.ACCOUNTANT),
  async (req, res) => {
    const caveId = Number(req.body.cave_id || req.user.cave_id);
    const cashAccountId = Number(req.body.cash_account_id);
    const counted = Math.round(Number(req.body.counted_balance_xof || 0));
    const acc = await db.queryOne(`SELECT * FROM cash_accounts WHERE id = $1`, [cashAccountId]);
    if (!acc) return res.status(404).json({ error: 'Caisse introuvable.' });

    const expected = Math.round(Number(acc.balance_xof));
    const variance = counted - expected;
    const closing = await db.queryOne(
      `INSERT INTO cash_closings (cave_id, cash_account_id, closing_date, expected_balance_xof, counted_balance_xof, variance_xof, note, closed_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [caveId, cashAccountId, new Date().toISOString().slice(0, 10), expected, counted, variance, req.body.note || '', req.user.id]
    );
    await logAudit(null, {
      req,
      caveId,
      action: 'CASH_CLOSING_Z',
      entityType: 'cash_closings',
      entityId: closing.id,
      summary: `Clôture Z de ${acc.name} : attendu ${expected} FCFA, compté ${counted} FCFA, écart ${variance} FCFA.`,
    });
    res.status(201).json({ closing });
  }
);

export default router;
