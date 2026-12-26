import { num } from '../api.js';

/** Horizontal bars for the districts with the most detections. Real list semantics, so it reads well in a screen reader. */
export default function DistrictBars({ rows }) {
  if (!rows.length) return <p className="muted">No detections in this period.</p>;
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <ol className="hbars" aria-label="Districts with the most fire detections">
      {rows.map((r) => (
        <li key={r.district}>
          <span title={`${r.district}, ${r.state}`}>{r.district}</span>
          <span className="track" aria-hidden="true"><span className="fill" style={{ display: 'block', width: `${(r.count / max) * 100}%` }} /></span>
          <span className="count">{num(r.count, 0)}<span className="sr-only"> detections, {num(r.frpTotalMw, 0)} megawatts total fire power</span></span>
        </li>
      ))}
    </ol>
  );
}
