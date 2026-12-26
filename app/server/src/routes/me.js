import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { co2AvoidedTonnes, CO2_TONNES_PER_TONNE_STRAW } from '../services/impact.js';
import { COMMUNITY_POOL_PCT, TIERS, computeIncentives } from '../services/incentives.js';
import { mapListing } from './listings.js';

const router = Router();

// The farmer's own listings, including closed and sold-out ones, with a count of pending offers.
router.get('/listings', requireAuth('farmer'), async (req, res) => {
  const { rows } = await query(
    `SELECT l.*, u.name AS farmer_name,
            (SELECT COUNT(*) FROM offers o WHERE o.listing_id = l.id AND o.status = 'pending') AS pending_offers
     FROM stubble_listings l JOIN users u ON u.id = l.farmer_id
     WHERE l.farmer_id = $1 ORDER BY l.created_at DESC, l.id DESC`,
    [req.auth.id],
  );
  res.json({ listings: rows.map(mapListing) });
});

const THIS_YEAR = 'EXTRACT(YEAR FROM o.decided_at) = EXTRACT(YEAR FROM now())';

// What the farmer has sold this year and what the incentive model gives them for it.
router.get('/incentives', requireAuth('farmer'), async (req, res) => {
  const { rows: me } = await query('SELECT district FROM users WHERE id = $1', [req.auth.id]);
  const district = me[0]?.district ?? null;

  const [mine, community, target] = await Promise.all([
    query(
      `SELECT COALESCE(SUM(o.quantity_tonnes), 0) AS tonnes, COALESCE(SUM(o.quantity_tonnes * o.price_per_tonne), 0) AS revenue
       FROM offers o JOIN stubble_listings l ON l.id = o.listing_id
       WHERE l.farmer_id = $1 AND o.status = 'accepted' AND ${THIS_YEAR}`, [req.auth.id]),
    query(
      `SELECT COALESCE(SUM(o.quantity_tonnes), 0) AS tonnes, COALESCE(SUM(o.quantity_tonnes * o.price_per_tonne), 0) AS revenue
       FROM offers o JOIN stubble_listings l ON l.id = o.listing_id
       WHERE l.district = $1 AND o.status = 'accepted' AND ${THIS_YEAR}`, [district]),
    query('SELECT target_tonnes FROM collection_targets WHERE district = $1', [district]),
  ]);

  const result = computeIncentives({
    tonnes: mine.rows[0].tonnes,
    revenue: mine.rows[0].revenue,
    districtTonnes: community.rows[0].tonnes,
    districtRevenue: community.rows[0].revenue,
    districtTarget: target.rows[0]?.target_tonnes ?? null,
  });
  res.json({
    district,
    year: new Date().getUTCFullYear(),
    ...result,
    co2AvoidedTonnes: co2AvoidedTonnes(result.tonnes),
    model: { tiers: TIERS, communityPoolPct: COMMUNITY_POOL_PCT, co2TonnesPerTonneStraw: CO2_TONNES_PER_TONNE_STRAW, simulated: true },
  });
});

export default router;
