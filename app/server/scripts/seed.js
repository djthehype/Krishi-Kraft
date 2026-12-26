// Demo data. Everything here is made up: the farmers, buyers, listings and offers are fictional.
//
//   npm run seed          wipes users/listings/offers and loads the demo data, plus sample hotspots
//   SEED_DEMO_DATA=true   the API calls seedDemoData() on boot, only if there are no users yet
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { migrate, pool, withTransaction } from '../src/db.js';
import { findDistrict } from '../src/services/districts.js';
import { loadSampleHotspots } from '../src/services/hotspots.js';

const DAY = 86_400_000;
const inDays = (d) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);

const FARMERS = [
  ['Gurpreet Singh', 'gurpreet@demo.org', 'Sangrur'],
  ['Harjinder Kaur', 'harjinder@demo.org', 'Ludhiana'],
  ['Balwinder Singh', 'balwinder@demo.org', 'Bathinda'],
  ['Sukhdev Singh', 'sukhdev@demo.org', 'Patiala'],
  ['Ramesh Kumar', 'ramesh@demo.org', 'Karnal'],
  ['Joginder Singh', 'joginder@demo.org', 'Kaithal'],
];

const BUYERS = [
  ['Anita Sharma', 'buyer@demo.org', 'GreenFuel Pellets Pvt Ltd'],
  ['Vikram Malhotra', 'vikram@demo.org', 'StrawBoard Packaging Co'],
  ['Neha Gupta', 'neha@demo.org', 'BioEnergy Partners'],
];

// [farmer index, title, straw, tonnes, price per tonne (INR), district override, available in N days, notes]
const LISTINGS = [
  [0, 'Paddy straw bales, baled and stacked', 'paddy', 60, 1800, null, 2, 'Square bales, ready to load from the field edge.'],
  [0, 'Loose paddy straw', 'paddy', 25, 1200, null, 5, null],
  [1, 'Baled paddy straw, 400 bales', 'paddy', 40, 1900, null, 1, 'Road access for trucks.'],
  [1, 'Wheat straw (bhoosa), dry', 'wheat', 18, 2400, null, 10, 'Stored under cover.'],
  [2, 'Paddy residue, 2 fields', 'paddy', 90, 1600, null, 3, 'Can supply in two lots.'],
  [3, 'Baled paddy straw', 'paddy', 35, 1850, null, 4, null],
  [4, 'Paddy straw bales near GT Road', 'paddy', 75, 2000, null, 2, 'Near GT Road, easy loading.'],
  [5, 'Paddy straw, loose', 'paddy', 30, 1300, null, 6, null],
  [4, 'Mixed straw, small lot', 'other', 8, 1500, null, 7, null],
];

// [buyer index, listing index, tonnes, price, status]
const OFFERS = [
  [0, 0, 20, 1850, 'accepted'], [1, 0, 15, 1800, 'accepted'], [2, 0, 10, 1700, 'pending'],
  [0, 2, 12, 1900, 'accepted'], [2, 4, 30, 1650, 'pending'], [1, 4, 25, 1600, 'rejected'],
  [0, 6, 55, 2000, 'accepted'], [1, 6, 10, 1950, 'pending'], [2, 3, 6, 2400, 'accepted'],
];

// A few district targets (tonnes sold through the platform per calendar year).
const TARGETS = { Sangrur: 100, Ludhiana: 400, Bathinda: 500, Patiala: 300, Karnal: 120, Kaithal: 300 };

async function insertTargets(db) {
  for (const [district, tonnes] of Object.entries(TARGETS)) {
    const d = findDistrict(district);
    await db.query(
      `INSERT INTO collection_targets (district, state, target_tonnes) VALUES ($1,$2,$3)
       ON CONFLICT (district) DO NOTHING`,
      [d.name, d.state, tonnes],
    );
  }
}

/** Wipes users, listings and offers, then loads the demo data and a fresh set of sample hotspots. */
export async function seedDemoData() {
  await migrate();
  const hash = await bcrypt.hash('Password123', 12);

  await withTransaction(async (c) => {
    await c.query('TRUNCATE offers, stubble_listings, collection_targets, users RESTART IDENTITY CASCADE');

    await c.query(
      "INSERT INTO users (email, password_hash, name, role) VALUES ('admin@demo.org', $1, 'Platform Admin', 'admin')",
      [hash],
    );
    const farmerIds = [];
    for (const [name, email, district] of FARMERS) {
      const d = findDistrict(district);
      const { rows } = await c.query(
        `INSERT INTO users (email, password_hash, name, role, state, district, lat, lng)
         VALUES ($1,$2,$3,'farmer',$4,$5,$6,$7) RETURNING id`,
        [email, hash, name, d.state, d.name, d.lat, d.lng],
      );
      farmerIds.push(rows[0].id);
    }
    const buyerIds = [];
    for (const [name, email, org] of BUYERS) {
      const { rows } = await c.query(
        "INSERT INTO users (email, password_hash, name, role, org_name) VALUES ($1,$2,$3,'buyer',$4) RETURNING id",
        [email, hash, name, org],
      );
      buyerIds.push(rows[0].id);
    }

    const listingIds = [];
    for (const [fi, title, straw, tonnes, price, districtOverride, days, notes] of LISTINGS) {
      const d = findDistrict(districtOverride ?? FARMERS[fi][2]);
      const { rows } = await c.query(
        `INSERT INTO stubble_listings
           (farmer_id, title, straw_type, quantity_tonnes, remaining_tonnes, price_per_tonne, state, district, lat, lng, available_from, notes)
         VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [farmerIds[fi], title, straw, tonnes, price, d.state, d.name, d.lat, d.lng, inDays(days), notes],
      );
      listingIds.push(rows[0].id);
    }

    for (const [bi, li, tonnes, price, status] of OFFERS) {
      await c.query(
        `INSERT INTO offers (listing_id, buyer_id, quantity_tonnes, price_per_tonne, status, decided_at)
         VALUES ($1,$2,$3,$4,$5, CASE WHEN $5 = 'pending' THEN NULL ELSE now() END)`,
        [listingIds[li], buyerIds[bi], tonnes, price, status],
      );
      if (status === 'accepted') {
        await c.query(
          `UPDATE stubble_listings SET remaining_tonnes = remaining_tonnes - $2::numeric,
             status = CASE WHEN remaining_tonnes - $2::numeric = 0 THEN 'sold_out' ELSE status END WHERE id = $1`,
          [listingIds[li], tonnes],
        );
      }
    }
    await insertTargets(c);
  });

  const hotspots = await loadSampleHotspots();
  console.log(`Seeded ${FARMERS.length} farmers, ${BUYERS.length} buyers, ${LISTINGS.length} listings, ${OFFERS.length} offers, ${hotspots} sample hotspots.`);
  console.log('Demo logins (password: Password123): farmer gurpreet@demo.org, buyer buyer@demo.org, admin admin@demo.org');
}

// Run directly: `node scripts/seed.js`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await seedDemoData();
  await pool.end();
}
