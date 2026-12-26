import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, getDbEngineName, getSqliteDb, isPostgres, closeDb } from '../config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SQLITE_SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS company_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'CAVE BENEBOTORE PALING-WENDE SARL',
  legal_form TEXT NOT NULL DEFAULT 'SARL',
  country TEXT NOT NULL DEFAULT 'Burkina Faso',
  city TEXT NOT NULL DEFAULT 'Ouagadougou',
  address TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  ifu TEXT DEFAULT '',
  rccm TEXT DEFAULT '',
  tax_regime TEXT NOT NULL DEFAULT 'Réel Normal (à valider par expert-comptable)',
  currency TEXT NOT NULL DEFAULT 'XOF',
  secef_mode TEXT NOT NULL DEFAULT 'local_unverified',
  secef_isf TEXT DEFAULT '',
  invoice_footer TEXT DEFAULT 'Facture émise localement — NON CERTIFIÉE SECeF/DGI tant que l''homologation officielle n''est pas finalisée.',
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS caves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  city TEXT DEFAULT 'Ouagadougou',
  address TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  is_headquarters INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'CASHIER'
    CHECK (role IN ('OWNER_DIRECTOR', 'ADMIN', 'ACCOUNTANT', 'CAVE_MANAGER', 'CASHIER', 'STOREKEEPER', 'AUDITOR')),
  requested_role TEXT DEFAULT 'CASHIER',
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED')),
  cave_id INTEGER REFERENCES caves(id) ON DELETE SET NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT NULL,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT NULL,
  last_login_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_single_owner_director
  ON users (role) WHERE role = 'OWNER_DIRECTOR';

CREATE TABLE IF NOT EXISTS user_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_jti TEXT NOT NULL UNIQUE,
  ip_address TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  device_label TEXT DEFAULT 'Navigateur Web',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL,
  revoked_at TEXT NULL,
  revoked_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS fiscal_years (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  is_closed INTEGER NOT NULL DEFAULT 0,
  closed_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS document_sequences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_type TEXT NOT NULL,
  cave_code TEXT NOT NULL,
  fiscal_year_code TEXT NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0,
  UNIQUE (doc_type, cave_code, fiscal_year_code)
);

CREATE TABLE IF NOT EXISTS tax_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  tax_family TEXT NOT NULL CHECK (tax_family IN ('TVA', 'TSB', 'IS', 'BIC', 'CSBE', 'OTHER')),
  rate_percent REAL NOT NULL DEFAULT 0,
  fixed_amount_xof REAL NOT NULL DEFAULT 0,
  applies_to TEXT NOT NULL DEFAULT 'SALE_LINE'
    CHECK (applies_to IN ('SALE_LINE', 'PROFIT', 'WITHHOLDING', 'FIXED_UNIT', 'PAYROLL')),
  effective_from TEXT NOT NULL DEFAULT CURRENT_DATE,
  effective_to TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT DEFAULT '',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_alcoholic INTEGER NOT NULL DEFAULT 0,
  default_tsb_rule_id INTEGER REFERENCES tax_rules(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS packaging_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'CRATE' CHECK (kind IN ('CRATE', 'BOTTLE', 'KEG', 'PALLET', 'OTHER')),
  capacity_units INTEGER NOT NULL DEFAULT 1,
  default_deposit_xof REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  brand TEXT DEFAULT '',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  volume_cl REAL DEFAULT 65,
  alcohol_degree REAL DEFAULT 0,
  is_alcoholic INTEGER NOT NULL DEFAULT 0,
  unit_label TEXT NOT NULL DEFAULT 'Bouteille',
  default_packaging_id INTEGER REFERENCES packaging_types(id) ON DELETE SET NULL,
  units_per_case INTEGER NOT NULL DEFAULT 12,
  purchase_price_xof REAL NOT NULL DEFAULT 0,
  wholesale_price_xof REAL NOT NULL DEFAULT 0,
  retail_price_xof REAL NOT NULL DEFAULT 0,
  tva_applicable INTEGER NOT NULL DEFAULT 1,
  tsb_rule_id INTEGER REFERENCES tax_rules(id) ON DELETE SET NULL,
  min_stock_units INTEGER NOT NULL DEFAULT 24,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  customer_type TEXT NOT NULL DEFAULT 'BAR_MAQUIS'
    CHECK (customer_type IN ('PARTICULIER', 'BAR_MAQUIS', 'RESTAURANT', 'GROSSISTE', 'ENTREPRISE')),
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  ifu TEXT DEFAULT '',
  rccm TEXT DEFAULT '',
  price_tier TEXT NOT NULL DEFAULT 'WHOLESALE' CHECK (price_tier IN ('WHOLESALE', 'RETAIL')),
  credit_limit_xof REAL NOT NULL DEFAULT 0,
  balance_due_xof REAL NOT NULL DEFAULT 0,
  deposit_due_xof REAL NOT NULL DEFAULT 0,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  ifu TEXT DEFAULT '',
  rccm TEXT DEFAULT '',
  balance_due_xof REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS stock_balances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty_units INTEGER NOT NULL DEFAULT 0,
  avg_cost_xof REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (cave_id, product_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL,
  qty_units_delta INTEGER NOT NULL,
  unit_cost_xof REAL NOT NULL DEFAULT 0,
  balance_after_units INTEGER NOT NULL,
  ref_type TEXT DEFAULT '',
  ref_id INTEGER NULL,
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS stock_transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transfer_number TEXT NOT NULL UNIQUE,
  source_cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  dest_cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'IN_TRANSIT'
    CHECK (status IN ('IN_TRANSIT', 'RECEIVED', 'CANCELLED')),
  note TEXT DEFAULT '',
  sent_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  received_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  received_at TEXT NULL
);

CREATE TABLE IF NOT EXISTS stock_transfer_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transfer_id INTEGER NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty_units_sent INTEGER NOT NULL,
  qty_units_received INTEGER NULL,
  gap_note TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS packaging_balances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  packaging_type_id INTEGER NOT NULL REFERENCES packaging_types(id) ON DELETE RESTRICT,
  qty_empty INTEGER NOT NULL DEFAULT 0,
  qty_full_in_use INTEGER NOT NULL DEFAULT 0,
  qty_with_customers INTEGER NOT NULL DEFAULT 0,
  qty_broken INTEGER NOT NULL DEFAULT 0,
  qty_missing INTEGER NOT NULL DEFAULT 0,
  qty_with_suppliers INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (cave_id, packaging_type_id)
);

CREATE TABLE IF NOT EXISTS packaging_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  packaging_type_id INTEGER NOT NULL REFERENCES packaging_types(id) ON DELETE RESTRICT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  movement_type TEXT NOT NULL,
  qty_delta INTEGER NOT NULL,
  deposit_amount_xof REAL NOT NULL DEFAULT 0,
  ref_type TEXT DEFAULT '',
  ref_id INTEGER NULL,
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS packaging_incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_number TEXT NOT NULL UNIQUE,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  packaging_type_id INTEGER NOT NULL REFERENCES packaging_types(id) ON DELETE RESTRICT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  incident_type TEXT NOT NULL CHECK (incident_type IN ('BROKEN', 'MISSING')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  estimated_value_xof REAL NOT NULL DEFAULT 0,
  cause TEXT DEFAULT '',
  responsible_name TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL'
    CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'CHARGED_TO_CUSTOMER', 'WRITTEN_OFF', 'REJECTED')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_number TEXT NOT NULL UNIQUE,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  supplier_invoice_ref TEXT DEFAULT '',
  subtotal_ht_xof REAL NOT NULL DEFAULT 0,
  tax_total_xof REAL NOT NULL DEFAULT 0,
  extra_cost_xof REAL NOT NULL DEFAULT 0,
  total_ttc_xof REAL NOT NULL DEFAULT 0,
  amount_paid_xof REAL NOT NULL DEFAULT 0,
  balance_due_xof REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('DRAFT', 'RECEIVED', 'CANCELLED')),
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  sale_unit TEXT NOT NULL DEFAULT 'CASE',
  qty_cases INTEGER NOT NULL DEFAULT 0,
  qty_units INTEGER NOT NULL,
  unit_cost_xof REAL NOT NULL,
  line_total_xof REAL NOT NULL,
  packaging_type_id INTEGER REFERENCES packaging_types(id) ON DELETE SET NULL,
  crates_returned INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cash_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('CASH', 'BANK', 'MOBILE_MONEY')),
  provider TEXT DEFAULT '',
  cave_id INTEGER REFERENCES caves(id) ON DELETE SET NULL,
  balance_xof REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_number TEXT NOT NULL UNIQUE,
  doc_type TEXT NOT NULL DEFAULT 'INVOICE' CHECK (doc_type IN ('INVOICE', 'CREDIT_NOTE')),
  sale_mode TEXT NOT NULL DEFAULT 'WHOLESALE' CHECK (sale_mode IN ('WHOLESALE', 'RETAIL')),
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name_snapshot TEXT NOT NULL,
  customer_ifu_snapshot TEXT DEFAULT '',
  original_invoice_id INTEGER REFERENCES invoices(id) ON DELETE RESTRICT,
  subtotal_ht_xof REAL NOT NULL DEFAULT 0,
  discount_xof REAL NOT NULL DEFAULT 0,
  tsb_total_xof REAL NOT NULL DEFAULT 0,
  tva_total_xof REAL NOT NULL DEFAULT 0,
  packaging_deposit_xof REAL NOT NULL DEFAULT 0,
  total_ttc_xof REAL NOT NULL DEFAULT 0,
  amount_paid_xof REAL NOT NULL DEFAULT 0,
  balance_due_xof REAL NOT NULL DEFAULT 0,
  due_date TEXT NULL,
  payment_status TEXT NOT NULL DEFAULT 'UNPAID'
    CHECK (payment_status IN ('PAID', 'PARTIAL', 'UNPAID', 'CANCELLED')),
  status TEXT NOT NULL DEFAULT 'VALIDATED_LOCAL'
    CHECK (status IN ('DRAFT', 'VALIDATED_LOCAL', 'PENDING_CERTIFICATION', 'CERTIFIED', 'CERTIFICATION_ERROR', 'CANCELLED_BY_CREDIT_NOTE')),
  sha256_hash TEXT NOT NULL,
  secef_status TEXT NOT NULL DEFAULT 'NOT_CERTIFIED',
  secef_code TEXT DEFAULT '',
  secef_nim TEXT DEFAULT '',
  secef_qr_data TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL,
  unit_mode TEXT NOT NULL DEFAULT 'CASE' CHECK (unit_mode IN ('CASE', 'UNIT')),
  qty_input REAL NOT NULL,
  qty_units INTEGER NOT NULL,
  unit_price_xof REAL NOT NULL,
  line_ht_xof REAL NOT NULL,
  tsb_rate_percent REAL NOT NULL DEFAULT 0,
  tsb_amount_xof REAL NOT NULL DEFAULT 0,
  tva_rate_percent REAL NOT NULL DEFAULT 0,
  tva_amount_xof REAL NOT NULL DEFAULT 0,
  line_ttc_xof REAL NOT NULL DEFAULT 0,
  packaging_type_id INTEGER REFERENCES packaging_types(id) ON DELETE SET NULL,
  crates_out INTEGER NOT NULL DEFAULT 0,
  crates_returned INTEGER NOT NULL DEFAULT 0,
  deposit_charged_xof REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_number TEXT NOT NULL UNIQUE,
  direction TEXT NOT NULL CHECK (direction IN ('IN', 'OUT')),
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  cash_account_id INTEGER NOT NULL REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL,
  payment_method TEXT NOT NULL DEFAULT 'CASH'
    CHECK (payment_method IN ('CASH', 'ORANGE_MONEY', 'MOOV_MONEY', 'WAVE', 'BANK_TRANSFER', 'CHECK')),
  reference_ext TEXT DEFAULT '',
  amount_xof REAL NOT NULL CHECK (amount_xof > 0),
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_number TEXT NOT NULL UNIQUE,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  cash_account_id INTEGER NOT NULL REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_xof REAL NOT NULL CHECK (amount_xof > 0),
  expense_date TEXT NOT NULL DEFAULT CURRENT_DATE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cash_closings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  cash_account_id INTEGER NOT NULL REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  closing_date TEXT NOT NULL,
  expected_balance_xof REAL NOT NULL,
  counted_balance_xof REAL NOT NULL,
  variance_xof REAL NOT NULL,
  note TEXT DEFAULT '',
  closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  account_class TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'))
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_number TEXT NOT NULL UNIQUE,
  journal_code TEXT NOT NULL,
  cave_id INTEGER REFERENCES caves(id) ON DELETE SET NULL,
  entry_date TEXT NOT NULL DEFAULT CURRENT_DATE,
  label TEXT NOT NULL,
  ref_type TEXT DEFAULT '',
  ref_id INTEGER NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS journal_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  debit_xof REAL NOT NULL DEFAULT 0,
  credit_xof REAL NOT NULL DEFAULT 0,
  label TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  position TEXT NOT NULL,
  cave_id INTEGER REFERENCES caves(id) ON DELETE SET NULL,
  phone TEXT DEFAULT '',
  hire_date TEXT NOT NULL DEFAULT CURRENT_DATE,
  base_salary_xof REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payslips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payslip_number TEXT NOT NULL UNIQUE,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  period_month TEXT NOT NULL,
  base_salary_xof REAL NOT NULL DEFAULT 0,
  bonus_xof REAL NOT NULL DEFAULT 0,
  advance_deduction_xof REAL NOT NULL DEFAULT 0,
  social_tax_deduction_xof REAL NOT NULL DEFAULT 0,
  other_deduction_xof REAL NOT NULL DEFAULT 0,
  net_pay_xof REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PAID' CHECK (status IN ('DRAFT', 'PAID')),
  cash_account_id INTEGER REFERENCES cash_accounts(id) ON DELETE SET NULL,
  paid_at TEXT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT DEFAULT 'Système',
  user_role TEXT DEFAULT '',
  cave_id INTEGER REFERENCES caves(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT DEFAULT '',
  entity_id INTEGER NULL,
  summary TEXT NOT NULL,
  old_data TEXT NULL,
  new_data TEXT NULL,
  ip_address TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_cave_prod ON stock_movements(cave_id, product_id, created_at);
CREATE INDEX IF NOT EXISTS idx_packaging_movements_cave ON packaging_movements(cave_id, packaging_type_id, created_at);
CREATE INDEX IF NOT EXISTS idx_invoices_cave_date ON invoices(cave_id, created_at);
CREATE INDEX IF NOT EXISTS idx_payments_cave_date ON payments(cave_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_active ON user_sessions(user_id, revoked_at, expires_at);
`;

export async function runMigrations() {
  const engine = getDbEngineName();
  if (isPostgres) {
    const sqlPath = path.resolve(__dirname, '../../database/schema_postgresql.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    await db.query(sql);
    console.log(`[MIGRATE] Schéma PostgreSQL appliqué (${engine}).`);
  } else {
    getSqliteDb().exec(SQLITE_SCHEMA);
    console.log(`[MIGRATE] Schéma SQLite local appliqué (${engine}).`);
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runMigrations()
    .then(() => closeDb())
    .catch((err) => {
      console.error('[MIGRATE_ERROR]', err);
      process.exit(1);
    });
}
