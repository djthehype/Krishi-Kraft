import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { conflict, forbidden, notFound } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.param('id', (_req, _res, next, id) => (/^\d{1,9}$/.test(id) ? next() : next(notFound('Offer not found'))));

export const mapOffer = (r) => ({
  id: r.id,
  listingId: r.listing_id,
  quantityTonnes: r.quantity_tonnes,
  pricePerTonne: r.price_per_tonne,
  total: Math.round(r.quantity_tonnes * r.price_per_tonne * 100) / 100,
  message: r.message,
  status: r.status,
  createdAt: r.created_at,
  decidedAt: r.decided_at,
  ...(r.buyer_name && { buyer: { id: r.buyer_id, name: r.buyer_name, orgName: r.buyer_org } }),
  ...(r.listing_title && {
    listing: { id: r.listing_id, title: r.listing_title, district: r.listing_district, status: r.listing_status },
  }),
});

// A buyer's own offers, newest first.
router.get('/mine', requireAuth('buyer'), async (req, res) => {
  const { rows } = await query(
    `SELECT o.*, l.title AS listing_title, l.district AS listing_district, l.status AS listing_status
     FROM offers o JOIN stubble_listings l ON l.id = o.listing_id
     WHERE o.buyer_id = $1 ORDER BY o.created_at DESC`,
    [req.auth.id],
  );
  res.json({ offers: rows.map(mapOffer) });
});

/**
 * Accepting an offer reserves stock. The listing row is locked first, so two farmers' devices (or two
 * concurrent requests) can never sell the same tonnes twice.
 */
router.post('/:id/accept', requireAuth('farmer'), async (req, res) => {
  const offer = await withTransaction(async (c) => {
    const found = await c.query('SELECT listing_id FROM offers WHERE id = $1', [req.params.id]);
    if (!found.rows[0]) throw notFound('Offer not found');

    const { rows: lrows } = await c.query('SELECT * FROM stubble_listings WHERE id = $1 FOR UPDATE', [found.rows[0].listing_id]);
    const listing = lrows[0];
    if (listing.farmer_id !== req.auth.id) throw forbidden('You can only decide offers on your own listings');

    // Re-read the offer after taking the lock: another request may have decided it meanwhile.
    const { rows: orows } = await c.query('SELECT * FROM offers WHERE id = $1', [req.params.id]);
    const o = orows[0];
    if (o.status !== 'pending') throw conflict(`This offer is already ${o.status}`);
    if (listing.status !== 'open') throw conflict('This listing is no longer open');
    if (Number(o.quantity_tonnes) > Number(listing.remaining_tonnes)) {
      throw conflict(`Only ${listing.remaining_tonnes} tonnes are left, less than this offer's ${o.quantity_tonnes}`);
    }

    const remaining = Math.round((Number(listing.remaining_tonnes) - Number(o.quantity_tonnes)) * 100) / 100;
    await c.query(
      "UPDATE stubble_listings SET remaining_tonnes = $2::numeric, status = CASE WHEN $2::numeric = 0 THEN 'sold_out' ELSE status END WHERE id = $1",
      [listing.id, remaining],
    );
    const upd = await c.query("UPDATE offers SET status = 'accepted', decided_at = now() WHERE id = $1 RETURNING *", [o.id]);
    if (remaining === 0) {
      await c.query(
        "UPDATE offers SET status = 'rejected', decided_at = now() WHERE listing_id = $1 AND status = 'pending'",
        [listing.id],
      );
    }
    return upd.rows[0];
  });
  res.json({ offer: mapOffer(offer) });
});

router.post('/:id/reject', requireAuth('farmer'), async (req, res) => {
  const offer = await withTransaction(async (c) => {
    const { rows } = await c.query(
      `SELECT o.*, l.farmer_id FROM offers o JOIN stubble_listings l ON l.id = o.listing_id
       WHERE o.id = $1 FOR UPDATE OF o`,
      [req.params.id],
    );
    if (!rows[0]) throw notFound('Offer not found');
    if (rows[0].farmer_id !== req.auth.id) throw forbidden('You can only decide offers on your own listings');
    if (rows[0].status !== 'pending') throw conflict(`This offer is already ${rows[0].status}`);
    const upd = await c.query("UPDATE offers SET status = 'rejected', decided_at = now() WHERE id = $1 RETURNING *", [req.params.id]);
    return upd.rows[0];
  });
  res.json({ offer: mapOffer(offer) });
});

router.post('/:id/withdraw', requireAuth('buyer'), async (req, res) => {
  const offer = await withTransaction(async (c) => {
    const { rows } = await c.query('SELECT * FROM offers WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!rows[0]) throw notFound('Offer not found');
    if (rows[0].buyer_id !== req.auth.id) throw forbidden('You can only withdraw your own offers');
    if (rows[0].status !== 'pending') throw conflict(`This offer is already ${rows[0].status}`);
    const upd = await c.query("UPDATE offers SET status = 'withdrawn', decided_at = now() WHERE id = $1 RETURNING *", [req.params.id]);
    return upd.rows[0];
  });
  res.json({ offer: mapOffer(offer) });
});

export default router;
