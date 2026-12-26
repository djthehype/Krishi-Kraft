import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { boot } from './helpers.js';

let ctx;
let hs; // services/hotspots.js, imported only after boot() so it binds to the test database
before(async () => {
  ctx = await boot();
  hs = await import('../src/services/hotspots.js');
});
after(() => ctx.close());

const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
const det = (key, daysAgo, over = {}) => ({
  externalKey: key, detectedOn: iso(daysAgo), lat: 30.25, lng: 75.85, frp: 10, confidence: 'n',
  satellite: 'N', state: 'Punjab', district: 'Sangrur', source: 'sample', ...over,
});
const reset = () => ctx.db.pool.query('TRUNCATE fire_detections RESTART IDENTITY');

describe('storing detections', () => {
  test('storing the same detections twice inserts them once', async () => {
    await reset();
    const rows = [det('a', 0), det('b', 1), det('c', 2)];
    assert.equal(await hs.storeDetections(rows), 3);
    assert.equal(await hs.storeDetections(rows), 0);
    const { rows: n } = await ctx.db.query('SELECT COUNT(*)::int AS n FROM fire_detections');
    assert.equal(n[0].n, 3);
  });

  test('large batches are chunked and fully stored', async () => {
    await reset();
    const rows = Array.from({ length: 2500 }, (_, i) => det(`k${i}`, i % 5));
    assert.equal(await hs.storeDetections(rows), 2500);
  });

  test('loadSampleHotspots replaces earlier sample rows but keeps real ones', async () => {
    await reset();
    await hs.storeDetections([det('real1', 0, { source: 'firms' })]);
    const first = await hs.loadSampleHotspots({ days: 5 });
    const second = await hs.loadSampleHotspots({ days: 5 });
    assert.equal(first, second); // deterministic, replaced not doubled
    const { rows } = await ctx.db.query("SELECT source, COUNT(*)::int AS n FROM fire_detections GROUP BY source ORDER BY source");
    assert.deepEqual(rows, [{ source: 'firms', n: 1 }, { source: 'sample', n: second }]);
  });

  test('syncing real FIRMS data stores it and retires the sample rows', async () => {
    await reset();
    await hs.loadSampleHotspots({ days: 3 });
    const today = new Date().toISOString().slice(0, 10);
    const body = [
      'latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight',
      `30.25,75.85,330,0.4,0.4,${today},0812,N,n,2.0NRT,295,12.4,D`,
      `29.7,76.99,330,0.4,0.4,${today},0812,N,h,2.0NRT,295,20.1,D`,
    ].join('\n');
    const fetchImpl = async () => ({ ok: true, status: 200, text: async () => body });
    const r = await hs.syncFirms({ days: 1, mapKey: 'K', fetchImpl });
    assert.equal(r.inserted, 2);
    const { rows } = await ctx.db.query('SELECT DISTINCT source FROM fire_detections');
    assert.deepEqual(rows, [{ source: 'firms' }]);
    // a second sync of the same data adds nothing
    assert.equal((await hs.syncFirms({ days: 1, mapKey: 'K', fetchImpl })).inserted, 0);
  });

  test('a failing sync leaves existing data untouched', async () => {
    await reset();
    await hs.loadSampleHotspots({ days: 3 });
    const before = (await ctx.db.query('SELECT COUNT(*)::int AS n FROM fire_detections')).rows[0].n;
    const fetchImpl = async () => ({ ok: true, status: 200, text: async () => 'Invalid MAP_KEY.' });
    await assert.rejects(hs.syncFirms({ days: 1, mapKey: 'bad', fetchImpl }), /Invalid MAP_KEY/);
    assert.equal((await ctx.db.query('SELECT COUNT(*)::int AS n FROM fire_detections')).rows[0].n, before);
  });
});

describe('GET /api/hotspots', () => {
  before(async () => {
    await reset();
    await hs.storeDetections([
      det('p1', 0, { frp: 5 }), det('p2', 0, { frp: 40 }), det('p3', 3, { district: 'Karnal', state: 'Haryana', lat: 29.7, lng: 76.99 }),
      det('p4', 10), det('p5', 40),
    ]);
  });

  test('returns points inside the requested window, strongest first within a day', async () => {
    const res = await request(ctx.app).get('/api/hotspots?days=7');
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 3);
    assert.equal(res.body.capped, false);
    assert.equal(res.body.points[0].frp, 40);
    assert.ok(res.body.points.every((p) => p.date >= iso(6)));
    assert.equal(typeof res.body.points[0].lat, 'number');
  });

  test('a wider window includes older detections', async () => {
    assert.equal((await request(ctx.app).get('/api/hotspots?days=14')).body.total, 4);
    assert.equal((await request(ctx.app).get('/api/hotspots?days=90')).body.total, 5);
  });

  test('filters by district; an unknown district returns nothing', async () => {
    assert.equal((await request(ctx.app).get('/api/hotspots?days=30&district=Karnal')).body.total, 1);
    assert.equal((await request(ctx.app).get('/api/hotspots?days=30&district=Atlantis')).body.total, 0);
  });

  test('rejects an out-of-range or non-numeric window', async () => {
    for (const q of ['days=0', 'days=91', 'days=abc', 'days=-3']) {
      assert.equal((await request(ctx.app).get(`/api/hotspots?${q}`)).status, 400, q);
    }
  });

  test('SQL injection through the district filter is harmless', async () => {
    const res = await request(ctx.app).get('/api/hotspots').query({ district: "x' OR '1'='1" });
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 0);
    assert.equal((await request(ctx.app).get('/api/hotspots?days=90')).body.total, 5);
  });

  test('responses are capped at 5000 points and say so', async () => {
    await reset();
    await hs.storeDetections(Array.from({ length: 5200 }, (_, i) => det(`big${i}`, i % 3)));
    const res = await request(ctx.app).get('/api/hotspots?days=7');
    assert.equal(res.body.points.length, 5000);
    assert.equal(res.body.total, 5200);
    assert.equal(res.body.capped, true);
  });
});

describe('GET /api/hotspots/stats', () => {
  before(async () => {
    await reset();
    await hs.storeDetections([
      det('s1', 0, { frp: 10 }), det('s2', 0, { frp: 20 }), det('s3', 2, { district: 'Karnal', state: 'Haryana', frp: 30 }),
      det('s4', 5, { district: 'Karnal', state: 'Haryana', frp: 40 }), det('s5', 20),
    ]);
  });

  test('totals, intensity and latest date', async () => {
    const { body } = await request(ctx.app).get('/api/hotspots/stats?days=7');
    assert.equal(body.total, 4);
    assert.equal(body.frpTotalMw, 100);
    assert.equal(body.latestDate, iso(0));
  });

  test('per-day counts cover every day in the window, with zeros filled in', async () => {
    const { body } = await request(ctx.app).get('/api/hotspots/stats?days=7');
    assert.equal(body.byDay.length, 7);
    assert.equal(body.byDay.at(-1).date, iso(0));
    assert.equal(body.byDay.at(-1).count, 2);
    assert.equal(body.byDay.find((d) => d.date === iso(1)).count, 0);
    assert.equal(body.byDay.reduce((s, d) => s + d.count, 0), body.total);
  });

  test('top districts are ranked by count', async () => {
    const { body } = await request(ctx.app).get('/api/hotspots/stats?days=7');
    assert.deepEqual(body.byDistrict.map((d) => [d.district, d.count]), [['Karnal', 2], ['Sangrur', 2]].sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0])));
    assert.equal(body.byDistrict[0].state, 'Haryana');
  });

  test('a district filter narrows totals and per-day counts', async () => {
    const { body } = await request(ctx.app).get('/api/hotspots/stats?days=7&district=Karnal');
    assert.equal(body.total, 2);
    assert.equal(body.byDay.reduce((s, d) => s + d.count, 0), 2);
    assert.equal(body.district, 'Karnal');
  });

  test('says whether the data is sample, real or mixed', async () => {
    await reset();
    assert.equal((await request(ctx.app).get('/api/hotspots/stats?days=7')).body.source, null);
    await hs.storeDetections([det('x1', 0, { source: 'sample' })]);
    assert.equal((await request(ctx.app).get('/api/hotspots/stats?days=7')).body.source, 'sample');
    await hs.storeDetections([det('x2', 0, { source: 'firms' })]);
    assert.equal((await request(ctx.app).get('/api/hotspots/stats?days=7')).body.source, 'mixed');
    await ctx.db.query("DELETE FROM fire_detections WHERE source = 'sample'");
    assert.equal((await request(ctx.app).get('/api/hotspots/stats?days=7')).body.source, 'firms');
  });

  test('an empty database gives zeros, not errors', async () => {
    await reset();
    const { status, body } = await request(ctx.app).get('/api/hotspots/stats?days=30');
    assert.equal(status, 200);
    assert.equal(body.total, 0);
    assert.equal(body.byDay.length, 30);
    assert.deepEqual(body.byDistrict, []);
  });
});

describe('GET /api/hotspots/districts', () => {
  test('lists every district with coordinates', async () => {
    const { body } = await request(ctx.app).get('/api/hotspots/districts');
    assert.ok(body.districts.length >= 30);
    assert.ok(body.districts.every((d) => d.name && d.state && Number.isFinite(d.lat) && Number.isFinite(d.lng)));
  });
});
