import React, { useEffect, useState } from 'react';
import { Plus, Banknote } from 'lucide-react';
import { api, formatDateTime, formatXof } from '../api/client';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/Modal';

export default function HrPage() {
  const { caves } = useAuth();
  const [employees, setEmployees] = useState([]);
  const [payslips, setPayslips] = useState([]);
  const [cashAccounts, setCashAccounts] = useState([]);
  const [empModal, setEmpModal] = useState(false);
  const [payModal, setPayModal] = useState(null);
  const [empForm, setEmpForm] = useState({ full_name: '', position: '', cave_id: '', phone: '', base_salary_xof: 100000 });
  const [slipForm, setSlipForm] = useState({ period_month: new Date().toISOString().slice(0, 7), bonus_xof: 0, advance_deduction_xof: 0, social_tax_deduction_xof: 0, cash_account_id: '' });
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [e, p, ca] = await Promise.all([
      api('/api/hr/employees'),
      api('/api/hr/payslips'),
      api('/api/treasury/accounts'),
    ]);
    setEmployees(e.employees);
    setPayslips(p.payslips);
    setCashAccounts(ca.accounts);
    if (!slipForm.cash_account_id && ca.accounts[0]) {
      setSlipForm((f) => ({ ...f, cash_account_id: String(ca.accounts[0].id) }));
    }
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  const createEmp = async (e) => {
    e.preventDefault();
    try {
      await api('/api/hr/employees', { method: 'POST', body: JSON.stringify(empForm) });
      setEmpModal(false);
      setMsg('Employé enregistré.');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const payEmp = async (e) => {
    e.preventDefault();
    try {
      await api('/api/hr/payslips', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: payModal.id,
          ...slipForm,
          cash_account_id: slipForm.cash_account_id ? Number(slipForm.cash_account_id) : null,
        }),
      });
      setPayModal(null);
      setMsg('Bulletin de paie émis et décaissé.');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Employés & Salaires</h1>
          <p>Dossiers du personnel, primes, avances, retenues et bulletins de paie reliés à la trésorerie.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEmpModal(true)}>
          <Plus size={16} /> Nouvel employé
        </button>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}

      <div className="card mb-3 table-wrap">
        <h3 className="card-title">Effectif ({employees.length})</h3>
        <table>
          <thead><tr><th>Matricule</th><th>Nom complet</th><th>Poste</th><th>Cave</th><th className="text-right">Salaire de base</th><th></th></tr></thead>
          <tbody>
            {employees.map((e) => (
              <tr key={e.id}>
                <td className="mono">{e.employee_code}</td>
                <td><strong>{e.full_name}</strong><div className="text-muted" style={{ fontSize: 11.5 }}>{e.phone}</div></td>
                <td>{e.position}</td>
                <td>{e.cave_name || 'Siège'}</td>
                <td className="text-right"><strong>{formatXof(e.base_salary_xof)}</strong></td>
                <td>
                  <button className="btn btn-gold btn-sm" onClick={() => setPayModal(e)}>
                    <Banknote size={14} /> Payer
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card table-wrap">
        <h3 className="card-title">Bulletins de paie récents</h3>
        <table>
          <thead><tr><th>N°</th><th>Mois</th><th>Employé</th><th className="text-right">Base</th><th className="text-right">Primes</th><th className="text-right">Retenues</th><th className="text-right">Net payé</th><th>Date</th></tr></thead>
          <tbody>
            {payslips.length === 0 ? (
              <tr><td colSpan={8} className="text-muted">Aucun bulletin émis.</td></tr>
            ) : (
              payslips.map((p) => (
                <tr key={p.id}>
                  <td className="mono">{p.payslip_number}</td>
                  <td>{p.period_month}</td>
                  <td><strong>{p.employee_name}</strong></td>
                  <td className="text-right">{formatXof(p.base_salary_xof)}</td>
                  <td className="text-right">{formatXof(p.bonus_xof)}</td>
                  <td className="text-right">{formatXof(Number(p.advance_deduction_xof) + Number(p.social_tax_deduction_xof) + Number(p.other_deduction_xof))}</td>
                  <td className="text-right"><strong>{formatXof(p.net_pay_xof)}</strong></td>
                  <td>{formatDateTime(p.created_at)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={empModal} onClose={() => setEmpModal(false)} title="Ajouter un employé">
        <form onSubmit={createEmp}>
          <div className="grid-2">
            <div className="form-group"><label>Nom complet</label><input className="input" value={empForm.full_name} onChange={(e) => setEmpForm({ ...empForm, full_name: e.target.value })} required /></div>
            <div className="form-group"><label>Poste</label><input className="input" value={empForm.position} onChange={(e) => setEmpForm({ ...empForm, position: e.target.value })} required /></div>
            <div className="form-group"><label>Cave</label>
              <select className="select" value={empForm.cave_id} onChange={(e) => setEmpForm({ ...empForm, cave_id: e.target.value })}>
                <option value="">Siège central</option>
                {caves.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="form-group"><label>Téléphone</label><input className="input" value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} /></div>
          </div>
          <div className="form-group"><label>Salaire de base (FCFA)</label><input type="number" className="input" value={empForm.base_salary_xof} onChange={(e) => setEmpForm({ ...empForm, base_salary_xof: Number(e.target.value) })} /></div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Enregistrer</button>
        </form>
      </Modal>

      <Modal open={Boolean(payModal)} onClose={() => setPayModal(null)} title={`Payer le salaire — ${payModal?.full_name || ''}`}>
        <form onSubmit={payEmp}>
          <p className="text-muted">Salaire de base : <strong>{formatXof(payModal?.base_salary_xof)}</strong></p>
          <div className="grid-2">
            <div className="form-group"><label>Période (AAAA-MM)</label><input className="input" value={slipForm.period_month} onChange={(e) => setSlipForm({ ...slipForm, period_month: e.target.value })} /></div>
            <div className="form-group"><label>Primes (FCFA)</label><input type="number" className="input" value={slipForm.bonus_xof} onChange={(e) => setSlipForm({ ...slipForm, bonus_xof: Number(e.target.value) })} /></div>
            <div className="form-group"><label>Retenue avance (FCFA)</label><input type="number" className="input" value={slipForm.advance_deduction_xof} onChange={(e) => setSlipForm({ ...slipForm, advance_deduction_xof: Number(e.target.value) })} /></div>
            <div className="form-group"><label>Cotisations / CNSS / IUTS</label><input type="number" className="input" value={slipForm.social_tax_deduction_xof} onChange={(e) => setSlipForm({ ...slipForm, social_tax_deduction_xof: Number(e.target.value) })} /></div>
          </div>
          <div className="form-group"><label>Compte décaissé</label>
            <select className="select" value={slipForm.cash_account_id} onChange={(e) => setSlipForm({ ...slipForm, cash_account_id: e.target.value })}>
              {cashAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Émettre & Payer</button>
        </form>
      </Modal>
    </div>
  );
}
