import React, { useEffect, useMemo, useState } from 'react';
import { ShoppingCart, Plus, Trash2, CheckCircle2 } from 'lucide-react';
import { api, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';
import InvoicePrintModal from '../components/InvoicePrintModal';

export default function SalesPage() {
  const { caves, activeCaveId, user, isGlobalViewer } = useAuth();
  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [cashAccounts, setCashAccounts] = useState([]);
  const [caveId, setCaveId] = useState('');
  const [saleMode, setSaleMode] = useState('WHOLESALE');
  const [customerId, setCustomerId] = useState('');
  const [cashAccountId, setCashAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [applyTva, setApplyTva] = useState(true);
  const [discountXof, setDiscountXof] = useState(0);
  const [amountPaid, setAmountPaid] = useState('');
  const [cart, setCart] = useState([]);
  const [pickProductId, setPickProductId] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [printInvoiceId, setPrintInvoiceId] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const initial =
      activeCaveId !== 'ALL'
        ? activeCaveId
        : user?.cave_id
        ? String(user.cave_id)
        : caves[0]?.id
        ? String(caves[0].id)
        : '';
    setCaveId(initial);
  }, [activeCaveId, user, caves]);

  const loadRefs = async (targetCave) => {
    const [p, cl, ca] = await Promise.all([
      api(`/api/catalog/products?cave_id=${targetCave || 'ALL'}`),
      api('/api/parties/customers'),
      api(`/api/treasury/accounts?cave_id=${targetCave || 'ALL'}`),
    ]);
    setProducts(p.products);
    setCustomers(cl.customers);
    setCashAccounts(ca.accounts);
    if (!cashAccountId && ca.accounts.length > 0) {
      setCashAccountId(String(ca.accounts[0].id));
    }
  };

  useEffect(() => {
    loadRefs(caveId).catch(() => {});
  }, [caveId]);

  const addToCart = () => {
    const prod = products.find((p) => String(p.id) === String(pickProductId));
    if (!prod) return;
    if (cart.some((c) => c.product_id === prod.id)) return;
    const unitMode = saleMode === 'WHOLESALE' ? 'CASE' : 'UNIT';
    const unitPrice =
      saleMode === 'WHOLESALE' ? Number(prod.wholesale_price_xof) : Number(prod.retail_price_xof);
    setCart([
      ...cart,
      {
        product_id: prod.id,
        name: prod.name,
        units_per_case: Number(prod.units_per_case),
        stock_units: Number(prod.stock_units || 0),
        default_deposit_xof: Number(prod.default_deposit_xof || 0),
        packaging_name: prod.packaging_name || 'Emballage',
        tva_applicable: Boolean(prod.tva_applicable),
        unit_mode: unitMode,
        qty_input: 1,
        unit_price_xof: unitPrice,
        crates_returned: 0,
        charge_deposit: false,
      },
    ]);
    setPickProductId('');
  };

  const updateCartItem = (idx, field, value) => {
    setCart(cart.map((item, i) => (i === idx ? { ...item, [field]: value } : item)));
  };

  const removeCartItem = (idx) => {
    setCart(cart.filter((_, i) => i !== idx));
  };

  const totals = useMemo(() => {
    let ht = 0;
    let tva = 0;
    let deposit = 0;
    for (const l of cart) {
      const units =
        l.unit_mode === 'CASE' ? Number(l.qty_input || 0) * l.units_per_case : Number(l.qty_input || 0);
      const lineHt = Math.round(units * Number(l.unit_price_xof || 0));
      const lineTva = applyTva && l.tva_applicable ? Math.round(lineHt * 0.18) : 0;
      const cratesOut = l.unit_mode === 'CASE' ? Number(l.qty_input || 0) : 0;
      const dep =
        l.charge_deposit && cratesOut > Number(l.crates_returned || 0)
          ? Math.round((cratesOut - Number(l.crates_returned || 0)) * l.default_deposit_xof)
          : 0;
      ht += lineHt;
      tva += lineTva;
      deposit += dep;
    }
    const ttc = Math.max(0, Math.round(ht - Number(discountXof || 0) + tva + deposit));
    return { ht, tva, deposit, ttc };
  }, [cart, applyTva, discountXof]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!caveId) return setError('Sélectionnez une cave.');
    if (cart.length === 0) return setError('Ajoutez au moins un produit.');
    setSubmitting(true);
    try {
      const paidVal = amountPaid === '' ? totals.ttc : Number(amountPaid);
      const res = await api('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          cave_id: Number(caveId),
          sale_mode: saleMode,
          customer_id: customerId ? Number(customerId) : null,
          discount_xof: Number(discountXof || 0),
          apply_tva: applyTva,
          amount_paid_xof: paidVal,
          cash_account_id: cashAccountId ? Number(cashAccountId) : null,
          payment_method: paymentMethod,
          note,
          items: cart.map((l) => ({
            product_id: l.product_id,
            unit_mode: l.unit_mode,
            qty_input: Number(l.qty_input),
            unit_price_xof: Number(l.unit_price_xof),
            crates_returned: Number(l.crates_returned || 0),
            charge_deposit: Boolean(l.charge_deposit),
          })),
        }),
      });
      setSuccess(`Facture ${res.invoice.invoice_number} validée ! Stock déduit automatiquement.`);
      setCart([]);
      setDiscountXof(0);
      setAmountPaid('');
      setNote('');
      setPrintInvoiceId(res.invoice.id);
      await loadRefs(caveId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Nouvelle vente (Gros & Détail)</h1>
          <p>Déduction automatique du stock liquide, suivi des emballages 12/24 trous et facturation sécurisée.</p>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {success && (
        <div className="alert alert-success">
          <CheckCircle2 size={18} />
          <div>{success}</div>
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div className="card mb-3">
          <div className="grid-3">
            <div className="form-group">
              <label>Cave de vente</label>
              <select
                className="select"
                value={caveId}
                onChange={(e) => setCaveId(e.target.value)}
                disabled={!isGlobalViewer}
              >
                {caves.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Mode de vente</label>
              <select
                className="select"
                value={saleMode}
                onChange={(e) => setSaleMode(e.target.value)}
              >
                <option value="WHOLESALE">Vente en Gros (Casiers / Tarifs gros)</option>
                <option value="RETAIL">Vente au Détail (Bouteilles / Tarifs détail)</option>
              </select>
            </div>
            <div className="form-group">
              <label>Client</label>
              <select
                className="select"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
              >
                <option value="">Client Comptant (sans crédit)</option>
                {customers.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.name} {Number(cl.balance_due_xof) > 0 ? `(dette: ${formatXof(cl.balance_due_xof)})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex-row mt-1">
            <select
              className="select"
              style={{ flex: 1, minWidth: 260 }}
              value={pickProductId}
              onChange={(e) => setPickProductId(e.target.value)}
            >
              <option value="">— Choisir une boisson (catalogue global) —</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sku}) · Dispo: {p.stock_units} u. · Gros: {p.wholesale_price_xof} / Détail: {p.retail_price_xof}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-gold" onClick={addToCart}>
              <Plus size={16} /> Ajouter au panier
            </button>
          </div>
        </div>

        <div className="card mb-3">
          <h3 className="card-title">Lignes de commande</h3>
          {cart.length === 0 ? (
            <p className="text-muted">Sélectionnez un produit ci-dessus pour démarrer la vente.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th>Unité</th>
                    <th>Qté</th>
                    <th>PU HT (FCFA)</th>
                    <th>Casiers rendus</th>
                    <th>Caution ?</th>
                    <th className="text-right">Total HT</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {cart.map((l, idx) => {
                    const units =
                      l.unit_mode === 'CASE' ? Number(l.qty_input) * l.units_per_case : Number(l.qty_input);
                    const lineHt = Math.round(units * Number(l.unit_price_xof));
                    return (
                      <tr key={l.product_id}>
                        <td>
                          <strong>{l.name}</strong>
                          <div className="text-muted" style={{ fontSize: 11.5 }}>
                            Stock: {l.stock_units} u. · {l.units_per_case} u./casier ({l.packaging_name})
                          </div>
                        </td>
                        <td>
                          <select
                            className="select"
                            style={{ width: 115 }}
                            value={l.unit_mode}
                            onChange={(e) => updateCartItem(idx, 'unit_mode', e.target.value)}
                          >
                            <option value="CASE">Casier ({l.units_per_case})</option>
                            <option value="UNIT">Unité</option>
                          </select>
                        </td>
                        <td>
                          <input
                            type="number"
                            min={1}
                            className="input"
                            style={{ width: 80 }}
                            value={l.qty_input}
                            onChange={(e) => updateCartItem(idx, 'qty_input', e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            className="input"
                            style={{ width: 100 }}
                            value={l.unit_price_xof}
                            onChange={(e) => updateCartItem(idx, 'unit_price_xof', e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            className="input"
                            style={{ width: 75 }}
                            value={l.crates_returned}
                            disabled={l.unit_mode !== 'CASE'}
                            onChange={(e) => updateCartItem(idx, 'crates_returned', e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            checked={l.charge_deposit}
                            disabled={l.unit_mode !== 'CASE'}
                            onChange={(e) => updateCartItem(idx, 'charge_deposit', e.target.checked)}
                          />
                        </td>
                        <td className="text-right"><strong>{formatXof(lineHt)}</strong></td>
                        <td>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => removeCartItem(idx)}>
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="grid-2">
          <div className="card">
            <h3 className="card-title">Règlement & Options fiscales</h3>
            <div className="grid-2">
              <div className="form-group">
                <label>Mode de paiement</label>
                <select className="select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                  <option value="CASH">Espèces</option>
                  <option value="ORANGE_MONEY">Orange Money</option>
                  <option value="MOOV_MONEY">Moov Money</option>
                  <option value="WAVE">Wave</option>
                  <option value="BANK_TRANSFER">Virement bancaire</option>
                  <option value="CHECK">Chèque</option>
                </select>
              </div>
              <div className="form-group">
                <label>Compte encaissement</label>
                <select className="select" value={cashAccountId} onChange={(e) => setCashAccountId(e.target.value)}>
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>Remise (FCFA)</label>
                <input
                  type="number"
                  min={0}
                  className="input"
                  value={discountXof}
                  onChange={(e) => setDiscountXof(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>Montant payé (vide = comptant total)</label>
                <input
                  type="number"
                  min={0}
                  className="input"
                  placeholder={String(totals.ttc)}
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.value)}
                />
              </div>
            </div>
            <label className="flex-row" style={{ cursor: 'pointer', marginTop: 4 }}>
              <input type="checkbox" checked={applyTva} onChange={(e) => setApplyTva(e.target.checked)} />
              <span>Appliquer la TVA paramétrée (18% par défaut)</span>
            </label>
            <div className="form-group mt-2">
              <label>Note / livraison</label>
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex : Livraison maquis..." />
            </div>
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <h3 className="card-title">Récapitulatif</h3>
              <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <span>Sous-total HT</span><strong>{formatXof(totals.ht)}</strong>
              </div>
              <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <span>Remise</span><strong>-{formatXof(discountXof)}</strong>
              </div>
              <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <span>TVA estimée</span><strong>{formatXof(totals.tva)}</strong>
              </div>
              <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <span>Cautions emballages</span><strong>{formatXof(totals.deposit)}</strong>
              </div>
              <div
                className="flex-row"
                style={{
                  justifyContent: 'space-between',
                  borderTop: '2px solid var(--border)',
                  paddingTop: 12,
                  marginTop: 8,
                  fontSize: 20,
                  fontWeight: 800,
                  color: 'var(--brand-800)',
                }}
              >
                <span>TOTAL TTC</span>
                <span>{formatXof(totals.ttc)}</span>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary mt-3"
              style={{ width: '100%', padding: 13, fontSize: 15 }}
              disabled={submitting || cart.length === 0}
            >
              <ShoppingCart size={18} />
              {submitting ? 'Validation…' : 'Valider la vente & Générer la facture'}
            </button>
          </div>
        </div>
      </form>

      <InvoicePrintModal invoiceId={printInvoiceId} onClose={() => setPrintInvoiceId(null)} />
    </div>
  );
}
