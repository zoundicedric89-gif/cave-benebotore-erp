import express from 'express';
import { db } from '../config/db.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { ROLES } from '../services/authService.js';
import { logAudit } from '../services/auditService.js';

const router = express.Router();
router.use(requireAuth);

// --- CLIENTS ---
router.get('/customers', async (_req, res) => {
  const customers = (
    await db.query(
      `SELECT c.*,
              COALESCE((
                SELECT SUM(CASE WHEN pm.movement_type IN ('CUSTOMER_OUT','OUT_SALE') THEN pm.qty_delta
                                WHEN pm.movement_type IN ('CUSTOMER_RETURN','RETURN_SALE') THEN -pm.qty_delta
                                ELSE 0 END)
                FROM packaging_movements pm
                WHERE pm.customer_id = c.id
              ), 0) AS net_crates_due
       FROM customers c
       ORDER BY c.balance_due_xof DESC, c.name`
    )
  ).rows;
  res.json({ customers });
});

router.post(
  '/customers',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.CASHIER, ROLES.ACCOUNTANT),
  async (req, res) => {
    try {
      const name = String(req.body.name || '').trim();
      if (!name) return res.status(400).json({ error: 'Nom du client obligatoire.' });
      const code =
        String(req.body.code || '').trim().toUpperCase() ||
        `CLI-${Date.now().toString().slice(-5)}`;

      const customer = await db.queryOne(
        `INSERT INTO customers (code, name, customer_type, phone, email, address, ifu, rccm, price_tier, credit_limit_xof)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [
          code,
          name,
          req.body.customer_type || 'BAR_MAQUIS',
          req.body.phone || '',
          req.body.email || '',
          req.body.address || '',
          req.body.ifu || '',
          req.body.rccm || '',
          req.body.price_tier || 'WHOLESALE',
          Number(req.body.credit_limit_xof || 0),
        ]
      );
      await logAudit(null, {
        req,
        action: 'CUSTOMER_CREATED',
        entityType: 'customers',
        entityId: customer.id,
        summary: `Nouveau client ajouté : ${customer.name} (${customer.code}).`,
      });
      res.status(201).json({ customer });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

router.put(
  '/customers/:id',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.ACCOUNTANT),
  async (req, res) => {
    const id = Number(req.params.id);
    const prev = await db.queryOne(`SELECT * FROM customers WHERE id = $1`, [id]);
    if (!prev) return res.status(404).json({ error: 'Client introuvable.' });

    const updated = await db.queryOne(
      `UPDATE customers
       SET name=$1, customer_type=$2, phone=$3, email=$4, address=$5, ifu=$6, rccm=$7,
           price_tier=$8, credit_limit_xof=$9, is_blocked=$10
       WHERE id=$11 RETURNING *`,
      [
        req.body.name ?? prev.name,
        req.body.customer_type ?? prev.customer_type,
        req.body.phone ?? prev.phone,
        req.body.email ?? prev.email,
        req.body.address ?? prev.address,
        req.body.ifu ?? prev.ifu,
        req.body.rccm ?? prev.rccm,
        req.body.price_tier ?? prev.price_tier,
        req.body.credit_limit_xof ?? prev.credit_limit_xof,
        req.body.is_blocked !== undefined ? Boolean(req.body.is_blocked) : prev.is_blocked,
        id,
      ]
    );
    await logAudit(null, {
      req,
      action: 'CUSTOMER_UPDATED',
      entityType: 'customers',
      entityId: id,
      summary: `Fiche client modifiée : ${updated.name}.`,
    });
    res.json({ customer: updated });
  }
);

// --- FOURNISSEURS ---
router.get('/suppliers', async (_req, res) => {
  const suppliers = (
    await db.query(`SELECT * FROM suppliers ORDER BY name`)
  ).rows;
  res.json({ suppliers });
});

router.post(
  '/suppliers',
  requireRoles(ROLES.ADMIN, ROLES.CAVE_MANAGER, ROLES.ACCOUNTANT),
  async (req, res) => {
    try {
      const name = String(req.body.name || '').trim();
      if (!name) return res.status(400).json({ error: 'Nom du fournisseur obligatoire.' });
      const code =
        String(req.body.code || '').trim().toUpperCase() ||
        `FRN-${Date.now().toString().slice(-5)}`;
      const supplier = await db.queryOne(
        `INSERT INTO suppliers (code, name, phone, email, address, ifu, rccm)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [
          code,
          name,
          req.body.phone || '',
          req.body.email || '',
          req.body.address || '',
          req.body.ifu || '',
          req.body.rccm || '',
        ]
      );
      await logAudit(null, {
        req,
        action: 'SUPPLIER_CREATED',
        entityType: 'suppliers',
        entityId: supplier.id,
        summary: `Nouveau fournisseur ajouté : ${supplier.name}.`,
      });
      res.status(201).json({ supplier });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);

export default router;
