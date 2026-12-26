import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { validate } from '../middleware/validate.js';
import { DISTRICTS, findDistrict } from '../services/districts.js';

const router = Router();

const MAX_POINTS = 5000;

const windowSchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(7),
  district: z.string().trim().max(60).optional(),
});

const SOURCE_SQL = `
  CASE WHEN COUNT(*) = 0 THEN NULL
       WHEN COUNT(*) FILTER (WHERE source = 'firms') = COUNT(*) THEN 'firms'
       WHEN COUNT(*) FILTER (WHERE source = 'sample') = COUNT(*) THEN 'sample'
       ELSE 'mixed' END`;

// Static list used by registration, the listing form and the map's district filter.
router.get('/districts', (_req, res) => {
  res.json({ districts: DISTRICTS });
});

router.get('/', validate(windowSchema, 'query'), async (req, res) => {
  const { days, district } = req.valid.query;
  if (district && !findDistrict(district)) return res.json({ points: [], total: 0, capped: false });

  const params = [days];
  let where = 'detected_on >= CURRENT_DATE - ($1::int - 1)';
  if (district) { params.push(district); where += ` AND district = $${params.length}`; }

  const { rows } = await query(
    `SELECT lat, lng, detected_on AS date, frp, confidence, district, state, source, COUNT(*) OVER() AS total
     FROM fire_detections WHERE ${where}
     ORDER BY detected_on DESC, frp DESC NULLS LAST LIMIT ${MAX_POINTS}`,
    params,
  );
  const total = rows[0] ? Number(rows[0].total) : 0;
  res.json({
    points: rows.map(({ total: _t, ...p }) => p),
    total,
    capped: total > rows.length,
  });
});

router.get('/stats', validate(windowSchema, 'query'), async (req, res) => {
  const { days, district } = req.valid.query;
  const params = [days];
  let where = 'detected_on >= CURRENT_DATE - ($1::int - 1)';
  if (district) { params.push(district); where += ` AND district = $${params.length}`; }

  const [totals, byDay, byDistrict] = await Promise.all([
    query(
      `SELECT COUNT(*)::int AS total, COALESCE(SUM(frp), 0) AS frp_total, MAX(detected_on) AS latest, ${SOURCE_SQL} AS source
       FROM fire_detections WHERE ${where}`, params),
    query(
      `SELECT d::date AS date, COUNT(f.id)::int AS count
       FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, interval '1 day') AS d
       LEFT JOIN fire_detections f ON f.detected_on = d::date ${district ? 'AND f.district = $2' : ''}
       GROUP BY d ORDER BY d`, params),
    query(
      `SELECT district, state, COUNT(*)::int AS count, COALESCE(SUM(frp), 0) AS frp_total
       FROM fire_detections WHERE ${where}
       GROUP BY district, state ORDER BY count DESC, district LIMIT 10`, params),
  ]);

  const t = totals.rows[0];
  res.json({
    days,
    district: district ?? null,
    total: t.total,
    frpTotalMw: Math.round(t.frp_total),
    latestDate: t.latest,
    source: t.source, // 'firms' | 'sample' | 'mixed' | null (no data)
    byDay: byDay.rows,
    byDistrict: byDistrict.rows.map((r) => ({ district: r.district, state: r.state, count: r.count, frpTotalMw: Math.round(r.frp_total) })),
  });
});

export default router;
