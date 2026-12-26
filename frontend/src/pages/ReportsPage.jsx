import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { api, exportCsv, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function ReportsPage() {
  const { activeCaveId } = useAuth();
  const [period, setPeriod] = useState('daily');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api(`/api/reports/summary?period=${period}&cave_id=${activeCaveId}`)
      .then((d) => setRows(d.rows))
      .catch((e) => setError(e.message));
  }, [period, activeCaveId]);

  const handleExport = () => {
    exportCsv(
      `rapport_${period}_cave_benebotore.csv`,
      ['Période', 'Nb factures', 'HT (FCFA)', 'TSB', 'TVA', 'Total TTC', 'Encaissé', 'Reste dû'],
      rows.map((r) => [r.period, r.count, r.subtotal_ht, r.tsb, r.tva, r.total_ttc, r.paid, r.due])
    );
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Rapports journaliers, mensuels et annuels</h1>
          <p>Synthèse des ventes, TVA collectée, TSB, encaissements et créances clients.</p>
        </div>
        <button className="btn btn-gold" onClick={handleExport} disabled={rows.length === 0}>
          <Download size={16} /> Export CSV / Excel
        </button>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="tabs">
        <button className={`tab-btn ${period === 'daily' ? 'active' : ''}`} onClick={() => setPeriod('daily')}>Journalier</button>
        <button className={`tab-btn ${period === 'monthly' ? 'active' : ''}`} onClick={() => setPeriod('monthly')}>Mensuel</button>
        <button className={`tab-btn ${period === 'yearly' ? 'active' : ''}`} onClick={() => setPeriod('yearly')}>Annuel</button>
      </div>

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Période</th>
              <th className="text-right">Factures</th>
              <th className="text-right">Total HT</th>
              <th className="text-right">TSB</th>
              <th className="text-right">TVA</th>
              <th className="text-right">Total TTC</th>
              <th className="text-right">Encaissé</th>
              <th className="text-right">Reste dû</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={8} className="text-muted">Aucune donnée pour cette période.</td></tr>
            ) : (
              rows.map((r) => (
                <tr key={r.period}>
                  <td><strong>{r.period}</strong></td>
                  <td className="text-right">{r.count}</td>
                  <td className="text-right">{formatXof(r.subtotal_ht)}</td>
                  <td className="text-right">{formatXof(r.tsb)}</td>
                  <td className="text-right">{formatXof(r.tva)}</td>
                  <td className="text-right"><strong>{formatXof(r.total_ttc)}</strong></td>
                  <td className="text-right" style={{ color: '#0f766e' }}>{formatXof(r.paid)}</td>
                  <td className="text-right" style={{ color: r.due > 0 ? '#b91c1c' : 'inherit' }}>{formatXof(r.due)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
