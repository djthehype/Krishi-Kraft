import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, STRAW_LABEL, api, fieldErrors, formatDay, inr, num } from '../api.js';
import { useDistricts, useLoad } from '../hooks.js';
import Field from '../components/Field.jsx';
import OffersPanel from '../components/OffersPanel.jsx';
import StatusChip from '../components/StatusChip.jsx';

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

function Progress({ pct, label, amber }) {
  const v = Math.max(0, Math.min(100, pct ?? 0));
  return (
    <div className={`progress ${amber ? 'amber' : ''}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)}>
      <div style={{ width: `${v}%` }} />
    </div>
  );
}

function Incentives() {
  const { data: i, error, loading } = useLoad(() => api.get('/me/incentives'), []);
  if (loading && !i) return <section className="card"><p className="muted">Loading incentives…</p></section>;
  if (error) return <section className="card"><p className="alert" role="alert">{error}</p></section>;

  const tiers = i.model.tiers;
  const cur = tiers.find((t) => t.name === i.tier);
  const tierPct = i.nextTier ? ((i.tonnes - cur.minTonnes) / (i.nextTier.minTonnes - cur.minTonnes)) * 100 : 100;
  const c = i.community;

  return (
    <section className="card stack" aria-labelledby="inc-h">
      <div className="row between wrap gap">
        <h2 id="inc-h">Your incentives, {i.year}</h2>
        <span className="chip chip-amber">Simulated: no real payments</span>
      </div>
      <div className="tiles">
        <div className="tile"><div className="big">{i.tier}</div><div className="label">current tier ({i.bonusPct}% bonus)</div></div>
        <div className="tile"><div className="big">{num(i.tonnes)} t</div><div className="label">sold this year</div></div>
        <div className="tile"><div className="big">{inr(i.revenue)}</div><div className="label">sales revenue</div></div>
        <div className="tile"><div className="big">{inr(i.total)}</div><div className="label">revenue + bonus + community share</div></div>
      </div>

      <div>
        <p className="small">
          {i.nextTier
            ? <>Sell <strong>{num(i.nextTier.tonnesToGo)} t</strong> more to reach <strong>{i.nextTier.name}</strong> ({i.nextTier.bonusPct}% bonus).</>
            : <>You are at the top tier. Thank you for keeping stubble out of the air.</>}
        </p>
        <Progress pct={tierPct} label="Progress to next tier" />
        <p className="small">Tier bonus: <strong>{inr(i.bonus)}</strong> ({i.bonusPct}% of your revenue)</p>
      </div>

      <div>
        <h3>{i.district} community target</h3>
        {c.target == null ? (
          <p className="muted small">No collection target has been set for {i.district} yet.</p>
        ) : (
          <>
            <p className="small">
              <strong>{num(c.districtTonnes)} t</strong> of <strong>{num(c.target)} t</strong> sold in the district this year ({c.progressPct}%).
              {c.reached
                ? <> Target reached: a pool of {inr(c.pool)} ({c.poolPct}% of district sales) is shared by tonnes sold. Your share: <strong>{inr(c.share)}</strong>.</>
                : <> When the district reaches its target, {c.poolPct}% of district sales is shared among its farmers by tonnes sold.</>}
            </p>
            <Progress pct={c.progressPct} label="District progress to target" amber />
          </>
        )}
      </div>

      <p><strong>{num(i.co2AvoidedTonnes)} t CO₂</strong> avoided by what you sold <span className="muted small">(estimated at {i.model.co2TonnesPerTonneStraw} t per tonne of straw)</span>.</p>

      <details>
        <summary>How the model works</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Tier</th><th>Tonnes sold this year</th><th>Bonus on your revenue</th></tr></thead>
            <tbody>{tiers.map((t) => <tr key={t.name}><td>{t.name}</td><td>{t.minTonnes}+ t</td><td>{t.bonusPct}%</td></tr>)}</tbody>
          </table>
        </div>
        <p className="muted small">This is a simulation to show how targets and profit sharing could work. No money moves through Krishi Kraft.</p>
      </details>
    </section>
  );
}

function ListingForm({ user, onCreated }) {
  const districts = useDistricts();
  const [f, setF] = useState({ title: '', strawType: 'paddy', quantityTonnes: '', pricePerTonne: '', availableFrom: tomorrow(), district: '', notes: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErrors({}); setError('');
    const body = {
      title: f.title, strawType: f.strawType, quantityTonnes: Number(f.quantityTonnes), pricePerTonne: Number(f.pricePerTonne),
      availableFrom: f.availableFrom, ...(f.district && { district: f.district }), ...(f.notes.trim() && { notes: f.notes.trim() }),
    };
    try {
      await api.post('/listings', body);
      setF({ ...f, title: '', quantityTonnes: '', pricePerTonne: '', notes: '' });
      onCreated();
    } catch (err) {
      if (err instanceof ApiError && err.details.length) setErrors(fieldErrors(err)); else setError(err.message);
    } finally { setBusy(false); }
  };

  const grouped = {};
  districts.forEach((d) => { (grouped[d.state] ??= []).push(d); });

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>List stubble for sale</h2>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="form-grid">
        <Field label="Title" error={errors.title} className="full">{(p) => <input {...p} placeholder="e.g. Baled paddy straw" value={f.title} onChange={set('title')} />}</Field>
        <Field label="Type" error={errors.strawType}>
          {(p) => <select {...p} value={f.strawType} onChange={set('strawType')}><option value="paddy">Paddy straw</option><option value="wheat">Wheat straw</option><option value="other">Other residue</option></select>}
        </Field>
        <Field label="Quantity (tonnes)" error={errors.quantityTonnes}>{(p) => <input {...p} type="number" min="0" step="any" value={f.quantityTonnes} onChange={set('quantityTonnes')} />}</Field>
        <Field label="Asking price (₹ per tonne)" error={errors.pricePerTonne}>{(p) => <input {...p} type="number" min="0" step="any" value={f.pricePerTonne} onChange={set('pricePerTonne')} />}</Field>
        <Field label="Available from" error={errors.availableFrom}>{(p) => <input {...p} type="date" value={f.availableFrom} onChange={set('availableFrom')} />}</Field>
        <Field label="District" error={errors.district} hint={`Defaults to ${user.district}`}>
          {(p) => (
            <select {...p} value={f.district} onChange={set('district')}>
              <option value="">{user.district} (my district)</option>
              {Object.entries(grouped).map(([state, list]) => (
                <optgroup key={state} label={state}>{list.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}</optgroup>
              ))}
            </select>
          )}
        </Field>
        <Field label="Notes (optional)" error={errors.notes} className="full">{(p) => <textarea {...p} maxLength={1000} value={f.notes} onChange={set('notes')} />}</Field>
      </div>
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Listing…' : 'Publish listing'}</button>
    </form>
  );
}

function MyListings({ listings, reload }) {
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');

  const act = async (fn) => {
    setError('');
    try { await fn(); reload(); } catch (e) { setError(e.message); }
  };

  if (!listings.length) return <p className="empty card">You have no listings yet. Publish your first one above.</p>;
  return (
    <>
      {error && <p className="alert" role="alert">{error}</p>}
      {listings.map((l) => (
        <article className="card" key={l.id} style={{ marginBottom: '0.75rem' }}>
          <div className="row between wrap gap">
            <h3 style={{ margin: 0 }}><Link to={`/market/${l.id}`}>{l.title}</Link></h3>
            <span className="row gap">
              {l.pendingOffers > 0 && <span className="chip chip-amber">{l.pendingOffers} pending offer{l.pendingOffers === 1 ? '' : 's'}</span>}
              <StatusChip status={l.status} />
            </span>
          </div>
          <p className="small muted">
            {STRAW_LABEL[l.strawType]} · {l.district} · {num(l.remainingTonnes)} of {num(l.quantityTonnes)} t left · {inr(l.pricePerTonne)} / t · from {formatDay(l.availableFrom)}
          </p>
          <div className="row gap wrap">
            <button className="btn btn-outline btn-sm" aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? null : l.id)}>
              {open === l.id ? 'Hide offers' : 'View offers'}
            </button>
            {l.status === 'open' && <button className="btn btn-outline btn-sm" onClick={() => act(() => api.patch(`/listings/${l.id}`, { status: 'closed' }))}>Close listing</button>}
            {l.status === 'closed' && l.remainingTonnes > 0 && <button className="btn btn-outline btn-sm" onClick={() => act(() => api.patch(`/listings/${l.id}`, { status: 'open' }))}>Reopen</button>}
            <button
              className="btn btn-danger btn-sm"
              onClick={() => { if (window.confirm(`Delete "${l.title}"? This cannot be undone.`)) act(() => api.del(`/listings/${l.id}`)); }}
            >Delete</button>
          </div>
          {open === l.id && <div style={{ marginTop: '0.75rem' }}><OffersPanel listingId={l.id} onChange={reload} /></div>}
        </article>
      ))}
    </>
  );
}

export default function FarmerDashboard({ user }) {
  const { data, error, loading, reload } = useLoad(() => api.get('/me/listings'), []);
  return (
    <div className="stack">
      <Incentives key={data?.listings?.map((l) => `${l.id}:${l.remainingTonnes}`).join(',')} />
      <ListingForm user={user} onCreated={reload} />
      <section aria-labelledby="my-listings">
        <h2 id="my-listings">My listings</h2>
        {error && <p className="alert" role="alert">{error}</p>}
        {loading && !data && <p className="muted">Loading…</p>}
        {data && <MyListings listings={data.listings} reload={reload} />}
      </section>
    </div>
  );
}
