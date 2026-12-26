import express from 'express';
import { db, withTransaction } from '../config/db.js';
import { canAccessCave, requireAuth, requireRoles, resolveScopedCaveId } from '../middleware/auth.js';
import { ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';
import { nextDocumentNumber } from '../services/sequenceService.js';
import { createBalancedJournalEntry } from '../services/accountingService.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const params = [];
  let where = '';
  if (caveId && caveId > 0) {
    params.push(caveId);
    where = `WHERE p.cave_id = $1`;
  }

  const purchases = (
    await db.query(
      `SELECT p.*, c.name AS cave_name, s.name AS supplier_name, u.full_name AS created_by_name
       FROM purchases p
       JOIN caves c ON c.id = p.cave_id
       JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN users u ON u.id = p.created_by
       ${where}
       ORDER BY p.created_at DESC
       LIMIT 120`,
      params
    )
  ).rows;

  res.json({ purchases });
});

/**
 * ENREGISTRER UN ACHAT / RÉCEPTION FOURNISSEUR
 * - Augmente automatiquement le stock liquide (CMP recalculé)
 * - Met à jour les emballages (pleins reçus / vides rendus au fournisseur)
 * - Met à jour la caisse (si payé) ou la dette fournisseur
 * - Passe l'écriture comptable SYSCOHADA équilibrée
 */
router.post(
  '/',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.STOREKEEPER, ROLES.ACCOUNTANT),
  async (req, res) => {
    try {
      const caveId = Number(req.body.cave_id || req.user.cave_id);
      if (!canAccessCave(req, caveId)) {
        return res.status(403).json({ error: 'Accès refusé à cette cave.' });
      }
      const supplierId = Number(req.body.supplier_id);
      const items = Array.isArray(req.body.items) ? req.body.items : [];
      const extraCost = Math.max(0, Number(req.body.extra_cost_xof || 0));
      const amountPaid = Math.max(0, Number(req.body.amount_paid_xof || 0));
      const cashAccountId = req.body.cash_account_id ? Number(req.body.cash_account_id) : null;
      const taxTotal = Math.max(0, Number(req.body.tax_total_xof || 0));

      if (!supplierId || items.length === 0) {
        return res.status(400).json({ error: 'Fournisseur et au moins un article obligatoires.' });
      }

      const purchase = await withTransaction(async (tx) => {
        const cave = await tx.queryOne(`SELECT * FROM caves WHERE id = $1`, [caveId]);
        const supplier = await tx.queryOne(`SELECT * FROM suppliers WHERE id = $1`, [supplierId]);
        if (!cave || !supplier) throw new Error('Cave ou fournisseur introuvable.');

        const purchaseNumber = await nextDocumentNumber(tx, 'ACH', cave.code);

        let subtotalHt = 0;
        const preparedLines = [];
        for (const item of items) {
          const prod = await tx.queryOne(`SELECT * FROM products WHERE id = $1`, [Number(item.product_id)]);
          if (!prod) throw new Error(`Produit introuvable #${item.product_id}`);

          const mode = item.unit_mode === 'UNIT' ? 'UNIT' : 'CASE';
          const qtyInput = Math.max(1, Math.round(Number(item.qty_input || 1)));
          const qtyUnits = mode === 'CASE' ? qtyInput * Number(prod.units_per_case) : qtyInput;
          const unitCost = Math.max(0, Number(item.unit_cost_xof ?? prod.purchase_price_xof));
          const lineTotal = Math.round(qtyUnits * unitCost);
          subtotalHt += lineTotal;

          preparedLines.push({
            prod,
            mode,
            qtyCases: mode === 'CASE' ? qtyInput : 0,
            qtyUnits,
            unitCost,
            lineTotal,
            cratesReturned: Math.max(0, Math.round(Number(item.crates_returned || 0))),
          });
        }

        const totalTtc = Math.round(subtotalHt + taxTotal + extraCost);
        const paid = Math.min(amountPaid, totalTtc);
        const balanceDue = Math.max(0, totalTtc - paid);

        const created = await tx.queryOne(
          `INSERT INTO purchases
           (purchase_number, cave_id, supplier_id, supplier_invoice_ref, subtotal_ht_xof,
            tax_total_xof, extra_cost_xof, total_ttc_xof, amount_paid_xof, balance_due_xof,
            status, note, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'RECEIVED',$11,$12)
           RETURNING *`,
          [
            purchaseNumber,
            caveId,
            supplierId,
            req.body.supplier_invoice_ref || '',
            subtotalHt,
            taxTotal,
            extraCost,
            totalTtc,
            paid,
            balanceDue,
            req.body.note || '',
            req.user.id,
          ]
        );

        for (const l of preparedLines) {
          await tx.query(
            `INSERT INTO purchase_items
             (purchase_id, product_id, sale_unit, qty_cases, qty_units, unit_cost_xof, line_total_xof, packaging_type_id, crates_returned)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              created.id,
              l.prod.id,
              l.mode,
              l.qtyCases,
              l.qtyUnits,
              l.unitCost,
              l.lineTotal,
              l.prod.default_packaging_id,
              l.cratesReturned,
            ]
          );

          // AUGMENTATION AUTOMATIQUE DU STOCK LIQUIDE + CMP
          await tx.query(
            `INSERT INTO stock_balances (cave_id, product_id, qty_units, avg_cost_xof)
             VALUES ($1, $2, 0, $3) ON CONFLICT (cave_id, product_id) DO NOTHING`,
            [caveId, l.prod.id, l.unitCost]
          );
          const bal = await tx.queryOne(
            `SELECT * FROM stock_balances WHERE cave_id = $1 AND product_id = $2 FOR UPDATE`,
            [caveId, l.prod.id]
          );
          const oldQty = Number(bal.qty_units);
          const oldCost = Number(bal.avg_cost_xof || l.unitCost);
          const newQty = oldQty + l.qtyUnits;
          const newAvgCost =
            newQty > 0
              ? Math.round((oldQty * oldCost + l.qtyUnits * l.unitCost) / newQty)
              : l.unitCost;

          await tx.query(
            `UPDATE stock_balances SET qty_units = $1, avg_cost_xof = $2, updated_at = NOW() WHERE id = $3`,
            [newQty, newAvgCost, bal.id]
          );
          await tx.query(
            `INSERT INTO stock_movements (cave_id, product_id, movement_type, qty_units_delta, unit_cost_xof, balance_after_units, ref_type, ref_id, note, created_by)
             VALUES ($1,$2,'PURCHASE_IN',$3,$4,$5,'PURCHASE',$6,$7,$8)`,
            [caveId, l.prod.id, l.qtyUnits, l.unitCost, newQty, created.id, `Achat ${purchaseNumber}`, req.user.id]
          );

          // Emballages associés (casiers reçus pleins / rendus vides)
          if (l.prod.default_packaging_id && l.qtyCases > 0) {
            await tx.query(
              `INSERT INTO packaging_balances (cave_id, packaging_type_id)
               VALUES ($1, $2) ON CONFLICT (cave_id, packaging_type_id) DO NOTHING`,
              [caveId, l.prod.default_packaging_id]
            );
            const pbal = await tx.queryOne(
              `SELECT * FROM packaging_balances WHERE cave_id = $1 AND packaging_type_id = $2 FOR UPDATE`,
              [caveId, l.prod.default_packaging_id]
            );
            const nextInUse = Number(pbal.qty_full_in_use) + l.qtyCases;
            const nextEmpty = Math.max(0, Number(pbal.qty_empty) - l.cratesReturned);
            await tx.query(
              `UPDATE packaging_balances SET qty_full_in_use = $1, qty_empty = $2, updated_at = NOW() WHERE id = $3`,
              [nextInUse, nextEmpty, pbal.id]
            );
            await tx.query(
              `INSERT INTO packaging_movements (cave_id, packaging_type_id, supplier_id, movement_type, qty_delta, ref_type, ref_id, note, created_by)
               VALUES ($1,$2,$3,'SUPPLIER_IN',$4,'PURCHASE',$5,$6,$7)`,
              [caveId, l.prod.default_packaging_id, supplierId, l.qtyCases, created.id, `Réception ${purchaseNumber}`, req.user.id]
            );
          }
        }

        // Dette fournisseur
        if (balanceDue > 0) {
          await tx.query(
            `UPDATE suppliers SET balance_due_xof = balance_due_xof + $1 WHERE id = $2`,
            [balanceDue, supplierId]
          );
        }

        // Paiement immédiat si renseigné
        if (paid > 0 && cashAccountId) {
          const receiptNo = await nextDocumentNumber(tx, 'DEC', cave.code);
          await tx.query(
            `UPDATE cash_accounts SET balance_xof = balance_xof - $1 WHERE id = $2`,
            [paid, cashAccountId]
          );
          await tx.query(
            `INSERT INTO payments (receipt_number, direction, cave_id, cash_account_id, supplier_id, purchase_id, payment_method, amount_xof, note, created_by)
             VALUES ($1,'OUT',$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              receiptNo,
              caveId,
              cashAccountId,
              supplierId,
              created.id,
              req.body.payment_method || 'CASH',
              paid,
              `Règlement achat ${purchaseNumber}`,
              req.user.id,
            ]
          );
        }

        // Écriture comptable équilibrée (SYSCOHADA)
        await createBalancedJournalEntry(tx, {
          journalCode: 'AC',
          caveCode: cave.code,
          caveId,
          label: `Achat ${purchaseNumber} - ${supplier.name}`,
          refType: 'PURCHASE',
          refId: created.id,
          userId: req.user.id,
          lines: [
            { accountCode: '601', debit: subtotalHt, credit: 0 },
            { accountCode: '624', debit: extraCost, credit: 0 },
            { accountCode: '4452', debit: taxTotal, credit: 0 },
            { accountCode: '401', debit: 0, credit: totalTtc },
          ],
        });

        await logAudit(tx, {
          req,
          caveId,
          action: 'PURCHASE_RECEIVED',
          entityType: 'purchases',
          entityId: created.id,
          summary: `Achat ${purchaseNumber} réceptionné chez ${supplier.name} : ${totalTtc} FCFA (${preparedLines.length} ligne(s)). Stock augmenté automatiquement.`,
        });

        return created;
      });

      res.status(201).json({ purchase, message: 'Achat réceptionné et stock augmenté automatiquement.' });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

export default router;
