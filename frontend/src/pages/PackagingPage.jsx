import React, { useEffect, useState } from 'react';
import { AlertOctagon, ArrowDownUp } from 'lucide-react';
import { api, formatDateTime, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';

export default function PackagingPage() {
  const { activeCaveId, caves, user, isGlobalViewer } = useAuth();
  const [tab, setTab] = useState('balances');
  const [balances, setBalances] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [movements, setMovements] = useState([]);
  const [packTypes, setPackTypes] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [incModal, setIncModal] = useState(false);
  const [movModal, setMovModal] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const [incForm, setIncForm] = useState({
    cave_id: '',
    packaging_type_id: '',
    incident_type: 'BROKEN',
    quantity: 1,
    customer_id: '',
    charge_to_customer: false,
    cause: '',
    responsible_name: '',
  });

  const [movForm, setMovForm] = useState({
    cave_id: '',
    packaging_type_id: '',
    movement_type: 'CUSTOMER_RETURN',
    quantity: 1,
    customer_id: '',
    note: '',
  });

  const load = async () => {
    const [b, inc, mov, pt, cu] = await Promise.all([
      api(`/api/packaging/balances?cave_id=${activeCaveId}`),
      api(`/api/packaging/incidents?cave_id=${activeCaveId}`),
      api(`/api/packaging/movements?cave_id=${activeCaveId}`),
      api('/api/catalog/packaging-types'),
      api('/api/parties/customers'),
    ]);
    setBalances(b.balances);
    setIncidents(inc.incidents);
    setMovements(mov.movements);
    setPackTypes(pt.packagingTypes);
    setCustomers(cu.customers);
    const defaultCave = String(user?.cave_id || caves[0]?.id || '');
    const defaultPt = String(pt.packagingTypes[0]?.id || '');
    setIncForm((f) => ({ ...f, cave_id: f.cave_id || defaultCave, packaging_type_id: f.packaging_type_id || defaultPt }));
    setMovForm((f) => ({ ...f, cave_id: f.cave_id || defaultCave, packaging_type_id: f.packaging_type_id || defaultPt }));
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [activeCaveId]);

  const submitIncident = async (e) => {
    e.preventDefault();
    try {
      await api('/api/packaging/incidents', {
        method: 'POST',
        body: JSON.stringify({
          ...incForm,
          cave_id: Number(incForm.cave_id),
          packaging_type_id: Number(incForm.packaging_type_id),
          quantity: Number(incForm.quantity),
          customer_id: incForm.customer_id ? Number(incForm.customer_id) : null,
        }),
      });
      setIncModal(false);
      setMsg('Incident emballage (cassé/manquant) enregistré.');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const submitMovement = async (e) => {
    e.preventDefault();
    try {
      await api('/api/packaging/movements', {
        method: 'POST',
        body: JSON.stringify({
          ...movForm,
          cave_id: Number(movForm.cave_id),
          packaging_type_id: Number(movForm.packaging_type_id),
          quantity: Number(movForm.quantity),
          customer_id: movForm.customer_id ? Number(movForm.customer_id) : null,
        }),
      });
      setMovModal(false);
      setMsg('Mouvement emballage enregistré.');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Emballages 12 & 24 trous, cassés & manquants</h1>
          <p>Suivi strictement séparé des liquides : casiers pleins, vides, consignés clients, casses et pertes.</p>
        </div>
        <div className="flex-row">
          <button className="btn btn-secondary" onClick={() => setMovModal(true)}>
            <ArrowDownUp size={15} /> Retour / Mouvement casiers
          </button>
          <button className="btn btn-danger" onClick={() => setIncModal(true)}>
            <AlertOctagon size={15} /> Déclarer cassé / manquant
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      <div className="tabs">
        <button className={`tab-btn ${tab === 'balances' ? 'active' : ''}`} onClick={() => setTab('balances')}>Soldes par cave</button>
        <button className={`tab-btn ${tab === 'incidents' ? 'active' : ''}`} onClick={() => setTab('incidents')}>Cassés & manquants ({incidents.length})</button>
        <button className={`tab-btn ${tab === 'movements' ? 'active' : ''}`} onClick={() => setTab('movements')}>Historique mouvements</button>
      </div>

      {tab === 'balances' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Cave</th>
                <th>Emballage</th>
                <th className="text-right">Vides dispo</th>
                <th className="text-right">Pleins en cave</th>
                <th className="text-right">Chez clients</th>
                <th className="text-right">Cassés</th>
                <th className="text-right">Manquants</th>
                <th className="text-right">Caution unitaire</th>
              </tr>
            </thead>
            <tbody>
              {balances.map((b) => (
                <tr key={b.id}>
                  <td><span className="badge badge-brand">{b.cave_name}</span></td>
                  <td><strong>{b.packaging_name}</strong></td>
                  <td className="text-right"><strong style={{ color: '#0f766e' }}>{b.qty_empty}</strong></td>
                  <td className="text-right">{b.qty_full_in_use}</td>
                  <td className="text-right"><span className="badge badge-warning">{b.qty_with_customers}</span></td>
                  <td className="text-right"><span className="badge badge-danger">{b.qty_broken}</span></td>
                  <td className="text-right"><span className="badge badge-danger">{b.qty_missing}</span></td>
                  <td className="text-right">{formatXof(b.default_deposit_xof)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'incidents' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>N°</th>
                <th>Date</th>
                <th>Cave</th>
                <th>Emballage</th>
                <th>Type</th>
                <th className="text-right">Qté</th>
                <th className="text-right">Valeur est.</th>
                <th>Cause / Statut</th>
              </tr>
            </thead>
            <tbody>
              {incidents.length === 0 ? (
                <tr><td colSpan={8} className="text-muted">Aucun emballage cassé ou manquant déclaré.</td></tr>
              ) : (
                incidents.map((i) => (
                  <tr key={i.id}>
                    <td className="mono">{i.incident_number}</td>
                    <td>{formatDateTime(i.created_at)}</td>
                    <td>{i.cave_name}</td>
                    <td><strong>{i.packaging_name}</strong></td>
                    <td>
                      <span className={`badge ${i.incident_type === 'BROKEN' ? 'badge-danger' : 'badge-warning'}`}>
                        {i.incident_type === 'BROKEN' ? 'Cassé' : 'Manquant'}
                      </span>
                    </td>
                    <td className="text-right">{i.quantity}</td>
                    <td className="text-right">{formatXof(i.estimated_value_xof)}</td>
                    <td>{i.cause || '—'} · <span className="badge badge-neutral">{i.status}</span></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'movements' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Cave</th>
                <th>Emballage</th>
                <th>Mouvement</th>
                <th className="text-right">Qté</th>
                <th>Tiers</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id}>
                  <td>{formatDateTime(m.created_at)}</td>
                  <td>{m.cave_name}</td>
                  <td>{m.packaging_name}</td>
                  <td><span className="badge badge-info">{m.movement_type}</span></td>
                  <td className="text-right"><strong>{m.qty_delta}</strong></td>
                  <td>{m.customer_name || m.supplier_name || '—'}</td>
                  <td>{m.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={movModal} onClose={() => setMovModal(false)} title="Retour / Sortie d'emballages">
        <form onSubmit={submitMovement}>
          <div className="grid-2">
            <div className="form-group">
              <label>Cave</label>
              <select className="select" value={movForm.cave_id} onChange={(e) => setMovForm({ ...movForm, cave_id: e.target.value })} disabled={!isGlobalViewer}>
                {caves.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Type d'emballage</label>
              <select className="select" value={movForm.packaging_type_id} onChange={(e) => setMovForm({ ...movForm, packaging_type_id: e.target.value })}>
                {packTypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Opération</label>
              <select className="select" value={movForm.movement_type} onChange={(e) => setMovForm({ ...movForm, movement_type: e.target.value })}>
                <option value="CUSTOMER_RETURN">Retour vides client</option>
                <option value="CUSTOMER_OUT">Sortie consigne client</option>
                <option value="SUPPLIER_RETURN">Retour vides fournisseur</option>
                <option value="EMPTY_PURCHASE">Achat / entrée emballages vides</option>
              </select>
            </div>
            <div className="form-group">
              <label>Quantité</label>
              <input type="number" min={1} className="input" value={movForm.quantity} onChange={(e) => setMovForm({ ...movForm, quantity: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label>Client (optionnel)</label>
            <select className="select" value={movForm.customer_id} onChange={(e) => setMovForm({ ...movForm, customer_id: e.target.value })}>
              <option value="">—</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label>Note</label>
            <input className="input" value={movForm.note} onChange={(e) => setMovForm({ ...movForm, note: e.target.value })} />
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Enregistrer mouvement</button>
        </form>
      </Modal>

      <Modal open={incModal} onClose={() => setIncModal(false)} title="Déclarer des emballages cassés ou manquants">
        <form onSubmit={submitIncident}>
          <div className="grid-2">
            <div className="form-group">
              <label>Cave</label>
              <select className="select" value={incForm.cave_id} onChange={(e) => setIncForm({ ...incForm, cave_id: e.target.value })} disabled={!isGlobalViewer}>
                {caves.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Emballage</label>
              <select className="select" value={incForm.packaging_type_id} onChange={(e) => setIncForm({ ...incForm, packaging_type_id: e.target.value })}>
                {packTypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Type d'incident</label>
              <select className="select" value={incForm.incident_type} onChange={(e) => setIncForm({ ...incForm, incident_type: e.target.value })}>
                <option value="BROKEN">Cassé</option>
                <option value="MISSING">Manquant / perdu</option>
              </select>
            </div>
            <div className="form-group">
              <label>Quantité</label>
              <input type="number" min={1} className="input" value={incForm.quantity} onChange={(e) => setIncForm({ ...incForm, quantity: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label>Client concerné (si refacturation)</label>
            <select className="select" value={incForm.customer_id} onChange={(e) => setIncForm({ ...incForm, customer_id: e.target.value })}>
              <option value="">Interne / cave</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          {incForm.customer_id && (
            <label className="flex-row mb-2" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={incForm.charge_to_customer} onChange={(e) => setIncForm({ ...incForm, charge_to_customer: e.target.checked })} />
              <span>Refacturer automatiquement la valeur à la dette client</span>
            </label>
          )}
          <div className="form-group">
            <label>Cause / Circonstances</label>
            <input className="input" placeholder="Ex : Chute lors du déchargement" value={incForm.cause} onChange={(e) => setIncForm({ ...incForm, cause: e.target.value })} required />
          </div>
          <button type="submit" className="btn btn-danger" style={{ width: '100%' }}>Valider la déclaration</button>
        </form>
      </Modal>
    </div>
  );
}
