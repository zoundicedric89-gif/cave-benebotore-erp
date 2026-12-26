import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { api, formatDate, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function AccountingPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState('taxes');
  const [taxRules, setTaxRules] = useState([]);
  const [balance, setBalance] = useState([]);
  const [entries, setEntries] = useState([]);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    const [t, b, j] = await Promise.all([
      api('/api/accounting/tax-rules'),
      api('/api/accounting/trial-balance'),
      api('/api/accounting/journal'),
    ]);
    setTaxRules(t.taxRules);
    setBalance(b.balance);
    setEntries(j.entries);
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  const toggleTax = async (rule) => {
    try {
      await api(`/api/accounting/tax-rules/${rule.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          rate_percent: rule.rate_percent,
          is_active: !rule.is_active,
          notes: rule.notes,
        }),
      });
      setMsg(`Règle ${rule.code} mise à jour.`);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Comptabilité SYSCOHADA & Fiscalité Burkina Faso</h1>
          <p>Écritures en partie double automatiques, balance générale et règles fiscales configurables (TVA, TSB, IS, BIC, CSBE).</p>
        </div>
      </div>

      <div className="alert alert-warning">
        <ShieldAlert size={18} />
        <div>
          <strong>Validation comptable obligatoire :</strong> ces taux et règles fiscales (TVA 18 %, TSB, IS 27,5 %, BIC, CSBE éventuelle) sont 100 % paramétrables et doivent être validés par votre expert-comptable selon la loi de finances en vigueur au Burkina Faso.
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      <div className="tabs">
        <button className={`tab-btn ${tab === 'taxes' ? 'active' : ''}`} onClick={() => setTab('taxes')}>Règles fiscales paramétrables</button>
        <button className={`tab-btn ${tab === 'balance' ? 'active' : ''}`} onClick={() => setTab('balance')}>Balance générale</button>
        <button className={`tab-btn ${tab === 'journal' ? 'active' : ''}`} onClick={() => setTab('journal')}>Journal des écritures</button>
      </div>

      {tab === 'taxes' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr><th>Code</th><th>Libellé</th><th>Famille</th><th className="text-right">Taux (%)</th><th>Statut</th><th>Note</th><th></th></tr>
            </thead>
            <tbody>
              {taxRules.map((t) => (
                <tr key={t.id}>
                  <td className="mono">{t.code}</td>
                  <td><strong>{t.label}</strong></td>
                  <td><span className="badge badge-brand">{t.tax_family}</span></td>
                  <td className="text-right"><strong>{Number(t.rate_percent).toFixed(2)} %</strong></td>
                  <td>
                    <span className={`badge ${t.is_active ? 'badge-success' : 'badge-neutral'}`}>
                      {t.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="text-muted" style={{ fontSize: 12 }}>{t.notes}</td>
                  <td>
                    {user?.isOwner && (
                      <button className="btn btn-secondary btn-sm" onClick={() => toggleTax(t)}>
                        {t.is_active ? 'Désactiver' : 'Activer'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'balance' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr><th>Compte</th><th>Intitulé SYSCOHADA</th><th className="text-right">Débit</th><th className="text-right">Crédit</th><th className="text-right">Solde Déb.</th><th className="text-right">Solde Créd.</th></tr>
            </thead>
            <tbody>
              {balance.map((r) => (
                <tr key={r.id}>
                  <td className="mono"><strong>{r.code}</strong></td>
                  <td>{r.name}</td>
                  <td className="text-right">{formatXof(r.total_debit)}</td>
                  <td className="text-right">{formatXof(r.total_credit)}</td>
                  <td className="text-right">{formatXof(r.solde_debiteur)}</td>
                  <td className="text-right">{formatXof(r.solde_crediteur)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'journal' && (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Pièce</th><th>Date</th><th>Journal</th><th>Libellé</th><th>Écritures (Débit / Crédit)</th></tr></thead>
            <tbody>
              {entries.length === 0 ? (
                <tr><td colSpan={5} className="text-muted">Aucune écriture générée pour le moment.</td></tr>
              ) : (
                entries.map((e) => (
                  <tr key={e.id}>
                    <td className="mono"><strong>{e.entry_number}</strong></td>
                    <td>{formatDate(e.entry_date)}</td>
                    <td><span className="badge badge-info">{e.journal_code}</span></td>
                    <td>{e.label}</td>
                    <td style={{ fontSize: 12 }}>
                      {e.lines.map((l) => (
                        <div key={l.id}>
                          <span className="mono">{l.account_code}</span> {l.account_name} :{' '}
                          {Number(l.debit_xof) > 0 && <strong>D {formatXof(l.debit_xof)}</strong>}
                          {Number(l.credit_xof) > 0 && <strong>C {formatXof(l.credit_xof)}</strong>}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
