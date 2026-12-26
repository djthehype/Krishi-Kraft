import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { findDistrict } from '../services/districts.js';
import { mapOffer } from './offers.js';

const router = Router();

// Express 5 no longer supports regex in route paths, so numeric ids are checked here.
router.param('id', (_req, _res, next, id) => (/^\d{1,9}$/.test(id) ? next() : next(notFound('Listing not found'))));

const SELECT_LISTING = `
  SELECT l.*, u.name AS farmer_name`;
const FROM_LISTING = `
  FROM stubble_listings l JOIN users u ON u.id = l.farmer_id`;

export const mapListing = (r) => ({
  id: r.id,
  title: r.title,
  strawType: r.straw_type,
  quantityTonnes: r.quantity_tonnes,
  remainingTonnes: r.remaining_tonnes,
  pricePerTonne: r.price_per_tonne,
  state: r.state,
  district: r.district,
  lat: r.lat,
  lng: r.lng,
  availableFrom: r.available_from,
  notes: r.notes,
  status: r.status,
  createdAt: r.created_at,
  farmer: { id: r.farmer_id, name: r.farmer_name },
  ...(r.distance_km != null && { distanceKm: Math.round(r.distance_km * 10) / 10 }),
  ...(r.pending_offers != null && { pendingOffers: Number(r.pending_offers) }),
});

const districtName = z.string().trim().refine((v) => findDistrict(v), 'Choose a district from the list');

const createSchema = z.object({
  title: z.string().trim().min(3).max(120),
  strawType: z.enum(['paddy', 'wheat', 'other']).default('paddy'),
  quantityTonnes: z.number().positive().max(100_000),
  pricePerTonne: z.number().positive().max(1_000_000),
  district: districtName.optional(), // defaults to the farmer's own district
  availableFrom: z.iso.date(),
  notes: z.string().trim().max(1000).optional(),
});

// PATCH schema is built without defaults on purpose: Zod applies defaults even inside .partial().
const updateSchema = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  pricePerTonne: z.number().positive().max(1_000_000).optional(),
  availableFrom: z.iso.date().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(['open', 'closed']).optional(),
});

const searchSchema = z.object({
  q: z.string().trim().max(80).optional(),
  district: z.string().trim().max(60).optional(),
  strawType: z.enum(['paddy', 'wheat', 'other']).optional(),
  minTonnes: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  status: z.enum(['open', 'sold_out', 'closed']).default('open'),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().min(1).max(2000).optional(),
  sort: z.enum(['newest', 'price', 'distance']).default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});

// Public: anyone can browse the marketplace.
router.get('/', validate(searchSchema, 'query'), async (req, res) => {
  const v = req.valid.query;
  const params = [];
  const add = (value) => { params.push(value); return `$${params.length}`; };
  const where = [`l.status = ${add(v.status)}`];

  if (v.q) {
    const like = add(`%${v.q}%`);
    where.push(`(l.title ILIKE ${like} OR l.district ILIKE ${like})`);
  }
  if (v.district) where.push(`l.district = ${add(v.district)}`);
  if (v.strawType) where.push(`l.straw_type = ${add(v.strawType)}`);
  if (v.minTonnes != null) where.push(`l.remaining_tonnes >= ${add(v.minTonnes)}`);
  if (v.maxPrice != null) where.push(`l.price_per_tonne <= ${add(v.maxPrice)}`);

  let distance = 'NULL::float8';
  const geo = v.lat != null && v.lng != null;
  if (geo) {
    const la = add(v.lat);
    const ln = add(v.lng);
    distance = `(6371 * 2 * asin(sqrt(
      power(sin(radians(l.lat - ${la}) / 2), 2) +
      cos(radians(${la})) * cos(radians(l.lat)) * power(sin(radians(l.lng - ${ln}) / 2), 2))))`;
    where.push('l.lat IS NOT NULL AND l.lng IS NOT NULL');
  }
  const outer = [];
  if (geo && v.radiusKm != null) outer.push(`distance_km <= ${add(v.radiusKm)}`);

  const order = {
    newest: 'created_at DESC, id DESC',
    price: 'price_per_tonne ASC, id',
    distance: geo ? 'distance_km ASC, id' : 'created_at DESC, id DESC',
  }[v.sort];

  const limit = add(v.pageSize);
  const offset = add((v.page - 1) * v.pageSize);
  const { rows } = await query(
    `SELECT *, COUNT(*) OVER() AS total FROM (
       ${SELECT_LISTING}, ${distance} AS distance_km ${FROM_LISTING} WHERE ${where.join(' AND ')}
     ) s ${outer.length ? `WHERE ${outer.join(' AND ')}` : ''}
     ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  res.json({ listings: rows.map(mapListing), total: rows[0] ? Number(rows[0].total) : 0, page: v.page, pageSize: v.pageSize });
});

router.get('/:id', async (req, res) => {
  const { rows } = await query(`${SELECT_LISTING} ${FROM_LISTING} WHERE l.id = $1`, [req.params.id]);
  if (!rows[0]) throw notFound('Listing not found');
  res.json({ listing: mapListing(rows[0]) });
});

router.post('/', requireAuth('farmer'), validate(createSchema), async (req, res) => {
  const v = req.valid.body;
  const { rows: me } = await query('SELECT district FROM users WHERE id = $1', [req.auth.id]);
  const d = findDistrict(v.district ?? me[0]?.district);
  if (!d) throw badRequest('Choose a district for this listing');

  const { rows } = await query(
    `INSERT INTO stubble_listings
       (farmer_id, title, straw_type, quantity_tonnes, remaining_tonnes, price_per_tonne, state, district, lat, lng, available_from, notes)
     VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [req.auth.id, v.title, v.strawType, v.quantityTonnes, v.pricePerTonne, d.state, d.name, d.lat, d.lng, v.availableFrom, v.notes ?? null],
  );
  const full = await query(`${SELECT_LISTING} ${FROM_LISTING} WHERE l.id = $1`, [rows[0].id]);
  res.status(201).json({ listing: mapListing(full.rows[0]) });
});

/** Loads a listing and checks the caller owns it (admins may not edit farmers' listings). */
async function ownListing(id, auth, client) {
  const { rows } = await client.query('SELECT * FROM stubble_listings WHERE id = $1 FOR UPDATE', [id]);
  if (!rows[0]) throw notFound('Listing not found');
  if (rows[0].farmer_id !== auth.id) throw forbidden('You can only change your own listings');
  return rows[0];
}

router.patch('/:id', requireAuth('farmer'), validate(updateSchema), async (req, res) => {
  const v = req.valid.body;
  await withTransaction(async (c) => {
    const listing = await ownListing(req.params.id, req.auth, c);
    if (v.status === 'open' && listing.status === 'sold_out') throw conflict('A sold-out listing cannot be reopened');
    if (v.status === 'open' && listing.status === 'closed' && Number(listing.remaining_tonnes) === 0) {
      throw conflict('Nothing is left to sell on this listing');
    }
    await c.query(
      `UPDATE stubble_listings SET
         title = COALESCE($2, title),
         price_per_tonne = COALESCE($3, price_per_tonne),
         available_from = COALESCE($4, available_from),
         notes = CASE WHEN $5::boolean THEN $6 ELSE notes END,
         status = COALESCE($7, status)
       WHERE id = $1`,
      [listing.id, v.title ?? null, v.pricePerTonne ?? null, v.availableFrom ?? null, 'notes' in v, v.notes ?? null,
        listing.status === 'sold_out' ? null : (v.status ?? null)],
    );
    // Closing a listing means pending offers can no longer be accepted.
    if (v.status === 'closed') {
      await c.query(
        "UPDATE offers SET status = 'rejected', decided_at = now() WHERE listing_id = $1 AND status = 'pending'",
        [listing.id],
      );
    }
  });
  const full = await query(`${SELECT_LISTING} ${FROM_LISTING} WHERE l.id = $1`, [req.params.id]);
  res.json({ listing: mapListing(full.rows[0]) });
});

router.delete('/:id', requireAuth('farmer'), async (req, res) => {
  await withTransaction(async (c) => {
    const listing = await ownListing(req.params.id, req.auth, c);
    const sold = await c.query("SELECT 1 FROM offers WHERE listing_id = $1 AND status = 'accepted' LIMIT 1", [listing.id]);
    if (sold.rowCount) throw conflict('This listing has accepted sales, so it cannot be deleted. Close it instead.');
    await c.query('DELETE FROM stubble_listings WHERE id = $1', [listing.id]);
  });
  res.status(204).end();
});

// ---- offers on a listing

const offerSchema = z.object({
  quantityTonnes: z.number().positive().max(100_000),
  pricePerTonne: z.number().positive().max(1_000_000).optional(), // defaults to the asking price
  message: z.string().trim().max(500).optional(),
});

router.post('/:id/offers', requireAuth('buyer'), validate(offerSchema), async (req, res) => {
  const v = req.valid.body;
  const offer = await withTransaction(async (c) => {
    // Lock the listing row so a concurrent accept/close can't race with this check.
    const { rows } = await c.query('SELECT * FROM stubble_listings WHERE id = $1 FOR UPDATE', [req.params.id]);
    const listing = rows[0];
    if (!listing) throw notFound('Listing not found');
    if (listing.status !== 'open') throw conflict('This listing is no longer open');
    if (v.quantityTonnes > Number(listing.remaining_tonnes)) {
      throw badRequest(`Only ${listing.remaining_tonnes} tonnes are available`);
    }
    const dup = await c.query(
      "SELECT 1 FROM offers WHERE listing_id = $1 AND buyer_id = $2 AND status = 'pending'",
      [listing.id, req.auth.id],
    );
    if (dup.rowCount) throw conflict('You already have a pending offer on this listing. Withdraw it to make a new one.');

    const ins = await c.query(
      `INSERT INTO offers (listing_id, buyer_id, quantity_tonnes, price_per_tonne, message)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [listing.id, req.auth.id, v.quantityTonnes, v.pricePerTonne ?? listing.price_per_tonne, v.message ?? null],
    );
    return ins.rows[0];
  });
  res.status(201).json({ offer: mapOffer(offer) });
});

// The farmer who owns the listing sees who is offering what.
router.get('/:id/offers', requireAuth('farmer'), async (req, res) => {
  const { rows: own } = await query('SELECT farmer_id FROM stubble_listings WHERE id = $1', [req.params.id]);
  if (!own[0]) throw notFound('Listing not found');
  if (own[0].farmer_id !== req.auth.id) throw forbidden('You can only view offers on your own listings');
  const { rows } = await query(
    `SELECT o.*, u.name AS buyer_name, u.org_name AS buyer_org
     FROM offers o JOIN users u ON u.id = o.buyer_id
     WHERE o.listing_id = $1 ORDER BY (o.status = 'pending') DESC, o.created_at DESC`,
    [req.params.id],
  );
  res.json({ offers: rows.map(mapOffer) });
});

export default router;
