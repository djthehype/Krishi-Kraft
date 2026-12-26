// Incentives API, public impact numbers, admin endpoints and the demo seed.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { adminAgent, boot, buyer, farmer, makeListing, makeOffer } from './helpers.js';

let ctx;
before(async () => { ctx = await boot(); });
after(() => ctx.close());

/** Farmer sells `tonnes` at `price` to a fresh buyer. */
async function sale(f, listing, tonnes, price) {
  const b = await buyer(ctx.app);
  const o = await makeOffer(b.agent, listing.id, { quantityTonnes: tonnes, pricePerTonne: price });
  const res = await f.agent.post(`/api/offers/${o.id}/accept`);
  assert.equal(res.status, 200);
}

describe('incentives API', () => {
  test('requires a farmer session', async () => {
    assert.equal((await request(ctx.app).get('/api/me/incentives')).status, 401);
    const b = await buyer(ctx.app);
    assert.equal((await b.agent.get('/api/me/incentives')).status, 403);
  });

  test('a farmer with no sales starts at Starter with nothing earned', async () => {
    const f = await farmer(ctx.app, { district: 'Patiala' });
    const { body } = await f.agent.get('/api/me/incentives');
    assert.equal(body.tier, 'Starter');
    assert.equal(body.total, 0);
    assert.equal(body.model.simulated, true);
    assert.equal(body.nextTier.name, 'Bronze');
  });

  test('accepted sales count towards tier and bonus; pending and rejected offers do not', async () => {
    const f = await farmer(ctx.app, { district: 'Jind' });
    const l = await makeListing(f.agent, { quantityTonnes: 100 });
    await sale(f, l, 12, 2000); // 24,000 revenue, Bronze (2%) = 480
    const b = await buyer(ctx.app);
    await makeOffer(b.agent, l.id, { quantityTonnes: 50 }); // pending: ignored
    const { body } = await f.agent.get('/api/me/incentives');
    assert.equal(body.tonnes, 12);
    assert.equal(body.revenue, 24_000);
    assert.equal(body.tier, 'Bronze');
    assert.equal(body.bonus, 480);
    assert.equal(body.total, 24_480);
    assert.equal(body.co2AvoidedTonnes, 17.52);
  });

  test('the community share pays out only once the district target is reached', async () => {
    await ctx.db.query(
      "INSERT INTO collection_targets (district, state, target_tonnes) VALUES ('Moga','Punjab',20) ON CONFLICT (district) DO UPDATE SET target_tonnes = 20",
    );
    const f = await farmer(ctx.app, { district: 'Moga' });
    const l = await makeListing(f.agent, { quantityTonnes: 100 });
    await sale(f, l, 12, 1000);
    let { body } = await f.agent.get('/api/me/incentives');
    assert.equal(body.community.reached, false);
    assert.equal(body.community.share, 0);
    assert.equal(body.community.progressPct, 60);

    await sale(f, l, 10, 1000); // district total 22 t >= 20 t target
    ({ body } = await f.agent.get('/api/me/incentives'));
    assert.equal(body.community.reached, true);
    assert.equal(body.community.pool, 220); // 1% of 22,000
    assert.equal(body.community.share, 220); // the only seller in Moga
  });

  test('another farmer\'s sales never leak into my totals', async () => {
    const a = await farmer(ctx.app, { district: 'Fazilka' });
    const other = await farmer(ctx.app, { district: 'Fazilka' });
    const l = await makeListing(other.agent, { quantityTonnes: 50 });
    await sale(other, l, 30, 1500);
    const { body } = await a.agent.get('/api/me/incentives');
    assert.equal(body.tonnes, 0);
    assert.equal(body.revenue, 0);
  });
});

describe('public impact numbers', () => {
  test('tonnes sold, farmers paid and CO2 avoided reflect accepted sales only', async () => {
    await ctx.db.query('TRUNCATE offers, stubble_listings RESTART IDENTITY CASCADE');
    const f1 = await farmer(ctx.app);
    const f2 = await farmer(ctx.app);
    const l1 = await makeListing(f1.agent, { quantityTonnes: 20 });
    const l2 = await makeListing(f2.agent, { quantityTonnes: 30 });
    await sale(f1, l1, 5, 2000);
    await sale(f2, l2, 10, 1000);
    const b = await buyer(ctx.app);
    await makeOffer(b.agent, l2.id, { quantityTonnes: 5 }); // pending, not counted

    const { status, body } = await request(ctx.app).get('/api/impact');
    assert.equal(status, 200);
    assert.equal(body.tonnesSold, 15);
    assert.equal(body.revenueToFarmers, 20_000);
    assert.equal(body.farmersPaid, 2);
    assert.equal(body.co2AvoidedTonnes, 21.9);
    assert.equal(body.openListings, 2);
    assert.equal(body.tonnesAvailable, 35); // 15 + 20 left
  });

  test('works on an empty marketplace', async () => {
    await ctx.db.query('TRUNCATE offers, stubble_listings, fire_detections RESTART IDENTITY CASCADE');
    const { body } = await request(ctx.app).get('/api/impact');
    assert.equal(body.tonnesSold, 0);
    assert.equal(body.fires7d.count, 0);
  });
});

describe('admin endpoints', () => {
  test('anonymous gets 401; farmers and buyers get 403', async () => {
    const paths = [['get', '/api/admin/summary'], ['get', '/api/admin/targets'], ['put', '/api/admin/targets/Moga'], ['post', '/api/admin/hotspots/sync']];
    for (const [m, p] of paths) {
      assert.equal((await request(ctx.app)[m](p).send({ targetTonnes: 5 })).status, 401, p);
      const f = await farmer(ctx.app);
      assert.equal((await f.agent[m](p).send({ targetTonnes: 5 })).status, 403, p);
      const b = await buyer(ctx.app);
      assert.equal((await b.agent[m](p).send({ targetTonnes: 5 })).status, 403, p);
    }
  });

  test('summary counts users, listings, offers and trade', async () => {
    const admin = await adminAgent(ctx);
    const res = await admin.get('/api/admin/summary');
    assert.equal(res.status, 200);
    assert.ok(res.body.users.admin >= 1);
    assert.ok(res.body.users.farmer >= 1);
    assert.equal(typeof res.body.traded.tonnes, 'number');
    assert.equal(typeof res.body.firmsConfigured, 'boolean');
  });

  test('a district target can be set, changed and is validated', async () => {
    const admin = await adminAgent(ctx);
    const set = await admin.put('/api/admin/targets/Barnala').send({ targetTonnes: 250 });
    assert.equal(set.status, 200);
    assert.equal(set.body.target.state, 'Punjab');
    await admin.put('/api/admin/targets/Barnala').send({ targetTonnes: 300 });
    const list = (await admin.get('/api/admin/targets')).body.targets.filter((t) => t.district === 'Barnala');
    assert.equal(list.length, 1);
    assert.equal(list[0].targetTonnes, 300);
    assert.equal((await admin.put('/api/admin/targets/Atlantis').send({ targetTonnes: 5 })).status, 400);
    assert.equal((await admin.put('/api/admin/targets/Barnala').send({ targetTonnes: -5 })).status, 400);
    assert.equal((await admin.put('/api/admin/targets/Barnala').send({ targetTonnes: '5' })).status, 400);
  });

  test('syncing hotspots without a FIRMS key explains what is missing', async () => {
    const admin = await adminAgent(ctx);
    const res = await admin.post('/api/admin/hotspots/sync');
    assert.equal(res.status, 400);
    assert.match(res.body.error, /FIRMS_MAP_KEY/);
  });
});

describe('demo seed', () => {
  test('loads farmers, buyers, listings, offers and sample hotspots that the API serves', async () => {
    const { seedDemoData } = await import('../scripts/seed.js'); // imported after boot() so it uses the test DB
    await seedDemoData();

    const farmerLogin = await request(ctx.app).post('/api/auth/login').send({ email: 'gurpreet@demo.org', password: 'Password123' });
    assert.equal(farmerLogin.status, 200);
    assert.equal(farmerLogin.body.user.role, 'farmer');
    assert.equal((await request(ctx.app).post('/api/auth/login').send({ email: 'buyer@demo.org', password: 'Password123' })).body.user.role, 'buyer');
    assert.equal((await request(ctx.app).post('/api/auth/login').send({ email: 'admin@demo.org', password: 'Password123' })).body.user.role, 'admin');

    const listings = (await request(ctx.app).get('/api/listings?pageSize=50')).body;
    assert.ok(listings.total >= 7);
    const stats = (await request(ctx.app).get('/api/hotspots/stats?days=30')).body;
    assert.equal(stats.source, 'sample');
    assert.ok(stats.total > 500);
  });

  test('seeded stock is consistent: remaining equals quantity minus accepted offers', async () => {
    const { rows } = await ctx.db.query(
      `SELECT l.id, l.quantity_tonnes - l.remaining_tonnes AS sold,
              COALESCE((SELECT SUM(quantity_tonnes) FROM offers o WHERE o.listing_id = l.id AND o.status = 'accepted'), 0) AS accepted
       FROM stubble_listings l`);
    assert.ok(rows.length > 0);
    for (const r of rows) assert.equal(r.sold, r.accepted, `listing ${r.id}`);
  });

  test('a seeded farmer\'s dashboard shows an incentive tier from the seeded sales', async () => {
    const agent = request.agent(ctx.app);
    await agent.post('/api/auth/login').send({ email: 'gurpreet@demo.org', password: 'Password123' });
    const { body } = await agent.get('/api/me/incentives');
    assert.equal(body.tonnes, 35);
    assert.equal(body.tier, 'Bronze');
  });
});
