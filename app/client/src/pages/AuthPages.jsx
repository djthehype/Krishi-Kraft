import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, fieldErrors } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useDistricts } from '../hooks.js';
import Field from '../components/Field.jsx';

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await login(form.email, form.password); navigate('/dashboard'); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return (
    <form className="card narrow" onSubmit={submit}>
      <h1>Log in</h1>
      {error && <p className="alert" role="alert">{error}</p>}
      <Field label="Email">{(p) => <input {...p} type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
      <Field label="Password">{(p) => <input {...p} type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}</Field>
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      <p className="muted small" style={{ marginTop: '1rem' }}>
        New here? <Link to="/register">Create an account</Link>. Demo logins (password <code>Password123</code>): farmer <code>gurpreet@demo.org</code>, buyer <code>buyer@demo.org</code>, admin <code>admin@demo.org</code>.
      </p>
    </form>
  );
}

export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const districts = useDistricts();
  const [role, setRole] = useState('farmer');
  const [form, setForm] = useState({ name: '', email: '', password: '', district: '', orgName: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(''); setErrors({});
    const payload = { name: form.name, email: form.email, password: form.password, role,
      ...(role === 'farmer' ? { district: form.district } : { orgName: form.orgName }) };
    try { await register(payload); navigate('/dashboard'); }
    catch (err) {
      if (err instanceof ApiError && err.details.length) setErrors(fieldErrors(err));
      else setError(err.message);
    } finally { setBusy(false); }
  };

  const grouped = {};
  districts.forEach((d) => { (grouped[d.state] ??= []).push(d); });

  return (
    <form className="card narrow" onSubmit={submit} noValidate>
      <h1>Create an account</h1>
      <div className="field">
        <span className="muted small" id="role-label">I am a…</span>
        <div className="seg" role="group" aria-labelledby="role-label" style={{ display: 'flex', marginTop: '0.25rem' }}>
          <button type="button" aria-pressed={role === 'farmer'} onClick={() => setRole('farmer')}>🧑‍🌾 Farmer</button>
          <button type="button" aria-pressed={role === 'buyer'} onClick={() => setRole('buyer')}>🏭 Buyer</button>
        </div>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <Field label="Full name" error={errors.name}>{(p) => <input {...p} autoComplete="name" value={form.name} onChange={set('name')} />}</Field>
      <Field label="Email" error={errors.email}>{(p) => <input {...p} type="email" autoComplete="email" value={form.email} onChange={set('email')} />}</Field>
      <Field label="Password" error={errors.password} hint="At least 8 characters, with a letter and a digit.">
        {(p) => <input {...p} type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />}
      </Field>
      {role === 'farmer' ? (
        <Field label="Your district" error={errors.district}>
          {(p) => (
            <select {...p} value={form.district} onChange={set('district')}>
              <option value="">Choose a district…</option>
              {Object.entries(grouped).map(([state, list]) => (
                <optgroup key={state} label={state}>{list.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}</optgroup>
              ))}
            </select>
          )}
        </Field>
      ) : (
        <Field label="Company name" error={errors.orgName}>{(p) => <input {...p} autoComplete="organization" value={form.orgName} onChange={set('orgName')} />}</Field>
      )}
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Sign up'}</button>
      <p className="muted small" style={{ marginTop: '1rem' }}>Already have an account? <Link to="/login">Log in</Link></p>
    </form>
  );
}
