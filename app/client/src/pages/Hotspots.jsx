import { useMemo, useState } from 'react';
import { api, num, toQuery, formatDay } from '../api.js';
import { useDistricts, useLoad } from '../hooks.js';
import DistrictBars from '../components/DistrictBars.jsx';
import FiresChart from '../components/FiresChart.jsx';
import HotspotMap, { FRP_LEGEND } from '../components/HotspotMap.jsx';

const DAY_OPTIONS = [1, 7, 14, 30];

export default function Hotspots() {
  const [days, setDays] = useState(7);
  const [district, setDistrict] = useState('');
  const districts = useDistricts();
  const q = toQuery({ days, district });

  const stats = useLoad(() => api.get(`/hotspots/stats?${q}`), [q]);
  const pts = useLoad(() => api.get(`/hotspots?${q}`), [q]);

  const focus = useMemo(() => districts.find((d) => d.name === district) ?? null, [districts, district]);
  const s = stats.data;
  const grouped = useMemo(() => {
    const g = {};
    districts.forEach((d) => { (g[d.state] ??= []).push(d); });
    return g;
  }, [districts]);

  return (
    <>
      <h1>Fire hotspots</h1>
      <p className="muted">Satellite fire detections in Punjab and Haryana. Each dot is one detection; bigger and darker means more intense.</p>

      {s?.source === 'firms' && (
        <p className="banner-ok">Data: NASA FIRMS VIIRS satellite detections{s.latestDate ? `, latest ${formatDay(s.latestDate)}` : ''}.</p>
      )}
      {(s?.source === 'sample' || s?.source === 'mixed') && (
        <p className="banner-warn" role="status">
          {s.source === 'sample'
            ? 'This is sample data for demonstration. These are made-up detections, not real fires.'
            : 'Part of this data is sample data for demonstration, mixed with real NASA FIRMS detections.'}
        </p>
      )}

      <form className="filters card" onSubmit={(e) => e.preventDefault()}>
        <div className="field">
          <label htmlFor="days">Period</label>
          <select id="days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {DAY_OPTIONS.map((d) => <option key={d} value={d}>{d === 1 ? 'Today' : `Last ${d} days`}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="district">District</label>
          <select id="district" value={district} onChange={(e) => setDistrict(e.target.value)}>
            <option value="">Punjab and Haryana</option>
            {Object.entries(grouped).map(([state, list]) => (
              <optgroup key={state} label={state}>
                {list.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
      </form>

      {stats.error && <p className="alert" role="alert">{stats.error}</p>}
      {pts.error && <p className="alert" role="alert">{pts.error}</p>}

      <div className="tiles">
        <div className="tile"><div className="big">{stats.loading && !s ? '…' : num(s?.total, 0)}</div><div className="label">detections</div></div>
        <div className="tile"><div className="big">{stats.loading && !s ? '…' : `${num(s?.frpTotalMw, 0)} MW`}</div><div className="label">total fire radiative power</div></div>
        <div className="tile"><div className="big">{s?.byDistrict?.[0]?.district ?? '—'}</div><div className="label">most detections</div></div>
      </div>

      <HotspotMap points={pts.data?.points ?? []} focus={focus} />
      <div className="legend" aria-label="Map legend">
        {FRP_LEGEND.map((l) => <span key={l.label}><span className="dot" style={{ background: l.colour }} />{l.label}</span>)}
        <span>FRP = fire radiative power, a measure of fire intensity.</span>
      </div>
      {pts.data?.capped && (
        <p className="muted small">The map shows the {num(pts.data.points.length, 0)} most recent and most intense of {num(pts.data.total, 0)} detections. Charts count all of them.</p>
      )}
      {pts.data && pts.data.total === 0 && !pts.loading && <p className="empty card">No detections in this period.</p>}

      <div className="two-col" style={{ marginTop: '1rem' }}>
        <section className="card">
          <h2>Detections per day</h2>
          {s ? <FiresChart byDay={s.byDay} /> : <p className="muted">Loading…</p>}
        </section>
        <section className="card">
          <h2>Districts with the most detections</h2>
          {s ? <DistrictBars rows={s.byDistrict} /> : <p className="muted">Loading…</p>}
          <p className="muted small">Districts are assigned by the nearest district centre, so borders are approximate.</p>
        </section>
      </div>
    </>
  );
}
