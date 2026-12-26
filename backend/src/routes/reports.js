import express from 'express';
import { db } from '../config/db.js';
import { requireAuth, resolveScopedCaveId } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/dashboard', async (req, res) => {
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const caveFilter = caveId && caveId > 0;
  const invWhere = caveFilter ? `AND cave_id = $1` : '';
  const invParams = caveFilter ? [caveId] : [];

  const salesSummary = await db.queryOne(
    `SELECT
       COUNT(*) AS invoice_count,
       COALESCE(SUM(total_ttc_xof), 0) AS total_sales_xof,
       COALESCE(SUM(tva_total_xof), 0) AS total_tva_xof,
       COALESCE(SUM(tsb_total_xof), 0) AS total_tsb_xof,
       COALESCE(SUM(balance_due_xof), 0) AS invoices_due_xof
     FROM invoices
     WHERE doc_type = 'INVOICE' AND status != 'CANCELLED_BY_CREDIT_NOTE' ${invWhere}`,
    invParams
  );

  const stockSummary = await db.queryOne(
    `SELECT
       COALESCE(SUM(qty_units), 0) AS total_units,
       COALESCE(SUM(qty_units * avg_cost_xof), 0) AS stock_value_xof
     FROM stock_balances ${caveFilter ? 'WHERE cave_id = $1' : ''}`,
    invParams
  );

  const lowStocks = (
    await db.query(
      `SELECT sb.qty_units, p.name AS product_name, p.sku, p.min_stock_units, c.name AS cave_name
       FROM stock_balances sb
       JOIN products p ON p.id = sb.product_id
       JOIN caves c ON c.id = sb.cave_id
       WHERE sb.qty_units <= p.min_stock_units ${caveFilter ? 'AND sb.cave_id = $1' : ''}
       ORDER BY sb.qty_units ASC LIMIT 8`,
      invParams
    )
  ).rows;

  const packagingSummary = await db.queryOne(
    `SELECT
       COALESCE(SUM(qty_empty), 0) AS total_empty,
       COALESCE(SUM(qty_full_in_use), 0) AS total_full,
       COALESCE(SUM(qty_with_customers), 0) AS total_with_customers,
       COALESCE(SUM(qty_broken), 0) AS total_broken,
       COALESCE(SUM(qty_missing), 0) AS total_missing
     FROM packaging_balances ${caveFilter ? 'WHERE cave_id = $1' : ''}`,
    invParams
  );

  const treasurySummary = await db.queryOne(
    `SELECT COALESCE(SUM(balance_xof), 0) AS total_cash_xof
     FROM cash_accounts ${caveFilter ? 'WHERE cave_id = $1 OR cave_id IS NULL' : ''}`,
    invParams
  );

  const customerDebts = await db.queryOne(
    `SELECT COALESCE(SUM(balance_due_xof), 0) AS total_customer_debt_xof,
            COALESCE(SUM(deposit_due_xof), 0) AS total_deposit_due_xof
     FROM customers`
  );

  const topProducts = (
    await db.query(
      `SELECT ii.product_name_snapshot AS name,
              SUM(ii.qty_units) AS total_units,
              SUM(ii.line_ttc_xof) AS total_revenue
       FROM invoice_items ii
       JOIN invoices i ON i.id = ii.invoice_id
       WHERE i.doc_type = 'INVOICE' AND i.status != 'CANCELLED_BY_CREDIT_NOTE' ${caveFilter ? 'AND i.cave_id = $1' : ''}
       GROUP BY ii.product_name_snapshot
       ORDER BY total_revenue DESC LIMIT 6`,
      invParams
    )
  ).rows;

  const salesByCave = (
    await db.query(
      `SELECT c.id, c.name, c.code,
              COALESCE(SUM(CASE WHEN i.doc_type='INVOICE' AND i.status!='CANCELLED_BY_CREDIT_NOTE' THEN i.total_ttc_xof ELSE 0 END), 0) AS revenue_xof,
              COUNT(CASE WHEN i.doc_type='INVOICE' AND i.status!='CANCELLED_BY_CREDIT_NOTE' THEN 1 END) AS invoice_count
       FROM caves c
       LEFT JOIN invoices i ON i.cave_id = c.id
       ${caveFilter ? 'WHERE c.id = $1' : ''}
       GROUP BY c.id, c.name, c.code
       ORDER BY revenue_xof DESC`,
      invParams
    )
  ).rows;

  let ownerStats = null;
  if (req.user.isOwner) {
    const pendingUsers = await db.queryOne(`SELECT COUNT(*) AS cnt FROM users WHERE status = 'PENDING'`);
    const activeUsers = await db.queryOne(`SELECT COUNT(*) AS cnt FROM users WHERE status = 'ACTIVE'`);
    const liveSessions = await db.queryOne(
      `SELECT COUNT(*) AS cnt FROM user_sessions WHERE revoked_at IS NULL AND expires_at > NOW()`
    );
    ownerStats = {
      pending_users: Number(pendingUsers?.cnt || 0),
      active_users: Number(activeUsers?.cnt || 0),
      live_sessions: Number(liveSessions?.cnt || 0),
    };
  }

  res.json({
    sales: {
      invoice_count: Number(salesSummary?.invoice_count || 0),
      total_sales_xof: Number(salesSummary?.total_sales_xof || 0),
      total_tva_xof: Number(salesSummary?.total_tva_xof || 0),
      total_tsb_xof: Number(salesSummary?.total_tsb_xof || 0),
      invoices_due_xof: Number(salesSummary?.invoices_due_xof || 0),
    },
    stock: {
      total_units: Number(stockSummary?.total_units || 0),
      stock_value_xof: Number(stockSummary?.stock_value_xof || 0),
    },
    packaging: {
      total_empty: Number(packagingSummary?.total_empty || 0),
      total_full: Number(packagingSummary?.total_full || 0),
      total_with_customers: Number(packagingSummary?.total_with_customers || 0),
      total_broken: Number(packagingSummary?.total_broken || 0),
      total_missing: Number(packagingSummary?.total_missing || 0),
    },
    treasury: {
      total_cash_xof: Number(treasurySummary?.total_cash_xof || 0),
    },
    debts: {
      total_customer_debt_xof: Number(customerDebts?.total_customer_debt_xof || 0),
      total_deposit_due_xof: Number(customerDebts?.total_deposit_due_xof || 0),
    },
    lowStocks,
    topProducts,
    salesByCave,
    ownerStats,
  });
});

/**
 * Rapports journaliers / mensuels / annuels
 */
router.get('/summary', async (req, res) => {
  const period = ['daily', 'monthly', 'yearly'].includes(req.query.period)
    ? req.query.period
    : 'daily';
  const caveId = resolveScopedCaveId(req, req.query.cave_id);
  const caveFilter = caveId && caveId > 0;
  const params = caveFilter ? [caveId] : [];

  const invoices = (
    await db.query(
      `SELECT id, invoice_number, total_ttc_xof, subtotal_ht_xof, tva_total_xof, tsb_total_xof,
              amount_paid_xof, balance_due_xof, created_at
       FROM invoices
       WHERE doc_type = 'INVOICE' AND status != 'CANCELLED_BY_CREDIT_NOTE'
       ${caveFilter ? 'AND cave_id = $1' : ''}
       ORDER BY created_at DESC`,
      params
    )
  ).rows;

  const grouped = {};
  for (const inv of invoices) {
    const iso = String(inv.created_at || '');
    const key =
      period === 'yearly'
        ? iso.slice(0, 4)
        : period === 'monthly'
        ? iso.slice(0, 7)
        : iso.slice(0, 10);
    if (!grouped[key]) {
      grouped[key] = {
        period: key,
        count: 0,
        subtotal_ht: 0,
        tva: 0,
        tsb: 0,
        total_ttc: 0,
        paid: 0,
        due: 0,
      };
    }
    grouped[key].count += 1;
    grouped[key].subtotal_ht += Number(inv.subtotal_ht_xof || 0);
    grouped[key].tva += Number(inv.tva_total_xof || 0);
    grouped[key].tsb += Number(inv.tsb_total_xof || 0);
    grouped[key].total_ttc += Number(inv.total_ttc_xof || 0);
    grouped[key].paid += Number(inv.amount_paid_xof || 0);
    grouped[key].due += Number(inv.balance_due_xof || 0);
  }

  res.json({
    period,
    rows: Object.values(grouped).sort((a, b) => (a.period < b.period ? 1 : -1)),
  });
});

export default router;
