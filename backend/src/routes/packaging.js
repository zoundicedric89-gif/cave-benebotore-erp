import express from 'express';
import { db, withTransaction } from '../config/db.js';
import { canAccessCave, requireAuth, requireRoles, resolveScopedCaveId } from '../middleware/auth.js';
import { ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';
import { nextDocumentNumber } from '../services/sequenceService.js';
import { createBalancedJournalEntry } from '../services/accountingService.js';

const router = express.Router();
router.use(requireAuth);

router.get('/balances', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const params = [];
  let where = '';
  if (caveId && caveId > 0) {
    params.push(caveId);
    where = `WHERE pb.cave_id = $1`;
  }

  const balances = (
    await db.query(
      `SELECT pb.*, c.name AS cave_name, c.code AS cave_code,
              pt.code AS packaging_code, pt.name AS packaging_name, pt.kind,
              pt.capacity_units, pt.default_deposit_xof
       FROM packaging_balances pb
       JOIN caves c ON c.id = pb.cave_id
       JOIN packaging_types pt ON pt.id = pb.packaging_type_id
       ${where}
       ORDER BY c.name, pt.capacity_units DESC, pt.name`,
      params
    )
  ).rows;

  res.json({ balances });
});

router.get('/movements', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const params = [];
  let where = '';
  if (caveId && caveId > 0) {
    params.push(caveId);
    where = `WHERE pm.cave_id = $1`;
  }

  const movements = (
    await db.query(
      `SELECT pm.*, c.name AS cave_name, pt.name AS packaging_name,
              cu.name AS customer_name, s.name AS supplier_name, u.full_name AS user_name
       FROM packaging_movements pm
       JOIN caves c ON c.id = pm.cave_id
       JOIN packaging_types pt ON pt.id = pm.packaging_type_id
       LEFT JOIN customers cu ON cu.id = pm.customer_id
       LEFT JOIN suppliers s ON s.id = pm.supplier_id
       LEFT JOIN users u ON u.id = pm.created_by
       ${where}
       ORDER BY pm.created_at DESC
       LIMIT 150`,
      params
    )
  ).rows;

  res.json({ movements });
});

/**
 * Mouvement manuel d'emballages (retour client de casiers 12/24, sortie consigne, retour fournisseur)
 */
router.post(
  '/movements',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.STOREKEEPER, ROLES.CASHIER),
  async (req, res) => {
    try {
      const caveId = Number(req.body.cave_id || req.user.cave_id);
      if (!canAccessCave(req, caveId)) {
        return res.status(403).json({ error: 'Accès refusé à cette cave.' });
      }
      const packagingTypeId = Number(req.body.packaging_type_id);
      const movementType = String(req.body.movement_type || '').toUpperCase();
      const qty = Math.round(Number(req.body.quantity || 0));
      const customerId = req.body.customer_id ? Number(req.body.customer_id) : null;
      const supplierId = req.body.supplier_id ? Number(req.body.supplier_id) : null;
      const depositAmount = Math.max(0, Number(req.body.deposit_amount_xof || 0));
      const note = String(req.body.note || '').trim();

      if (!packagingTypeId || qty <= 0) {
        return res.status(400).json({ error: 'Type d\'emballage et quantité (>0) requis.' });
      }

      await withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO packaging_balances (cave_id, packaging_type_id)
           VALUES ($1, $2) ON CONFLICT (cave_id, packaging_type_id) DO NOTHING`,
          [caveId, packagingTypeId]
        );
        const bal = await tx.queryOne(
          `SELECT * FROM packaging_balances WHERE cave_id = $1 AND packaging_type_id = $2 FOR UPDATE`,
          [caveId, packagingTypeId]
        );

        let qtyEmpty = Number(bal.qty_empty);
        let qtyWithCustomers = Number(bal.qty_with_customers);
        let qtyWithSuppliers = Number(bal.qty_with_suppliers);

        if (movementType === 'CUSTOMER_RETURN') {
          qtyEmpty += qty;
          qtyWithCustomers = Math.max(0, qtyWithCustomers - qty);
        } else if (movementType === 'CUSTOMER_OUT') {
          if (qtyEmpty < qty) throw new Error('Stock d\'emballages vides insuffisant.');
          qtyEmpty -= qty;
          qtyWithCustomers += qty;
        } else if (movementType === 'SUPPLIER_RETURN') {
          if (qtyEmpty < qty) throw new Error('Stock d\'emballages vides insuffisant.');
          qtyEmpty -= qty;
          qtyWithSuppliers = Math.max(0, qtyWithSuppliers - qty);
        } else if (movementType === 'EMPTY_PURCHASE') {
          qtyEmpty += qty;
        } else {
          throw new Error('Type de mouvement d\'emballage invalide.');
        }

        await tx.query(
          `UPDATE packaging_balances
           SET qty_empty = $1, qty_with_customers = $2, qty_with_suppliers = $3, updated_at = NOW()
           WHERE id = $4`,
          [qtyEmpty, qtyWithCustomers, qtyWithSuppliers, bal.id]
        );

        await tx.query(
          `INSERT INTO packaging_movements
           (cave_id, packaging_type_id, customer_id, supplier_id, movement_type, qty_delta, deposit_amount_xof, ref_type, note, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'MANUAL',$8,$9)`,
          [caveId, packagingTypeId, customerId, supplierId, movementType, qty, depositAmount, note, req.user.id]
        );

        await logAudit(tx, {
          req,
          caveId,
          action: `PACKAGING_${movementType}`,
          entityType: 'packaging_balances',
          entityId: bal.id,
          summary: `Mouvement emballage (${movementType}) : ${qty} unité(s). ${note}`,
        });
      });

      res.status(201).json({ message: 'Mouvement d\'emballage enregistré.' });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

/**
 * Incidents emballages CASSÉS et MANQUANTS
 */
router.get('/incidents', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const params = [];
  let where = '';
  if (caveId && caveId > 0) {
    params.push(caveId);
    where = `WHERE pi.cave_id = $1`;
  }

  const incidents = (
    await db.query(
      `SELECT pi.*, c.name AS cave_name, pt.name AS packaging_name,
              cu.name AS customer_name, u1.full_name AS created_by_name, u2.full_name AS approved_by_name
       FROM packaging_incidents pi
       JOIN caves c ON c.id = pi.cave_id
       JOIN packaging_types pt ON pt.id = pi.packaging_type_id
       LEFT JOIN customers cu ON cu.id = pi.customer_id
       LEFT JOIN users u1 ON u1.id = pi.created_by
       LEFT JOIN users u2 ON u2.id = pi.approved_by
       ${where}
       ORDER BY pi.created_at DESC LIMIT 150`,
      params
    )
  ).rows;

  res.json({ incidents });
});

router.post(
  '/incidents',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.STOREKEEPER, ROLES.CASHIER),
  async (req, res) => {
    try {
      const caveId = Number(req.body.cave_id || req.user.cave_id);
      if (!canAccessCave(req, caveId)) {
        return res.status(403).json({ error: 'Accès refusé à cette cave.' });
      }
      const packagingTypeId = Number(req.body.packaging_type_id);
      const incidentType = req.body.incident_type === 'MISSING' ? 'MISSING' : 'BROKEN';
      const quantity = Math.round(Number(req.body.quantity || 0));
      const customerId = req.body.customer_id ? Number(req.body.customer_id) : null;
      const chargeCustomer = Boolean(req.body.charge_to_customer && customerId);

      if (!packagingTypeId || quantity <= 0) {
        return res.status(400).json({ error: 'Emballage et quantité (>0) obligatoires.' });
      }

      const incident = await withTransaction(async (tx) => {
        const cave = await tx.queryOne(`SELECT code FROM caves WHERE id = $1`, [caveId]);
        const pt = await tx.queryOne(`SELECT * FROM packaging_types WHERE id = $1`, [packagingTypeId]);
        if (!pt) throw new Error('Type d\'emballage introuvable.');

        const estimatedValue = Number(pt.default_deposit_xof || 0) * quantity;
        const incNumber = await nextDocumentNumber(tx, 'CAS', cave?.code || 'GLB');

        // Auto-validation si DG/Admin ou faible valeur, sinon attente validation
        const status = chargeCustomer
          ? 'CHARGED_TO_CUSTOMER'
          : req.user.isOwner || estimatedValue <= 15000
          ? 'APPROVED'
          : 'PENDING_APPROVAL';

        const created = await tx.queryOne(
          `INSERT INTO packaging_incidents
           (incident_number, cave_id, packaging_type_id, customer_id, incident_type, quantity,
            estimated_value_xof, cause, responsible_name, status, created_by, approved_by, approved_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
           RETURNING *`,
          [
            incNumber,
            caveId,
            packagingTypeId,
            customerId,
            incidentType,
            quantity,
            estimatedValue,
            req.body.cause || '',
            req.body.responsible_name || '',
            status,
            req.user.id,
            status !== 'PENDING_APPROVAL' ? req.user.id : null,
            status !== 'PENDING_APPROVAL' ? new Date().toISOString() : null,
          ]
        );

        await tx.query(
          `INSERT INTO packaging_balances (cave_id, packaging_type_id)
           VALUES ($1, $2) ON CONFLICT (cave_id, packaging_type_id) DO NOTHING`,
          [caveId, packagingTypeId]
        );
        const bal = await tx.queryOne(
          `SELECT * FROM packaging_balances WHERE cave_id = $1 AND packaging_type_id = $2 FOR UPDATE`,
          [caveId, packagingTypeId]
        );

        const nextEmpty = Math.max(0, Number(bal.qty_empty) - quantity);
        const nextBroken = Number(bal.qty_broken) + (incidentType === 'BROKEN' ? quantity : 0);
        const nextMissing = Number(bal.qty_missing) + (incidentType === 'MISSING' ? quantity : 0);

        await tx.query(
          `UPDATE packaging_balances
           SET qty_empty = $1, qty_broken = $2, qty_missing = $3, updated_at = NOW()
           WHERE id = $4`,
          [nextEmpty, nextBroken, nextMissing, bal.id]
        );

        await tx.query(
          `INSERT INTO packaging_movements
           (cave_id, packaging_type_id, customer_id, movement_type, qty_delta, deposit_amount_xof, ref_type, ref_id, note, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,'INCIDENT',$7,$8,$9)`,
          [
            caveId,
            packagingTypeId,
            customerId,
            incidentType,
            -quantity,
            estimatedValue,
            created.id,
            req.body.cause || incidentType,
            req.user.id,
          ]
        );

        if (chargeCustomer && customerId && estimatedValue > 0) {
          await tx.query(
            `UPDATE customers SET balance_due_xof = balance_due_xof + $1 WHERE id = $2`,
            [estimatedValue, customerId]
          );
          await createBalancedJournalEntry(tx, {
            journalCode: 'OD',
            caveCode: cave?.code || 'GLB',
            caveId,
            label: `Refacturation emballage ${incidentType === 'BROKEN' ? 'cassé' : 'manquant'} ${incNumber}`,
            refType: 'PACKAGING_INCIDENT',
            refId: created.id,
            userId: req.user.id,
            lines: [
              { accountCode: '411', debit: estimatedValue, credit: 0 },
              { accountCode: '608', debit: 0, credit: estimatedValue },
            ],
          });
        } else if (estimatedValue > 0 && status === 'APPROVED') {
          await createBalancedJournalEntry(tx, {
            journalCode: 'OD',
            caveCode: cave?.code || 'GLB',
            caveId,
            label: `Constatation perte emballage ${incNumber}`,
            refType: 'PACKAGING_INCIDENT',
            refId: created.id,
            userId: req.user.id,
            lines: [
              { accountCode: '608', debit: estimatedValue, credit: 0 },
              { accountCode: '4194', debit: 0, credit: estimatedValue },
            ],
          });
        }

        await logAudit(tx, {
          req,
          caveId,
          action: `PACKAGING_${incidentType}_DECLARED`,
          entityType: 'packaging_incidents',
          entityId: created.id,
          summary: `Déclaration ${incNumber} : ${quantity} × ${pt.name} (${incidentType === 'BROKEN' ? 'cassé' : 'manquant'}) — valeur estimée ${estimatedValue} FCFA.`,
        });

        return created;
      });

      res.status(201).json({ incident });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

router.post('/incidents/:id/approve', requireRoles(ROLES.ADMIN), async (req, res) => {
  const id = Number(req.params.id);
  const decision = req.body.decision === 'REJECT' ? 'REJECTED' : 'APPROVED';
  await db.query(
    `UPDATE packaging_incidents SET status = $1, approved_by = $2, approved_at = NOW() WHERE id = $3`,
    [decision, req.user.id, id]
  );
  await logAudit(null, {
    req,
    action: 'PACKAGING_INCIDENT_DECIDED',
    entityType: 'packaging_incidents',
    entityId: id,
    summary: `Incident emballage #${id} marqué : ${decision}.`,
  });
  res.json({ message: `Décision enregistrée : ${decision}.` });
});

export default router;
