-- ============================================================================
-- CAVE BENEBOTORE PALING-WENDE SARL - Données initiales PostgreSQL
-- ============================================================================
-- Exécution :
--   psql "$DATABASE_URL" -f backend/database/seed_postgresql.sql
-- ============================================================================

INSERT INTO company_settings (id, name, legal_form, country, city, tax_regime, currency, secef_mode)
VALUES (
  1,
  'CAVE BENEBOTORE PALING-WENDE SARL',
  'SARL',
  'Burkina Faso',
  'Ouagadougou',
  'Réel Normal (à valider par expert-comptable)',
  'XOF',
  'local_unverified'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO fiscal_years (code, start_date, end_date, is_closed)
VALUES ('2026', '2026-01-01', '2026-12-31', FALSE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO caves (code, name, city, address, is_headquarters) VALUES
  ('SIEGE', 'Siège Central - Cave Principale', 'Ouagadougou', 'Secteur 15, Ouagadougou', TRUE),
  ('CAVE2', 'Cave Secondaire - Gounghin', 'Ouagadougou', 'Gounghin, Ouagadougou', FALSE),
  ('CAVE3', 'Cave Régionale - Bobo-Dioulasso', 'Bobo-Dioulasso', 'Zone Commerciale, Bobo', FALSE)
ON CONFLICT (code) DO NOTHING;

-- Fiscalité Burkina Faso paramétrable (À VALIDER AVEC EXPERT-COMPTABLE)
INSERT INTO tax_rules (code, label, tax_family, rate_percent, applies_to, notes) VALUES
  ('TVA_18', 'TVA Taux normal (18%)', 'TVA', 18.0000, 'SALE_LINE', 'Taux normal CGI Burkina Faso - configurable'),
  ('TSB_BIERE_LT8', 'TSB Bières < 8° (30%)', 'TSB', 30.0000, 'SALE_LINE', 'À valider selon application usine/distributeur'),
  ('TSB_BIERE_GTE8', 'TSB Bières >= 8° (40%)', 'TSB', 40.0000, 'SALE_LINE', 'À valider selon application usine/distributeur'),
  ('TSB_VIN_70', 'TSB Vins (70%)', 'TSB', 70.0000, 'SALE_LINE', 'À valider selon application usine/distributeur'),
  ('TSB_ENERG_50', 'TSB Boissons énergisantes (50%)', 'TSB', 50.0000, 'SALE_LINE', 'À valider selon application usine/distributeur'),
  ('TSB_SUCR_15', 'TSB Sucreries / Non alcoolisées (15%)', 'TSB', 15.0000, 'SALE_LINE', 'À valider selon application usine/distributeur'),
  ('IS_27_5', 'Impôt sur les Sociétés - IS (27,5%)', 'IS', 27.5000, 'PROFIT', 'SARL (personne morale) - à valider par expert-comptable'),
  ('BIC_REF', 'Prélèvement / Retenue BIC (configurable)', 'BIC', 0.0000, 'WITHHOLDING', 'Taux désactivé par défaut — à paramétrer selon loi de finances'),
  ('CSBE_CUSTOM', 'CSBE / Contribution spécifique (configurable)', 'CSBE', 0.0000, 'SALE_LINE', 'CSB libératoire supprimée ; activer uniquement sur avis fiscal')
ON CONFLICT (code) DO NOTHING;

INSERT INTO packaging_types (code, name, kind, capacity_units, default_deposit_xof) VALUES
  ('CASIER_12', 'Casier 12 trous', 'CRATE', 12, 2500),
  ('CASIER_24', 'Casier 24 trous', 'CRATE', 24, 3500),
  ('BTL_65CL', 'Bouteille vide 65cl', 'BOTTLE', 1, 200),
  ('BTL_33CL', 'Bouteille vide 33cl', 'BOTTLE', 1, 150),
  ('PALETTE', 'Palette bois', 'PALLET', 1, 15000)
ON CONFLICT (code) DO NOTHING;

INSERT INTO categories (code, name, is_alcoholic) VALUES
  ('BIERE', 'Bières', TRUE),
  ('SUCRERIE', 'Sucreries & Sodas', FALSE),
  ('EAU', 'Eaux minérales', FALSE),
  ('VIN', 'Vins & Spiritueux', TRUE),
  ('ENERG', 'Boissons énergisantes', FALSE)
ON CONFLICT (code) DO NOTHING;

-- Plan comptable SYSCOHADA révisé (extrait opérationnel)
INSERT INTO accounts (code, name, account_class, account_type) VALUES
  ('411', 'Clients', '4', 'ASSET'),
  ('401', 'Fournisseurs', '4', 'LIABILITY'),
  ('4194', 'Clients - Dettes pour emballages consignés', '4', 'LIABILITY'),
  ('4431', 'État, TVA facturée sur ventes', '4', 'LIABILITY'),
  ('4452', 'État, TVA récupérable sur achats', '4', 'ASSET'),
  ('447', 'État, impôts et taxes divers (TSB/CSBE)', '4', 'LIABILITY'),
  ('521', 'Banques locales', '5', 'ASSET'),
  ('571', 'Caisse siège / caves', '5', 'ASSET'),
  ('585', 'Mobile Money (Orange/Moov/Wave)', '5', 'ASSET'),
  ('601', 'Achats de marchandises', '6', 'EXPENSE'),
  ('608', 'Achats / Pertes d''emballages', '6', 'EXPENSE'),
  ('624', 'Transports et frais annexes', '6', 'EXPENSE'),
  ('661', 'Rémunérations directes du personnel', '6', 'EXPENSE'),
  ('701', 'Ventes de marchandises', '7', 'INCOME')
ON CONFLICT (code) DO NOTHING;
