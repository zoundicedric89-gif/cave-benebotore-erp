-- ============================================================================
-- CAVE BENEBOTORE PALING-WENDE SARL (BURKINA FASO)
-- Schéma officiel PostgreSQL 15+ (Compatible Supabase, Neon, Render, psql)
-- ============================================================================
-- Exécution :
--   psql "$DATABASE_URL" -f backend/database/schema_postgresql.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Paramètres Société
CREATE TABLE IF NOT EXISTS company_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name VARCHAR(200) NOT NULL DEFAULT 'CAVE BENEBOTORE PALING-WENDE SARL',
  legal_form VARCHAR(50) NOT NULL DEFAULT 'SARL',
  country VARCHAR(100) NOT NULL DEFAULT 'Burkina Faso',
  city VARCHAR(100) NOT NULL DEFAULT 'Ouagadougou',
  address TEXT DEFAULT '',
  phone VARCHAR(60) DEFAULT '',
  email VARCHAR(160) DEFAULT '',
  ifu VARCHAR(60) DEFAULT '',
  rccm VARCHAR(80) DEFAULT '',
  tax_regime VARCHAR(80) NOT NULL DEFAULT 'Réel Normal (à valider par expert-comptable)',
  currency VARCHAR(10) NOT NULL DEFAULT 'XOF',
  secef_mode VARCHAR(40) NOT NULL DEFAULT 'local_unverified',
  secef_isf VARCHAR(100) DEFAULT '',
  invoice_footer TEXT DEFAULT 'Facture émise localement — NON CERTIFIÉE SECeF/DGI tant que l''homologation officielle n''est pas finalisée.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Caves (Points de vente / Entrepôts / Siège Central)
CREATE TABLE IF NOT EXISTS caves (
  id SERIAL PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  city VARCHAR(100) DEFAULT 'Ouagadougou',
  address TEXT DEFAULT '',
  phone VARCHAR(60) DEFAULT '',
  is_headquarters BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Utilisateurs (Rôle OWNER_DIRECTOR STRICTEMENT UNIQUE)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(180) NOT NULL UNIQUE,
  phone VARCHAR(60) DEFAULT '',
  password_hash TEXT NOT NULL,
  role VARCHAR(40) NOT NULL DEFAULT 'CASHIER'
    CHECK (role IN ('OWNER_DIRECTOR', 'ADMIN', 'ACCOUNTANT', 'CAVE_MANAGER', 'CASHIER', 'STOREKEEPER', 'AUDITOR')),
  requested_role VARCHAR(40) DEFAULT 'CASHIER',
  status VARCHAR(30) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED')),
  cave_id INTEGER REFERENCES caves(id) ON DELETE SET NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ NULL,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ NULL,
  last_login_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- GARANTIE BASE DE DONNÉES : UN SEUL COMPTE PROPRIÉTAIRE / DIRECTEUR GÉNÉRAL
CREATE UNIQUE INDEX IF NOT EXISTS uq_single_owner_director
  ON users (role) WHERE role = 'OWNER_DIRECTOR';

-- 4. Sessions actives (suivi des comptes connectés en direct par le DG)
CREATE TABLE IF NOT EXISTS user_sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_jti VARCHAR(100) NOT NULL UNIQUE,
  ip_address VARCHAR(80) DEFAULT '',
  user_agent TEXT DEFAULT '',
  device_label VARCHAR(160) DEFAULT 'Navigateur Web',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  revoked_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);

-- 5. Exercices fiscaux
CREATE TABLE IF NOT EXISTS fiscal_years (
  id SERIAL PRIMARY KEY,
  code VARCHAR(16) NOT NULL UNIQUE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  closed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Séquences documentaires (numérotation sécurisée sans trou)
CREATE TABLE IF NOT EXISTS document_sequences (
  id SERIAL PRIMARY KEY,
  doc_type VARCHAR(20) NOT NULL,
  cave_code VARCHAR(20) NOT NULL,
  fiscal_year_code VARCHAR(16) NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0,
  UNIQUE (doc_type, cave_code, fiscal_year_code)
);

-- 7. Règles fiscales paramétrables Burkina Faso (TVA, TSB, IS/BIC, CSBE...)
CREATE TABLE IF NOT EXISTS tax_rules (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  label VARCHAR(180) NOT NULL,
  tax_family VARCHAR(40) NOT NULL CHECK (tax_family IN ('TVA', 'TSB', 'IS', 'BIC', 'CSBE', 'OTHER')),
  rate_percent NUMERIC(8, 4) NOT NULL DEFAULT 0,
  fixed_amount_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  applies_to VARCHAR(40) NOT NULL DEFAULT 'SALE_LINE'
    CHECK (applies_to IN ('SALE_LINE', 'PROFIT', 'WITHHOLDING', 'FIXED_UNIT', 'PAYROLL')),
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  effective_to DATE NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT DEFAULT '',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Catégories de boissons
CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  is_alcoholic BOOLEAN NOT NULL DEFAULT FALSE,
  default_tsb_rule_id INTEGER REFERENCES tax_rules(id) ON DELETE SET NULL
);

-- 9. Types d'emballages (casiers 12, 24 trous, bouteilles vides, palettes)
CREATE TABLE IF NOT EXISTS packaging_types (
  id SERIAL PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  kind VARCHAR(30) NOT NULL DEFAULT 'CRATE' CHECK (kind IN ('CRATE', 'BOTTLE', 'KEG', 'PALLET', 'OTHER')),
  capacity_units INTEGER NOT NULL DEFAULT 1,
  default_deposit_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 10. Catalogue produits GLOBAL (enregistré une fois, visible dans TOUTES les caves & comptes)
CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  sku VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  brand VARCHAR(120) DEFAULT '',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  volume_cl NUMERIC(8, 2) DEFAULT 65,
  alcohol_degree NUMERIC(5, 2) DEFAULT 0,
  is_alcoholic BOOLEAN NOT NULL DEFAULT FALSE,
  unit_label VARCHAR(40) NOT NULL DEFAULT 'Bouteille',
  default_packaging_id INTEGER REFERENCES packaging_types(id) ON DELETE SET NULL,
  units_per_case INTEGER NOT NULL DEFAULT 12,
  purchase_price_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  wholesale_price_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  retail_price_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tva_applicable BOOLEAN NOT NULL DEFAULT TRUE,
  tsb_rule_id INTEGER REFERENCES tax_rules(id) ON DELETE SET NULL,
  min_stock_units INTEGER NOT NULL DEFAULT 24,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Clients
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  customer_type VARCHAR(40) NOT NULL DEFAULT 'BAR_MAQUIS'
    CHECK (customer_type IN ('PARTICULIER', 'BAR_MAQUIS', 'RESTAURANT', 'GROSSISTE', 'ENTREPRISE')),
  phone VARCHAR(60) DEFAULT '',
  email VARCHAR(160) DEFAULT '',
  address TEXT DEFAULT '',
  ifu VARCHAR(60) DEFAULT '',
  rccm VARCHAR(80) DEFAULT '',
  price_tier VARCHAR(20) NOT NULL DEFAULT 'WHOLESALE' CHECK (price_tier IN ('WHOLESALE', 'RETAIL')),
  credit_limit_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  balance_due_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  deposit_due_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Fournisseurs
CREATE TABLE IF NOT EXISTS suppliers (
  id SERIAL PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  phone VARCHAR(60) DEFAULT '',
  email VARCHAR(160) DEFAULT '',
  address TEXT DEFAULT '',
  ifu VARCHAR(60) DEFAULT '',
  rccm VARCHAR(80) DEFAULT '',
  balance_due_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Stocks liquides par cave
CREATE TABLE IF NOT EXISTS stock_balances (
  id SERIAL PRIMARY KEY,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty_units INTEGER NOT NULL DEFAULT 0,
  avg_cost_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cave_id, product_id)
);

-- 14. Mouvements de stock liquides (registre immuable)
CREATE TABLE IF NOT EXISTS stock_movements (
  id SERIAL PRIMARY KEY,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  movement_type VARCHAR(40) NOT NULL,
  qty_units_delta INTEGER NOT NULL,
  unit_cost_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  balance_after_units INTEGER NOT NULL,
  ref_type VARCHAR(40) DEFAULT '',
  ref_id INTEGER NULL,
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Transferts inter-caves
CREATE TABLE IF NOT EXISTS stock_transfers (
  id SERIAL PRIMARY KEY,
  transfer_number VARCHAR(50) NOT NULL UNIQUE,
  source_cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  dest_cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  status VARCHAR(30) NOT NULL DEFAULT 'IN_TRANSIT'
    CHECK (status IN ('IN_TRANSIT', 'RECEIVED', 'CANCELLED')),
  note TEXT DEFAULT '',
  sent_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  received_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  received_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS stock_transfer_items (
  id SERIAL PRIMARY KEY,
  transfer_id INTEGER NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  qty_units_sent INTEGER NOT NULL,
  qty_units_received INTEGER NULL,
  gap_note TEXT DEFAULT ''
);

-- 16. Stocks emballages par cave (séparés des liquides)
CREATE TABLE IF NOT EXISTS packaging_balances (
  id SERIAL PRIMARY KEY,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  packaging_type_id INTEGER NOT NULL REFERENCES packaging_types(id) ON DELETE RESTRICT,
  qty_empty INTEGER NOT NULL DEFAULT 0,
  qty_full_in_use INTEGER NOT NULL DEFAULT 0,
  qty_with_customers INTEGER NOT NULL DEFAULT 0,
  qty_broken INTEGER NOT NULL DEFAULT 0,
  qty_missing INTEGER NOT NULL DEFAULT 0,
  qty_with_suppliers INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cave_id, packaging_type_id)
);

-- 17. Mouvements emballages (registre immuable)
CREATE TABLE IF NOT EXISTS packaging_movements (
  id SERIAL PRIMARY KEY,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  packaging_type_id INTEGER NOT NULL REFERENCES packaging_types(id) ON DELETE RESTRICT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  movement_type VARCHAR(50) NOT NULL,
  qty_delta INTEGER NOT NULL,
  deposit_amount_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ref_type VARCHAR(40) DEFAULT '',
  ref_id INTEGER NULL,
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Incidents emballages cassés et manquants
CREATE TABLE IF NOT EXISTS packaging_incidents (
  id SERIAL PRIMARY KEY,
  incident_number VARCHAR(50) NOT NULL UNIQUE,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  packaging_type_id INTEGER NOT NULL REFERENCES packaging_types(id) ON DELETE RESTRICT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  incident_type VARCHAR(20) NOT NULL CHECK (incident_type IN ('BROKEN', 'MISSING')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  estimated_value_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  cause TEXT DEFAULT '',
  responsible_name VARCHAR(160) DEFAULT '',
  status VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL'
    CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'CHARGED_TO_CUSTOMER', 'WRITTEN_OFF', 'REJECTED')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. Achats fournisseurs
CREATE TABLE IF NOT EXISTS purchases (
  id SERIAL PRIMARY KEY,
  purchase_number VARCHAR(50) NOT NULL UNIQUE,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  supplier_invoice_ref VARCHAR(100) DEFAULT '',
  subtotal_ht_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_total_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  extra_cost_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_ttc_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  amount_paid_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  balance_due_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('DRAFT', 'RECEIVED', 'CANCELLED')),
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id SERIAL PRIMARY KEY,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  sale_unit VARCHAR(20) NOT NULL DEFAULT 'CASE',
  qty_cases INTEGER NOT NULL DEFAULT 0,
  qty_units INTEGER NOT NULL,
  unit_cost_xof NUMERIC(14, 2) NOT NULL,
  line_total_xof NUMERIC(14, 2) NOT NULL,
  packaging_type_id INTEGER REFERENCES packaging_types(id) ON DELETE SET NULL,
  crates_returned INTEGER NOT NULL DEFAULT 0
);

-- 20. Comptes de trésorerie (caisses par cave, banques, Mobile Money)
CREATE TABLE IF NOT EXISTS cash_accounts (
  id SERIAL PRIMARY KEY,
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(140) NOT NULL,
  account_type VARCHAR(30) NOT NULL CHECK (account_type IN ('CASH', 'BANK', 'MOBILE_MONEY')),
  provider VARCHAR(60) DEFAULT '',
  cave_id INTEGER REFERENCES caves(id) ON DELETE SET NULL,
  balance_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 21. Factures de vente & Avoirs
CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  invoice_number VARCHAR(50) NOT NULL UNIQUE,
  doc_type VARCHAR(20) NOT NULL DEFAULT 'INVOICE' CHECK (doc_type IN ('INVOICE', 'CREDIT_NOTE')),
  sale_mode VARCHAR(20) NOT NULL DEFAULT 'WHOLESALE' CHECK (sale_mode IN ('WHOLESALE', 'RETAIL')),
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name_snapshot VARCHAR(180) NOT NULL,
  customer_ifu_snapshot VARCHAR(60) DEFAULT '',
  original_invoice_id INTEGER REFERENCES invoices(id) ON DELETE RESTRICT,
  subtotal_ht_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  discount_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tsb_total_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tva_total_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  packaging_deposit_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_ttc_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  amount_paid_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  balance_due_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  due_date DATE NULL,
  payment_status VARCHAR(20) NOT NULL DEFAULT 'UNPAID'
    CHECK (payment_status IN ('PAID', 'PARTIAL', 'UNPAID', 'CANCELLED')),
  status VARCHAR(30) NOT NULL DEFAULT 'VALIDATED_LOCAL'
    CHECK (status IN ('DRAFT', 'VALIDATED_LOCAL', 'PENDING_CERTIFICATION', 'CERTIFIED', 'CERTIFICATION_ERROR', 'CANCELLED_BY_CREDIT_NOTE')),
  sha256_hash VARCHAR(64) NOT NULL,
  secef_status VARCHAR(30) NOT NULL DEFAULT 'NOT_CERTIFIED',
  secef_code VARCHAR(120) DEFAULT '',
  secef_nim VARCHAR(80) DEFAULT '',
  secef_qr_data TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name_snapshot VARCHAR(200) NOT NULL,
  unit_mode VARCHAR(20) NOT NULL DEFAULT 'CASE' CHECK (unit_mode IN ('CASE', 'UNIT')),
  qty_input NUMERIC(12, 2) NOT NULL,
  qty_units INTEGER NOT NULL,
  unit_price_xof NUMERIC(14, 2) NOT NULL,
  line_ht_xof NUMERIC(14, 2) NOT NULL,
  tsb_rate_percent NUMERIC(8, 4) NOT NULL DEFAULT 0,
  tsb_amount_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tva_rate_percent NUMERIC(8, 4) NOT NULL DEFAULT 0,
  tva_amount_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  line_ttc_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  packaging_type_id INTEGER REFERENCES packaging_types(id) ON DELETE SET NULL,
  crates_out INTEGER NOT NULL DEFAULT 0,
  crates_returned INTEGER NOT NULL DEFAULT 0,
  deposit_charged_xof NUMERIC(14, 2) NOT NULL DEFAULT 0
);

-- 22. Paiements & Lettrage
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  receipt_number VARCHAR(50) NOT NULL UNIQUE,
  direction VARCHAR(10) NOT NULL CHECK (direction IN ('IN', 'OUT')),
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  cash_account_id INTEGER NOT NULL REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE SET NULL,
  payment_method VARCHAR(30) NOT NULL DEFAULT 'CASH'
    CHECK (payment_method IN ('CASH', 'ORANGE_MONEY', 'MOOV_MONEY', 'WAVE', 'BANK_TRANSFER', 'CHECK')),
  reference_ext VARCHAR(120) DEFAULT '',
  amount_xof NUMERIC(14, 2) NOT NULL CHECK (amount_xof > 0),
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. Dépenses d'exploitation
CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  expense_number VARCHAR(50) NOT NULL UNIQUE,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  cash_account_id INTEGER NOT NULL REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  category VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  amount_xof NUMERIC(14, 2) NOT NULL CHECK (amount_xof > 0),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. Clôtures de caisse journalières (Z de caisse)
CREATE TABLE IF NOT EXISTS cash_closings (
  id SERIAL PRIMARY KEY,
  cave_id INTEGER NOT NULL REFERENCES caves(id) ON DELETE RESTRICT,
  cash_account_id INTEGER NOT NULL REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  closing_date DATE NOT NULL,
  expected_balance_xof NUMERIC(14, 2) NOT NULL,
  counted_balance_xof NUMERIC(14, 2) NOT NULL,
  variance_xof NUMERIC(14, 2) NOT NULL,
  note TEXT DEFAULT '',
  closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 25. Comptabilité SYSCOHADA révisé
CREATE TABLE IF NOT EXISTS accounts (
  id SERIAL PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  account_class VARCHAR(20) NOT NULL,
  account_type VARCHAR(20) NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'))
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id SERIAL PRIMARY KEY,
  entry_number VARCHAR(50) NOT NULL UNIQUE,
  journal_code VARCHAR(20) NOT NULL,
  cave_id INTEGER REFERENCES caves(id) ON DELETE SET NULL,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  label TEXT NOT NULL,
  ref_type VARCHAR(40) DEFAULT '',
  ref_id INTEGER NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS journal_lines (
  id SERIAL PRIMARY KEY,
  journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  debit_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  credit_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  label TEXT DEFAULT ''
);

-- 26. Employés & Paie
CREATE TABLE IF NOT EXISTS employees (
  id SERIAL PRIMARY KEY,
  employee_code VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(180) NOT NULL,
  position VARCHAR(120) NOT NULL,
  cave_id INTEGER REFERENCES caves(id) ON DELETE SET NULL,
  phone VARCHAR(60) DEFAULT '',
  hire_date DATE NOT NULL DEFAULT CURRENT_DATE,
  base_salary_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payslips (
  id SERIAL PRIMARY KEY,
  payslip_number VARCHAR(50) NOT NULL UNIQUE,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  period_month VARCHAR(7) NOT NULL,
  base_salary_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  bonus_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  advance_deduction_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  social_tax_deduction_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  other_deduction_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  net_pay_xof NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'PAID' CHECK (status IN ('DRAFT', 'PAID')),
  cash_account_id INTEGER REFERENCES cash_accounts(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 27. Historique d'audit immuable
CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name VARCHAR(180) DEFAULT 'Système',
  user_role VARCHAR(40) DEFAULT '',
  cave_id INTEGER REFERENCES caves(id) ON DELETE SET NULL,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(60) DEFAULT '',
  entity_id INTEGER NULL,
  summary TEXT NOT NULL,
  old_data JSONB NULL,
  new_data JSONB NULL,
  ip_address VARCHAR(80) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index de performance multi-caves & audit
CREATE INDEX IF NOT EXISTS idx_stock_movements_cave_prod ON stock_movements(cave_id, product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_packaging_movements_cave ON packaging_movements(cave_id, packaging_type_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_cave_date ON invoices(cave_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_cave_date ON payments(cave_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_active ON user_sessions(user_id, revoked_at, expires_at);
