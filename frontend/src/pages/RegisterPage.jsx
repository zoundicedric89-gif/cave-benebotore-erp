import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { UserPlus, CheckCircle2 } from 'lucide-react';
import { api } from '../api/client';

export default function RegisterPage() {
  const [meta, setMeta] = useState({ caves: [], requestableRoles: [] });
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    password: '',
    requested_role: 'CASHIER',
    cave_id: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api('/api/auth/meta').then(setMeta).catch(() => {});
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const res = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          cave_id: form.cave_id ? Number(form.cave_id) : null,
        }),
      });
      setSuccess(res.message);
      setForm({
        full_name: '',
        email: '',
        phone: '',
        password: '',
        requested_role: 'CASHIER',
        cave_id: '',
      });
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
            <div style={{ fontSize: 12, color: '#ddb45e' }}>Inscription Employé</div>
          </div>
        </div>
        <div>
          <h1>Rejoignez l'espace de gestion de l'entreprise</h1>
          <p>
            Ce lien permet à tout employé de créer sa demande de compte. Pour protéger les données
            financières et les stocks, seul le <strong>Propriétaire / Directeur Général</strong>{' '}
            peut valider et activer votre accès.
          </p>
        </div>
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)' }}>
          Burkina Faso · Sécurité multi-caves renforcée
        </div>
      </div>

      <div className="auth-panel">
        <div className="auth-card">
          <h2>Inscription employé</h2>
          <p className="auth-subtitle">
            Votre compte sera mis en attente de validation par la Direction Générale.
          </p>

          {error && <div className="alert alert-danger">{error}</div>}
          {success && (
            <div className="alert alert-success">
              <CheckCircle2 size={18} />
              <div>
                <strong>Demande envoyée !</strong>
                <div>{success}</div>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label>Nom complet</label>
              <input
                className="input"
                placeholder="Ex : Zoundi Karim"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                required
              />
            </div>

            <div className="grid-2" style={{ gap: 10 }}>
              <div className="form-group">
                <label>Email professionnel</label>
                <input
                  type="email"
                  className="input"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label>Téléphone</label>
                <input
                  className="input"
                  placeholder="+226 70..."
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
            </div>

            <div className="grid-2" style={{ gap: 10 }}>
              <div className="form-group">
                <label>Poste souhaité</label>
                <select
                  className="select"
                  value={form.requested_role}
                  onChange={(e) => setForm({ ...form, requested_role: e.target.value })}
                >
                  {meta.requestableRoles.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>Cave souhaitée</label>
                <select
                  className="select"
                  value={form.cave_id}
                  onChange={(e) => setForm({ ...form, cave_id: e.target.value })}
                >
                  <option value="">À attribuer par le DG</option>
                  {meta.caves.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-group">
              <label>Mot de passe (8 caractères minimum)</label>
              <input
                type="password"
                className="input"
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: 11 }}
              disabled={submitting}
            >
              <UserPlus size={16} /> {submitting ? 'Envoi…' : 'Envoyer ma demande d\'accès'}
            </button>
          </form>

          <div style={{ marginTop: 18, textAlign: 'center', fontSize: 13.5 }}>
            Déjà un compte validé ?{' '}
            <Link to="/login" style={{ fontWeight: 700 }}>
              Se connecter
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
