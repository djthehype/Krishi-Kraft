import { Router } from 'express';
import { query } from '../db.js';
import { CO2_TONNES_PER_TONNE_STRAW, co2AvoidedTonnes } from '../services/impact.js';

const router = Router();

// Public headline numbers for the home page.
router.get('/', async (_req, res) => {
  const [sold, open, fires] = await Promise.all([
    query(
      `SELECT COALESCE(SUM(o.quantity_tonnes), 0) AS tonnes,
              COALESCE(SUM(o.quantity_tonnes * o.price_per_tonne), 0) AS revenue,
              COUNT(DISTINCT l.farmer_id)::int AS farmers
       FROM offers o JOIN stubble_listings l ON l.id = o.listing_id WHERE o.status = 'accepted'`),
    query(
      `SELECT COUNT(*)::int AS listings, COALESCE(SUM(remaining_tonnes), 0) AS tonnes
       FROM stubble_listings WHERE status = 'open'`),
    query(
      `SELECT COUNT(*)::int AS n,
              CASE WHEN COUNT(*) = 0 THEN NULL
                   WHEN COUNT(*) FILTER (WHERE source = 'firms') = COUNT(*) THEN 'firms'
                   WHEN COUNT(*) FILTER (WHERE source = 'sample') = COUNT(*) THEN 'sample'
                   ELSE 'mixed' END AS source
       FROM fire_detections WHERE detected_on >= CURRENT_DATE - 6`),
  ]);
  res.json({
    tonnesSold: sold.rows[0].tonnes,
    revenueToFarmers: Math.round(sold.rows[0].revenue),
    farmersPaid: sold.rows[0].farmers,
    co2AvoidedTonnes: co2AvoidedTonnes(sold.rows[0].tonnes),
    co2TonnesPerTonneStraw: CO2_TONNES_PER_TONNE_STRAW,
    openListings: open.rows[0].listings,
    tonnesAvailable: open.rows[0].tonnes,
    fires7d: { count: fires.rows[0].n, source: fires.rows[0].source },
  });
});

export default router;
