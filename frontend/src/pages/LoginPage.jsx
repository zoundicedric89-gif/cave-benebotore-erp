import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogIn, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-wrapper">
      <div className="auth-hero">
        <div className="auth-brand">
          <div className="auth-brand-badge">CB</div>
          <div>
            <div style={{ fontWeight: 800, fontSize: 16 }}>CAVE BENEBOTORE</div>
            <div style={{ fontSize: 12, color: '#ddb45e' }}>PALING-WENDE SARL · Burkina Faso</div>
          </div>
        </div>

        <div>
          <h1>Pilotage complet multi-caves, boissons & facturation</h1>
          <p>
            Contrôlez vos stocks liquides, vos emballages de 12 et 24 trous, vos ventes en gros et
            au détail, vos crédits clients, votre trésorerie et votre comptabilité depuis un siège
            central unique.
          </p>
          <div className="auth-features">
            <div className="auth-feature-item">
              <strong>Catalogue synchronisé</strong>
              <span>Un produit créé par la Direction apparaît instantanément partout.</span>
            </div>
            <div className="auth-feature-item">
              <strong>Emballages 12 & 24 trous</strong>
              <span>Suivi séparé des casiers vides, consignés, cassés et manquants.</span>
            </div>
            <div className="auth-feature-item">
              <strong>Propriétaire unique (DG)</strong>
              <span>Validation manuelle des employés & contrôle des sessions connectées.</span>
            </div>
            <div className="auth-feature-item">
              <strong>Prêt SECeF / DGI</strong>
              <span>Numérotation séquentielle sans trou & fiscalité BF paramétrable.</span>
            </div>
          </div>
        </div>

        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldCheck size={16} color="#ddb45e" />
          Architecture sécurisée · Traçabilité complète · Installable PC & Mobile (PWA)
        </div>
      </div>

      <div className="auth-panel">
        <div className="auth-card">
          <h2>Connexion</h2>
          <p className="auth-subtitle">Accédez à votre espace sécurisé de gestion.</p>

          {error && <div className="alert alert-danger">{error}</div>}

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label>Adresse email</label>
              <input
                type="email"
                className="input"
                placeholder="ex: directeur@cave-benebotore.bf"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label>Mot de passe</label>
              <input
                type="password"
                className="input"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', marginTop: 8, padding: 11 }}
              disabled={submitting}
            >
              <LogIn size={16} /> {submitting ? 'Connexion…' : 'Se connecter'}
            </button>
          </form>

          <div
            style={{
              marginTop: 22,
              paddingTop: 18,
              borderTop: '1px solid var(--border)',
              textAlign: 'center',
              fontSize: 13.5,
            }}
          >
            Nouvel employé ?{' '}
            <Link to="/register" style={{ fontWeight: 700 }}>
              Demander un compte
            </Link>
            <div className="text-muted" style={{ fontSize: 12, marginTop: 6 }}>
              L'activation et l'affectation de cave sont réservées au Directeur Général.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
