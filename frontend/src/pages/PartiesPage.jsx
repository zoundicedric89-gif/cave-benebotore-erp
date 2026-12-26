import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, formatXof } from '../api/client';
import Modal from '../components/Modal';

export default function PartiesPage() {
  const [tab, setTab] = useState('customers');
  const [customers, setCustomers] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [custModal, setCustModal] = useState(false);
  const [supModal, setSupModal] = useState(false);
  const [custForm, setCustForm] = useState({ name: '', customer_type: 'BAR_MAQUIS', phone: '', address: '', ifu: '', price_tier: 'WHOLESALE', credit_limit_xof: 500000 });
  const [supForm, setSupForm] = useState({ name: '', phone: '', address: '', ifu: '' });
  const [error, setError] = useState('');

  const load = async () => {
    const [c, s] = await Promise.all([api('/api/parties/customers'), api('/api/parties/suppliers')]);
    setCustomers(c.customers);
    setSuppliers(s.suppliers);
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  const createCustomer = async (e) => {
    e.preventDefault();
    try {
      await api('/api/parties/customers', { method: 'POST', body: JSON.stringify(custForm) });
      setCustModal(false);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const createSupplier = async (e) => {
    e.preventDefault();
    try {
      await api('/api/parties/suppliers', { method: 'POST', body: JSON.stringify(supForm) });
      setSupModal(false);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Clients, Crédits & Fournisseurs</h1>
          <p>Suivi des plafonds de crédit, des dettes clients, des emballages dus et des fournisseurs.</p>
        </div>
        <button className="btn btn-primary" onClick={() => (tab === 'customers' ? setCustModal(true) : setSupModal(true))}>
          <Plus size={16} /> {tab === 'customers' ? 'Nouveau client' : 'Nouveau fournisseur'}
        </button>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="tabs">
        <button className={`tab-btn ${tab === 'customers' ? 'active' : ''}`} onClick={() => setTab('customers')}>Clients & Dettes ({customers.length})</button>
        <button className={`tab-btn ${tab === 'suppliers' ? 'active' : ''}`} onClick={() => setTab('suppliers')}>Fournisseurs ({suppliers.length})</button>
      </div>

      {tab === 'customers' ? (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Client</th>
                <th>Type</th>
                <th>Téléphone</th>
                <th className="text-right">Plafond crédit</th>
                <th className="text-right">Dette liquide</th>
                <th className="text-right">Casiers dus</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="mono">{c.code}</td>
                  <td><strong>{c.name}</strong>{c.ifu && <div className="text-muted" style={{ fontSize: 11.5 }}>IFU: {c.ifu}</div>}</td>
                  <td><span className="badge badge-neutral">{c.customer_type}</span></td>
                  <td>{c.phone || '—'}</td>
                  <td className="text-right">{formatXof(c.credit_limit_xof)}</td>
                  <td className="text-right">
                    <strong style={{ color: Number(c.balance_due_xof) > 0 ? '#b91c1c' : '#0f766e' }}>
                      {formatXof(c.balance_due_xof)}
                    </strong>
                  </td>
                  <td className="text-right"><span className="badge badge-warning">{c.net_crates_due || 0}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Fournisseur</th>
                <th>Téléphone</th>
                <th>Adresse</th>
                <th className="text-right">Dette fournisseur</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="mono">{s.code}</td>
                  <td><strong>{s.name}</strong></td>
                  <td>{s.phone || '—'}</td>
                  <td>{s.address || '—'}</td>
                  <td className="text-right"><strong>{formatXof(s.balance_due_xof)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={custModal} onClose={() => setCustModal(false)} title="Nouveau client">
        <form onSubmit={createCustomer}>
          <div className="grid-2">
            <div className="form-group"><label>Nom / Établissement</label><input className="input" value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} required /></div>
            <div className="form-group"><label>Type</label>
              <select className="select" value={custForm.customer_type} onChange={(e) => setCustForm({ ...custForm, customer_type: e.target.value })}>
                <option value="BAR_MAQUIS">Bar / Maquis</option>
                <option value="RESTAURANT">Restaurant</option>
                <option value="GROSSISTE">Grossiste</option>
                <option value="ENTREPRISE">Entreprise</option>
                <option value="PARTICULIER">Particulier</option>
              </select>
            </div>
            <div className="form-group"><label>Téléphone</label><input className="input" value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} /></div>
            <div className="form-group"><label>IFU (optionnel)</label><input className="input" value={custForm.ifu} onChange={(e) => setCustForm({ ...custForm, ifu: e.target.value })} /></div>
            <div className="form-group"><label>Adresse</label><input className="input" value={custForm.address} onChange={(e) => setCustForm({ ...custForm, address: e.target.value })} /></div>
            <div className="form-group"><label>Plafond crédit (FCFA)</label><input type="number" className="input" value={custForm.credit_limit_xof} onChange={(e) => setCustForm({ ...custForm, credit_limit_xof: Number(e.target.value) })} /></div>
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Créer le client</button>
        </form>
      </Modal>

      <Modal open={supModal} onClose={() => setSupModal(false)} title="Nouveau fournisseur">
        <form onSubmit={createSupplier}>
          <div className="form-group"><label>Nom du fournisseur</label><input className="input" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} required /></div>
          <div className="grid-2">
            <div className="form-group"><label>Téléphone</label><input className="input" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} /></div>
            <div className="form-group"><label>IFU</label><input className="input" value={supForm.ifu} onChange={(e) => setSupForm({ ...supForm, ifu: e.target.value })} /></div>
          </div>
          <div className="form-group"><label>Adresse</label><input className="input" value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} /></div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Créer le fournisseur</button>
        </form>
      </Modal>
    </div>
  );
}
