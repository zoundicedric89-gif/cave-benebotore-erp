import express from 'express';
import { db, withTransaction } from '../config/db.js';
import { canAccessCave, requireAuth, requireRoles, resolveScopedCaveId } from '../middleware/auth.js';
import { ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';

const router = express.Router();
router.use(requireAuth);

router.get('/balances', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const params = [];
  let where = '';
  if (caveId && caveId > 0) {
    params.push(caveId);
    where = `WHERE sb.cave_id = $1`;
  }

  const balances = (
    await db.query(
      `SELECT sb.*, c.name AS cave_name, c.code AS cave_code,
              p.sku, p.name AS product_name, p.brand, p.units_per_case, p.min_stock_units,
              p.wholesale_price_xof, p.retail_price_xof, cat.name AS category_name,
              pk.name AS packaging_name
       FROM stock_balances sb
       JOIN caves c ON c.id = sb.cave_id
       JOIN products p ON p.id = sb.product_id
       LEFT JOIN categories cat ON cat.id = p.category_id
       LEFT JOIN packaging_types pk ON pk.id = p.default_packaging_id
       ${where}
       ORDER BY c.name, p.name`,
      params
    )
  ).rows;

  res.json({ balances });
});

router.get('/movements', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const limit = Math.min(Number(req.query.limit || 120), 400);
  const params = [];
  let where = '';
  if (caveId && caveId > 0) {
    params.push(caveId);
    where = `WHERE sm.cave_id = $1`;
  }
  params.push(limit);

  const movements = (
    await db.query(
      `SELECT sm.*, c.name AS cave_name, p.name AS product_name, p.sku, u.full_name AS user_name
       FROM stock_movements sm
       JOIN caves c ON c.id = sm.cave_id
       JOIN products p ON p.id = sm.product_id
       LEFT JOIN users u ON u.id = sm.created_by
       ${where}
       ORDER BY sm.created_at DESC
       LIMIT $${params.length}`,
      params
    )
  ).rows;

  res.json({ movements });
});

/**
 * Inventaire physique / Ajustement tracé (DG, Admin, Gérant de cave, Magasinier)
 */
router.post(
  '/adjust',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.STOREKEEPER),
  async (req, res) => {
    try {
      const caveId = Number(req.body.cave_id || req.user.cave_id);
      const productId = Number(req.body.product_id);
      const countedUnits = Math.max(0, Math.round(Number(req.body.counted_units)));
      const note = String(req.body.note || '').trim();

      if (!canAccessCave(req, caveId)) {
        return res.status(403).json({ error: 'Vous ne pouvez pas ajuster le stock d\'une autre cave.' });
      }
      if (!productId || !note) {
        return res.status(400).json({ error: 'Produit et motif d\'ajustement obligatoires.' });
      }

      const result = await withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO stock_balances (cave_id, product_id, qty_units, avg_cost_xof)
           VALUES ($1, $2, 0, (SELECT purchase_price_xof FROM products WHERE id = $2))
           ON CONFLICT (cave_id, product_id) DO NOTHING`,
          [caveId, productId]
        );
        const bal = await tx.queryOne(
          `SELECT * FROM stock_balances WHERE cave_id = $1 AND product_id = $2 FOR UPDATE`,
          [caveId, productId]
        );
        const delta = countedUnits - Number(bal.qty_units);
        if (delta === 0) return { delta: 0, balance: bal.qty_units };

        await tx.query(
          `UPDATE stock_balances SET qty_units = $1, updated_at = NOW() WHERE id = $2`,
          [countedUnits, bal.id]
        );
        await tx.query(
          `INSERT INTO stock_movements (cave_id, product_id, movement_type, qty_units_delta, unit_cost_xof, balance_after_units, ref_type, note, created_by)
           VALUES ($1, $2, 'INVENTORY_ADJUST', $3, $4, $5, 'INVENTORY', $6, $7)`,
          [caveId, productId, delta, bal.avg_cost_xof, countedUnits, note, req.user.id]
        );

        await logAudit(tx, {
          req,
          caveId,
          action: 'STOCK_ADJUSTED',
          entityType: 'stock_balances',
          entityId: bal.id,
          summary: `Ajustement inventaire produit #${productId} : ${bal.qty_units} → ${countedUnits} (${delta >= 0 ? '+' : ''}${delta}). Motif : ${note}.`,
          oldData: { qty_units: bal.qty_units },
          newData: { qty_units: countedUnits },
        });
        return { delta, balance: countedUnits };
      });

      res.json({ result, message: 'Inventaire enregistré et tracé dans le journal.' });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

export default router;
