import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatDay, inr, num } from '../api.js';
import { useLoad } from '../hooks.js';
import StatusChip from '../components/StatusChip.jsx';

export default function BuyerDashboard() {
  const { data, error, loading, reload } = useLoad(() => api.get('/offers/mine'), []);
  const [actionError, setActionError] = useState('');

  const withdraw = async (o) => {
    setActionError('');
    try { await api.post(`/offers/${o.id}/withdraw`); reload(); } catch (e) { setActionError(e.message); reload(); }
  };

  const offers = data?.offers ?? [];
  const accepted = offers.filter((o) => o.status === 'accepted');
  const tonnes = accepted.reduce((s, o) => s + o.quantityTonnes, 0);
  const spend = accepted.reduce((s, o) => s + o.total, 0);

  return (
    <div className="stack">
      <div className="tiles">
        <div className="tile"><div className="big">{offers.filter((o) => o.status === 'pending').length}</div><div className="label">pending offers</div></div>
        <div className="tile"><div className="big">{num(tonnes)} t</div><div className="label">bought (accepted offers)</div></div>
        <div className="tile"><div className="big">{inr(spend)}</div><div className="label">value of accepted offers</div></div>
      </div>
      <section aria-labelledby="my-offers">
        <div className="row between wrap gap">
          <h2 id="my-offers">My offers</h2>
          <Link className="btn btn-primary btn-sm" to="/market">Find stubble</Link>
        </div>
        {error && <p className="alert" role="alert">{error}</p>}
        {actionError && <p className="alert" role="alert">{actionError}</p>}
        {loading && !data && <p className="muted">Loading…</p>}
        {data && offers.length === 0 && <p className="empty card">You haven't made any offers yet. <Link to="/market">Browse the marketplace</Link>.</p>}
        {offers.length > 0 && (
          <div className="card table-wrap">
            <table>
              <thead><tr><th>Listing</th><th>District</th><th>Quantity</th><th>Price / t</th><th>Total</th><th>Made</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {offers.map((o) => (
                  <tr key={o.id}>
                    <td><Link to={`/market/${o.listingId}`}>{o.listing.title}</Link></td>
                    <td>{o.listing.district}</td>
                    <td>{num(o.quantityTonnes)} t</td>
                    <td>{inr(o.pricePerTonne)}</td>
                    <td>{inr(o.total)}</td>
                    <td>{formatDay(o.createdAt)}</td>
                    <td><StatusChip status={o.status} /></td>
                    <td>{o.status === 'pending' && <button className="btn btn-outline btn-sm" onClick={() => withdraw(o)}>Withdraw</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
