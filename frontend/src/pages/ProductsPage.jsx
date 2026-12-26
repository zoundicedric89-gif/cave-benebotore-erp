import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { api, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';

export default function ProductsPage() {
  const { activeCaveId, user } = useAuth();
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [packs, setPacks] = useState([]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({
    sku: '',
    name: '',
    brand: '',
    category_id: '',
    volume_cl: 65,
    alcohol_degree: 0,
    is_alcoholic: false,
    default_packaging_id: '',
    units_per_case: 12,
    purchase_price_xof: 0,
    wholesale_price_xof: 0,
    retail_price_xof: 0,
    min_stock_units: 24,
    initial_stock_units: 0,
  });

  const canCreate = user?.isOwner || user?.role === 'ADMIN';

  const load = async () => {
    const [p, c, pk] = await Promise.all([
      api(`/api/catalog/products?cave_id=${activeCaveId}&search=${encodeURIComponent(search)}`),
      api('/api/catalog/categories'),
      api('/api/catalog/packaging-types'),
    ]);
    setProducts(p.products);
    setCategories(c.categories);
    setPacks(pk.packagingTypes);
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [activeCaveId]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      const res = await api('/api/catalog/products', {
        method: 'POST',
        body: JSON.stringify(form),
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
          <h1>Catalogue des produits (Global & Synchronisé)</h1>
          <p>Tout produit enregistré par la Direction apparaît instantanément sur tous les comptes et dans toutes les caves.</p>
        </div>
        {canCreate && (
          <button className="btn btn-primary" onClick={() => setOpen(true)}>
            <Plus size={16} /> Nouveau produit global
          </button>
        )}
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      <div className="card">
        <div className="flex-row mb-2">
          <input
            className="input"
            style={{ maxWidth: 340 }}
            placeholder="Rechercher produit, référence, marque…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="btn btn-secondary" onClick={load}>
            <RefreshCw size={15} /> Actualiser
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Réf.</th>
                <th>Produit</th>
                <th>Catégorie</th>
                <th>Emballage</th>
                <th className="text-right">Achat</th>
                <th className="text-right">Gros</th>
                <th className="text-right">Détail</th>
                <th className="text-right">Stock dispo</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.sku}</td>
                  <td>
                    <strong>{p.name}</strong>
                    <div className="text-muted" style={{ fontSize: 11.5 }}>
                      {p.brand} · {p.volume_cl}cl {p.is_alcoholic ? `· ${p.alcohol_degree}°` : ''}
                    </div>
                  </td>
                  <td><span className="badge badge-neutral">{p.category_name || '—'}</span></td>
                  <td>{p.packaging_name || '—'} ({p.units_per_case} u.)</td>
                  <td className="text-right">{formatXof(p.purchase_price_xof)}</td>
                  <td className="text-right"><strong>{formatXof(p.wholesale_price_xof)}</strong></td>
                  <td className="text-right">{formatXof(p.retail_price_xof)}</td>
                  <td className="text-right">
                    <span className={`badge ${Number(p.stock_units) <= Number(p.min_stock_units) ? 'badge-danger' : 'badge-success'}`}>
                      {p.stock_units} u.
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Ajouter un produit global (visible partout)">
        <form onSubmit={handleCreate}>
          <div className="grid-2">
            <div className="form-group">
              <label>Référence (SKU)</label>
              <input className="input" placeholder="EX: FANTA-33" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} required />
            </div>
            <div className="form-group">
              <label>Nom du produit</label>
              <input className="input" placeholder="Ex : Fanta Orange 33cl" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </div>
            <div className="form-group">
              <label>Marque</label>
              <input className="input" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Catégorie</label>
              <select className="select" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
                <option value="">Choisir…</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Type d'emballage</label>
              <select className="select" value={form.default_packaging_id} onChange={(e) => setForm({ ...form, default_packaging_id: e.target.value })}>
                <option value="">Aucun</option>
                {packs.map((pk) => <option key={pk.id} value={pk.id}>{pk.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Unités par casier (12 ou 24)</label>
              <input type="number" className="input" value={form.units_per_case} onChange={(e) => setForm({ ...form, units_per_case: Number(e.target.value) })} />
            </div>
            <div className="form-group">
              <label>Prix d'achat / unité (FCFA)</label>
              <input type="number" className="input" value={form.purchase_price_xof} onChange={(e) => setForm({ ...form, purchase_price_xof: Number(e.target.value) })} />
            </div>
            <div className="form-group">
              <label>Prix de gros / unité (FCFA)</label>
              <input type="number" className="input" value={form.wholesale_price_xof} onChange={(e) => setForm({ ...form, wholesale_price_xof: Number(e.target.value) })} />
            </div>
            <div className="form-group">
              <label>Prix détail / unité (FCFA)</label>
              <input type="number" className="input" value={form.retail_price_xof} onChange={(e) => setForm({ ...form, retail_price_xof: Number(e.target.value) })} />
            </div>
            <div className="form-group">
              <label>Seuil alerte stock (unités)</label>
              <input type="number" className="input" value={form.min_stock_units} onChange={(e) => setForm({ ...form, min_stock_units: Number(e.target.value) })} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
            Enregistrer & synchroniser sur toutes les caves
          </button>
        </form>
      </Modal>
    </div>
  );
}
