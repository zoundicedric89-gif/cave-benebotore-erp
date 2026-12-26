import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  TrendingUp,
  Warehouse,
  Box,
  Wallet,
  AlertTriangle,
  Users,
  ShieldCheck,
  Radio,
} from 'lucide-react';
import { api, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function DashboardPage() {
  const { activeCaveId, user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api(`/api/reports/dashboard?cave_id=${activeCaveId}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [activeCaveId]);

  if (error) return <div className="alert alert-danger">{error}</div>;
  if (!data) return <p className="text-muted">Chargement du tableau de bord…</p>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Tableau de bord {user?.isOwner ? '— Direction Générale' : ''}</h1>
          <p>
            Vue {activeCaveId === 'ALL' ? 'consolidée de toutes les caves' : 'filtrée sur la cave sélectionnée'} · CAVE BENEBOTORE PALING-WENDE SARL
          </p>
        </div>
        <div className="flex-row">
          <Link to="/sales" className="btn btn-primary">+ Nouvelle vente</Link>
          <Link to="/purchases" className="btn btn-secondary">+ Réception achat</Link>
        </div>
      </div>

      {user?.isOwner && data.ownerStats && (
        <div className="alert alert-info" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div className="flex-row">
            <ShieldCheck size={18} />
            <span>
              <strong>Contrôle Propriétaire (DG) :</strong>{' '}
              <span className="badge badge-success">
                <Radio size={11} /> {data.ownerStats.live_sessions} session(s) connectée(s)
              </span>{' '}
              <span className="badge badge-info">
                {data.ownerStats.active_users} compte(s) actif(s)
              </span>{' '}
              {data.ownerStats.pending_users > 0 && (
                <span className="badge badge-warning">
                  {data.ownerStats.pending_users} demande(s) d'inscription en attente
                </span>
              )}
            </span>
          </div>
          <Link to="/admin-users" className="btn btn-primary btn-sm">
            Gérer comptes & sessions
          </Link>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Chiffre d'affaires TTC</div>
            <div className="kpi-value">{formatXof(data.sales.total_sales_xof)}</div>
            <div className="kpi-sub">{data.sales.invoice_count} facture(s) validée(s)</div>
          </div>
          <div className="kpi-icon" style={{ background: '#f8e8ec', color: '#5c1428' }}>
            <TrendingUp size={20} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Trésorerie disponible</div>
            <div className="kpi-value">{formatXof(data.treasury.total_cash_xof)}</div>
            <div className="kpi-sub">Caisses + Banques + Mobile Money</div>
          </div>
          <div className="kpi-icon" style={{ background: '#e6f5f3', color: '#0f766e' }}>
            <Wallet size={20} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Stock liquide valorisé</div>
            <div className="kpi-value">{formatXof(data.stock.stock_value_xof)}</div>
            <div className="kpi-sub">{data.stock.total_units.toLocaleString('fr-FR')} unité(s) en cave</div>
          </div>
          <div className="kpi-icon" style={{ background: '#eaf1fe', color: '#1d4ed8' }}>
            <Warehouse size={20} />
          </div>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Dettes clients</div>
            <div className="kpi-value" style={{ color: data.debts.total_customer_debt_xof > 0 ? '#b91c1c' : 'inherit' }}>
              {formatXof(data.debts.total_customer_debt_xof)}
            </div>
            <div className="kpi-sub">
              Cautions dues : {formatXof(data.debts.total_deposit_due_xof)}
            </div>
          </div>
          <div className="kpi-icon" style={{ background: '#fdeaea', color: '#b91c1c' }}>
            <Users size={20} />
          </div>
        </div>
      </div>

      <div className="grid-2 mb-3">
        <div className="card">
          <h3 className="card-title">
            <span><Box size={16} style={{ verticalAlign: -3, marginRight: 6 }} />Situation des emballages (12 / 24 trous & vides)</span>
            <Link to="/packaging" className="btn btn-secondary btn-sm">Détails</Link>
          </h3>
          <div className="grid-3">
            <div style={{ background: 'var(--surface-alt)', padding: 12, borderRadius: 10 }}>
              <div className="text-muted" style={{ fontSize: 11.5 }}>Vides disponibles</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--success)' }}>{data.packaging.total_empty}</div>
            </div>
            <div style={{ background: 'var(--surface-alt)', padding: 12, borderRadius: 10 }}>
              <div className="text-muted" style={{ fontSize: 11.5 }}>En utilisation (pleins)</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--info)' }}>{data.packaging.total_full}</div>
            </div>
            <div style={{ background: 'var(--surface-alt)', padding: 12, borderRadius: 10 }}>
              <div className="text-muted" style={{ fontSize: 11.5 }}>Chez clients (consignés)</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--warning)' }}>{data.packaging.total_with_customers}</div>
            </div>
          </div>
          <div className="flex-row mt-2" style={{ fontSize: 12.5 }}>
            <span className="badge badge-danger">Cassés : {data.packaging.total_broken}</span>
            <span className="badge badge-warning">Manquants : {data.packaging.total_missing}</span>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">Performance par cave</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Cave</th>
                  <th className="text-right">Factures</th>
                  <th className="text-right">Chiffre d'affaires</th>
                </tr>
              </thead>
              <tbody>
                {data.salesByCave.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong>{' '}
                      <span className="badge badge-neutral">{c.code}</span>
                    </td>
                    <td className="text-right">{c.invoice_count}</td>
                    <td className="text-right"><strong>{formatXof(c.revenue_xof)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">
            <span><AlertTriangle size={16} color="#b45309" style={{ verticalAlign: -3, marginRight: 6 }} />Alertes stock bas</span>
          </h3>
          {data.lowStocks.length === 0 ? (
            <p className="text-muted">Aucune alerte de rupture pour le moment.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th>Cave</th>
                    <th className="text-right">Dispo</th>
                    <th className="text-right">Seuil</th>
                  </tr>
                </thead>
                <tbody>
                  {data.lowStocks.map((s, idx) => (
                    <tr key={idx}>
                      <td><strong>{s.product_name}</strong></td>
                      <td>{s.cave_name}</td>
                      <td className="text-right"><span className="badge badge-danger">{s.qty_units}</span></td>
                      <td className="text-right">{s.min_stock_units}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <h3 className="card-title">Produits les plus vendus</h3>
          {data.topProducts.length === 0 ? (
            <p className="text-muted">Aucune vente enregistrée pour le moment.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th className="text-right">Unités vendues</th>
                    <th className="text-right">Montant TTC</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topProducts.map((p, idx) => (
                    <tr key={idx}>
                      <td><strong>{p.name}</strong></td>
                      <td className="text-right">{p.total_units}</td>
                      <td className="text-right"><strong>{formatXof(p.total_revenue)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
