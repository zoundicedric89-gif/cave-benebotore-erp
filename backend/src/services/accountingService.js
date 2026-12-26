import { nextDocumentNumber } from './sequenceService.js';

/**
 * Comptabilisation automatique en partie double (SYSCOHADA révisé).
 * Vérifie strictement que TOTAL DÉBIT = TOTAL CRÉDIT avant insertion.
 */
export async function createBalancedJournalEntry(
  tx,
  {
    journalCode,
    caveCode = 'GLB',
    caveId = null,
    entryDate = null,
    label,
    refType = '',
    refId = null,
    userId = null,
    lines = [],
  }
) {
  const validLines = lines.filter(
    (l) => Number(l.debit || 0) > 0 || Number(l.credit || 0) > 0
  );
  if (validLines.length < 2) return null;

  const totalDebit = Math.round(
    validLines.reduce((acc, l) => acc + Number(l.debit || 0), 0)
  );
  const totalCredit = Math.round(
    validLines.reduce((acc, l) => acc + Number(l.credit || 0), 0)
  );

  if (Math.abs(totalDebit - totalCredit) > 1) {
    throw new Error(
      `Écriture comptable déséquilibrée (${totalDebit} != ${totalCredit})`
    );
  }

  const entryNumber = await nextDocumentNumber(tx, `JR-${journalCode}`, caveCode);
  const effectiveDate = entryDate || new Date().toISOString().slice(0, 10);

  const entry = await tx.queryOne(
    `INSERT INTO journal_entries
     (entry_number, journal_code, cave_id, entry_date, label, ref_type, ref_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, entry_number`,
    [entryNumber, journalCode, caveId, effectiveDate, label, refType, refId, userId]
  );

  for (const line of validLines) {
    const account = await tx.queryOne(
      `SELECT id FROM accounts WHERE code = $1`,
      [line.accountCode]
    );
    if (!account) {
      throw new Error(`Compte comptable introuvable : ${line.accountCode}`);
    }
    await tx.query(
      `INSERT INTO journal_lines (journal_entry_id, account_id, debit_xof, credit_xof, label)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        entry.id,
        account.id,
        Math.round(Number(line.debit || 0)),
        Math.round(Number(line.credit || 0)),
        line.label || label,
      ]
    );
  }

  return entry;
}
