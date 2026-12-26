// Parsing and URL building for NASA FIRMS data, plus the sample generator. No database needed.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DISTRICT_DISTANCE_KM, DISTRICTS, distanceKm, findDistrict, nearestDistrict } from '../src/services/districts.js';
import { fetchFirms, firmsUrl, generateSampleDetections, parseFirmsCsv } from '../src/services/hotspots.js';

const HEADER = 'latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight';
const row = (lat, lng, date = '2026-11-03', time = '0812', conf = 'n', frp = '12.4') =>
  `${lat},${lng},330.1,0.4,0.4,${date},${time},N,${conf},2.0NRT,295.3,${frp},D`;
const csv = (...rows) => [HEADER, ...rows].join('\n');

describe('district lookup', () => {
  test('a point at a district centre maps to that district', () => {
    assert.equal(nearestDistrict(30.245, 75.842).name, 'Sangrur');
    assert.equal(nearestDistrict(29.686, 76.989).name, 'Karnal');
    assert.equal(nearestDistrict(29.686, 76.989).state, 'Haryana');
  });

  test('points far from every district centre are outside the region', () => {
    assert.equal(nearestDistrict(26.9, 75.8), null);   // Jaipur
    assert.equal(nearestDistrict(31.1, 77.17), null);  // Shimla
    assert.equal(nearestDistrict(28.61, 77.21), null); // central Delhi
  });

  test('every district name is unique and findable, case-insensitively', () => {
    assert.equal(new Set(DISTRICTS.map((d) => d.name)).size, DISTRICTS.length);
    assert.equal(findDistrict('ludhiana').name, 'Ludhiana');
    assert.equal(findDistrict('Atlantis'), null);
  });

  test('haversine distance is sane', () => {
    assert.equal(distanceKm(30, 75, 30, 75), 0);
    const oneDegLat = distanceKm(30, 75, 31, 75);
    assert.ok(oneDegLat > 110 && oneDegLat < 112, String(oneDegLat));
    assert.ok(MAX_DISTRICT_DISTANCE_KM > 0);
  });
});

describe('parseFirmsCsv', () => {
  test('parses rows in the region and tags them with their district', () => {
    const { detections, skipped } = parseFirmsCsv(csv(row(30.25, 75.85), row(29.7, 76.99, '2026-11-04', '0930', 'h', '30')));
    assert.equal(skipped, 0);
    assert.equal(detections.length, 2);
    assert.deepEqual(
      { district: detections[0].district, state: detections[0].state, frp: detections[0].frp, source: detections[0].source, date: detections[0].detectedOn },
      { district: 'Sangrur', state: 'Punjab', frp: 12.4, source: 'firms', date: '2026-11-03' },
    );
    assert.equal(detections[1].district, 'Karnal');
    assert.equal(detections[1].confidence, 'h');
  });

  test('drops detections that fall outside Punjab and Haryana and counts them', () => {
    const { detections, skipped } = parseFirmsCsv(csv(row(30.25, 75.85), row(28.61, 77.21), row(26.9, 75.8)));
    assert.equal(detections.length, 1);
    assert.equal(skipped, 2);
  });

  test('skips malformed rows instead of failing the whole file', () => {
    const { detections, skipped } = parseFirmsCsv(csv(row('abc', 75.85), row(30.25, 75.85, 'not-a-date'), row(30.25, 75.85), ''));
    assert.equal(detections.length, 1);
    assert.equal(skipped, 2);
  });

  test('a missing or non-numeric FRP becomes null', () => {
    const { detections } = parseFirmsCsv(csv(row(30.25, 75.85, '2026-11-03', '0812', 'n', '')));
    assert.equal(detections[0].frp, null);
  });

  test('keys are stable, so re-importing the same file creates no duplicates', () => {
    const a = parseFirmsCsv(csv(row(30.25, 75.85))).detections[0].externalKey;
    const b = parseFirmsCsv(csv(row(30.25, 75.85))).detections[0].externalKey;
    const other = parseFirmsCsv(csv(row(30.25, 75.85, '2026-11-03', '0955'))).detections[0].externalKey;
    assert.equal(a, b);
    assert.notEqual(a, other);
  });

  test('a header-only file is valid and empty', () => {
    assert.deepEqual(parseFirmsCsv(HEADER), { detections: [], skipped: 0 });
  });

  test('FIRMS error text (invalid key, rate limit) is reported, not parsed as data', () => {
    assert.throws(() => parseFirmsCsv('Invalid MAP_KEY.'), /Invalid MAP_KEY/);
    assert.throws(() => parseFirmsCsv('<html>Service unavailable</html>'), /Unexpected FIRMS response/);
    assert.throws(() => parseFirmsCsv(''), /Unexpected FIRMS response/);
  });
});

describe('FIRMS client', () => {
  test('builds the documented area URL', () => {
    const url = firmsUrl({ mapKey: 'KEY123', days: 3, date: '2026-11-01', baseUrl: 'https://firms.example' });
    assert.equal(url, 'https://firms.example/api/area/csv/KEY123/VIIRS_SNPP_NRT/73.8,27.6,77.7,32.6/3/2026-11-01');
  });

  test('the map key is URL-encoded', () => {
    assert.match(firmsUrl({ mapKey: 'a/b?c', days: 1, date: '2026-11-01' }), /\/csv\/a%2Fb%3Fc\//);
  });

  test('requires a map key', async () => {
    await assert.rejects(fetchFirms({ mapKey: null }), /FIRMS_MAP_KEY/);
  });

  test('more than 5 days is split into requests of at most 5 days that tile the range exactly', async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      return { ok: true, status: 200, text: async () => csv(row(30.25, 75.85)) };
    };
    const today = new Date('2026-11-12T10:00:00Z');
    const { detections } = await fetchFirms({ mapKey: 'K', days: 12, today, fetchImpl });
    assert.equal(calls.length, 3);
    const parts = calls.map((u) => u.split('/').slice(-2).map((x, i) => (i === 0 ? Number(x) : x)));
    assert.deepEqual(parts, [[5, '2026-11-01'], [5, '2026-11-06'], [2, '2026-11-11']]);
    assert.equal(detections.length, 3);
  });

  test('a non-200 response is an error', async () => {
    const fetchImpl = async () => ({ ok: false, status: 429, text: async () => 'slow down' });
    await assert.rejects(fetchFirms({ mapKey: 'K', days: 1, fetchImpl }), /429/);
  });

  test('an invalid key (200 with plain text) is an error', async () => {
    const fetchImpl = async () => ({ ok: true, status: 200, text: async () => 'Invalid MAP_KEY.' });
    await assert.rejects(fetchFirms({ mapKey: 'bad', days: 1, fetchImpl }), /Invalid MAP_KEY/);
  });
});

describe('sample data generator', () => {
  const today = new Date('2026-11-12T00:00:00Z');

  test('is deterministic', () => {
    assert.deepEqual(generateSampleDetections({ today }), generateSampleDetections({ today }));
  });

  test('every point is flagged as sample, in region, and inside the requested window', () => {
    const rows = generateSampleDetections({ days: 10, today });
    assert.ok(rows.length > 100);
    for (const d of rows) {
      assert.equal(d.source, 'sample');
      assert.ok(d.externalKey.startsWith('sample|'));
      assert.ok(d.lat > 27 && d.lat < 33 && d.lng > 73 && d.lng < 78);
      assert.ok(d.detectedOn >= '2026-11-03' && d.detectedOn <= '2026-11-12', d.detectedOn);
      assert.ok(findDistrict(d.district));
    }
  });

  test('external keys are unique', () => {
    const rows = generateSampleDetections({ today });
    assert.equal(new Set(rows.map((d) => d.externalKey)).size, rows.length);
  });
});
