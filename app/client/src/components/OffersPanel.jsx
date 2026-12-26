import { useState } from 'react';
import { api, formatDay, inr, num } from '../api.js';
import { useLoad } from '../hooks.js';
import StatusChip from './StatusChip.jsx';

/** A farmer's view of the offers on one of their listings, with Accept / Reject on pending ones. */
export default function OffersPanel({ listingId, onChange }) {
  const { data, error, loading, reload } = useLoad(() => api.get(`/listings/${listingId}/offers`), [listingId]);
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState('');

  const decide = async (offer, action) => {
    setBusy(offer.id);
    setActionError('');
    try {
      await api.post(`/offers/${offer.id}/${action}`);
      reload();
      onChange?.();
    } catch (e) {
      setActionError(e.message);
      reload(); // the offer may have changed under us (another decision, stock gone)
    } finally {
      setBusy(null);
    }
  };

  if (loading && !data) return <p className="muted">Loading offers…</p>;
  if (error) return <p className="alert" role="alert">{error}</p>;
  const offers = data?.offers ?? [];
  if (!offers.length) return <p className="muted">No offers yet.</p>;

  return (
    <div>
      {actionError && <p className="alert" role="alert">{actionError}</p>}
      {offers.map((o) => (
        <div className="offer" key={o.id}>
          <div className="row between wrap gap">
            <strong>{o.buyer?.orgName || o.buyer?.name}</strong>
            <StatusChip status={o.status} />
          </div>
          <p className="small">
            {num(o.quantityTonnes)} t at {inr(o.pricePerTonne)} / t = <strong>{inr(o.total)}</strong>
            <span className="muted"> · {formatDay(o.createdAt)}</span>
          </p>
          {o.message && <p className="small muted">“{o.message}”</p>}
          {o.status === 'pending' && (
            <div className="row gap">
              <button className="btn btn-primary btn-sm" disabled={busy === o.id} onClick={() => decide(o, 'accept')}>Accept</button>
              <button className="btn btn-danger btn-sm" disabled={busy === o.id} onClick={() => decide(o, 'reject')}>Reject</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
