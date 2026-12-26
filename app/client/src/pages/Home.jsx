import { Link } from 'react-router-dom';
import { api, inr, num } from '../api.js';
import { useLoad } from '../hooks.js';

export default function Home() {
  const { data: s, error, loading } = useLoad(() => api.get('/impact'), []);

  return (
    <>
      <section className="hero">
        <h1>Don't burn it. Sell it.</h1>
        <p>
          Every autumn, crop residue burning in Punjab and Haryana clouds the air. Krishi Kraft shows where the fires are,
          and connects farmers who have stubble with buyers who turn it into fuel, board and packaging.
        </p>
        <div className="row gap wrap">
          <Link to="/market" className="btn btn-primary">Browse the marketplace</Link>
          <Link to="/hotspots" className="btn btn-outline">See fire hotspots</Link>
        </div>
      </section>

      {error && <p className="alert" role="alert">{error}</p>}
      <section aria-label="Impact so far">
        <div className="tiles">
          <div className="tile"><div className="big">{loading ? '…' : `${num(s?.tonnesSold)} t`}</div><div className="label">stubble sold instead of burnt</div></div>
          <div className="tile"><div className="big">{loading ? '…' : `${num(s?.co2AvoidedTonnes)} t`}</div><div className="label">CO₂ avoided (estimate)</div></div>
          <div className="tile"><div className="big">{loading ? '…' : inr(s?.revenueToFarmers)}</div><div className="label">earned by {loading ? '…' : num(s?.farmersPaid, 0)} farmers</div></div>
          <div className="tile"><div className="big">{loading ? '…' : num(s?.openListings, 0)}</div><div className="label">open listings · {loading ? '…' : num(s?.tonnesAvailable)} t available</div></div>
        </div>
        {s && (
          <p className="muted small">
            CO₂ is estimated at {s.co2TonnesPerTonneStraw} tonnes per tonne of straw not burnt, a planning figure rather than a measurement.
            {s.fires7d?.count > 0 && ` ${num(s.fires7d.count, 0)} fire detections in the last 7 days (${s.fires7d.source === 'firms' ? 'NASA FIRMS' : 'sample data'}).`}
          </p>
        )}
      </section>

      <section>
        <h2>How it works</h2>
        <div className="steps">
          <div className="card"><h3>🧑‍🌾 Farmers</h3><p>List the straw you have, with quantity, price and where it is. Accept the offers you like. Hit sales targets to unlock bonuses.</p></div>
          <div className="card"><h3>🏭 Buyers</h3><p>Find straw near your plant, make an offer at the asking price or your own, and track your offers in one place.</p></div>
          <div className="card"><h3>🛰️ Everyone</h3><p>See satellite fire detections by day and district, so the places that need alternatives to burning are visible.</p></div>
        </div>
      </section>

      <section className="steps" style={{ marginTop: '1.5rem' }}>
        <Link className="card link-card" to="/hotspots"><h3>Fire hotspots →</h3><p className="muted">Map and charts of detections across Punjab and Haryana.</p></Link>
        <Link className="card link-card" to="/market"><h3>Stubble marketplace →</h3><p className="muted">Search by district, price and distance.</p></Link>
      </section>
    </>
  );
}
