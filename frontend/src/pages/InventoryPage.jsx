import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, ClipboardCheck } from 'lucide-react';
import { api, formatDateTime, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';

export default function InventoryPage() {
  const { activeCaveId, caves, isGlobalViewer } = useAuth();
  const [tab, setTab] = useState('balances');
  const [balances, setBalances] = useState([]);
  const [movements, setMovements] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [products, setProducts] = useState([]);
  const [adjustModal, setAdjustModal] = useState(null);
  const [counted, setCounted] = useState('');
  const [adjNote, setAdjNote] = useState('');
  const [trModal, setTrModal] = useState(false);
  const [trForm, setTrForm] = useState({ source_cave_id: '', dest_cave_id: '', product_id: '', qty_units: 12, note: '' });
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [b, m, t, p] = await Promise.all([
      api(`/api/inventory/balances?cave_id=${activeCaveId}`),
      api(`/api/inventory/movements?cave_id=${activeCaveId}`),
      api('/api/caves/transfers'),
      api('/api/catalog/products'),
    ]);
    setBalances(b.balances);
    setMovements(m.movements);
    setTransfers(t.transfers);
    setProducts(p.products);
    if (!trForm.source_cave_id && caves[0]) {
      setTrForm((f) => ({
        ...f,
        source_cave_id: String(caves[0].id),
        dest_cave_id: String(caves[1]?.id || caves[0].id),
        product_id: String(p.products[0]?.id || ''),
      }));
    }
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [activeCaveId]);

  const submitAdjust = async (e) => {
    e.preventDefault();
    try {
      await api('/api/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          cave_id: adjustModal.cave_id,
          product_id: adjustModal.product_id,
          counted_units: Number(counted),
          note: adjNote,
        }),
      });
      setAdjustModal(null);
      setMsg('Inventaire ajusté et tracé.');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const submitTransfer = async (e) => {
    e.preventDefault();
    try {
      await api('/api/caves/transfers', {
        method: 'POST',
        body: JSON.stringify({
          source_cave_id: Number(trForm.source_cave_id),
          dest_cave_id: Number(trForm.dest_cave_id),
          note: trForm.note,
          items: [{ product_id: Number(trForm.product_id), qty_units: Number(trForm.qty_units) }],
        }),
      });
      setTrModal(false);
      setMsg('Transfert inter-caves expédié.');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const receiveTransfer = async (id) => {
    try {
      await api(`/api/caves/transfers/${id}/receive`, { method: 'POST', body: JSON.stringify({}) });
      setMsg('Transfert réceptionné et stock crédité.');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Stocks par cave & Transferts</h1>
          <p>Chaque cave dispose de son propre stock liquide isolé avec mouvements immuables et transferts double validation.</p>
        </div>
        {isGlobalViewer && caves.length > 1 && (
          <button className="btn btn-primary" onClick={() => setTrModal(true)}>
            <ArrowLeftRight size={16} /> Nouveau transfert inter-caves
          </button>
        )}
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      <div className="tabs">
        <button className={`tab-btn ${tab === 'balances' ? 'active' : ''}`} onClick={() => setTab('balances')}>Stocks actuels</button>
        <button className={`tab-btn ${tab === 'transfers' ? 'active' : ''}`} onClick={() => setTab('transfers')}>Transferts inter-caves ({transfers.length})</button>
        <button className={`tab-btn ${tab === 'movements' ? 'active' : ''}`} onClick={() => setTab('movements')}>Journal des mouvements</button>
      </div>

      {tab === 'balances' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Cave</th>
                <th>Produit</th>
                <th className="text-right">Quantité (unités)</th>
                <th className="text-right">Équiv. casiers</th>
                <th className="text-right">CMP</th>
                <th className="text-right">Valeur</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {balances.map((b) => (
                <tr key={b.id}>
                  <td><span className="badge badge-brand">{b.cave_name}</span></td>
                  <td><strong>{b.product_name}</strong> <span className="mono text-muted">({b.sku})</span></td>
                  <td className="text-right">
                    <span className={`badge ${Number(b.qty_units) <= Number(b.min_stock_units) ? 'badge-danger' : 'badge-success'}`}>
                      {b.qty_units} u.
                    </span>
                  </td>
                  <td className="text-right">{Math.floor(Number(b.qty_units) / Number(b.units_per_case || 1))} cas.</td>
                  <td className="text-right">{formatXof(b.avg_cost_xof)}</td>
                  <td className="text-right"><strong>{formatXof(Number(b.qty_units) * Number(b.avg_cost_xof))}</strong></td>
                  <td>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setAdjustModal(b);
                        setCounted(String(b.qty_units));
                        setAdjNote('');
                      }}
                    >
                      <ClipboardCheck size={14} /> Inventaire
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'transfers' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Numéro</th>
                <th>Origine → Destination</th>
                <th>Articles</th>
                <th>Statut</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {transfers.length === 0 ? (
                <tr><td colSpan={5} className="text-muted">Aucun transfert enregistré.</td></tr>
              ) : (
                transfers.map((t) => (
                  <tr key={t.id}>
                    <td className="mono"><strong>{t.transfer_number}</strong></td>
                    <td>{t.source_cave_name} → <strong>{t.dest_cave_name}</strong></td>
                    <td>{t.items.map((i) => `${i.qty_units_sent} u. ${i.product_name}`).join(', ')}</td>
                    <td>
                      <span className={`badge ${t.status === 'RECEIVED' ? 'badge-success' : 'badge-warning'}`}>
                        {t.status === 'RECEIVED' ? 'Réceptionné' : 'En transit'}
                      </span>
                    </td>
                    <td>
                      {t.status === 'IN_TRANSIT' && (
                        <button className="btn btn-success btn-sm" onClick={() => receiveTransfer(t.id)}>
                          Valider réception
                        </button>
                      )}
                    </td>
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
                <th>Produit</th>
                <th>Type</th>
                <th className="text-right">Variation</th>
                <th className="text-right">Solde après</th>
                <th>Note / Par</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id}>
                  <td>{formatDateTime(m.created_at)}</td>
                  <td>{m.cave_name}</td>
                  <td><strong>{m.product_name}</strong></td>
                  <td><span className="badge badge-info">{m.movement_type}</span></td>
                  <td className="text-right" style={{ color: Number(m.qty_units_delta) >= 0 ? '#0f766e' : '#b91c1c', fontWeight: 700 }}>
                    {Number(m.qty_units_delta) >= 0 ? '+' : ''}{m.qty_units_delta}
                  </td>
                  <td className="text-right">{m.balance_after_units}</td>
                  <td>{m.note} <span className="text-muted">({m.user_name || 'Système'})</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={Boolean(adjustModal)} onClose={() => setAdjustModal(null)} title={`Inventaire physique — ${adjustModal?.product_name || ''}`}>
        <form onSubmit={submitAdjust}>
          <div className="form-group">
            <label>Quantité comptée réellement (unités)</label>
            <input type="number" min={0} className="input" value={counted} onChange={(e) => setCounted(e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Motif obligatoire</label>
            <input className="input" placeholder="Ex : Inventaire mensuel / écart constaté" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} required />
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Enregistrer ajustement</button>
        </form>
      </Modal>

      <Modal open={trModal} onClose={() => setTrModal(false)} title="Expédier un transfert inter-caves">
        <form onSubmit={submitTransfer}>
          <div className="grid-2">
            <div className="form-group">
              <label>Cave source</label>
              <select className="select" value={trForm.source_cave_id} onChange={(e) => setTrForm({ ...trForm, source_cave_id: e.target.value })}>
                {caves.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Cave destination</label>
              <select className="select" value={trForm.dest_cave_id} onChange={(e) => setTrForm({ ...trForm, dest_cave_id: e.target.value })}>
                {caves.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Produit</label>
              <select className="select" value={trForm.product_id} onChange={(e) => setTrForm({ ...trForm, product_id: e.target.value })}>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Quantité (unités)</label>
              <input type="number" min={1} className="input" value={trForm.qty_units} onChange={(e) => setTrForm({ ...trForm, qty_units: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label>Observation / chauffeur</label>
            <input className="input" value={trForm.note} onChange={(e) => setTrForm({ ...trForm, note: e.target.value })} />
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Expédier le transfert</button>
        </form>
      </Modal>
    </div>
  );
}
