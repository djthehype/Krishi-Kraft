import { formatDay } from '../api.js';

/** Hand-written SVG bar chart: detections per day. */
export default function FiresChart({ byDay }) {
  const W = 640, H = 230, L = 38, R = 8, T = 10, B = 34;
  const n = byDay.length;
  const max = Math.max(1, ...byDay.map((d) => d.count));
  const niceMax = Math.ceil(max / 5) * 5 || 5;
  const slot = (W - L - R) / Math.max(n, 1);
  const bw = Math.max(1, slot * 0.72);
  const y = (v) => T + (H - T - B) * (1 - v / niceMax);
  const every = Math.ceil(n / 8);
  const label = `Bar chart of fire detections per day over the last ${n} days. Peak ${max} detections.`;

  return (
    <figure style={{ margin: 0 }}>
      <svg className="bar-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <title>{label}</title>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line className="axis" x1={L} x2={W - R} y1={y(niceMax * f)} y2={y(niceMax * f)} />
            <text x={L - 6} y={y(niceMax * f) + 4} textAnchor="end">{Math.round(niceMax * f)}</text>
          </g>
        ))}
        {byDay.map((d, i) => {
          const x = L + i * slot + (slot - bw) / 2;
          const h = Math.max(0, (H - T - B) * (d.count / niceMax));
          return (
            <g key={d.date}>
              <rect className="bar" x={x} y={H - B - h} width={bw} height={h} rx="1.5">
                <title>{`${formatDay(d.date)}: ${d.count} detections`}</title>
              </rect>
              {i % every === 0 && (
                <text x={x + bw / 2} y={H - B + 14} textAnchor="middle">{formatDay(d.date).replace(/ \d{4}$/, '')}</text>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption className="sr-only">Detections per day</figcaption>
      <table className="sr-only">
        <caption>Fire detections per day</caption>
        <thead><tr><th>Date</th><th>Detections</th></tr></thead>
        <tbody>{byDay.map((d) => <tr key={d.date}><td>{d.date}</td><td>{d.count}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
