import React, { useEffect, useState } from 'react';
import { Printer, Receipt, FileText, ShieldAlert } from 'lucide-react';
import Modal from './Modal';
import { api, formatDateTime, formatXof } from '../api/client';

export default function InvoicePrintModal({ invoiceId, onClose }) {
  const [data, setData] = useState(null);
  const [mode, setMode] = useState('A4');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!invoiceId) return;
    setData(null);
    setError('');
    api(`/api/sales/${invoiceId}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [invoiceId]);

  if (!invoiceId) return null;

  return (
    <Modal open={Boolean(invoiceId)} onClose={onClose} title="Aperçu & Impression Facture / PDF" large>
      {error && <div className="alert alert-danger">{error}</div>}
      {!data && !error && <p className="text-muted">Chargement de la facture…</p>}
      {data && (
        <>
          <div className="flex-row mb-2">
            <button
              className={`btn btn-sm ${mode === 'A4' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setMode('A4')}
            >
              <FileText size={15} /> Format A4
            </button>
            <button
              className={`btn btn-sm ${mode === 'TICKET' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setMode('TICKET')}
            >
              <Receipt size={15} /> Ticket 80 mm
            </button>
            <div className="spacer" />
            <button className="btn btn-gold btn-sm" onClick={() => window.print()}>
              <Printer size={15} /> Imprimer / Enregistrer PDF
            </button>
          </div>

          <div
            id="printable-invoice"
            className={`invoice-sheet ${mode === 'TICKET' ? 'ticket-mode' : ''}`}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 16,
                borderBottom: '2px solid #5c1428',
                paddingBottom: 14,
                marginBottom: 14,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontSize: mode === 'TICKET' ? 14 : 19, fontWeight: 800, color: '#5c1428' }}>
                  {data.company?.name || 'CAVE BENEBOTORE PALING-WENDE SARL'}
                </div>
                <div style={{ fontSize: 12, color: '#444' }}>
                  {data.invoice.cave_name} · {data.invoice.cave_address || data.company?.address}
                </div>
                <div style={{ fontSize: 12, color: '#444' }}>
                  Burkina Faso · Tél : {data.invoice.cave_phone || data.company?.phone || '—'}
                </div>
                {(data.company?.ifu || data.company?.rccm) && (
                  <div style={{ fontSize: 11.5, color: '#555' }}>
                    IFU : {data.company?.ifu || '—'} · RCCM : {data.company?.rccm || '—'}
                  </div>
                )}
              </div>
              <div style={{ textAlign: mode === 'TICKET' ? 'left' : 'right' }}>
                <div style={{ fontWeight: 800, fontSize: 15 }}>
                  {data.invoice.doc_type === 'CREDIT_NOTE' ? 'FACTURE D\'AVOIR' : 'FACTURE DE VENTE'}
                </div>
                <div className="mono" style={{ fontWeight: 700, color: '#5c1428' }}>
                  {data.invoice.invoice_number}
                </div>
                <div style={{ fontSize: 12 }}>Date : {formatDateTime(data.invoice.created_at)}</div>
                <div style={{ fontSize: 12 }}>
                  Mode : {data.invoice.sale_mode === 'WHOLESALE' ? 'Gros' : 'Détail'}
                </div>
              </div>
            </div>

            <div style={{ marginBottom: 14, fontSize: 12.5 }}>
              <strong>Client :</strong> {data.invoice.customer_name_snapshot}
              {data.invoice.customer_ifu_snapshot && (
                <span> · <strong>IFU :</strong> {data.invoice.customer_ifu_snapshot}</span>
              )}
              <br />
              <strong>Émis par :</strong> {data.invoice.created_by_name || '—'}
            </div>

            <table>
              <thead>
                <tr>
                  <th>Produit</th>
                  <th className="text-right">Qté</th>
                  <th className="text-right">PU HT</th>
                  {mode === 'A4' && <th className="text-right">Emballages</th>}
                  <th className="text-right">Total TTC</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((it) => (
                  <tr key={it.id}>
                    <td>{it.product_name_snapshot}</td>
                    <td className="text-right">
                      {it.qty_input} {it.unit_mode === 'CASE' ? 'cas.' : 'btl.'} ({it.qty_units} u.)
                    </td>
                    <td className="text-right">{formatXof(it.unit_price_xof)}</td>
                    {mode === 'A4' && (
                      <td className="text-right">
                        {it.crates_out > 0
                          ? `Sortis: ${it.crates_out} / Ret.: ${it.crates_returned}`
                          : '—'}
                      </td>
                    )}
                    <td className="text-right">{formatXof(it.line_ttc_xof)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div style={{ marginTop: 14, marginLeft: 'auto', maxWidth: 320, fontSize: 12.5 }}>
              <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                <span>Sous-total HT :</span>
                <strong>{formatXof(data.invoice.subtotal_ht_xof)}</strong>
              </div>
              {Number(data.invoice.discount_xof) > 0 && (
                <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                  <span>Remise :</span>
                  <strong>-{formatXof(data.invoice.discount_xof)}</strong>
                </div>
              )}
              {Number(data.invoice.tsb_total_xof) > 0 && (
                <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                  <span>TSB :</span>
                  <strong>{formatXof(data.invoice.tsb_total_xof)}</strong>
                </div>
              )}
              <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                <span>TVA :</span>
                <strong>{formatXof(data.invoice.tva_total_xof)}</strong>
              </div>
              {Number(data.invoice.packaging_deposit_xof) > 0 && (
                <div className="flex-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                  <span>Cautions emballages :</span>
                  <strong>{formatXof(data.invoice.packaging_deposit_xof)}</strong>
                </div>
              )}
              <div
                className="flex-row"
                style={{
                  justifyContent: 'space-between',
                  borderTop: '2px solid #111',
                  paddingTop: 6,
                  marginTop: 6,
                  fontSize: 15,
                  fontWeight: 800,
                }}
              >
                <span>TOTAL TTC :</span>
                <span>{formatXof(data.invoice.total_ttc_xof)}</span>
              </div>
              <div className="flex-row" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                <span>Montant payé :</span>
                <span>{formatXof(data.invoice.amount_paid_xof)}</span>
              </div>
              <div className="flex-row" style={{ justifyContent: 'space-between', marginTop: 2, color: '#b91c1c' }}>
                <span>Reste dû :</span>
                <strong>{formatXof(data.invoice.balance_due_xof)}</strong>
              </div>
            </div>

            <div
              style={{
                marginTop: 18,
                padding: '10px 12px',
                background: '#fef3e1',
                border: '1px solid #f4d299',
                borderRadius: 6,
                fontSize: 11.5,
                color: '#7c3804',
              }}
            >
              <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldAlert size={14} /> Statut fiscal SECeF / DGI : NON CERTIFIÉE
              </div>
              <div>
                Facture émise localement. Aucune certification électronique DGI/SECeF n'est revendiquée avant homologation officielle (MCF ou SFE/SYGMEF).
              </div>
              <div className="mono" style={{ fontSize: 10, marginTop: 4, wordBreak: 'break-all' }}>
                Empreinte SHA-256 interne : {data.invoice.sha256_hash}
              </div>
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}
