/**
 * Service de numérotation séquentielle sécurisée (sans trou ni doublon)
 * Doit être appelé à l'intérieur d'une transaction (withTransaction).
 */
export async function nextDocumentNumber(tx, docType, caveCode = 'GLB', fiscalYearCode = null) {
  const year = fiscalYearCode || String(new Date().getFullYear());
  const safeCave = String(caveCode || 'GLB').toUpperCase().slice(0, 12);
  const safeType = String(docType || 'DOC').toUpperCase().slice(0, 12);

  await tx.query(
    `INSERT INTO document_sequences (doc_type, cave_code, fiscal_year_code, last_number)
     VALUES ($1, $2, $3, 0)
     ON CONFLICT (doc_type, cave_code, fiscal_year_code) DO NOTHING`,
    [safeType, safeCave, year]
  );

  const seq = await tx.queryOne(
    `SELECT id, last_number
     FROM document_sequences
     WHERE doc_type = $1 AND cave_code = $2 AND fiscal_year_code = $3
     FOR UPDATE`,
    [safeType, safeCave, year]
  );

  const nextNum = Number(seq.last_number) + 1;
  await tx.query(
    `UPDATE document_sequences SET last_number = $1 WHERE id = $2`,
    [nextNum, seq.id]
  );

  const padded = String(nextNum).padStart(6, '0');
  return `${safeType}-${safeCave}-${year}-${padded}`;
}
