import { Link } from 'react-router-dom';
import { STRAW_LABEL, formatDay, inr, num } from '../api.js';
import StatusChip from './StatusChip.jsx';

export default function ListingCard({ listing: l }) {
  return (
    <article className="card stack">
      <div className="row between wrap gap">
        <span className="chip chip-blue">{STRAW_LABEL[l.strawType]}</span>
        <span className="row gap">
          {l.distanceKm != null && <span className="chip chip-amber">{l.distanceKm} km away</span>}
          {l.status !== 'open' && <StatusChip status={l.status} />}
        </span>
      </div>
      <h3><Link to={`/market/${l.id}`}>{l.title}</Link></h3>
      <p className="muted small">{l.farmer.name} · {l.district}, {l.state}</p>
      <div className="row between wrap">
        <span className="price">{inr(l.pricePerTonne)}<span className="muted small"> / tonne</span></span>
        <span><strong>{num(l.remainingTonnes)}</strong> of {num(l.quantityTonnes)} t left</span>
      </div>
      <p className="muted small">Available from {formatDay(l.availableFrom)}</p>
    </article>
  );
}
