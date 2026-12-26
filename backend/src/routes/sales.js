import express from 'express';
import { db, withTransaction } from '../config/db.js';
import { canAccessCave, requireAuth, requireRoles, resolveScopedCaveId } from '../middleware/auth.js';
import { ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';
import { nextDocumentNumber } from '../services/sequenceService.js';
import { prepareFiscalCertification } from '../services/secefService.js';
import { createBalancedJournalEntry } from '../services/accountingService.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const limit = Math.min(Number(req.query.limit || 120), 400);
  const params = [];
  let where = '';
  if (caveId && caveId > 0) {
    params.push(caveId);
    where = `WHERE i.cave_id = $1`;
  }
  params.push(limit);

  const invoices = (
    await db.query(
      `SELECT i.*, c.name AS cave_name, c.code AS cave_code, u.full_name AS created_by_name
       FROM invoices i
       JOIN caves c ON c.id = i.cave_id
       LEFT JOIN users u ON u.id = i.created_by
       ${where}
       ORDER BY i.created_at DESC
       LIMIT $${params.length}`,
      params
    )
  ).rows;

  res.json({ invoices });
});

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const invoice = await db.queryOne(
    `SELECT i.*, c.name AS cave_name, c.code AS cave_code, c.address AS cave_address, c.phone AS cave_phone,
            u.full_name AS created_by_name
     FROM invoices i
     JOIN caves c ON c.id = i.cave_id
     LEFT JOIN users u ON u.id = i.created_by
     WHERE i.id = $1`,
    [id]
  );
  if (!invoice) return res.status(404).json({ error: 'Facture introuvable.' });
  if (!canAccessCave(req, invoice.cave_id)) {
    return res.status(403).json({ error: 'Accès refusé à cette facture.' });
  }

  const items = (
    await db.query(
      `SELECT ii.*, pk.name AS packaging_name
       FROM invoice_items ii
       LEFT JOIN packaging_types pk ON pk.id = ii.packaging_type_id
       WHERE ii.invoice_id = $1`,
      [id]
    )
  ).rows;

  const payments = (
    await db.query(
      `SELECT p.*, ca.name AS account_name
       FROM payments p
       JOIN cash_accounts ca ON ca.id = p.cash_account_id
       WHERE p.invoice_id = $1
       ORDER BY p.created_at DESC`,
      [id]
    )
  ).rows;

  const company = await db.queryOne(`SELECT * FROM company_settings WHERE id = 1`);
  res.json({ invoice, items, payments, company });
});

/**
 * CRÉER UNE VENTE (GROS ou DÉTAIL)
 * Atomique :
 * 1. Vérifie stock disponible & plafond crédit client
 * 2. Calcule taxes paramétrables (TVA active + TSB éventuelle)
 * 3. Numérotation séquentielle sans trou
 * 4. Diminue automatiquement le stock liquide
 * 5. Met à jour le stock d'emballages 12/24 (sortis / retournés / cautions)
 * 6. Met à jour caisse/Mobile Money (si payé) et dette client (si crédit)
 * 7. Prépare le statut SECeF honnête (NOT_CERTIFIED tant que non homologué)
 * 8. Passe l'écriture comptable SYSCOHADA équilibrée
 */
router.post(
  '/',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.CASHIER),
  async (req, res) => {
    try {
      const caveId = Number(req.body.cave_id || req.user.cave_id);
      if (!canAccessCave(req, caveId)) {
        return res.status(403).json({ error: 'Vous ne pouvez vendre que dans votre cave affectée.' });
      }
      const items = Array.isArray(req.body.items) ? req.body.items : [];
      if (items.length === 0) {
        return res.status(400).json({ error: 'Ajoutez au moins une boisson à la vente.' });
      }

      const saleMode = req.body.sale_mode === 'RETAIL' ? 'RETAIL' : 'WHOLESALE';
      const customerId = req.body.customer_id ? Number(req.body.customer_id) : null;
      const discountXof = Math.max(0, Math.round(Number(req.body.discount_xof || 0)));
      const amountPaidInput = Math.max(0, Math.round(Number(req.body.amount_paid_xof || 0)));
      const cashAccountId = req.body.cash_account_id ? Number(req.body.cash_account_id) : null;
      const paymentMethod = req.body.payment_method || 'CASH';
      const applyTva = req.body.apply_tva !== false;

      const createdInvoice = await withTransaction(async (tx) => {
        const cave = await tx.queryOne(`SELECT * FROM caves WHERE id = $1`, [caveId]);
        if (!cave) throw new Error('Cave introuvable.');

        let customer = null;
        if (customerId) {
          customer = await tx.queryOne(`SELECT * FROM customers WHERE id = $1 FOR UPDATE`, [customerId]);
          if (!customer) throw new Error('Client introuvable.');
          if (customer.is_blocked) {
            throw new Error(`Le client "${customer.name}" est bloqué pour impayés.`);
          }
        }

        // Récupérer taux TVA actif depuis le moteur fiscal paramétrable
        const tvaRule = await tx.queryOne(
          `SELECT * FROM tax_rules WHERE tax_family = 'TVA' AND is_active = $1 ORDER BY id LIMIT 1`,
          [true]
        );
        const globalTvaRate = applyTva && tvaRule ? Number(tvaRule.rate_percent) : 0;

        let subtotalHt = 0;
        let tsbTotal = 0;
        let tvaTotal = 0;
        let depositTotal = 0;
        const preparedLines = [];

        for (const item of items) {
          const prod = await tx.queryOne(
            `SELECT p.*, pk.default_deposit_xof, tr.rate_percent AS tsb_rate, tr.is_active AS tsb_active
             FROM products p
             LEFT JOIN packaging_types pk ON pk.id = p.default_packaging_id
             LEFT JOIN tax_rules tr ON tr.id = p.tsb_rule_id
             WHERE p.id = $1`,
            [Number(item.product_id)]
          );
          if (!prod) throw new Error(`Produit introuvable #${item.product_id}`);

          const unitMode = item.unit_mode === 'UNIT' ? 'UNIT' : 'CASE';
          const qtyInput = Math.max(1, Math.round(Number(item.qty_input || 1)));
          const qtyUnits = unitMode === 'CASE' ? qtyInput * Number(prod.units_per_case) : qtyInput;

          // Vérification stock liquide avec verrou
          const bal = await tx.queryOne(
            `SELECT * FROM stock_balances WHERE cave_id = $1 AND product_id = $2 FOR UPDATE`,
            [caveId, prod.id]
          );
          if (!bal || Number(bal.qty_units) < qtyUnits) {
            throw new Error(
              `Stock insuffisant pour "${prod.name}" dans ${cave.name} (disponible : ${bal?.qty_units || 0} unités, demandé : ${qtyUnits}).`
            );
          }

          const defaultUnitPrice =
            saleMode === 'WHOLESALE'
              ? Number(prod.wholesale_price_xof)
              : Number(prod.retail_price_xof);
          const unitPrice = Math.max(
            0,
            Number(item.unit_price_xof !== undefined ? item.unit_price_xof : defaultUnitPrice)
          );
          const lineHt = Math.round(qtyUnits * unitPrice);

          const tsbRate = prod.tsb_active ? Number(prod.tsb_rate || 0) : 0;
          const tsbAmt = Math.round((lineHt * tsbRate) / 100);
          const tvaRate = prod.tva_applicable ? globalTvaRate : 0;
          const tvaAmt = Math.round(((lineHt + tsbAmt) * tvaRate) / 100);

          const cratesOut =
            unitMode === 'CASE' && prod.default_packaging_id ? qtyInput : 0;
          const cratesReturned = Math.max(
            0,
            Math.round(Number(item.crates_returned || 0))
          );
          const chargeDeposit = Boolean(item.charge_deposit);
          const depositCharged =
            chargeDeposit && cratesOut > cratesReturned
              ? Math.round(
                  (cratesOut - cratesReturned) * Number(prod.default_deposit_xof || 0)
                )
              : 0;

          subtotalHt += lineHt;
          tsbTotal += tsbAmt;
          tvaTotal += tvaAmt;
          depositTotal += depositCharged;

          preparedLines.push({
            prod,
            bal,
            unitMode,
            qtyInput,
            qtyUnits,
            unitPrice,
            lineHt,
            tsbRate,
            tsbAmt,
            tvaRate,
            tvaAmt,
            lineTtc: lineHt + tsbAmt + tvaAmt + depositCharged,
            cratesOut,
            cratesReturned,
            depositCharged,
          });
        }

        const totalTtc = Math.max(
          0,
          Math.round(subtotalHt - discountXof + tsbTotal + tvaTotal + depositTotal)
        );
        const paid = Math.min(amountPaidInput, totalTtc);
        const balanceDue = Math.max(0, totalTtc - paid);

        // Contrôle plafond de crédit client
        if (balanceDue > 0) {
          if (!customer) {
            throw new Error(
              'Une vente à crédit nécessite de sélectionner un client identifié.'
            );
          }
          if (
            Number(customer.credit_limit_xof) > 0 &&
            Number(customer.balance_due_xof) + balanceDue > Number(customer.credit_limit_xof) &&
            !req.user.isOwner
          ) {
            throw new Error(
              `Plafond de crédit dépassé pour ${customer.name} (limite : ${customer.credit_limit_xof} FCFA, dette actuelle : ${customer.balance_due_xof} FCFA).`
            );
          }
        }

        const invoiceNumber = await nextDocumentNumber(tx, 'FAC', cave.code);
        const createdAtIso = new Date().toISOString();
        const customerName = customer ? customer.name : 'Client Comptant (Détail)';
        const fiscal = prepareFiscalCertification({
          invoiceNumber,
          docType: 'INVOICE',
          caveId,
          customerName,
          totalTtc,
          createdAtIso,
        });

        const paymentStatus =
          balanceDue === 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';

        const inv = await tx.queryOne(
          `INSERT INTO invoices
           (invoice_number, doc_type, sale_mode, cave_id, customer_id, customer_name_snapshot,
            customer_ifu_snapshot, subtotal_ht_xof, discount_xof, tsb_total_xof, tva_total_xof,
            packaging_deposit_xof, total_ttc_xof, amount_paid_xof, balance_due_xof, due_date,
            payment_status, status, sha256_hash, secef_status, note, created_by, created_at)
           VALUES ($1,'INVOICE',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
           RETURNING *`,
          [
            invoiceNumber,
            saleMode,
            caveId,
            customerId,
            customerName,
            customer?.ifu || '',
            subtotalHt,
            discountXof,
            tsbTotal,
            tvaTotal,
            depositTotal,
            totalTtc,
            paid,
            balanceDue,
            req.body.due_date || null,
            paymentStatus,
            fiscal.status,
            fiscal.sha256Hash,
            fiscal.secefStatus,
            req.body.note || '',
            req.user.id,
            createdAtIso,
          ]
        );

        // Lignes + déduction stock automatique + emballages
        for (const l of preparedLines) {
          await tx.query(
            `INSERT INTO invoice_items
             (invoice_id, product_id, product_name_snapshot, unit_mode, qty_input, qty_units,
              unit_price_xof, line_ht_xof, tsb_rate_percent, tsb_amount_xof,
              tva_rate_percent, tva_amount_xof, line_ttc_xof, packaging_type_id,
              crates_out, crates_returned, deposit_charged_xof)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
            [
              inv.id,
              l.prod.id,
              l.prod.name,
              l.unitMode,
              l.qtyInput,
              l.qtyUnits,
              l.unitPrice,
              l.lineHt,
              l.tsbRate,
              l.tsbAmt,
              l.tvaRate,
              l.tvaAmt,
              l.lineTtc,
              l.prod.default_packaging_id,
              l.cratesOut,
              l.cratesReturned,
              l.depositCharged,
            ]
          );

          const newQty = Number(l.bal.qty_units) - l.qtyUnits;
          await tx.query(
            `UPDATE stock_balances SET qty_units = $1, updated_at = NOW() WHERE id = $2`,
            [newQty, l.bal.id]
          );
          await tx.query(
            `INSERT INTO stock_movements (cave_id, product_id, movement_type, qty_units_delta, unit_cost_xof, balance_after_units, ref_type, ref_id, note, created_by)
             VALUES ($1,$2,'SALE_OUT',$3,$4,$5,'INVOICE',$6,$7,$8)`,
            [
              caveId,
              l.prod.id,
              -l.qtyUnits,
              l.bal.avg_cost_xof,
              newQty,
              inv.id,
              `Vente ${invoiceNumber}`,
              req.user.id,
            ]
          );

          // Emballages 12 / 24 trous suivis séparément
          if (l.prod.default_packaging_id && (l.cratesOut > 0 || l.cratesReturned > 0)) {
            await tx.query(
              `INSERT INTO packaging_balances (cave_id, packaging_type_id)
               VALUES ($1, $2) ON CONFLICT (cave_id, packaging_type_id) DO NOTHING`,
              [caveId, l.prod.default_packaging_id]
            );
            const pbal = await tx.queryOne(
              `SELECT * FROM packaging_balances WHERE cave_id = $1 AND packaging_type_id = $2 FOR UPDATE`,
              [caveId, l.prod.default_packaging_id]
            );
            const nextInUse = Math.max(0, Number(pbal.qty_full_in_use) - l.cratesOut);
            const nextEmpty = Number(pbal.qty_empty) + l.cratesReturned;
            const nextWithCust = Math.max(
              0,
              Number(pbal.qty_with_customers) + (l.cratesOut - l.cratesReturned)
            );
            await tx.query(
              `UPDATE packaging_balances
               SET qty_full_in_use = $1, qty_empty = $2, qty_with_customers = $3, updated_at = NOW()
               WHERE id = $4`,
              [nextInUse, nextEmpty, nextWithCust, pbal.id]
            );

            if (l.cratesOut > 0) {
              await tx.query(
                `INSERT INTO packaging_movements (cave_id, packaging_type_id, customer_id, movement_type, qty_delta, deposit_amount_xof, ref_type, ref_id, note, created_by)
                 VALUES ($1,$2,$3,'OUT_SALE',$4,$5,'INVOICE',$6,$7,$8)`,
                [
                  caveId,
                  l.prod.default_packaging_id,
                  customerId,
                  l.cratesOut,
                  l.depositCharged,
                  inv.id,
                  `Sortie emballage ${invoiceNumber}`,
                  req.user.id,
                ]
              );
            }
            if (l.cratesReturned > 0) {
              await tx.query(
                `INSERT INTO packaging_movements (cave_id, packaging_type_id, customer_id, movement_type, qty_delta, deposit_amount_xof, ref_type, ref_id, note, created_by)
                 VALUES ($1,$2,$3,'RETURN_SALE',$4,0,'INVOICE',$5,$6,$7)`,
                [
                  caveId,
                  l.prod.default_packaging_id,
                  customerId,
                  l.cratesReturned,
                  inv.id,
                  `Retour emballage ${invoiceNumber}`,
                  req.user.id,
                ]
              );
            }
          }
        }

        // Dette client
        if (customer && (balanceDue > 0 || depositTotal > 0)) {
          await tx.query(
            `UPDATE customers SET balance_due_xof = balance_due_xof + $1, deposit_due_xof = deposit_due_xof + $2 WHERE id = $3`,
            [balanceDue, depositTotal, customer.id]
          );
        }

        // Encaissement initial
        if (paid > 0) {
          let targetCashId = cashAccountId;
          if (!targetCashId) {
            const defaultCash = await tx.queryOne(
              `SELECT id FROM cash_accounts WHERE cave_id = $1 AND account_type = 'CASH' LIMIT 1`,
              [caveId]
            );
            targetCashId = defaultCash?.id;
          }
          if (!targetCashId) {
            const anyCash = await tx.queryOne(`SELECT id FROM cash_accounts LIMIT 1`);
            targetCashId = anyCash?.id;
          }
          if (targetCashId) {
            const receiptNo = await nextDocumentNumber(tx, 'REC', cave.code);
            await tx.query(
              `UPDATE cash_accounts SET balance_xof = balance_xof + $1 WHERE id = $2`,
              [paid, targetCashId]
            );
            await tx.query(
              `INSERT INTO payments (receipt_number, direction, cave_id, cash_account_id, customer_id, invoice_id, payment_method, amount_xof, note, created_by)
               VALUES ($1,'IN',$2,$3,$4,$5,$6,$7,$8,$9)`,
              [
                receiptNo,
                caveId,
                targetCashId,
                customerId,
                inv.id,
                paymentMethod,
                paid,
                `Règlement vente ${invoiceNumber}`,
                req.user.id,
              ]
            );
          }
        }

        // Écriture comptable équilibrée (SYSCOHADA)
        const netSales = Math.max(0, subtotalHt - discountXof);
        await createBalancedJournalEntry(tx, {
          journalCode: 'VT',
          caveCode: cave.code,
          caveId,
          label: `Vente ${invoiceNumber} - ${customerName}`,
          refType: 'INVOICE',
          refId: inv.id,
          userId: req.user.id,
          lines: [
            { accountCode: '411', debit: totalTtc, credit: 0 },
            { accountCode: '701', debit: 0, credit: netSales },
            { accountCode: '447', debit: 0, credit: tsbTotal },
            { accountCode: '4431', debit: 0, credit: tvaTotal },
            { accountCode: '4194', debit: 0, credit: depositTotal },
          ],
        });

        await logAudit(tx, {
          req,
          caveId,
          action: 'INVOICE_CREATED',
          entityType: 'invoices',
          entityId: inv.id,
          summary: `Facture ${invoiceNumber} (${saleMode === 'WHOLESALE' ? 'Gros' : 'Détail'}) créée pour ${customerName} : ${totalTtc} FCFA (payé : ${paid} FCFA). Stock diminué.`,
        });

        return inv;
      });

      res.status(201).json({
        invoice: createdInvoice,
        message: 'Vente validée, stock mis à jour et facture numérotée.',
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

/**
 * ÉMETTRE UN AVOIR (Annulation réglementaire : une facture validée n'est JAMAIS supprimée !)
 */
router.post(
  '/:id/credit-note',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.ACCOUNTANT),
  async (req, res) => {
    try {
      const originalId = Number(req.params.id);
      const reason = String(req.body.reason || 'Annulation par avoir').trim();

      const creditNote = await withTransaction(async (tx) => {
        const orig = await tx.queryOne(
          `SELECT * FROM invoices WHERE id = $1 FOR UPDATE`,
          [originalId]
        );
        if (!orig || orig.doc_type !== 'INVOICE') {
          throw new Error('Facture originale introuvable.');
        }
        if (orig.status === 'CANCELLED_BY_CREDIT_NOTE') {
          throw new Error('Cette facture a déjà fait l\'objet d\'un avoir.');
        }

        const cave = await tx.queryOne(`SELECT * FROM caves WHERE id = $1`, [orig.cave_id]);
        const items = (
          await tx.query(`SELECT * FROM invoice_items WHERE invoice_id = $1`, [originalId])
        ).rows;
        const creditNumber = await nextDocumentNumber(tx, 'AVO', cave.code);
        const createdAtIso = new Date().toISOString();
        const fiscal = prepareFiscalCertification({
          invoiceNumber: creditNumber,
          docType: 'CREDIT_NOTE',
          caveId: orig.cave_id,
          customerName: orig.customer_name_snapshot,
          totalTtc: -Number(orig.total_ttc_xof),
          createdAtIso,
        });

        const avo = await tx.queryOne(
          `INSERT INTO invoices
           (invoice_number, doc_type, sale_mode, cave_id, customer_id, customer_name_snapshot,
            original_invoice_id, subtotal_ht_xof, discount_xof, tsb_total_xof, tva_total_xof,
            packaging_deposit_xof, total_ttc_xof, amount_paid_xof, balance_due_xof,
            payment_status, status, sha256_hash, secef_status, note, created_by, created_at)
           VALUES ($1,'CREDIT_NOTE',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,0,0,'CANCELLED',$13,$14,$15,$16,$17,$18)
           RETURNING *`,
          [
            creditNumber,
            orig.sale_mode,
            orig.cave_id,
            orig.customer_id,
            orig.customer_name_snapshot,
            orig.id,
            -Number(orig.subtotal_ht_xof),
            -Number(orig.discount_xof),
            -Number(orig.tsb_total_xof),
            -Number(orig.tva_total_xof),
            -Number(orig.packaging_deposit_xof),
            -Number(orig.total_ttc_xof),
            fiscal.status,
            fiscal.sha256Hash,
            fiscal.secefStatus,
            `Avoir sur ${orig.invoice_number} : ${reason}`,
            req.user.id,
            createdAtIso,
          ]
        );

        // Restituer le stock liquide
        for (const item of items) {
          const bal = await tx.queryOne(
            `SELECT * FROM stock_balances WHERE cave_id = $1 AND product_id = $2 FOR UPDATE`,
            [orig.cave_id, item.product_id]
          );
          const nextQty = Number(bal?.qty_units || 0) + Number(item.qty_units);
          if (bal) {
            await tx.query(
              `UPDATE stock_balances SET qty_units = $1, updated_at = NOW() WHERE id = $2`,
              [nextQty, bal.id]
            );
          }
          await tx.query(
            `INSERT INTO stock_movements (cave_id, product_id, movement_type, qty_units_delta, unit_cost_xof, balance_after_units, ref_type, ref_id, note, created_by)
             VALUES ($1,$2,'CREDIT_NOTE_IN',$3,$4,$5,'CREDIT_NOTE',$6,$7,$8)`,
            [
              orig.cave_id,
              item.product_id,
              Number(item.qty_units),
              bal?.avg_cost_xof || 0,
              nextQty,
              avo.id,
              `Retour avoir ${creditNumber}`,
              req.user.id,
            ]
          );
        }

        await tx.query(
          `UPDATE invoices SET status = 'CANCELLED_BY_CREDIT_NOTE', payment_status = 'CANCELLED', balance_due_xof = 0 WHERE id = $1`,
          [originalId]
        );

        if (orig.customer_id && Number(orig.balance_due_xof) > 0) {
          await tx.query(
            `UPDATE customers SET balance_due_xof = CASE WHEN balance_due_xof - $1 < 0 THEN 0 ELSE balance_due_xof - $1 END WHERE id = $2`,
            [Number(orig.balance_due_xof), orig.customer_id]
          );
        }

        await logAudit(tx, {
          req,
          caveId: orig.cave_id,
          action: 'CREDIT_NOTE_ISSUED',
          entityType: 'invoices',
          entityId: avo.id,
          summary: `Avoir ${creditNumber} émis pour annuler ${orig.invoice_number}. Motif : ${reason}. Stock réintégré.`,
        });

        return avo;
      });

      res.status(201).json({ creditNote, message: 'Avoir émis et stock réintégré.' });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

export default router;
