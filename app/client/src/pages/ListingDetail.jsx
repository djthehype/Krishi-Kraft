import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError, STRAW_LABEL, api, fieldErrors, formatDay, inr, num } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useLoad } from '../hooks.js';
import Field from '../components/Field.jsx';
import OffersPanel from '../components/OffersPanel.jsx';
import StatusChip from '../components/StatusChip.jsx';

function OfferForm({ listing, onDone }) {
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [sent, setSent] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErrors({}); setError(''); setSent(null);
    const body = { quantityTonnes: Number(qty), ...(price !== '' && { pricePerTonne: Number(price) }), ...(message.trim() && { message: message.trim() }) };
    if (!(body.quantityTonnes > 0)) return setErrors({ quantityTonnes: 'Enter how many tonnes you want' });
    if (body.quantityTonnes > listing.remainingTonnes) return setErrors({ quantityTonnes: `Only ${num(listing.remainingTonnes)} tonnes are available` });
    setBusy(true);
    try {
      const d = await api.post(`/listings/${listing.id}/offers`, body);
      setSent(d.offer);
      setQty(''); setPrice(''); setMessage('');
      onDone?.();
    } catch (err) {
      if (err instanceof ApiError && err.details.length) setErrors(fieldErrors(err));
      else setError(err.message);
    } finally { setBusy(false); }
  };

  const total = Number(qty) > 0 ? Number(qty) * Number(price || listing.pricePerTonne) : null;

  return (
    <form onSubmit={submit} noValidate>
      <h2>Make an offer</h2>
      {sent && <p className="success" role="status">Offer sent: {num(sent.quantityTonnes)} t at {inr(sent.pricePerTonne)} / t. The farmer will accept or reject it. Track it in your dashboard.</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="form-grid">
        <Field label="Quantity (tonnes)" error={errors.quantityTonnes} hint={`Up to ${num(listing.remainingTonnes)} t`}>
          {(p) => <input {...p} type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} />}
        </Field>
        <Field label="Your price (₹ per tonne)" error={errors.pricePerTonne} hint={`Leave empty to pay the asking ${inr(listing.pricePerTonne)}`}>
          {(p) => <input {...p} type="number" min="0" step="any" placeholder={String(listing.pricePerTonne)} value={price} onChange={(e) => setPrice(e.target.value)} />}
        </Field>
        <Field label="Message (optional)" error={errors.message} className="full">
          {(p) => <textarea {...p} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />}
        </Field>
      </div>
      {total != null && <p>Total: <strong>{inr(total)}</strong></p>}
      <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send offer'}</button>
    </form>
  );
}

export default function ListingDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api.get(`/listings/${id}`), [id]);

  if (loading && !data) return <p className="muted">Loading…</p>;
  if (error) return <><p className="alert" role="alert">{error}</p><Link to="/market">← Back to the marketplace</Link></>;
  const l = data.listing;
  const mine = user?.role === 'farmer' && user.id === l.farmer.id;
  const open = l.status === 'open';

  return (
    <>
      <p><Link to="/market">← Marketplace</Link></p>
      <div className="two-col">
        <article className="card stack">
          <div className="row gap wrap">
            <span className="chip chip-blue">{STRAW_LABEL[l.strawType]}</span>
            <StatusChip status={l.status} />
          </div>
          <h1>{l.title}</h1>
          <p className="muted">Sold by {l.farmer.name} · {l.district}, {l.state}</p>
          <div className="tiles">
            <div className="tile"><div className="big">{inr(l.pricePerTonne)}</div><div className="label">asking price per tonne</div></div>
            <div className="tile"><div className="big">{num(l.remainingTonnes)} t</div><div className="label">left of {num(l.quantityTonnes)} t</div></div>
            <div className="tile"><div className="big">{formatDay(l.availableFrom)}</div><div className="label">available from</div></div>
          </div>
          {l.notes && <p>{l.notes}</p>}
          <p className="muted small">Contact details are not shown. Offers are made and decided here.</p>
        </article>

        <aside className="card">
          {!user && <p>Log in as a buyer to make an offer. <Link to="/login">Log in</Link> or <Link to="/register">sign up</Link>.</p>}
          {user?.role === 'buyer' && (open ? <OfferForm listing={l} onDone={reload} /> : <p className="muted">This listing is {l.status.replace('_', ' ')}, so it is not taking offers.</p>)}
          {user?.role === 'farmer' && !mine && <p className="muted">Only buyers can make offers. This listing belongs to another farmer.</p>}
          {user?.role === 'admin' && <p className="muted">Admins can view listings but not trade.</p>}
          {mine && (
            <>
              <h2>Offers on your listing</h2>
              <OffersPanel listingId={l.id} onChange={reload} />
            </>
          )}
        </aside>
      </div>
    </>
  );
}
