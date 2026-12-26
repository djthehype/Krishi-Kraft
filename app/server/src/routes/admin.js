import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { badRequest } from '../errors.js';
import { config } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { findDistrict } from '../services/districts.js';
import { syncFirms } from '../services/hotspots.js';

const router = Router();
router.use(requireAuth('admin'));

const group = async (sql) => Object.fromEntries((await query(sql)).rows.map((r) => [r.k, r.n]));

router.get('/summary', async (_req, res) => {
  const [users, listings, offers, traded, detections] = await Promise.all([
    group('SELECT role AS k, COUNT(*)::int AS n FROM users GROUP BY role'),
    group('SELECT status AS k, COUNT(*)::int AS n FROM stubble_listings GROUP BY status'),
    group('SELECT status AS k, COUNT(*)::int AS n FROM offers GROUP BY status'),
    query(
      `SELECT COALESCE(SUM(quantity_tonnes), 0) AS tonnes, COALESCE(SUM(quantity_tonnes * price_per_tonne), 0) AS revenue
       FROM offers WHERE status = 'accepted'`),
    query('SELECT source, COUNT(*)::int AS n, MAX(detected_on) AS latest FROM fire_detections GROUP BY source'),
  ]);
  res.json({
    users, listings, offers,
    traded: { tonnes: traded.rows[0].tonnes, revenue: traded.rows[0].revenue },
    detections: detections.rows,
    firmsConfigured: Boolean(config.firmsMapKey),
  });
});

const targetSchema = z.object({ targetTonnes: z.number().positive().max(10_000_000) });

router.get('/targets', async (_req, res) => {
  const { rows } = await query('SELECT district, state, target_tonnes FROM collection_targets ORDER BY state, district');
  res.json({ targets: rows.map((r) => ({ district: r.district, state: r.state, targetTonnes: r.target_tonnes })) });
});

router.put('/targets/:district', validate(targetSchema), async (req, res) => {
  const d = findDistrict(req.params.district);
  if (!d) throw badRequest('Unknown district');
  const { rows } = await query(
    `INSERT INTO collection_targets (district, state, target_tonnes) VALUES ($1,$2,$3)
     ON CONFLICT (district) DO UPDATE SET target_tonnes = EXCLUDED.target_tonnes RETURNING *`,
    [d.name, d.state, req.valid.body.targetTonnes],
  );
  res.json({ target: { district: rows[0].district, state: rows[0].state, targetTonnes: rows[0].target_tonnes } });
});

router.post('/hotspots/sync', async (_req, res) => {
  if (!config.firmsMapKey) throw badRequest('FIRMS_MAP_KEY is not configured on the server');
  res.json(await syncFirms({ days: 5 }));
});

export default router;
