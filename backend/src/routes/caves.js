import express from 'express';
import { db, withTransaction } from '../config/db.js';
import { requireAuth, requireOwner, requireRoles } from '../middleware/auth.js';
import { ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';
import { nextDocumentNumber } from '../services/sequenceService.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const isGlobal = [
    ROLES.OWNER_DIRECTOR,
    ROLES.ADMIN,
    ROLES.ACCOUNTANT,
    ROLES.AUDITOR,
  ].includes(req.user.role);

  const caves = (
    await db.query(
      isGlobal
        ? `SELECT c.*,
                  (SELECT COALESCE(SUM(sb.qty_units), 0) FROM stock_balances sb WHERE sb.cave_id = c.id) AS total_units,
                  (SELECT COALESCE(SUM(sb.qty_units * sb.avg_cost_xof), 0) FROM stock_balances sb WHERE sb.cave_id = c.id) AS stock_value_xof
           FROM caves c ORDER BY c.is_headquarters DESC, c.name`
        : `SELECT c.*,
                  (SELECT COALESCE(SUM(sb.qty_units), 0) FROM stock_balances sb WHERE sb.cave_id = c.id) AS total_units,
                  (SELECT COALESCE(SUM(sb.qty_units * sb.avg_cost_xof), 0) FROM stock_balances sb WHERE sb.cave_id = c.id) AS stock_value_xof
           FROM caves c WHERE c.id = $1`,
      isGlobal ? [] : [req.user.cave_id || -1]
    )
  ).rows;
  res.json({ caves });
});

router.post('/', requireOwner, async (req, res) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    const name = String(req.body.name || '').trim();
    if (!code || !name) {
      return res.status(400).json({ error: 'Code et nom de la cave obligatoires.' });
    }

    const cave = await withTransaction(async (tx) => {
      const created = await tx.queryOne(
        `INSERT INTO caves (code, name, city, address, phone, is_headquarters)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          code,
          name,
          req.body.city || 'Ouagadougou',
          req.body.address || '',
          req.body.phone || '',
          Boolean(req.body.is_headquarters),
        ]
      );

      // Synchronise automatiquement TOUS les produits & emballages globaux dans cette nouvelle cave
      const products = (await tx.query(`SELECT id, purchase_price_xof FROM products`)).rows;
      for (const p of products) {
        await tx.query(
          `INSERT INTO stock_balances (cave_id, product_id, qty_units, avg_cost_xof)
           VALUES ($1, $2, 0, $3) ON CONFLICT (cave_id, product_id) DO NOTHING`,
          [created.id, p.id, p.purchase_price_xof]
        );
      }
      const packs = (await tx.query(`SELECT id FROM packaging_types`)).rows;
      for (const pk of packs) {
        await tx.query(
          `INSERT INTO packaging_balances (cave_id, packaging_type_id)
           VALUES ($1, $2) ON CONFLICT (cave_id, packaging_type_id) DO NOTHING`,
          [created.id, pk.id]
        );
      }
      await tx.query(
        `INSERT INTO cash_accounts (code, name, account_type, provider, cave_id, balance_xof)
         VALUES ($1, $2, 'CASH', 'Espèces', $3, 0) ON CONFLICT (code) DO NOTHING`,
        [`CAISSE-${code}`, `Caisse ${name}`, created.id]
      );

      await logAudit(tx, {
        req,
        caveId: created.id,
        action: 'CAVE_CREATED',
        entityType: 'caves',
        entityId: created.id,
        summary: `Création de la cave ${created.name} (${created.code}) avec synchronisation du catalogue.`,
      });
      return created;
    });

    res.status(201).json({ cave });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Transferts inter-caves
router.get('/transfers', async (req, res) => {
  const rows = (
    await db.query(
      `SELECT t.*, sc.name AS source_cave_name, dc.name AS dest_cave_name,
              u1.full_name AS sent_by_name, u2.full_name AS received_by_name
       FROM stock_transfers t
       JOIN caves sc ON sc.id = t.source_cave_id
       JOIN caves dc ON dc.id = t.dest_cave_id
       LEFT JOIN users u1 ON u1.id = t.sent_by
       LEFT JOIN users u2 ON u2.id = t.received_by
       ORDER BY t.sent_at DESC LIMIT 100`
    )
  ).rows;

  const items = (
    await db.query(
      `SELECT ti.*, p.name AS product_name, p.sku
       FROM stock_transfer_items ti
       JOIN products p ON p.id = ti.product_id`
    )
  ).rows;

  const transfers = rows.map((t) => ({
    ...t,
    items: items.filter((i) => i.transfer_id === t.id),
  }));

  res.json({ transfers });
});

router.post(
  '/transfers',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.STOREKEEPER),
  async (req, res) => {
    try {
      const sourceCaveId = Number(req.body.source_cave_id);
      const destCaveId = Number(req.body.dest_cave_id);
      const items = Array.isArray(req.body.items) ? req.body.items : [];

      if (!sourceCaveId || !destCaveId || sourceCaveId === destCaveId) {
        return res.status(400).json({ error: 'Sélectionnez deux caves différentes.' });
      }
      if (items.length === 0) {
        return res.status(400).json({ error: 'Ajoutez au moins un produit au transfert.' });
      }

      const transfer = await withTransaction(async (tx) => {
        const srcCave = await tx.queryOne(`SELECT * FROM caves WHERE id = $1`, [sourceCaveId]);
        const trNum = await nextDocumentNumber(tx, 'TRF', srcCave?.code || 'GLB');

        const created = await tx.queryOne(
          `INSERT INTO stock_transfers (transfer_number, source_cave_id, dest_cave_id, status, note, sent_by)
           VALUES ($1, $2, $3, 'IN_TRANSIT', $4, $5)
           RETURNING *`,
          [trNum, sourceCaveId, destCaveId, req.body.note || '', req.user.id]
        );

        for (const item of items) {
          const prodId = Number(item.product_id);
          const qty = Math.round(Number(item.qty_units || 0));
          if (qty <= 0) throw new Error('Quantité de transfert invalide.');

          const bal = await tx.queryOne(
            `SELECT * FROM stock_balances WHERE cave_id = $1 AND product_id = $2 FOR UPDATE`,
            [sourceCaveId, prodId]
          );
          if (!bal || Number(bal.qty_units) < qty) {
            throw new Error(`Stock insuffisant dans la cave source pour le produit #${prodId}.`);
          }
          const newQty = Number(bal.qty_units) - qty;
          await tx.query(
            `UPDATE stock_balances SET qty_units = $1, updated_at = NOW() WHERE id = $2`,
            [newQty, bal.id]
          );
          await tx.query(
            `INSERT INTO stock_movements (cave_id, product_id, movement_type, qty_units_delta, unit_cost_xof, balance_after_units, ref_type, ref_id, note, created_by)
             VALUES ($1, $2, 'TRANSFER_OUT', $3, $4, $5, 'TRANSFER', $6, $7, $8)`,
            [sourceCaveId, prodId, -qty, bal.avg_cost_xof, newQty, created.id, `Expédition ${trNum}`, req.user.id]
          );
          await tx.query(
            `INSERT INTO stock_transfer_items (transfer_id, product_id, qty_units_sent)
             VALUES ($1, $2, $3)`,
            [created.id, prodId, qty]
          );
        }

        await logAudit(tx, {
          req,
          caveId: sourceCaveId,
          action: 'TRANSFER_SENT',
          entityType: 'stock_transfers',
          entityId: created.id,
          summary: `Transfert inter-caves ${trNum} expédié (${items.length} ligne(s)).`,
        });
        return created;
      });

      res.status(201).json({ transfer });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

router.post(
  '/transfers/:id/receive',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.STOREKEEPER),
  async (req, res) => {
    try {
      const id = Number(req.params.id);
      await withTransaction(async (tx) => {
        const transfer = await tx.queryOne(
          `SELECT * FROM stock_transfers WHERE id = $1 FOR UPDATE`,
          [id]
        );
        if (!transfer || transfer.status !== 'IN_TRANSIT') {
          throw new Error('Transfert introuvable ou déjà réceptionné.');
        }
        const items = (
          await tx.query(`SELECT * FROM stock_transfer_items WHERE transfer_id = $1`, [id])
        ).rows;
        const overrides = req.body.received_map || {};

        for (const item of items) {
          const received =
            overrides[item.id] !== undefined
              ? Math.max(0, Math.round(Number(overrides[item.id])))
              : Number(item.qty_units_sent);

          await tx.query(
            `UPDATE stock_transfer_items SET qty_units_received = $1 WHERE id = $2`,
            [received, item.id]
          );

          await tx.query(
            `INSERT INTO stock_balances (cave_id, product_id, qty_units, avg_cost_xof)
             VALUES ($1, $2, 0, (SELECT purchase_price_xof FROM products WHERE id = $2))
             ON CONFLICT (cave_id, product_id) DO NOTHING`,
            [transfer.dest_cave_id, item.product_id]
          );

          const bal = await tx.queryOne(
            `SELECT * FROM stock_balances WHERE cave_id = $1 AND product_id = $2 FOR UPDATE`,
            [transfer.dest_cave_id, item.product_id]
          );
          const newQty = Number(bal.qty_units) + received;
          await tx.query(
            `UPDATE stock_balances SET qty_units = $1, updated_at = NOW() WHERE id = $2`,
            [newQty, bal.id]
          );
          await tx.query(
            `INSERT INTO stock_movements (cave_id, product_id, movement_type, qty_units_delta, unit_cost_xof, balance_after_units, ref_type, ref_id, note, created_by)
             VALUES ($1, $2, 'TRANSFER_IN', $3, $4, $5, 'TRANSFER', $6, $7, $8)`,
            [
              transfer.dest_cave_id,
              item.product_id,
              received,
              bal.avg_cost_xof,
              newQty,
              id,
              `Réception ${transfer.transfer_number}`,
              req.user.id,
            ]
          );
        }

        await tx.query(
          `UPDATE stock_transfers SET status = 'RECEIVED', received_by = $1, received_at = NOW() WHERE id = $2`,
          [req.user.id, id]
        );

        await logAudit(tx, {
          req,
          caveId: transfer.dest_cave_id,
          action: 'TRANSFER_RECEIVED',
          entityType: 'stock_transfers',
          entityId: id,
          summary: `Transfert ${transfer.transfer_number} réceptionné.`,
        });
      });

      res.json({ message: 'Transfert réceptionné et stock mis à jour.' });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

export default router;
