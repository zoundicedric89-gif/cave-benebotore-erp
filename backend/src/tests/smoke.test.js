import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// Base SQLite temporaire isolée pour ne jamais polluer la base de dev
const tmpDb = path.join(os.tmpdir(), `cave_test_${Date.now()}.sqlite`);
process.env.DATABASE_URL = '';
process.env.SQLITE_PATH = tmpDb;
process.env.OWNER_EMAIL = 'dg@test.bf';
process.env.OWNER_PASSWORD = 'Password123!';

const { db, closeDb } = await import('../config/db.js');
const { runSeed } = await import('../scripts/seed.js');
const { hashPassword, verifyPassword, ROLES } = await import('../services/authService.js');
const { nextDocumentNumber } = await import('../services/sequenceService.js');
const { prepareFiscalCertification } = await import('../services/secefService.js');

test('Cycle complet ERP CAVE BENEBOTORE', async (t) => {
  await runSeed();

  await t.test('1. Contrainte unique Propriétaire / Directeur Général', async () => {
    const owners = (await db.query(`SELECT * FROM users WHERE role = $1`, [ROLES.OWNER_DIRECTOR])).rows;
    assert.equal(owners.length, 1);
    assert.equal(owners[0].email, 'dg@test.bf');
    assert.equal(verifyPassword('Password123!', owners[0].password_hash), true);

    await assert.rejects(async () => {
      await db.query(
        `INSERT INTO users (full_name, email, password_hash, role, status)
         VALUES ('Faux DG', 'fake@test.bf', $1, 'OWNER_DIRECTOR', 'ACTIVE')`,
        [hashPassword('12345678')]
      );
    });
  });

  await t.test('2. Catalogue global présent dans toutes les caves', async () => {
    const caves = (await db.query(`SELECT id FROM caves`)).rows;
    const products = (await db.query(`SELECT id FROM products`)).rows;
    assert.ok(caves.length >= 3);
    assert.ok(products.length >= 5);

    const balances = (await db.query(`SELECT COUNT(*) AS cnt FROM stock_balances`)).rows[0].cnt;
    assert.equal(Number(balances), caves.length * products.length);
  });

  await t.test('3. Numérotation séquentielle sans trou', async () => {
    const n1 = await nextDocumentNumber(db, 'FAC', 'SIEGE', '2026');
    const n2 = await nextDocumentNumber(db, 'FAC', 'SIEGE', '2026');
    assert.equal(n1, 'FAC-SIEGE-2026-000001');
    assert.equal(n2, 'FAC-SIEGE-2026-000002');
  });

  await t.test('4. Adaptateur SECeF honnête (non certifié avant homologation)', async () => {
    const cert = prepareFiscalCertification({
      invoiceNumber: 'FAC-SIEGE-2026-000001',
      docType: 'INVOICE',
      caveId: 1,
      customerName: 'Maquis Test',
      totalTtc: 50000,
      createdAtIso: '2026-12-26T08:00:00.000Z',
    });
    assert.equal(cert.secefStatus, 'NOT_CERTIFIED');
    assert.equal(cert.secefCode, '');
    assert.equal(cert.secefNim, '');
    assert.equal(cert.sha256Hash.length, 64);
  });

  await t.test('5. Emballages 12/24 trous séparés & initialisés par cave', async () => {
    const packs = (await db.query(`SELECT code FROM packaging_types`)).rows.map((r) => r.code);
    assert.ok(packs.includes('CASIER_12'));
    assert.ok(packs.includes('CASIER_24'));
    assert.ok(packs.includes('BTL_65CL'));
  });

  await closeDb();
  try {
    fs.unlinkSync(tmpDb);
  } catch {
    // ignore cleanup errors
  }
});
