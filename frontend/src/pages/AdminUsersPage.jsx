import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Copy,
  Radio,
  PowerOff,
  Download,
  Building2,
  Check,
  Ban,
} from 'lucide-react';
import { api, formatDateTime, getToken } from '../api/client';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';

export default function AdminUsersPage() {
  const { user, caves, reload } = useAuth();
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [tab, setTab] = useState('users');
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [caveModal, setCaveModal] = useState(false);
  const [caveForm, setCaveForm] = useState({ code: '', name: '', city: 'Ouagadougou', address: '', phone: '' });
  const [edits, setEdits] = useState({});

  const registerLink = `${window.location.origin}/register`;

  const load = async () => {
    const [u, s] = await Promise.all([api('/api/admin/users'), api('/api/admin/sessions')]);
    setUsers(u.users);
    setRoles(u.assignableRoles);
    setSessions(s.sessions);
    const map = {};
    for (const item of u.users) {
      map[item.id] = {
        role: item.status === 'PENDING' ? item.requested_role || 'CASHIER' : item.role,
        cave_id: item.cave_id ? String(item.cave_id) : '',
      };
    }
    setEdits(map);
  };

  useEffect(() => {
    if (user?.isOwner) {
      load().catch((e) => setError(e.message));
    }
  }, [user]);

  if (!user?.isOwner) {
    return (
      <div className="alert alert-danger">
        Accès strictement réservé au Propriétaire / Directeur Général.
      </div>
    );
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(registerLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('Copiez ce lien d\'inscription :', registerLink);
    }
  };

  const updateAccount = async (targetUser, newStatus) => {
    setError('');
    setMsg('');
    const edit = edits[targetUser.id] || {};
    try {
      await api(`/api/admin/users/${targetUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: newStatus,
          role: edit.role || targetUser.role,
          cave_id: edit.cave_id ? Number(edit.cave_id) : null,
        }),
      });
      setMsg(`Compte de ${targetUser.full_name} mis à jour (${newStatus}).`);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const revokeSession = async (sessionId) => {
    try {
      const res = await api(`/api/admin/sessions/${sessionId}/revoke`, { method: 'POST' });
      setMsg(res.message);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const downloadBackup = async () => {
    const base = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
    const res = await fetch(`${base}/api/admin/backup/export`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!res.ok) return setError('Échec de la sauvegarde.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup_cave_benebotore_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const createCave = async (e) => {
    e.preventDefault();
    try {
      await api('/api/caves', { method: 'POST', body: JSON.stringify(caveForm) });
      setCaveModal(false);
      setMsg('Nouvelle cave créée avec synchronisation automatique du catalogue.');
      await reload();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1><ShieldCheck size={22} style={{ verticalAlign: -4, marginRight: 6 }} />Espace Propriétaire / Directeur Général</h1>
          <p>Seul vous pouvez valider les employés inscrits, attribuer les rôles/caves et surveiller les sessions connectées en direct.</p>
        </div>
        <div className="flex-row">
          <button className="btn btn-secondary" onClick={() => setCaveModal(true)}>
            <Building2 size={15} /> + Ajouter une cave
          </button>
          <button className="btn btn-gold" onClick={downloadBackup}>
            <Download size={15} /> Sauvegarde JSON
          </button>
        </div>
      </div>

      <div className="card mb-3" style={{ background: 'linear-gradient(120deg, #fffaf0, #fff)' }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>
          Lien public d'inscription pour vos employés
        </div>
        <div className="text-muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
          Toute personne disposant de ce lien peut créer une demande de compte. <strong>Aucun accès</strong> ne lui est accordé tant que vous ne cliquez pas sur « Valider ».
        </div>
        <div className="flex-row">
          <input className="input mono" value={registerLink} readOnly style={{ flex: 1 }} />
          <button className="btn btn-primary" onClick={copyLink}>
            <Copy size={15} /> {copied ? 'Lien copié !' : 'Copier le lien'}
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      <div className="tabs">
        <button className={`tab-btn ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
          Comptes & Validations ({users.length})
        </button>
        <button className={`tab-btn ${tab === 'sessions' ? 'active' : ''}`} onClick={() => setTab('sessions')}>
          <Radio size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
          Comptes connectés en direct ({sessions.length})
        </button>
      </div>

      {tab === 'users' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Utilisateur</th>
                <th>Statut</th>
                <th>Rôle attribué</th>
                <th>Cave affectée</th>
                <th>En ligne</th>
                <th>Actions DG</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isOwnerRow = u.role === 'OWNER_DIRECTOR';
                const edit = edits[u.id] || { role: u.role, cave_id: '' };
                return (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.full_name}</strong>
                      <div className="text-muted" style={{ fontSize: 11.5 }}>{u.email} {u.phone ? `· ${u.phone}` : ''}</div>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          u.status === 'ACTIVE'
                            ? 'badge-success'
                            : u.status === 'PENDING'
                            ? 'badge-warning'
                            : 'badge-danger'
                        }`}
                      >
                        {u.status === 'ACTIVE' ? 'Actif' : u.status === 'PENDING' ? 'En attente' : u.status}
                      </span>
                    </td>
                    <td>
                      {isOwnerRow ? (
                        <span className="badge badge-gold">Propriétaire / DG (Unique)</span>
                      ) : (
                        <select
                          className="select"
                          style={{ minWidth: 165 }}
                          value={edit.role}
                          onChange={(e) => setEdits({ ...edits, [u.id]: { ...edit, role: e.target.value } })}
                        >
                          {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                        </select>
                      )}
                    </td>
                    <td>
                      {isOwnerRow ? (
                        <span className="badge badge-brand">Toutes les caves</span>
                      ) : (
                        <select
                          className="select"
                          style={{ minWidth: 165 }}
                          value={edit.cave_id}
                          onChange={(e) => setEdits({ ...edits, [u.id]: { ...edit, cave_id: e.target.value } })}
                        >
                          <option value="">Siège / Global</option>
                          {caves.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                        </select>
                      )}
                    </td>
                    <td>
                      {u.active_sessions > 0 ? (
                        <span className="badge badge-success"><Radio size={11} /> {u.active_sessions}</span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td>
                      {!isOwnerRow && (
                        <div className="flex-row" style={{ gap: 6 }}>
                          <button className="btn btn-success btn-sm" onClick={() => updateAccount(u, 'ACTIVE')}>
                            <Check size={13} /> {u.status === 'PENDING' ? 'Valider' : 'Enregistrer'}
                          </button>
                          {u.status !== 'SUSPENDED' && (
                            <button className="btn btn-danger btn-sm" onClick={() => updateAccount(u, 'SUSPENDED')}>
                              <Ban size={13} /> Suspendre
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'sessions' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Utilisateur</th>
                <th>Rôle / Cave</th>
                <th>Appareil</th>
                <th>Adresse IP</th>
                <th>Connecté le</th>
                <th>Dernière activité</th>
                <th>Contrôle</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td><strong>{s.full_name}</strong><div className="text-muted" style={{ fontSize: 11.5 }}>{s.email}</div></td>
                  <td>{s.role_label}<div className="text-muted" style={{ fontSize: 11.5 }}>{s.cave_name || 'Toutes les caves'}</div></td>
                  <td>{s.device_label}</td>
                  <td className="mono">{s.ip_address || '—'}</td>
                  <td>{formatDateTime(s.created_at)}</td>
                  <td>{formatDateTime(s.last_seen_at)}</td>
                  <td>
                    <button className="btn btn-danger btn-sm" onClick={() => revokeSession(s.id)}>
                      <PowerOff size={13} /> Déconnecter
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={caveModal} onClose={() => setCaveModal(false)} title="Ajouter une nouvelle cave">
        <form onSubmit={createCave}>
          <div className="grid-2">
            <div className="form-group"><label>Code (ex: CAVE4)</label><input className="input" value={caveForm.code} onChange={(e) => setCaveForm({ ...caveForm, code: e.target.value })} required /></div>
            <div className="form-group"><label>Ville</label><input className="input" value={caveForm.city} onChange={(e) => setCaveForm({ ...caveForm, city: e.target.value })} /></div>
          </div>
          <div className="form-group"><label>Nom de la cave</label><input className="input" value={caveForm.name} onChange={(e) => setCaveForm({ ...caveForm, name: e.target.value })} required /></div>
          <div className="form-group"><label>Adresse</label><input className="input" value={caveForm.address} onChange={(e) => setCaveForm({ ...caveForm, address: e.target.value })} /></div>
          <div className="form-group"><label>Téléphone</label><input className="input" value={caveForm.phone} onChange={(e) => setCaveForm({ ...caveForm, phone: e.target.value })} /></div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Créer & synchroniser le catalogue</button>
        </form>
      </Modal>
    </div>
  );
}
