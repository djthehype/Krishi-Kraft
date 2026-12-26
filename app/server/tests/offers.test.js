import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { boot, buyer, farmer, makeListing, makeOffer } from './helpers.js';

let ctx;
before(async () => { ctx = await boot(); });
after(() => ctx.close());

const listingRow = async (id) => (await ctx.db.query('SELECT * FROM stubble_listings WHERE id = $1', [id])).rows[0];

describe('making offers', () => {
  test('a buyer can offer; the price defaults to the asking price and total is computed', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent, { pricePerTonne: 1900 });
    const o = await makeOffer(b.agent, l.id, { quantityTonnes: 4 });
    assert.equal(o.status, 'pending');
    assert.equal(o.pricePerTonne, 1900);
    assert.equal(o.total, 7600);
  });

  test('a buyer can counter at a different price', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent, { pricePerTonne: 2000 });
    const o = await makeOffer(b.agent, l.id, { quantityTonnes: 3, pricePerTonne: 1700, message: 'Bulk pickup' });
    assert.equal(o.pricePerTonne, 1700);
    assert.equal(o.message, 'Bulk pickup');
  });

  test('farmers and anonymous users cannot make offers', async () => {
    const f = await farmer(ctx.app);
    const l = await makeListing(f.agent);
    assert.equal((await f.agent.post(`/api/listings/${l.id}/offers`).send({ quantityTonnes: 1 })).status, 403);
    assert.equal((await request(ctx.app).post(`/api/listings/${l.id}/offers`).send({ quantityTonnes: 1 })).status, 401);
  });

  test('cannot offer for more than what remains', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent, { quantityTonnes: 5 });
    const res = await b.agent.post(`/api/listings/${l.id}/offers`).send({ quantityTonnes: 5.01 });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Only 5 tonnes/);
  });

  test('rejects zero, negative and non-numeric quantities and prices', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent);
    for (const body of [{ quantityTonnes: 0 }, { quantityTonnes: -1 }, { quantityTonnes: '2' }, { quantityTonnes: 1, pricePerTonne: -5 }, {}]) {
      assert.equal((await b.agent.post(`/api/listings/${l.id}/offers`).send(body)).status, 400, JSON.stringify(body));
    }
  });

  test('one pending offer per buyer per listing; withdrawing allows a new one', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent);
    const first = await makeOffer(b.agent, l.id);
    assert.equal((await b.agent.post(`/api/listings/${l.id}/offers`).send({ quantityTonnes: 1 })).status, 409);
    assert.equal((await b.agent.post(`/api/offers/${first.id}/withdraw`)).status, 200);
    assert.equal((await b.agent.post(`/api/listings/${l.id}/offers`).send({ quantityTonnes: 1 })).status, 201);
  });

  test('offers on unknown listings give 404', async () => {
    const b = await buyer(ctx.app);
    assert.equal((await b.agent.post('/api/listings/99999/offers').send({ quantityTonnes: 1 })).status, 404);
  });

  test('the listing owner sees offers with buyer company names; other farmers and buyers cannot', async () => {
    const f = await farmer(ctx.app);
    const other = await farmer(ctx.app);
    const b = await buyer(ctx.app, { orgName: 'Acme Pellets' });
    const l = await makeListing(f.agent);
    await makeOffer(b.agent, l.id);
    const res = await f.agent.get(`/api/listings/${l.id}/offers`);
    assert.equal(res.status, 200);
    assert.equal(res.body.offers[0].buyer.orgName, 'Acme Pellets');
    assert.equal(res.body.offers[0].buyer.email, undefined);
    assert.equal((await other.agent.get(`/api/listings/${l.id}/offers`)).status, 403);
    assert.equal((await b.agent.get(`/api/listings/${l.id}/offers`)).status, 403);
  });

  test('a buyer\'s offer list contains only their own offers', async () => {
    const f = await farmer(ctx.app);
    const b1 = await buyer(ctx.app);
    const b2 = await buyer(ctx.app);
    const l = await makeListing(f.agent);
    await makeOffer(b1.agent, l.id);
    await makeOffer(b2.agent, l.id);
    const res = await b1.agent.get('/api/offers/mine');
    assert.equal(res.body.offers.length, 1);
    assert.equal(res.body.offers[0].listing.title, l.title);
    assert.equal((await f.agent.get('/api/offers/mine')).status, 403);
  });
});

describe('deciding offers', () => {
  test('accepting reserves the tonnes and keeps the listing open while stock remains', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent, { quantityTonnes: 10 });
    const o = await makeOffer(b.agent, l.id, { quantityTonnes: 4 });
    const res = await f.agent.post(`/api/offers/${o.id}/accept`);
    assert.equal(res.status, 200);
    assert.equal(res.body.offer.status, 'accepted');
    const row = await listingRow(l.id);
    assert.equal(row.remaining_tonnes, 6);
    assert.equal(row.status, 'open');
  });

  test('selling the last tonnes marks the listing sold out and rejects other pending offers', async () => {
    const f = await farmer(ctx.app);
    const b1 = await buyer(ctx.app);
    const b2 = await buyer(ctx.app);
    const l = await makeListing(f.agent, { quantityTonnes: 6 });
    const full = await makeOffer(b1.agent, l.id, { quantityTonnes: 6 });
    const other = await makeOffer(b2.agent, l.id, { quantityTonnes: 2 });
    await f.agent.post(`/api/offers/${full.id}/accept`);
    const row = await listingRow(l.id);
    assert.equal(row.remaining_tonnes, 0);
    assert.equal(row.status, 'sold_out');
    const { rows } = await ctx.db.query('SELECT status FROM offers WHERE id = $1', [other.id]);
    assert.equal(rows[0].status, 'rejected');
  });

  test('an offer that no longer fits cannot be accepted', async () => {
    const f = await farmer(ctx.app);
    const b1 = await buyer(ctx.app);
    const b2 = await buyer(ctx.app);
    const l = await makeListing(f.agent, { quantityTonnes: 10 });
    const big = await makeOffer(b1.agent, l.id, { quantityTonnes: 7 });
    const second = await makeOffer(b2.agent, l.id, { quantityTonnes: 5 });
    assert.equal((await f.agent.post(`/api/offers/${big.id}/accept`)).status, 200);
    const res = await f.agent.post(`/api/offers/${second.id}/accept`);
    assert.equal(res.status, 409);
    assert.match(res.body.error, /Only 3 tonnes are left/);
    assert.equal((await listingRow(l.id)).remaining_tonnes, 3);
  });

  test('only the listing\'s owner can accept or reject', async () => {
    const f = await farmer(ctx.app);
    const intruder = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent);
    const o = await makeOffer(b.agent, l.id);
    assert.equal((await intruder.agent.post(`/api/offers/${o.id}/accept`)).status, 403);
    assert.equal((await intruder.agent.post(`/api/offers/${o.id}/reject`)).status, 403);
    assert.equal((await b.agent.post(`/api/offers/${o.id}/accept`)).status, 403); // buyers can't self-approve
    assert.equal((await request(ctx.app).post(`/api/offers/${o.id}/accept`)).status, 401);
    assert.equal((await listingRow(l.id)).remaining_tonnes, 10);
  });

  test('an offer can only be decided once', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent);
    const o = await makeOffer(b.agent, l.id, { quantityTonnes: 3 });
    assert.equal((await f.agent.post(`/api/offers/${o.id}/accept`)).status, 200);
    assert.equal((await f.agent.post(`/api/offers/${o.id}/accept`)).status, 409);
    assert.equal((await f.agent.post(`/api/offers/${o.id}/reject`)).status, 409);
    assert.equal((await b.agent.post(`/api/offers/${o.id}/withdraw`)).status, 409);
    assert.equal((await listingRow(l.id)).remaining_tonnes, 7); // not decremented twice
  });

  test('rejecting leaves the stock alone', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent);
    const o = await makeOffer(b.agent, l.id, { quantityTonnes: 3 });
    const res = await f.agent.post(`/api/offers/${o.id}/reject`);
    assert.equal(res.body.offer.status, 'rejected');
    assert.equal((await listingRow(l.id)).remaining_tonnes, 10);
  });

  test('only the buyer can withdraw their own offer', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const rival = await buyer(ctx.app);
    const l = await makeListing(f.agent);
    const o = await makeOffer(b.agent, l.id);
    assert.equal((await rival.agent.post(`/api/offers/${o.id}/withdraw`)).status, 403);
    assert.equal((await f.agent.post(`/api/offers/${o.id}/withdraw`)).status, 403);
    assert.equal((await b.agent.post(`/api/offers/${o.id}/withdraw`)).status, 200);
  });

  test('unknown or non-numeric offer ids give 404', async () => {
    const f = await farmer(ctx.app);
    assert.equal((await f.agent.post('/api/offers/99999/accept')).status, 404);
    assert.equal((await f.agent.post('/api/offers/abc/accept')).status, 404);
  });
});

describe('concurrency', () => {
  test('5 simultaneous accepts of 4-tonne offers on a 10-tonne listing: exactly 2 succeed', async () => {
    const f = await farmer(ctx.app);
    const l = await makeListing(f.agent, { quantityTonnes: 10 });
    const offers = [];
    for (let i = 0; i < 5; i++) {
      const b = await buyer(ctx.app);
      offers.push(await makeOffer(b.agent, l.id, { quantityTonnes: 4 }));
    }
    const results = await Promise.all(offers.map((o) => f.agent.post(`/api/offers/${o.id}/accept`)));
    const ok = results.filter((r) => r.status === 200).length;
    assert.equal(ok, 2, `statuses: ${results.map((r) => r.status)}`);
    assert.ok(results.every((r) => [200, 409].includes(r.status)));
    const row = await listingRow(l.id);
    assert.equal(row.remaining_tonnes, 2); // never oversold, never negative
    const { rows } = await ctx.db.query("SELECT COALESCE(SUM(quantity_tonnes),0) AS t FROM offers WHERE listing_id = $1 AND status = 'accepted'", [l.id]);
    assert.equal(rows[0].t, 8);
  });

  test('accepting the same offer twice at once only reserves the tonnes once', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent, { quantityTonnes: 10 });
    const o = await makeOffer(b.agent, l.id, { quantityTonnes: 4 });
    const results = await Promise.all([1, 2, 3].map(() => f.agent.post(`/api/offers/${o.id}/accept`)));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal((await listingRow(l.id)).remaining_tonnes, 6);
  });

  test('closing a listing while an accept is in flight never leaves an accepted offer on a closed listing with wrong stock', async () => {
    const f = await farmer(ctx.app);
    const b = await buyer(ctx.app);
    const l = await makeListing(f.agent, { quantityTonnes: 10 });
    const o = await makeOffer(b.agent, l.id, { quantityTonnes: 4 });
    const [accept, close] = await Promise.all([
      f.agent.post(`/api/offers/${o.id}/accept`),
      f.agent.patch(`/api/listings/${l.id}`).send({ status: 'closed' }),
    ]);
    assert.equal(close.status, 200);
    const row = await listingRow(l.id);
    const offer = (await ctx.db.query('SELECT status FROM offers WHERE id = $1', [o.id])).rows[0];
    // Either order is fine, but the data must be consistent with it.
    if (offer.status === 'accepted') {
      assert.equal(accept.status, 200);
      assert.equal(row.remaining_tonnes, 6);
    } else {
      assert.equal(offer.status, 'rejected');
      assert.equal(row.remaining_tonnes, 10);
    }
    assert.equal(row.status, 'closed');
  });
});
