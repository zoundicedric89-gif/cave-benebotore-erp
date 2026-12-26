import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, closeDb } from '../config/db.js';
import { env } from '../config/env.js';
import { hashPassword, ROLES } from '../services/authService.js';
import { runMigrations } from './migrate.js';

export async function runSeed() {
  await runMigrations();

  // 1. Paramètres société
  await db.query(
    `INSERT INTO company_settings (id, name, legal_form, country, city, address, phone, email, tax_regime, currency, secef_mode)
     VALUES (1, $1, 'SARL', 'Burkina Faso', 'Ouagadougou', 'Secteur 15, Ouagadougou', '+226 70 00 00 00', 'contact@cave-benebotore.bf', 'Réel Normal (à valider par expert-comptable)', 'XOF', $2)
     ON CONFLICT (id) DO NOTHING`,
    ['CAVE BENEBOTORE PALING-WENDE SARL', env.secef.mode]
  );

  // 2. Exercice fiscal
  const year = String(new Date().getFullYear());
  await db.query(
    `INSERT INTO fiscal_years (code, start_date, end_date, is_closed)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (code) DO NOTHING`,
    [year, `${year}-01-01`, `${year}-12-31`, false]
  );

  // 3. Caves (multi-caves + siège central)
  const cavesSeed = [
    ['SIEGE', 'Siège Central - Cave Principale', 'Ouagadougou', 'Secteur 15, Ouagadougou', '+226 70 00 00 01', true],
    ['CAVE2', 'Cave Secondaire - Gounghin', 'Ouagadougou', 'Gounghin, Ouagadougou', '+226 70 00 00 02', false],
    ['CAVE3', 'Cave Régionale - Bobo', 'Bobo-Dioulasso', 'Zone Commerciale, Bobo', '+226 70 00 00 03', false],
  ];
  for (const c of cavesSeed) {
    await db.query(
      `INSERT INTO caves (code, name, city, address, phone, is_headquarters)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (code) DO NOTHING`,
      c
    );
  }
  const caves = (await db.query(`SELECT id, code, name FROM caves ORDER BY id`)).rows;
  const hq = caves.find((c) => c.code === 'SIEGE') || caves[0];

  // 4. Règles fiscales Burkina Faso (100% paramétrables)
  const taxesSeed = [
    ['TVA_18', 'TVA Taux normal (18%)', 'TVA', 18, 0, 'SALE_LINE', true, 'Taux normal CGI Burkina Faso - configurable'],
    ['TSB_BIERE_LT8', 'TSB Bières < 8° (30%)', 'TSB', 30, 0, 'SALE_LINE', false, 'Désactivée sur revente si déjà perçue usine — à valider par expert-comptable'],
    ['TSB_BIERE_GTE8', 'TSB Bières >= 8° (40%)', 'TSB', 40, 0, 'SALE_LINE', false, 'À valider selon application usine/distributeur'],
    ['TSB_VIN_70', 'TSB Vins (70%)', 'TSB', 70, 0, 'SALE_LINE', false, 'À valider par expert-comptable'],
    ['TSB_ENERG_50', 'TSB Énergisantes (50%)', 'TSB', 50, 0, 'SALE_LINE', false, 'À valider par expert-comptable'],
    ['TSB_SUCR_15', 'TSB Sucreries (15%)', 'TSB', 15, 0, 'SALE_LINE', false, 'À valider par expert-comptable'],
    ['IS_27_5', 'Impôt sur les Sociétés - IS (27,5%)', 'IS', 27.5, 0, 'PROFIT', true, 'SARL (personne morale) - référence annuelle'],
    ['BIC_REF', 'Retenue / Prélèvement BIC (configurable)', 'BIC', 0, 0, 'WITHHOLDING', false, 'À activer uniquement selon régime & loi de finances'],
    ['CSBE_CUSTOM', 'CSBE / Contribution spécifique (configurable)', 'CSBE', 0, 0, 'SALE_LINE', false, 'Ancienne CSB supprimée ; paramétrable sur avis fiscal'],
  ];
  for (const t of taxesSeed) {
    await db.query(
      `INSERT INTO tax_rules (code, label, tax_family, rate_percent, fixed_amount_xof, applies_to, is_active, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (code) DO NOTHING`,
      t
    );
  }

  // 5. Types d'emballages (12 et 24 trous + bouteilles vides + palettes)
  const packsSeed = [
    ['CASIER_12', 'Casier 12 trous', 'CRATE', 12, 2500],
    ['CASIER_24', 'Casier 24 trous', 'CRATE', 24, 3500],
    ['BTL_65CL', 'Bouteille vide 65cl', 'BOTTLE', 1, 200],
    ['BTL_33CL', 'Bouteille vide 33cl', 'BOTTLE', 1, 150],
    ['PALETTE', 'Palette bois', 'PALLET', 1, 15000],
  ];
  for (const p of packsSeed) {
    await db.query(
      `INSERT INTO packaging_types (code, name, kind, capacity_units, default_deposit_xof)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (code) DO NOTHING`,
      p
    );
  }
  const packs = (await db.query(`SELECT id, code FROM packaging_types`)).rows;
  const packMap = Object.fromEntries(packs.map((p) => [p.code, p.id]));

  // 6. Catégories
  const catsSeed = [
    ['BIERE', 'Bières', true],
    ['SUCRERIE', 'Sucreries & Sodas', false],
    ['EAU', 'Eaux minérales', false],
    ['VIN', 'Vins & Spiritueux', true],
    ['ENERG', 'Boissons énergisantes', false],
  ];
  for (const c of catsSeed) {
    await db.query(
      `INSERT INTO categories (code, name, is_alcoholic) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING`,
      c
    );
  }
  const cats = (await db.query(`SELECT id, code FROM categories`)).rows;
  const catMap = Object.fromEntries(cats.map((c) => [c.code, c.id]));

  // 7. Plan comptable SYSCOHADA révisé
  const accountsSeed = [
    ['411', 'Clients', '4', 'ASSET'],
    ['401', 'Fournisseurs', '4', 'LIABILITY'],
    ['4194', 'Clients - Emballages consignés', '4', 'LIABILITY'],
    ['4431', 'État, TVA facturée sur ventes', '4', 'LIABILITY'],
    ['4452', 'État, TVA récupérable sur achats', '4', 'ASSET'],
    ['447', 'État, impôts et taxes (TSB/CSBE)', '4', 'LIABILITY'],
    ['521', 'Banques locales', '5', 'ASSET'],
    ['571', 'Caisse siège / caves', '5', 'ASSET'],
    ['585', 'Mobile Money (Orange/Moov/Wave)', '5', 'ASSET'],
    ['601', 'Achats de marchandises', '6', 'EXPENSE'],
    ['608', 'Achats / Pertes d\'emballages', '6', 'EXPENSE'],
    ['624', 'Transports et frais annexes', '6', 'EXPENSE'],
    ['661', 'Rémunérations du personnel', '6', 'EXPENSE'],
    ['701', 'Ventes de marchandises', '7', 'INCOME'],
  ];
  for (const a of accountsSeed) {
    await db.query(
      `INSERT INTO accounts (code, name, account_class, account_type) VALUES ($1, $2, $3, $4) ON CONFLICT (code) DO NOTHING`,
      a
    );
  }

  // 8. Compte UNIQUE Propriétaire / Directeur Général
  const existingOwner = await db.queryOne(
    `SELECT id, email FROM users WHERE role = $1`,
    [ROLES.OWNER_DIRECTOR]
  );
  let ownerId = existingOwner?.id || null;
  if (!existingOwner) {
    const inserted = await db.queryOne(
      `INSERT INTO users (full_name, email, phone, password_hash, role, requested_role, status, cave_id, approved_at)
       VALUES ($1, $2, $3, $4, $5, $5, 'ACTIVE', NULL, NOW())
       RETURNING id`,
      [
        env.owner.fullName,
        env.owner.email,
        env.owner.phone,
        hashPassword(env.owner.password),
        ROLES.OWNER_DIRECTOR,
      ]
    );
    ownerId = inserted.id;
    console.log(`[SEED] Compte Propriétaire/Directeur créé : ${env.owner.email}`);
  }

  // 9. Catalogue global de produits (visible sur TOUS les comptes et caves !)
  const productsSeed = [
    ['BRK-65', 'Brakina 65cl', 'Brakina', 'BIERE', 65, 4.2, true, 'Bouteille', 'CASIER_12', 12, 420, 500, 600, 48],
    ['SOB-65', 'Sobraga Blonde 65cl', 'Sobraga', 'BIERE', 65, 4.8, true, 'Bouteille', 'CASIER_12', 12, 440, 520, 650, 36],
    ['CAS-33', 'Castel Beer 33cl', 'Castel', 'BIERE', 33, 5.2, true, 'Bouteille', 'CASIER_24', 24, 300, 375, 450, 72],
    ['DOP-65', 'Doppel Munich 65cl', 'Doppel', 'BIERE', 65, 6.5, true, 'Bouteille', 'CASIER_12', 12, 520, 625, 750, 24],
    ['SUC-33', 'Boisson Gazeuse Cola 33cl', 'World Cola', 'SUCRERIE', 33, 0, false, 'Bouteille', 'CASIER_24', 24, 210, 260, 350, 96],
    ['SUC-60', 'Boisson Gazeuse Orange 60cl', 'Youzou', 'SUCRERIE', 60, 0, false, 'Bouteille', 'CASIER_12', 12, 320, 400, 500, 48],
    ['EAU-150', 'Eau Minérale Lafi 1.5L', 'Lafi', 'EAU', 150, 0, false, 'Bouteille', 'PALETTE', 6, 300, 360, 450, 60],
    ['ENG-25', 'Énergisante Malt/Energy 25cl', 'Power', 'ENERG', 25, 0, false, 'Canette', 'CASIER_24', 24, 420, 500, 650, 48],
    ['VIN-75', 'Vin Rouge Sélection 75cl', 'Cellier', 'VIN', 75, 12.5, true, 'Bouteille', 'CASIER_12', 12, 1800, 2250, 2750, 12],
  ];

  for (const p of productsSeed) {
    await db.query(
      `INSERT INTO products
       (sku, name, brand, category_id, volume_cl, alcohol_degree, is_alcoholic, unit_label, default_packaging_id, units_per_case, purchase_price_xof, wholesale_price_xof, retail_price_xof, min_stock_units, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       ON CONFLICT (sku) DO NOTHING`,
      [
        p[0],
        p[1],
        p[2],
        catMap[p[3]],
        p[4],
        p[5],
        p[6],
        p[7],
        packMap[p[8]],
        p[9],
        p[10],
        p[11],
        p[12],
        p[13],
        ownerId,
      ]
    );
  }

  // Initialiser les soldes de stock & emballages pour chaque cave si vides
  const products = (await db.query(`SELECT id, units_per_case, purchase_price_xof FROM products`)).rows;
  for (const cave of caves) {
    const existingBalance = await db.queryOne(
      `SELECT id FROM stock_balances WHERE cave_id = $1 LIMIT 1`,
      [cave.id]
    );
    if (!existingBalance) {
      const mult = cave.code === 'SIEGE' ? 10 : cave.code === 'CAVE2' ? 5 : 4;
      for (const prod of products) {
        const qty = Number(prod.units_per_case) * mult;
        await db.query(
          `INSERT INTO stock_balances (cave_id, product_id, qty_units, avg_cost_xof)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (cave_id, product_id) DO NOTHING`,
          [cave.id, prod.id, qty, prod.purchase_price_xof]
        );
      }
    }

    for (const pack of packs) {
      const existingPack = await db.queryOne(
        `SELECT id FROM packaging_balances WHERE cave_id = $1 AND packaging_type_id = $2`,
        [cave.id, pack.id]
      );
      if (!existingPack) {
        const emptyQty = pack.code === 'PALETTE' ? 20 : cave.code === 'SIEGE' ? 180 : 90;
        const inUse = pack.code === 'CASIER_12' ? 60 : pack.code === 'CASIER_24' ? 40 : 0;
        await db.query(
          `INSERT INTO packaging_balances (cave_id, packaging_type_id, qty_empty, qty_full_in_use)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (cave_id, packaging_type_id) DO NOTHING`,
          [cave.id, pack.id, emptyQty, inUse]
        );
      }
    }
  }

  // 10. Comptes de trésorerie
  const cashSeed = [
    ['CAISSE-SIEGE', 'Caisse Principale Siège', 'CASH', 'Espèces', hq.id, 1250000],
    ['CAISSE-CAVE2', 'Caisse Cave Gounghin', 'CASH', 'Espèces', caves[1]?.id || hq.id, 420000],
    ['CAISSE-CAVE3', 'Caisse Cave Bobo', 'CASH', 'Espèces', caves[2]?.id || hq.id, 380000],
    ['OM-ENTREPRISE', 'Orange Money Entreprise', 'MOBILE_MONEY', 'Orange Money', null, 850000],
    ['MOOV-ENTREPRISE', 'Moov Money Entreprise', 'MOBILE_MONEY', 'Moov Money', null, 310000],
    ['BANQUE-CORIS', 'Compte Bancaire Coris Bank', 'BANK', 'Coris Bank', null, 4500000],
  ];
  for (const acc of cashSeed) {
    await db.query(
      `INSERT INTO cash_accounts (code, name, account_type, provider, cave_id, balance_xof)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (code) DO NOTHING`,
      acc
    );
  }

  // 11. Clients & Fournisseurs initiaux
  const customersSeed = [
    ['CLI-COMPTANT', 'Client Comptant (Détail)', 'PARTICULIER', '', 'Ouagadougou', 'RETAIL', 0, 0],
    ['CLI-001', 'Maquis Le Palmier', 'BAR_MAQUIS', '+226 76 11 22 33', 'Ouaga 2000', 'WHOLESALE', 500000, 0],
    ['CLI-002', 'Bar Restaurant La Terrasse', 'RESTAURANT', '+226 70 44 55 66', 'Koulouba', 'WHOLESALE', 750000, 0],
    ['CLI-003', 'Dépôt Boissons Paspanga', 'GROSSISTE', '+226 78 99 88 77', 'Paspanga', 'WHOLESALE', 1500000, 0],
  ];
  for (const cl of customersSeed) {
    await db.query(
      `INSERT INTO customers (code, name, customer_type, phone, address, price_tier, credit_limit_xof, balance_due_xof)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (code) DO NOTHING`,
      cl
    );
  }

  const suppliersSeed = [
    ['FRN-001', 'Brasserie Nationale (Brakina / Distribution)', '+226 25 30 00 00', 'Zone Industrielle Kossodo'],
    ['FRN-002', 'Importateur Vins & Spiritueux Faso', '+226 25 31 00 00', 'Ouagadougou Centre'],
  ];
  for (const s of suppliersSeed) {
    await db.query(
      `INSERT INTO suppliers (code, name, phone, address)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (code) DO NOTHING`,
      s
    );
  }

  // 12. Employés initiaux
  const empsSeed = [
    ['EMP-001', 'Ouedraogo Issa', 'Gérant Cave Principale', hq.id, '+226 70 12 34 56', 180000],
    ['EMP-002', 'Kaboré Aminata', 'Caissière Principale', hq.id, '+226 71 23 45 67', 110000],
    ['EMP-003', 'Sawadogo Moussa', 'Magasinier / Contrôle Emballages', caves[1]?.id || hq.id, '+226 76 34 56 78', 100000],
  ];
  for (const e of empsSeed) {
    await db.query(
      `INSERT INTO employees (employee_code, full_name, position, cave_id, phone, base_salary_xof)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (employee_code) DO NOTHING`,
      e
    );
  }

  console.log('[SEED] Initialisation terminée avec succès.');
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runSeed()
    .then(() => closeDb())
    .catch((err) => {
      console.error('[SEED_ERROR]', err);
      process.exit(1);
    });
}
