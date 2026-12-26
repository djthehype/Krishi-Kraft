// Fire-detection data: NASA FIRMS (real VIIRS satellite detections) and a deterministic sample generator.
//
// FIRMS area API:  /api/area/csv/{MAP_KEY}/{SOURCE}/{west,south,east,north}/{DAY_RANGE 1..5}/{YYYY-MM-DD}
// A free MAP_KEY comes from https://firms.modaps.eosdis.nasa.gov/api/map_key/ . Without a key the app
// shows sample detections, and the API reports `source: "sample"` so the UI can say so.

import { config } from '../config.js';
import { pool } from '../db.js';
import { DISTRICTS, REGION_BBOX, nearestDistrict } from './districts.js';

const FIRMS_SOURCE = 'VIIRS_SNPP_NRT';
const DAY_MS = 86_400_000;
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);

// ---------------------------------------------------------------- FIRMS

/** Parses a FIRMS CSV body into detections inside the region, each tagged with its nearest district. */
export function parseFirmsCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0]?.split(',').map((h) => h.trim());
  if (!header?.includes('latitude') || !header.includes('longitude') || !header.includes('acq_date')) {
    // FIRMS answers an invalid key or bad request with a short plain-text message, not CSV.
    throw new Error(`Unexpected FIRMS response: ${text.trim().slice(0, 120)}`);
  }
  const col = Object.fromEntries(header.map((h, i) => [h, i]));
  const out = [];
  let skipped = 0;
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const f = line.split(',');
    const lat = Number(f[col.latitude]);
    const lng = Number(f[col.longitude]);
    const day = f[col.acq_date];
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !/^\d{4}-\d{2}-\d{2}$/.test(day ?? '')) { skipped++; continue; }
    const district = nearestDistrict(lat, lng);
    if (!district) { skipped++; continue; } // a neighbouring state, or the bbox corner
    const rawFrp = f[col.frp]?.trim();
    const frp = rawFrp ? Number(rawFrp) : Number.NaN; // Number('') is 0, which would pass for a real reading
    out.push({
      externalKey: `firms|${lat}|${lng}|${day}|${f[col.acq_time] ?? ''}|${f[col.satellite] ?? ''}`,
      detectedOn: day,
      lat,
      lng,
      frp: Number.isFinite(frp) ? frp : null,
      confidence: f[col.confidence] ?? null,
      satellite: f[col.satellite] ?? null,
      state: district.state,
      district: district.name,
      source: 'firms',
    });
  }
  return { detections: out, skipped };
}

export function firmsUrl({ mapKey, days, date, baseUrl = config.firmsBaseUrl }) {
  const { west, south, east, north } = REGION_BBOX;
  return `${baseUrl}/api/area/csv/${encodeURIComponent(mapKey)}/${FIRMS_SOURCE}/${west},${south},${east},${north}/${days}/${date}`;
}

/** Fetches `days` days of detections ending today (FIRMS allows at most 5 days per request). */
export async function fetchFirms({ mapKey, days = 5, today = new Date(), fetchImpl = fetch } = {}) {
  if (!mapKey) throw new Error('FIRMS_MAP_KEY is not set');
  const all = [];
  let skipped = 0;
  let start = new Date(today.getTime() - (days - 1) * DAY_MS);
  for (let left = days; left > 0; ) {
    const range = Math.min(5, left);
    const res = await fetchImpl(firmsUrl({ mapKey, days: range, date: isoDay(start) }), { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`FIRMS responded ${res.status}`);
    const parsed = parseFirmsCsv(await res.text());
    all.push(...parsed.detections);
    skipped += parsed.skipped;
    start = new Date(start.getTime() + range * DAY_MS);
    left -= range;
  }
  return { detections: all, skipped };
}

// ---------------------------------------------------------------- storage

/** Inserts detections, ignoring ones already stored. Returns how many were new. */
export async function storeDetections(detections, db = pool) {
  let inserted = 0;
  for (let i = 0; i < detections.length; i += 1000) {
    const chunk = detections.slice(i, i + 1000);
    const res = await db.query(
      `INSERT INTO fire_detections (external_key, detected_on, lat, lng, frp, confidence, satellite, state, district, source)
       SELECT * FROM unnest($1::text[], $2::date[], $3::float8[], $4::float8[], $5::float8[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[])
       ON CONFLICT (external_key) DO NOTHING`,
      [
        chunk.map((d) => d.externalKey), chunk.map((d) => d.detectedOn), chunk.map((d) => d.lat), chunk.map((d) => d.lng),
        chunk.map((d) => d.frp), chunk.map((d) => d.confidence), chunk.map((d) => d.satellite),
        chunk.map((d) => d.state), chunk.map((d) => d.district), chunk.map((d) => d.source),
      ],
    );
    inserted += res.rowCount;
  }
  return inserted;
}

/** Pulls recent real detections from FIRMS and stores them. Real data replaces sample data. */
export async function syncFirms({ days = 5, mapKey = config.firmsMapKey, fetchImpl } = {}) {
  const { detections, skipped } = await fetchFirms({ mapKey, days, fetchImpl });
  const inserted = await storeDetections(detections);
  if (inserted > 0) await pool.query("DELETE FROM fire_detections WHERE source = 'sample'");
  return { fetched: detections.length, inserted, skipped };
}

// ---------------------------------------------------------------- sample data

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Districts where residue burning is typically heaviest get more sample detections.
const HEAVY = {
  Sangrur: 5, Ludhiana: 4, Bathinda: 4, Patiala: 4, Ferozepur: 4, 'Tarn Taran': 4, Amritsar: 3, Moga: 3,
  Barnala: 3, Mansa: 3, Jalandhar: 2, Kapurthala: 2, Karnal: 3, Kaithal: 4, Jind: 3, Kurukshetra: 3, Fatehabad: 2,
};

/** Deterministic, made-up detections for the last `days` days. Clearly flagged source = 'sample'. */
export function generateSampleDetections({ days = 30, today = new Date(), seed = 2026 } = {}) {
  const rand = mulberry32(seed);
  const weighted = DISTRICTS.flatMap((d) => Array(HEAVY[d.name] ?? 1).fill(d));
  const out = [];
  for (let ago = days - 1; ago >= 0; ago--) {
    const day = isoDay(today.getTime() - ago * DAY_MS);
    const bell = Math.exp(-(((ago - 9) / 7) ** 2)); // a burn season that peaks about 9 days ago
    const count = Math.round(20 + 90 * bell);
    for (let i = 0; i < count; i++) {
      const base = weighted[Math.floor(rand() * weighted.length)];
      const jitter = () => (rand() + rand() + rand() - 1.5) * 0.16; // about ±13 km, bell-shaped
      const lat = Math.round((base.lat + jitter()) * 1e4) / 1e4;
      const lng = Math.round((base.lng + jitter()) * 1e4) / 1e4;
      const near = nearestDistrict(lat, lng);
      if (!near) continue;
      out.push({
        externalKey: `sample|${day}|${i}`,
        detectedOn: day,
        lat,
        lng,
        frp: Math.round((2 + Math.exp(rand() * 3.2)) * 10) / 10,
        confidence: rand() > 0.25 ? 'n' : 'h',
        satellite: 'N',
        state: near.state,
        district: near.name,
        source: 'sample',
      });
    }
  }
  return out;
}

/** Replaces any existing sample detections with a fresh set anchored to today. */
export async function loadSampleHotspots({ days = 30, today = new Date() } = {}) {
  await pool.query("DELETE FROM fire_detections WHERE source = 'sample'");
  return storeDetections(generateSampleDetections({ days, today }));
}
