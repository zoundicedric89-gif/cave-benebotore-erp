import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, formatDateTime, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';

export default function PurchasesPage() {
  const { activeCaveId, caves, user, isGlobalViewer } = useAuth();
  const [purchases, setPurchases] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [cashAccounts, setCashAccounts] = useState([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const [form, setForm] = useState({
    cave_id: '',
    supplier_id: '',
    product_id: '',
    unit_mode: 'CASE',
    qty_input: 10,
    unit_cost_xof: '',
    crates_returned: 0,
    extra_cost_xof: 0,
    amount_paid_xof: 0,
    cash_account_id: '',
    supplier_invoice_ref: '',
  });

  const load = async () => {
    const [p, s, prod, ca] = await Promise.all([
      api(`/api/purchases?cave_id=${activeCaveId}`),
      api('/api/parties/suppliers'),
      api('/api/catalog/products'),
      api('/api/treasury/accounts'),
    ]);
    setPurchases(p.purchases);
    setSuppliers(s.suppliers);
    setProducts(prod.products);
    setCashAccounts(ca.accounts);
    setForm((f) => ({
      ...f,
      cave_id: f.cave_id || String(user?.cave_id || caves[0]?.id || ''),
      supplier_id: f.supplier_id || String(s.suppliers[0]?.id || ''),
      product_id: f.product_id || String(prod.products[0]?.id || ''),
      cash_account_id: f.cash_account_id || String(ca.accounts[0]?.id || ''),
    }));
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [activeCaveId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      const prod = products.find((p) => String(p.id) === String(form.product_id));
      const res = await api('/api/purchases', {
        method: 'POST',
        body: JSON.stringify({
          cave_id: Number(form.cave_id),
          supplier_id: Number(form.supplier_id),
          supplier_invoice_ref: form.supplier_invoice_ref,
          extra_cost_xof: Number(form.extra_cost_xof || 0),
          amount_paid_xof: Number(form.amount_paid_xof || 0),
          cash_account_id: form.cash_account_id ? Number(form.cash_account_id) : null,
          items: [
            {
              product_id: Number(form.product_id),
              unit_mode: form.unit_mode,
              qty_input: Number(form.qty_input),
              unit_cost_xof:
                form.unit_cost_xof === '' ? Number(prod?.purchase_price_xof || 0) : Number(form.unit_cost_xof),
              crates_returned: Number(form.crates_returned || 0),
            },
          ],
        }),
      });
      setMsg(res.message);
      setOpen(false);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Achats & Réceptions fournisseurs</h1>
          <p>Chaque réception augmente automatiquement le stock liquide de la cave, met à jour le CMP et les casiers.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setOpen(true)}>
          <Plus size={16} /> Nouvelle réception
        </button>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Numéro</th>
                <th>Date</th>
                <th>Cave</th>
                <th>Fournisseur</th>
                <th className="text-right">Total TTC</th>
                <th className="text-right">Payé</th>
                <th className="text-right">Reste dû</th>
              </tr>
            </thead>
            <tbody>
              {purchases.length === 0 ? (
                <tr><td colSpan={7} className="text-muted">Aucun achat enregistré.</td></tr>
              ) : (
                purchases.map((p) => (
                  <tr key={p.id}>
                    <td className="mono"><strong>{p.purchase_number}</strong></td>
                    <td>{formatDateTime(p.created_at)}</td>
                    <td>{p.cave_name}</td>
                    <td>{p.supplier_name}</td>
                    <td className="text-right"><strong>{formatXof(p.total_ttc_xof)}</strong></td>
                    <td className="text-right">{formatXof(p.amount_paid_xof)}</td>
                    <td className="text-right">{formatXof(p.balance_due_xof)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Réceptionner un achat fournisseur">
        <form onSubmit={handleSubmit}>
          <div className="grid-2">
            <div className="form-group">
              <label>Cave de réception</label>
              <select className="select" value={form.cave_id} onChange={(e) => setForm({ ...form, cave_id: e.target.value })} disabled={!isGlobalViewer}>
                {caves.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Fournisseur</label>
              <select className="select" value={form.supplier_id} onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Produit</label>
              <select className="select" value={form.product_id} onChange={(e) => setForm({ ...form, product_id: e.target.value })}>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.units_per_case} u./casier)</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Quantité reçue (casiers)</label>
              <input type="number" min={1} className="input" value={form.qty_input} onChange={(e) => setForm({ ...form, qty_input: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Prix achat / unité (vide = défaut)</label>
              <input type="number" min={0} className="input" value={form.unit_cost_xof} onChange={(e) => setForm({ ...form, unit_cost_xof: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Casiers vides rendus</label>
              <input type="number" min={0} className="input" value={form.crates_returned} onChange={(e) => setForm({ ...form, crates_returned: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Frais transport (FCFA)</label>
              <input type="number" min={0} className="input" value={form.extra_cost_xof} onChange={(e) => setForm({ ...form, extra_cost_xof: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Montant payé immédiat (FCFA)</label>
              <input type="number" min={0} className="input" value={form.amount_paid_xof} onChange={(e) => setForm({ ...form, amount_paid_xof: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Compte décaissé</label>
              <select className="select" value={form.cash_account_id} onChange={(e) => setForm({ ...form, cash_account_id: e.target.value })}>
                {cashAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Réf. facture fournisseur</label>
              <input className="input" value={form.supplier_invoice_ref} onChange={(e) => setForm({ ...form, supplier_invoice_ref: e.target.value })} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
            Valider réception & Augmenter le stock
          </button>
        </form>
      </Modal>
    </div>
  );
}
