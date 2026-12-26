// Single-service mode: the API serves the built SPA, with the right security headers.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { boot } from './helpers.js';

let ctx; let dir; let app;
before(async () => {
  ctx = await boot();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kk-static-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>Krishi Kraft</title><div id="root"></div>');
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log(1)');
  const { createApp } = await import('../src/app.js');
  app = createApp({ staticDir: dir });
});
after(async () => { fs.rmSync(dir, { recursive: true, force: true }); await ctx.close(); });

describe('serving the SPA from the API', () => {
  test('the root and client-side routes return index.html', async () => {
    for (const p of ['/', '/market/42', '/dashboard', '/hotspots']) {
      const res = await request(app).get(p);
      assert.equal(res.status, 200, p);
      assert.match(res.text, /id="root"/);
    }
  });

  test('real assets are served as files, not as index.html', async () => {
    const res = await request(app).get('/assets/app.js');
    assert.equal(res.status, 200);
    assert.equal(res.text, 'console.log(1)');
  });

  test('unknown /api paths still return JSON 404, never the SPA', async () => {
    const res = await request(app).get('/api/nope');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'Not found' });
  });

  test('API routes keep working alongside the SPA', async () => {
    assert.equal((await request(app).get('/api/health')).status, 200);
    assert.equal((await request(app).get('/api/impact')).status, 200);
  });

  test('path traversal cannot escape the static folder', async () => {
    const res = await request(app).get('/..%2f..%2fetc%2fpasswd');
    assert.ok(!/root:/.test(res.text));
    const res2 = await request(app).get('/assets/..%2f..%2f..%2fetc%2fpasswd');
    assert.ok(!/root:/.test(res2.text));
  });

  test('the CSP allows OpenStreetMap tiles and nothing else external for images or scripts', async () => {
    const csp = (await request(app).get('/')).headers['content-security-policy'];
    assert.match(csp, /img-src 'self' data: https:\/\/tile\.openstreetmap\.org/);
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.match(csp, /object-src 'none'/);
  });

  test('browsers send our origin as the Referer, which OpenStreetMap requires for map tiles', async () => {
    const res = await request(app).get('/');
    assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    // The API itself must not fall back to helmet's default, which strips the Referer from tile requests.
    assert.notEqual((await request(app).get('/api/health')).headers['referrer-policy'], 'no-referrer');
  });

  test('without a static folder the app serves no SPA', async () => {
    const { createApp } = await import('../src/app.js');
    const res = await request(createApp({ staticDir: null })).get('/market/1');
    assert.equal(res.status, 404);
  });
});
