import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  FileText,
  Package,
  Truck,
  Warehouse,
  Box,
  Users,
  Wallet,
  Calculator,
  UserCog,
  BarChart3,
  ShieldCheck,
  History,
  LogOut,
  Menu,
  Download,
  Building2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Layout() {
  const { user, caves, activeCaveId, setActiveCaveId, logout, isGlobalViewer } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const canSee = (...roles) => user?.isOwner || roles.includes(user?.role);

  const navGroups = [
    {
      label: 'Pilotage',
      items: [
        { to: '/', label: 'Tableau de bord', icon: LayoutDashboard },
        { to: '/reports', label: 'Rapports & Bilans', icon: BarChart3 },
      ],
    },
    {
      label: 'Commercial',
      items: [
        { to: '/sales', label: 'Ventes Gros & Détail', icon: ShoppingCart },
        { to: '/invoices', label: 'Factures & Reçus', icon: FileText },
        { to: '/parties', label: 'Clients & Fournisseurs', icon: Users },
      ],
    },
    {
      label: 'Catalogue & Stocks',
      items: [
        { to: '/products', label: 'Produits (Global)', icon: Package },
        { to: '/purchases', label: 'Achats & Réceptions', icon: Truck },
        { to: '/inventory', label: 'Stocks & Transferts', icon: Warehouse },
        { to: '/packaging', label: 'Emballages 12/24 & Casses', icon: Box },
      ],
    },
    {
      label: 'Finance & RH',
      items: [
        { to: '/treasury', label: 'Trésorerie & Paiements', icon: Wallet },
        ...(canSee('ADMIN', 'ACCOUNTANT', 'AUDITOR')
          ? [{ to: '/accounting', label: 'Comptabilité & Taxes', icon: Calculator }]
          : []),
        ...(canSee('ADMIN', 'ACCOUNTANT')
          ? [{ to: '/hr', label: 'Employés & Salaires', icon: UserCog }]
          : []),
      ],
    },
    {
      label: 'Sécurité & Contrôle',
      items: [
        ...(user?.isOwner
          ? [
              {
                to: '/admin-users',
                label: 'Utilisateurs & Sessions',
                icon: ShieldCheck,
                badge: 'DG',
              },
            ]
          : []),
        ...(canSee('ADMIN', 'AUDITOR', 'ACCOUNTANT')
          ? [{ to: '/audit', label: 'Historique complet', icon: History }]
          : []),
      ],
    },
  ];

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <div className="sidebar-logo">CB</div>
          <div>
            <div className="sidebar-title">CAVE BENEBOTORE</div>
            <div className="sidebar-sub">PALING-WENDE SARL</div>
          </div>
          <button
            className="mobile-menu-btn"
            style={{ marginLeft: 'auto', background: 'transparent', color: '#fff', border: 'none' }}
            onClick={() => setSidebarOpen(false)}
          >
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {navGroups.map((group) =>
            group.items.length > 0 ? (
              <div key={group.label}>
                <div className="nav-section-label">{group.label}</div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === '/'}
                      className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                      onClick={() => setSidebarOpen(false)}
                    >
                      <Icon size={17} />
                      <span>{item.label}</span>
                      {item.badge && <span className="nav-badge">{item.badge}</span>}
                    </NavLink>
                  );
                })}
              </div>
            ) : null
          )}
        </nav>

        <div className="sidebar-footer">
          <div style={{ fontSize: 12.5, fontWeight: 700 }}>{user?.full_name}</div>
          <div style={{ fontSize: 11, color: '#ddb45e', marginBottom: 10 }}>
            {user?.role_label}
          </div>
          <button
            className="btn btn-secondary btn-sm"
            style={{ width: '100%', background: 'rgba(255,255,255,0.1)', color: '#fff', borderColor: 'rgba(255,255,255,0.2)' }}
            onClick={handleLogout}
          >
            <LogOut size={14} /> Se déconnecter
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Menu"
            >
              <Menu size={18} />
            </button>
            <div className="flex-row" style={{ gap: 8 }}>
              <Building2 size={16} color="#5c1428" />
              {isGlobalViewer ? (
                <select
                  className="select"
                  style={{ width: 'auto', minWidth: 220, padding: '6px 10px' }}
                  value={activeCaveId}
                  onChange={(e) => setActiveCaveId(e.target.value)}
                >
                  <option value="ALL">Toutes les caves (Siège central)</option>
                  {caves.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="badge badge-brand">
                  Cave affectée : {user?.cave_name || 'Non affectée'}
                </span>
              )}
            </div>
          </div>

          <div className="topbar-right">
            <span className="badge badge-warning" title="Intégration SECeF/SFE en attente d'homologation DGI">
              SECeF : Non certifié
            </span>
            {installPrompt && (
              <button className="btn btn-gold btn-sm" onClick={handleInstall}>
                <Download size={14} /> Installer l'appli
              </button>
            )}
          </div>
        </header>

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
