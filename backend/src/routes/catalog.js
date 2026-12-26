import express from 'express';
import { db, withTransaction } from '../config/db.js';
import { requireAuth, requireRoles, resolveScopedCaveId } from '../middleware/auth.js';
import { ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';

const router = express.Router();
router.use(requireAuth);

router.get('/categories', async (_req, res) => {
  const categories = (await db.query(`SELECT * FROM categories ORDER BY name`)).rows;
  res.json({ categories });
});

router.get('/packaging-types', async (_req, res) => {
  const packagingTypes = (
    await db.query(`SELECT * FROM packaging_types ORDER BY capacity_units DESC, name`)
  ).rows;
  res.json({ packagingTypes });
});

/**
 * LISTE GLOBALE DES PRODUITS
 * Tous les produits créés par le Directeur / Admin apparaissent IMMÉDIATEMENT
 * sur tous les comptes et dans toutes les caves !
 */
router.get('/products', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const search = String(req.query.search || '').trim();
  const params = [];
  let searchSql = '';
  if (search) {
    params.push(`%${search}%`);
    searchSql = `AND (p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length} OR p.brand ILIKE $${params.length})`;
  }

  let stockJoinSql = '';
  if (caveId && caveId > 0) {
    params.push(caveId);
    stockJoinSql = `COALESCE((SELECT sb.qty_units FROM stock_balances sb WHERE sb.product_id = p.id AND sb.cave_id = $${params.length}), 0) AS stock_units`;
  } else {
    stockJoinSql = `COALESCE((SELECT SUM(sb.qty_units) FROM stock_balances sb WHERE sb.product_id = p.id), 0) AS stock_units`;
  }

  const products = (
    await db.query(
      `SELECT p.*,
              c.name AS category_name,
              pk.name AS packaging_name,
              pk.default_deposit_xof,
              tr.label AS tsb_label,
              tr.rate_percent AS tsb_rate,
              tr.is_active AS tsb_active,
              ${stockJoinSql}
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN packaging_types pk ON pk.id = p.default_packaging_id
       LEFT JOIN tax_rules tr ON tr.id = p.tsb_rule_id
       WHERE p.is_active = TRUE ${searchSql}
       ORDER BY p.name`,
      params
    )
  ).rows;

  res.json({ products });
});

/**
 * CRÉER UN PRODUIT GLOBAL (DG / Admin uniquement)
 * Propagé instantanément dans stock_balances de TOUTES les caves !
 */
router.post('/products', requireRoles(ROLES.ADMIN), async (req, res) => {
  try {
    const sku = String(req.body.sku || '').trim().toUpperCase();
    const name = String(req.body.name || '').trim();
    if (!sku || !name) {
      return res.status(400).json({ error: 'Référence (SKU) et nom du produit obligatoires.' });
    }

    const product = await withTransaction(async (tx) => {
      const created = await tx.queryOne(
        `INSERT INTO products
         (sku, name, brand, category_id, volume_cl, alcohol_degree, is_alcoholic, unit_label,
          default_packaging_id, units_per_case, purchase_price_xof, wholesale_price_xof, retail_price_xof,
          tva_applicable, tsb_rule_id, min_stock_units, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         RETURNING *`,
        [
          sku,
          name,
          req.body.brand || '',
          req.body.category_id ? Number(req.body.category_id) : null,
          Number(req.body.volume_cl || 65),
          Number(req.body.alcohol_degree || 0),
          Boolean(req.body.is_alcoholic),
          req.body.unit_label || 'Bouteille',
          req.body.default_packaging_id ? Number(req.body.default_packaging_id) : null,
          Math.max(1, Number(req.body.units_per_case || 12)),
          Number(req.body.purchase_price_xof || 0),
          Number(req.body.wholesale_price_xof || 0),
          Number(req.body.retail_price_xof || 0),
          req.body.tva_applicable !== false,
          req.body.tsb_rule_id ? Number(req.body.tsb_rule_id) : null,
          Math.max(0, Number(req.body.min_stock_units || 24)),
          req.user.id,
        ]
      );

      // Propagation automatique vers TOUTES les caves existantes
      const caves = (await tx.query(`SELECT id FROM caves`)).rows;
      const initialQty = Math.max(0, Math.round(Number(req.body.initial_stock_units || 0)));
      const initialCaveId = req.body.initial_cave_id ? Number(req.body.initial_cave_id) : null;

      for (const c of caves) {
        const qty = initialCaveId ? (c.id === initialCaveId ? initialQty : 0) : initialQty;
        await tx.query(
          `INSERT INTO stock_balances (cave_id, product_id, qty_units, avg_cost_xof)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (cave_id, product_id) DO NOTHING`,
          [c.id, created.id, qty, created.purchase_price_xof]
        );
        if (qty > 0) {
          await tx.query(
            `INSERT INTO stock_movements (cave_id, product_id, movement_type, qty_units_delta, unit_cost_xof, balance_after_units, ref_type, ref_id, note, created_by)
             VALUES ($1, $2, 'INITIAL_STOCK', $3, $4, $5, 'PRODUCT', $6, 'Stock initial à la création', $7)`,
            [c.id, created.id, qty, created.purchase_price_xof, qty, created.id, req.user.id]
          );
        }
      }

      await logAudit(tx, {
        req,
        action: 'PRODUCT_CREATED_GLOBAL',
        entityType: 'products',
        entityId: created.id,
        summary: `Produit global créé : ${created.name} (${created.sku}) — synchronisé sur ${caves.length} cave(s).`,
        newData: { sku: created.sku, name: created.name, wholesale: created.wholesale_price_xof, retail: created.retail_price_xof },
      });

      return created;
    });

    res.status(201).json({
      product,
      message: 'Produit enregistré et disponible immédiatement dans toutes les caves et tous les comptes.',
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/products/:id', requireRoles(ROLES.ADMIN), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const prev = await db.queryOne(`SELECT * FROM products WHERE id = $1`, [id]);
    if (!prev) return res.status(404).json({ error: 'Produit introuvable.' });

    const updated = await db.queryOne(
      `UPDATE products
       SET name = $1, brand = $2, category_id = $3, volume_cl = $4, alcohol_degree = $5,
           is_alcoholic = $6, default_packaging_id = $7, units_per_case = $8,
           purchase_price_xof = $9, wholesale_price_xof = $10, retail_price_xof = $11,
           tva_applicable = $12, tsb_rule_id = $13, min_stock_units = $14, updated_at = NOW()
       WHERE id = $15
       RETURNING *`,
      [
        req.body.name ?? prev.name,
        req.body.brand ?? prev.brand,
        req.body.category_id !== undefined ? (req.body.category_id ? Number(req.body.category_id) : null) : prev.category_id,
        req.body.volume_cl ?? prev.volume_cl,
        req.body.alcohol_degree ?? prev.alcohol_degree,
        req.body.is_alcoholic !== undefined ? Boolean(req.body.is_alcoholic) : prev.is_alcoholic,
        req.body.default_packaging_id !== undefined ? (req.body.default_packaging_id ? Number(req.body.default_packaging_id) : null) : prev.default_packaging_id,
        req.body.units_per_case ?? prev.units_per_case,
        req.body.purchase_price_xof ?? prev.purchase_price_xof,
        req.body.wholesale_price_xof ?? prev.wholesale_price_xof,
        req.body.retail_price_xof ?? prev.retail_price_xof,
        req.body.tva_applicable !== undefined ? Boolean(req.body.tva_applicable) : prev.tva_applicable,
        req.body.tsb_rule_id !== undefined ? (req.body.tsb_rule_id ? Number(req.body.tsb_rule_id) : null) : prev.tsb_rule_id,
        req.body.min_stock_units ?? prev.min_stock_units,
        id,
      ]
    );

    await logAudit(null, {
      req,
      action: 'PRODUCT_UPDATED',
      entityType: 'products',
      entityId: id,
      summary: `Modification globale du produit ${updated.name} (${updated.sku}).`,
      oldData: { wholesale: prev.wholesale_price_xof, retail: prev.retail_price_xof },
      newData: { wholesale: updated.wholesale_price_xof, retail: updated.retail_price_xof },
    });

    res.json({ product: updated });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
