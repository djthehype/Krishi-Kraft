import { useState } from 'react';
import { api, getLocation, toQuery } from '../api.js';
import { useDistricts, useLoad } from '../hooks.js';
import ListingCard from '../components/ListingCard.jsx';
import Pager from '../components/Pager.jsx';

const PAGE_SIZE = 12;
const EMPTY = { q: '', district: '', strawType: '', minTonnes: '', maxPrice: '', sort: 'newest' };

export default function Market() {
  const [form, setForm] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [where, setWhere] = useState(null); // { lat, lng, label } once located
  const [geoError, setGeoError] = useState('');
  const [page, setPage] = useState(1);
  const districts = useDistricts();

  const sort = applied.sort === 'distance' && !where ? 'newest' : applied.sort;
  const query = toQuery({ ...applied, sort, page, pageSize: PAGE_SIZE, ...(where && { lat: where.lat, lng: where.lng }) });
  const { data, error, loading } = useLoad(() => api.get(`/listings?${query}`), [query]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = (e) => { e.preventDefault(); setPage(1); setApplied(form); };
  const reset = () => { setForm(EMPTY); setApplied(EMPTY); setWhere(null); setGeoError(''); setPage(1); };

  const locate = (loc) => {
    setWhere(loc);
    setPage(1);
    setForm((f) => ({ ...f, sort: 'distance' }));
    setApplied((a) => ({ ...a, sort: 'distance' }));
  };
  const nearMe = async () => {
    if (where) { setWhere(null); setPage(1); setApplied((a) => ({ ...a, sort: 'newest' })); setForm((f) => ({ ...f, sort: 'newest' })); return; }
    setGeoError('');
    try {
      const c = await getLocation();
      locate({ ...c, label: 'your location' });
    } catch (e) {
      setGeoError(e.message);
    }
  };
  const pickDistrict = (name) => {
    const d = districts.find((x) => x.name === name);
    if (d) { setGeoError(''); locate({ lat: d.lat, lng: d.lng, label: d.name }); }
  };

  const grouped = {};
  districts.forEach((d) => { (grouped[d.state] ??= []).push(d); });

  return (
    <>
      <h1>Stubble marketplace</h1>
      <p className="muted">Straw that farmers are selling now. Make an offer at the asking price or your own.</p>

      <form className="filters card" onSubmit={submit}>
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" type="search" placeholder="Title or district" value={form.q} onChange={set('q')} />
        </div>
        <div className="field">
          <label htmlFor="f-district">District</label>
          <select id="f-district" value={form.district} onChange={set('district')}>
            <option value="">All districts</option>
            {Object.entries(grouped).map(([state, list]) => (
              <optgroup key={state} label={state}>{list.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}</optgroup>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="straw">Type</label>
          <select id="straw" value={form.strawType} onChange={set('strawType')}>
            <option value="">Any</option><option value="paddy">Paddy straw</option><option value="wheat">Wheat straw</option><option value="other">Other residue</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="min">Min. tonnes</label>
          <input id="min" type="number" min="0" step="any" value={form.minTonnes} onChange={set('minTonnes')} />
        </div>
        <div className="field">
          <label htmlFor="max">Max. price (₹/t)</label>
          <input id="max" type="number" min="0" step="any" value={form.maxPrice} onChange={set('maxPrice')} />
        </div>
        <div className="field">
          <label htmlFor="sort">Sort by</label>
          <select id="sort" value={form.sort} onChange={set('sort')}>
            <option value="newest">Newest</option><option value="price">Lowest price</option>
            <option value="distance" disabled={!where}>Nearest{where ? '' : ' (set a location)'}</option>
          </select>
        </div>
        <div className="row gap wrap">
          <button className="btn btn-primary" type="submit">Search</button>
          <button className="btn btn-outline" type="button" onClick={reset}>Clear</button>
        </div>
      </form>

      <div className="row gap wrap" style={{ marginBottom: '0.75rem' }}>
        <button type="button" className={`btn ${where ? 'btn-amber' : 'btn-outline'}`} onClick={nearMe}>
          📍 {where ? `Near ${where.label} ✕` : 'Near me'}
        </button>
        <label className="sr-only" htmlFor="pick">Choose a district as your location</label>
        <select id="pick" style={{ width: 'auto' }} value="" onChange={(e) => pickDistrict(e.target.value)}>
          <option value="" disabled>Or pick a district…</option>
          {Object.entries(grouped).map(([state, list]) => (
            <optgroup key={state} label={state}>{list.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}</optgroup>
          ))}
        </select>
      </div>
      {geoError && <p className="alert" role="alert">{geoError}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {loading && !data && <p className="muted">Loading…</p>}
      {data && data.listings.length === 0 && (
        <p className="empty card">No listings match. Try a wider search or clear the filters.</p>
      )}
      {data && data.total > 0 && <p className="muted small" aria-live="polite">{data.total} listing{data.total === 1 ? '' : 's'}</p>}

      <div className="grid" style={{ opacity: loading ? 0.6 : 1 }}>
        {data?.listings.map((l) => <ListingCard key={l.id} listing={l} />)}
      </div>
      <Pager page={page} total={data?.total ?? 0} pageSize={PAGE_SIZE} onChange={setPage} />
    </>
  );
}
