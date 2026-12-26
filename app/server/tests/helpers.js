import bcrypt from 'bcryptjs';
import pg from 'pg';
import request from 'supertest';

const BASE = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://krishi:krishi@localhost:5434/postgres';
const TEST_DB = 'krishikraft_test';

/** Creates the throwaway test database if needed and boots the app against it. */
export async function boot() {
  const admin = new pg.Client({ connectionString: BASE });
  await admin.connect();
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [TEST_DB]);
  if (!exists.rowCount) await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();

  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = BASE.replace(/\/[^/]*$/, `/${TEST_DB}`);

  const db = await import('../src/db.js');
  const { createApp } = await import('../src/app.js');

  // Safety net: config is read once, at first import. If anything imported the DB module before this
  // function ran (e.g. a static import in a test file), the pool would point at the dev database,
  // and the TRUNCATE below would wipe it. Refuse instead.
  const { config } = await import('../src/config.js');
  if (new URL(config.databaseUrl).pathname !== `/${TEST_DB}`) {
    throw new Error(
      `Refusing to run: the app is connected to "${new URL(config.databaseUrl).pathname.slice(1)}", not "${TEST_DB}". ` +
      'Do not statically import src/db.js (or anything that imports it) at the top of a test file.',
    );
  }
  await db.migrate();
  await db.pool.query('TRUNCATE offers, stubble_listings, collection_targets, fire_detections, users RESTART IDENTITY CASCADE');
  return { app: createApp(), db, close: () => db.pool.end() };
}

let counter = 0;

/** Registers a user and returns a supertest agent that carries their session cookie. */
export async function signUp(app, overrides = {}) {
  const agent = request.agent(app);
  const n = ++counter;
  const role = overrides.role ?? 'farmer';
  const body = {
    name: `Test User ${n}`,
    email: `user${n}-${Date.now()}@test.org`,
    password: 'Password123',
    role,
    ...(role === 'farmer' ? { district: 'Sangrur' } : { orgName: `Company ${n}` }),
    ...overrides,
  };
  const res = await agent.post('/api/auth/register').send(body);
  if (res.status !== 201) throw new Error(`signUp failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, user: res.body.user, credentials: body };
}

export const farmer = (app, o) => signUp(app, { role: 'farmer', ...o });
export const buyer = (app, o) => signUp(app, { role: 'buyer', ...o });

/** Admin accounts can't self-register, so insert one directly and log in through the API. */
export async function adminAgent(ctx) {
  const email = `admin${++counter}-${Date.now()}@test.org`;
  const hash = await bcrypt.hash('Password123', 4);
  await ctx.db.pool.query(
    "INSERT INTO users (email, password_hash, name, role) VALUES ($1,$2,'Admin','admin')", [email, hash],
  );
  const agent = request.agent(ctx.app);
  const res = await agent.post('/api/auth/login').send({ email, password: 'Password123' });
  if (res.status !== 200) throw new Error(`admin login failed: ${res.status}`);
  return agent;
}

export const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

export const sampleListing = (overrides = {}) => ({
  title: 'Baled paddy straw',
  strawType: 'paddy',
  quantityTonnes: 10,
  pricePerTonne: 1800,
  availableFrom: tomorrow(),
  ...overrides,
});

/** Creates a listing as the given farmer agent and returns the listing JSON. */
export async function makeListing(agent, overrides) {
  const res = await agent.post('/api/listings').send(sampleListing(overrides));
  if (res.status !== 201) throw new Error(`makeListing failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.listing;
}

/** Makes an offer as the given buyer agent; returns the offer JSON. */
export async function makeOffer(agent, listingId, body = {}) {
  const res = await agent.post(`/api/listings/${listingId}/offers`).send({ quantityTonnes: 2, ...body });
  if (res.status !== 201) throw new Error(`makeOffer failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.offer;
}
