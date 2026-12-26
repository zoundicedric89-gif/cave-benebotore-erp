import React, { useEffect, useState } from 'react';
import { Wallet, Plus, Lock } from 'lucide-react';
import { api, formatDateTime, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';

export default function TreasuryPage() {
  const { activeCaveId, caves, user } = useAuth();
  const [accounts, setAccounts] = useState([]);
  const [payments, setPayments] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [closings, setClosings] = useState([]);
  const [tab, setTab] = useState('payments');
  const [expModal, setExpModal] = useState(false);
  const [closeModal, setCloseModal] = useState(null);
  const [counted, setCounted] = useState('');
  const [expForm, setExpForm] = useState({ cave_id: '', cash_account_id: '', category: 'Carburant / Livraison', description: '', amount_xof: 0 });
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [a, p, e, cl] = await Promise.all([
      api(`/api/treasury/accounts?cave_id=${activeCaveId}`),
      api(`/api/treasury/payments?cave_id=${activeCaveId}`),
      api(`/api/treasury/expenses?cave_id=${activeCaveId}`),
      api('/api/treasury/closings'),
    ]);
    setAccounts(a.accounts);
    setPayments(p.payments);
    setExpenses(e.expenses);
    setClosings(cl.closings);
    setExpForm((f) => ({
      ...f,
      cave_id: f.cave_id || String(user?.cave_id || caves[0]?.id || ''),
      cash_account_id: f.cash_account_id || String(a.accounts[0]?.id || ''),
    }));
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [activeCaveId]);

  const submitExpense = async (e) => {
    e.preventDefault();
    try {
      await api('/api/treasury/expenses', {
        method: 'POST',
        body: JSON.stringify({ ...expForm, cave_id: Number(expForm.cave_id), cash_account_id: Number(expForm.cash_account_id), amount_xof: Number(expForm.amount_xof) }),
      });
      setExpModal(false);
      setMsg('Dépense enregistrée et caisse mise à jour.');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const submitClosing = async (e) => {
    e.preventDefault();
    try {
      await api('/api/treasury/closings', {
        method: 'POST',
        body: JSON.stringify({
          cave_id: closeModal.cave_id || user?.cave_id || caves[0]?.id,
          cash_account_id: closeModal.id,
          counted_balance_xof: Number(counted),
          note: 'Clôture Z journalière',
        }),
      });
      setCloseModal(null);
      setMsg('Clôture Z de caisse enregistrée.');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Trésorerie, Caisses & Paiements</h1>
          <p>Espèces par cave, banques, Orange Money, Moov Money, Wave, dépenses et clôture Z.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setExpModal(true)}>
          <Plus size={16} /> Enregistrer une dépense
        </button>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      <div className="kpi-grid">
        {accounts.map((a) => (
          <div className="kpi-card" key={a.id}>
            <div>
              <div className="kpi-label">{a.account_type} · {a.provider || '—'}</div>
              <div className="kpi-value" style={{ fontSize: 19 }}>{formatXof(a.balance_xof)}</div>
              <div className="kpi-sub">{a.name}</div>
              {a.account_type === 'CASH' && (
                <button
                  className="btn btn-secondary btn-sm mt-1"
                  onClick={() => {
                    setCloseModal(a);
                    setCounted(String(a.balance_xof));
                  }}
                >
                  <Lock size={12} /> Clôture Z
                </button>
              )}
            </div>
            <div className="kpi-icon" style={{ background: '#e6f5f3', color: '#0f766e' }}>
              <Wallet size={18} />
            </div>
          </div>
        ))}
      </div>

      <div className="tabs">
        <button className={`tab-btn ${tab === 'payments' ? 'active' : ''}`} onClick={() => setTab('payments')}>Paiements & Reçus</button>
        <button className={`tab-btn ${tab === 'expenses' ? 'active' : ''}`} onClick={() => setTab('expenses')}>Dépenses</button>
        <button className={`tab-btn ${tab === 'closings' ? 'active' : ''}`} onClick={() => setTab('closings')}>Clôtures Z ({closings.length})</button>
      </div>

      {tab === 'payments' && (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr><th>Reçu</th><th>Date</th><th>Sens</th><th>Compte</th><th>Tiers</th><th>Mode</th><th className="text-right">Montant</th></tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.receipt_number}</td>
                  <td>{formatDateTime(p.created_at)}</td>
                  <td><span className={`badge ${p.direction === 'IN' ? 'badge-success' : 'badge-danger'}`}>{p.direction === 'IN' ? 'Entrée' : 'Sortie'}</span></td>
                  <td>{p.account_name}</td>
                  <td>{p.customer_name || p.supplier_name || '—'}</td>
                  <td>{p.payment_method}</td>
                  <td className="text-right"><strong>{formatXof(p.amount_xof)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'expenses' && (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>N°</th><th>Date</th><th>Cave</th><th>Catégorie</th><th>Description</th><th className="text-right">Montant</th></tr></thead>
            <tbody>
              {expenses.length === 0 ? (
                <tr><td colSpan={6} className="text-muted">Aucune dépense enregistrée.</td></tr>
              ) : (
                expenses.map((e) => (
                  <tr key={e.id}>
                    <td className="mono">{e.expense_number}</td>
                    <td>{formatDateTime(e.created_at)}</td>
                    <td>{e.cave_name}</td>
                    <td><span className="badge badge-neutral">{e.category}</span></td>
                    <td>{e.description}</td>
                    <td className="text-right"><strong>{formatXof(e.amount_xof)}</strong></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'closings' && (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Caisse</th><th className="text-right">Attendu</th><th className="text-right">Compté</th><th className="text-right">Écart</th><th>Par</th></tr></thead>
            <tbody>
              {closings.map((c) => (
                <tr key={c.id}>
                  <td>{formatDateTime(c.created_at)}</td>
                  <td>{c.account_name}</td>
                  <td className="text-right">{formatXof(c.expected_balance_xof)}</td>
                  <td className="text-right">{formatXof(c.counted_balance_xof)}</td>
                  <td className="text-right"><span className={`badge ${Number(c.variance_xof) === 0 ? 'badge-success' : 'badge-danger'}`}>{formatXof(c.variance_xof)}</span></td>
                  <td>{c.closed_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={expModal} onClose={() => setExpModal(false)} title="Nouvelle dépense">
        <form onSubmit={submitExpense}>
          <div className="grid-2">
            <div className="form-group"><label>Cave</label>
              <select className="select" value={expForm.cave_id} onChange={(e) => setExpForm({ ...expForm, cave_id: e.target.value })}>
                {caves.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="form-group"><label>Caisse / Compte</label>
              <select className="select" value={expForm.cash_account_id} onChange={(e) => setExpForm({ ...expForm, cash_account_id: e.target.value })}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid-2">
            <div className="form-group"><label>Catégorie</label><input className="input" value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} /></div>
            <div className="form-group"><label>Montant (FCFA)</label><input type="number" min={1} className="input" value={expForm.amount_xof} onChange={(e) => setExpForm({ ...expForm, amount_xof: e.target.value })} required /></div>
          </div>
          <div className="form-group"><label>Description</label><input className="input" value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} required /></div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Valider la dépense</button>
        </form>
      </Modal>

      <Modal open={Boolean(closeModal)} onClose={() => setCloseModal(null)} title={`Clôture Z — ${closeModal?.name || ''}`}>
        <form onSubmit={submitClosing}>
          <p className="text-muted">Solde théorique attendu : <strong>{formatXof(closeModal?.balance_xof)}</strong></p>
          <div className="form-group"><label>Montant physique compté (FCFA)</label><input type="number" className="input" value={counted} onChange={(e) => setCounted(e.target.value)} required /></div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Enregistrer clôture Z</button>
        </form>
      </Modal>
    </div>
  );
}
