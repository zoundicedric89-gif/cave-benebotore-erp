import React, { useEffect, useState } from 'react';
import { api, formatDateTime } from '../api/client';

export default function AuditPage() {
  const [logs, setLogs] = useState([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    api(`/api/admin/audit-logs?search=${encodeURIComponent(search)}`)
      .then((d) => setLogs(d.logs))
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Historique complet des opérations (Audit immuable)</h1>
          <p>Traçabilité en lecture seule de toutes les ventes, achats, connexions, validations et modifications sensibles.</p>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card">
        <div className="flex-row mb-2">
          <input
            className="input"
            style={{ maxWidth: 320 }}
            placeholder="Filtrer par utilisateur ou mot-clé…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="btn btn-secondary" onClick={load}>Filtrer</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Date & heure</th><th>Utilisateur</th><th>Action</th><th>Cave</th><th>Détails</th><th>IP</th></tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(l.created_at)}</td>
                  <td><strong>{l.user_name}</strong><div className="text-muted" style={{ fontSize: 11 }}>{l.user_role}</div></td>
                  <td><span className="badge badge-info">{l.action}</span></td>
                  <td>{l.cave_name || 'Global'}</td>
                  <td>{l.summary}</td>
                  <td className="mono">{l.ip_address || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
