import React, { useEffect, useState } from 'react';
import { Printer, RotateCcw, Banknote } from 'lucide-react';
import { api, formatDateTime, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';
import InvoicePrintModal from '../components/InvoicePrintModal';
import Modal from '../components/Modal';

export default function InvoicesPage() {
  const { activeCaveId } = useAuth();
  const [invoices, setInvoices] = useState([]);
  const [cashAccounts, setCashAccounts] = useState([]);
  const [printId, setPrintId] = useState(null);
  const [payModal, setPayModal] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payAccount, setPayAccount] = useState('');
  const [payMethod, setPayMethod] = useState('CASH');
  const [error, setError] = useState('');

  const load = async () => {
    const [inv, ca] = await Promise.all([
      api(`/api/sales?cave_id=${activeCaveId}`),
      api(`/api/treasury/accounts?cave_id=${activeCaveId}`),
    ]);
    setInvoices(inv.invoices);
    setCashAccounts(ca.accounts);
    if (!payAccount && ca.accounts[0]) setPayAccount(String(ca.accounts[0].id));
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [activeCaveId]);

  const issueCreditNote = async (inv) => {
    if (!window.confirm(`Émettre une facture d'avoir pour annuler ${inv.invoice_number} et réintégrer le stock ?`)) return;
    try {
      await api(`/api/sales/${inv.id}/credit-note`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Annulation commerciale validée' }),
      });
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const handlePay = async (e) => {
    e.preventDefault();
    try {
      await api('/api/treasury/payments', {
        method: 'POST',
        body: JSON.stringify({
          direction: 'IN',
          cave_id: payModal.cave_id,
          cash_account_id: Number(payAccount),
          customer_id: payModal.customer_id,
          invoice_id: payModal.id,
          payment_method: payMethod,
          amount_xof: Number(payAmount),
          note: `Règlement solde ${payModal.invoice_number}`,
        }),
      });
      setPayModal(null);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const statusBadge = (s) => {
    if (s === 'PAID') return <span className="badge badge-success">Payée</span>;
    if (s === 'PARTIAL') return <span className="badge badge-warning">Partielle</span>;
    if (s === 'CANCELLED') return <span className="badge badge-neutral">Annulée</span>;
    return <span className="badge badge-danger">Impayée</span>;
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Factures, reçus & avoirs</h1>
          <p>Numérotation séquentielle sans trou · Empreinte SHA-256 · Statut SECeF explicite (non certifié avant homologation DGI).</p>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Numéro</th>
                <th>Date</th>
                <th>Cave</th>
                <th>Client</th>
                <th className="text-right">Total TTC</th>
                <th className="text-right">Reste dû</th>
                <th>Paiement</th>
                <th>SECeF</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {invoices.length === 0 ? (
                <tr><td colSpan={9} className="text-muted">Aucune facture enregistrée.</td></tr>
              ) : (
                invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="mono">
                      <strong>{inv.invoice_number}</strong>
                      {inv.doc_type === 'CREDIT_NOTE' && (
                        <div><span className="badge badge-info">AVOIR</span></div>
                      )}
                    </td>
                    <td>{formatDateTime(inv.created_at)}</td>
                    <td>{inv.cave_name}</td>
                    <td>{inv.customer_name_snapshot}</td>
                    <td className="text-right"><strong>{formatXof(inv.total_ttc_xof)}</strong></td>
                    <td className="text-right" style={{ color: Number(inv.balance_due_xof) > 0 ? '#b91c1c' : 'inherit' }}>
                      {formatXof(inv.balance_due_xof)}
                    </td>
                    <td>{statusBadge(inv.payment_status)}</td>
                    <td><span className="badge badge-warning">Non certifié</span></td>
                    <td>
                      <div className="flex-row" style={{ gap: 6 }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => setPrintId(inv.id)} title="Imprimer / PDF">
                          <Printer size={14} />
                        </button>
                        {Number(inv.balance_due_xof) > 0 && inv.doc_type === 'INVOICE' && (
                          <button
                            className="btn btn-success btn-sm"
                            onClick={() => {
                              setPayModal(inv);
                              setPayAmount(String(inv.balance_due_xof));
                            }}
                            title="Encaisser solde"
                          >
                            <Banknote size={14} />
                          </button>
                        )}
                        {inv.doc_type === 'INVOICE' && inv.status !== 'CANCELLED_BY_CREDIT_NOTE' && (
                          <button className="btn btn-danger btn-sm" onClick={() => issueCreditNote(inv)} title="Émettre un avoir">
                            <RotateCcw size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <InvoicePrintModal invoiceId={printId} onClose={() => setPrintId(null)} />

      <Modal open={Boolean(payModal)} onClose={() => setPayModal(null)} title={`Encaisser ${payModal?.invoice_number || ''}`}>
        <form onSubmit={handlePay}>
          <div className="form-group">
            <label>Montant à encaisser (FCFA)</label>
            <input type="number" className="input" min={1} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Mode de paiement</label>
            <select className="select" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              <option value="CASH">Espèces</option>
              <option value="ORANGE_MONEY">Orange Money</option>
              <option value="MOOV_MONEY">Moov Money</option>
              <option value="WAVE">Wave</option>
              <option value="BANK_TRANSFER">Virement</option>
              <option value="CHECK">Chèque</option>
            </select>
          </div>
          <div className="form-group">
            <label>Compte de trésorerie</label>
            <select className="select" value={payAccount} onChange={(e) => setPayAccount(e.target.value)}>
              {cashAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
            Valider l'encaissement
          </button>
        </form>
      </Modal>
    </div>
  );
}
