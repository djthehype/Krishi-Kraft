import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { boot, buyer, farmer, makeListing, makeOffer, sampleListing } from './helpers.js';

let ctx;
before(async () => { ctx = await boot(); });
after(() => ctx.close());

const clear = () => ctx.db.pool.query('TRUNCATE offers, stubble_listings RESTART IDENTITY CASCADE');

describe('creating listings', () => {
  test('a farmer can list stubble; it starts open with everything remaining', async () => {
    const { agent, user } = await farmer(ctx.app);
    const res = await agent.post('/api/listings').send(sampleListing({ quantityTonnes: 12.5 }));
    assert.equal(res.status, 201);
    const l = res.body.listing;
    assert.equal(l.status, 'open');
    assert.equal(l.remainingTonnes, 12.5);
    assert.equal(l.quantityTonnes, 12.5);
    assert.equal(l.farmer.id, user.id);
    assert.equal(l.farmer.email, undefined); // no contact details on public listings
  });

  test('the district defaults to the farmer\'s own and picks up its coordinates', async () => {
    const { agent } = await farmer(ctx.app, { district: 'Ludhiana' });
    const l = await makeListing(agent);
    assert.equal(l.district, 'Ludhiana');
    assert.equal(l.state, 'Punjab');
    assert.ok(Math.abs(l.lat - 30.901) < 0.01);
  });

  test('a farmer can list from a different district', async () => {
    const { agent } = await farmer(ctx.app, { district: 'Ludhiana' });
    const l = await makeListing(agent, { district: 'Karnal' });
    assert.equal(l.district, 'Karnal');
    assert.equal(l.state, 'Haryana');
  });

  test('anonymous users get 401 and buyers get 403', async () => {
    assert.equal((await request(ctx.app).post('/api/listings').send(sampleListing())).status, 401);
    const { agent } = await buyer(ctx.app);
    assert.equal((await agent.post('/api/listings').send(sampleListing())).status, 403);
  });

  test('validation: quantity, price, date, district and title', async () => {
    const { agent } = await farmer(ctx.app);
    const bad = [
      { quantityTonnes: 0 }, { quantityTonnes: -5 }, { quantityTonnes: '10' }, { pricePerTonne: 0 },
      { availableFrom: 'tomorrow' }, { availableFrom: '2026-13-45' }, { district: 'Atlantis' }, { title: 'ab' },
      { strawType: 'gold' }, { quantityTonnes: 1e9 },
    ];
    for (const patch of bad) {
      const res = await agent.post('/api/listings').send(sampleListing(patch));
      assert.equal(res.status, 400, JSON.stringify(patch));
    }
  });
});

describe('browsing the marketplace', () => {
  before(async () => {
    await clear();
    const a = (await farmer(ctx.app, { district: 'Sangrur' })).agent;
    const b = (await farmer(ctx.app, { district: 'Karnal' })).agent;
    await makeListing(a, { title: 'Sangrur paddy cheap', quantityTonnes: 50, pricePerTonne: 1200 });
    await makeListing(a, { title: 'Sangrur wheat straw', strawType: 'wheat', quantityTonnes: 5, pricePerTonne: 2500 });
    await makeListing(b, { title: 'Karnal paddy bales', quantityTonnes: 30, pricePerTonne: 2000 });
  });

  test('is public and lists open listings, newest first', async () => {
    const res = await request(ctx.app).get('/api/listings');
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 3);
    assert.equal(res.body.listings[0].title, 'Karnal paddy bales');
  });

  test('filters by district, straw type, minimum tonnes and maximum price', async () => {
    const get = async (qs) => (await request(ctx.app).get(`/api/listings?${qs}`)).body;
    assert.equal((await get('district=Karnal')).total, 1);
    assert.equal((await get('strawType=wheat')).total, 1);
    assert.equal((await get('minTonnes=20')).total, 2);
    assert.equal((await get('maxPrice=1500')).total, 1);
    assert.equal((await get('district=Sangrur&strawType=paddy')).total, 1);
  });

  test('keyword search matches the title and the district', async () => {
    const byTitle = (await request(ctx.app).get('/api/listings?q=bales')).body;
    assert.equal(byTitle.total, 1);
    const byDistrict = (await request(ctx.app).get('/api/listings?q=sangrur')).body;
    assert.equal(byDistrict.total, 2);
  });

  test('"near me" sorts by distance and respects the radius', async () => {
    // Standing in Sangrur: Sangrur listings are ~0 km away, Karnal is ~100+ km.
    const near = (await request(ctx.app).get('/api/listings?lat=30.245&lng=75.842&sort=distance')).body;
    assert.equal(near.listings[0].district, 'Sangrur');
    assert.ok(near.listings[0].distanceKm < 1);
    assert.ok(near.listings.at(-1).distanceKm > 80);
    const tight = (await request(ctx.app).get('/api/listings?lat=30.245&lng=75.842&radiusKm=25')).body;
    assert.equal(tight.total, 2);
    assert.ok(tight.listings.every((l) => l.distanceKm <= 25));
  });

  test('sorting by price puts the cheapest first', async () => {
    const { listings } = (await request(ctx.app).get('/api/listings?sort=price')).body;
    assert.deepEqual(listings.map((l) => l.pricePerTonne), [1200, 2000, 2500]);
  });

  test('pagination returns the total and honours page size', async () => {
    const p1 = (await request(ctx.app).get('/api/listings?pageSize=2&page=1')).body;
    const p2 = (await request(ctx.app).get('/api/listings?pageSize=2&page=2')).body;
    assert.equal(p1.total, 3);
    assert.equal(p1.listings.length, 2);
    assert.equal(p2.listings.length, 1);
    const ids = new Set([...p1.listings, ...p2.listings].map((l) => l.id));
    assert.equal(ids.size, 3);
  });

  test('bad query parameters are rejected', async () => {
    for (const qs of ['pageSize=500', 'page=0', 'sort=random', 'status=deleted', 'lat=abc&lng=1', 'minTonnes=-1']) {
      assert.equal((await request(ctx.app).get(`/api/listings?${qs}`)).status, 400, qs);
    }
  });

  test('SQL injection through search parameters returns data, not an error or a dump', async () => {
    for (const q of ["'; DROP TABLE stubble_listings; --", "' OR '1'='1", '%']) {
      const res = await request(ctx.app).get('/api/listings').query({ q, district: q });
      assert.equal(res.status, 200, q);
      assert.equal(res.body.total, 0, q);
    }
    assert.equal((await request(ctx.app).get('/api/listings')).body.total, 3); // table still there
  });

  test('a single listing can be fetched; unknown and non-numeric ids give 404', async () => {
    const { listings } = (await request(ctx.app).get('/api/listings')).body;
    const one = await request(ctx.app).get(`/api/listings/${listings[0].id}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.listing.id, listings[0].id);
    assert.equal((await request(ctx.app).get('/api/listings/99999')).status, 404);
    assert.equal((await request(ctx.app).get('/api/listings/abc')).status, 404);
    assert.equal((await request(ctx.app).get('/api/listings/1;DROP TABLE users')).status, 404);
  });
});

describe('managing your own listings', () => {
  test('only the owner can edit; others get 403', async () => {
    const owner = await farmer(ctx.app);
    const other = await farmer(ctx.app);
    const l = await makeListing(owner.agent);
    assert.equal((await other.agent.patch(`/api/listings/${l.id}`).send({ pricePerTonne: 1 })).status, 403);
    assert.equal((await other.agent.delete(`/api/listings/${l.id}`)).status, 403);
    const ok = await owner.agent.patch(`/api/listings/${l.id}`).send({ pricePerTonne: 2100, notes: 'Updated' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.listing.pricePerTonne, 2100);
    assert.equal(ok.body.listing.title, l.title); // untouched fields stay (no Zod default leakage)
    assert.equal(ok.body.listing.strawType, 'paddy');
  });

  test('a PATCH cannot change quantity, owner or remaining tonnes', async () => {
    const owner = await farmer(ctx.app);
    const l = await makeListing(owner.agent, { quantityTonnes: 10 });
    await owner.agent.patch(`/api/listings/${l.id}`).send({ quantityTonnes: 999, remainingTonnes: 999, farmer_id: 1 });
    const { rows } = await ctx.db.query('SELECT * FROM stubble_listings WHERE id = $1', [l.id]);
    assert.equal(rows[0].quantity_tonnes, 10);
    assert.equal(rows[0].remaining_tonnes, 10);
    assert.notEqual(rows[0].farmer_id, 1);
  });

  test('closing a listing hides it from the marketplace and rejects pending offers', async () => {
    const owner = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(owner.agent);
    const offer = await makeOffer(b.agent, l.id);
    const res = await owner.agent.patch(`/api/listings/${l.id}`).send({ status: 'closed' });
    assert.equal(res.body.listing.status, 'closed');
    const { rows } = await ctx.db.query('SELECT status FROM offers WHERE id = $1', [offer.id]);
    assert.equal(rows[0].status, 'rejected');
    const open = (await request(ctx.app).get('/api/listings?pageSize=50')).body.listings;
    assert.ok(!open.some((x) => x.id === l.id));
    assert.equal((await b.agent.post(`/api/listings/${l.id}/offers`).send({ quantityTonnes: 1 })).status, 409);
  });

  test('a closed listing can be reopened', async () => {
    const owner = await farmer(ctx.app);
    const l = await makeListing(owner.agent);
    await owner.agent.patch(`/api/listings/${l.id}`).send({ status: 'closed' });
    const res = await owner.agent.patch(`/api/listings/${l.id}`).send({ status: 'open' });
    assert.equal(res.body.listing.status, 'open');
  });

  test('a listing with accepted sales cannot be deleted; one without can', async () => {
    const owner = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const sold = await makeListing(owner.agent);
    const offer = await makeOffer(b.agent, sold.id);
    await owner.agent.post(`/api/offers/${offer.id}/accept`);
    assert.equal((await owner.agent.delete(`/api/listings/${sold.id}`)).status, 409);

    const fresh = await makeListing(owner.agent);
    assert.equal((await owner.agent.delete(`/api/listings/${fresh.id}`)).status, 204);
    assert.equal((await request(ctx.app).get(`/api/listings/${fresh.id}`)).status, 404);
  });

  test('"my listings" shows closed and sold-out ones with pending-offer counts', async () => {
    const owner = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(owner.agent);
    await makeOffer(b.agent, l.id);
    const closed = await makeListing(owner.agent, { title: 'Closed lot' });
    await owner.agent.patch(`/api/listings/${closed.id}`).send({ status: 'closed' });
    const res = await owner.agent.get('/api/me/listings');
    assert.equal(res.body.listings.length, 2);
    assert.equal(res.body.listings.find((x) => x.id === l.id).pendingOffers, 1);
    assert.equal((await b.agent.get('/api/me/listings')).status, 403);
  });
});
