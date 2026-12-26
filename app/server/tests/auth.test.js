import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { boot, buyer, farmer, signUp } from './helpers.js';

let ctx;
before(async () => { ctx = await boot(); });
after(() => ctx.close());

describe('registration', () => {
  test('stores a bcrypt hash (cost 12), never the plain password', async () => {
    const { credentials } = await farmer(ctx.app);
    const { rows } = await ctx.db.query('SELECT password_hash FROM users WHERE email = $1', [credentials.email]);
    assert.notEqual(rows[0].password_hash, credentials.password);
    assert.match(rows[0].password_hash, /^\$2[aby]\$12\$/);
  });

  test('a farmer gets the state and coordinates of their district', async () => {
    const { user } = await farmer(ctx.app, { district: 'Karnal' });
    assert.equal(user.district, 'Karnal');
    assert.equal(user.state, 'Haryana');
    assert.ok(Math.abs(user.lat - 29.686) < 0.01);
  });

  test('rejects weak passwords and bad emails', async () => {
    const res = await request(ctx.app).post('/api/auth/register')
      .send({ name: 'Bob Smith', email: 'not-an-email', password: 'short', role: 'farmer', district: 'Sangrur' });
    assert.equal(res.status, 400);
    assert.ok(res.body.details.some((d) => d.field === 'password'));
    assert.ok(res.body.details.some((d) => d.field === 'email'));
  });

  test('passwords need a letter and a digit', async () => {
    for (const password of ['abcdefghij', '1234567890']) {
      const res = await request(ctx.app).post('/api/auth/register')
        .send({ name: 'Bob Smith', email: `p${password.length}${password[0]}@test.org`, password, role: 'farmer', district: 'Sangrur' });
      assert.equal(res.status, 400, password);
    }
  });

  test('buyers must give a company name; farmers must give a district', async () => {
    const noOrg = await request(ctx.app).post('/api/auth/register')
      .send({ name: 'Buyer One', email: 'b1@test.org', password: 'Password123', role: 'buyer' });
    assert.equal(noOrg.status, 400);
    const noDistrict = await request(ctx.app).post('/api/auth/register')
      .send({ name: 'Farmer One', email: 'f1@test.org', password: 'Password123', role: 'farmer' });
    assert.equal(noDistrict.status, 400);
  });

  test('an unknown district is rejected', async () => {
    const res = await request(ctx.app).post('/api/auth/register')
      .send({ name: 'Farmer One', email: 'f2@test.org', password: 'Password123', role: 'farmer', district: 'Atlantis' });
    assert.equal(res.status, 400);
  });

  test('nobody can self-register as an admin', async () => {
    const res = await request(ctx.app).post('/api/auth/register')
      .send({ name: 'Sneaky', email: 'sneaky@test.org', password: 'Password123', role: 'admin', orgName: 'x' });
    assert.equal(res.status, 400);
    const { rowCount } = await ctx.db.query("SELECT 1 FROM users WHERE email = 'sneaky@test.org'");
    assert.equal(rowCount, 0);
  });

  test('an extra "role" smuggled into the profile update changes nothing', async () => {
    const { agent, user } = await farmer(ctx.app);
    const res = await agent.patch('/api/auth/me').send({ role: 'admin', name: 'Still A Farmer' });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.role, 'farmer');
    const { rows } = await ctx.db.query('SELECT role FROM users WHERE id = $1', [user.id]);
    assert.equal(rows[0].role, 'farmer');
  });

  test('duplicate email returns 409', async () => {
    const { credentials } = await farmer(ctx.app);
    const res = await request(ctx.app).post('/api/auth/register').send(credentials);
    assert.equal(res.status, 409);
  });

  test('email is case-insensitive', async () => {
    const { credentials } = await farmer(ctx.app);
    const res = await request(ctx.app).post('/api/auth/register').send({ ...credentials, email: credentials.email.toUpperCase() });
    assert.equal(res.status, 409);
  });
});

describe('login and sessions', () => {
  test('succeeds with the right password and sets an httpOnly, SameSite=Lax cookie', async () => {
    const { credentials } = await farmer(ctx.app);
    const res = await request(ctx.app).post('/api/auth/login').send({ email: credentials.email, password: credentials.password });
    assert.equal(res.status, 200);
    assert.match(res.headers['set-cookie'][0], /HttpOnly/i);
    assert.match(res.headers['set-cookie'][0], /SameSite=Lax/i);
    assert.equal(res.body.user.password_hash, undefined);
  });

  test('wrong password and unknown email give the same answer', async () => {
    const { credentials } = await farmer(ctx.app);
    const wrong = await request(ctx.app).post('/api/auth/login').send({ email: credentials.email, password: 'nope-nope1' });
    const unknown = await request(ctx.app).post('/api/auth/login').send({ email: 'ghost@test.org', password: 'nope-nope1' });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.error, unknown.body.error);
  });

  test('SQL injection in the login form does not authenticate', async () => {
    const attempts = [
      { email: "x' OR '1'='1@test.org", password: "' OR '1'='1" },
      { email: 'a@test.org', password: "' OR 1=1 --" },
      { email: "admin@demo.org'--", password: 'x' },
    ];
    for (const body of attempts) {
      const res = await request(ctx.app).post('/api/auth/login').send(body);
      assert.ok([400, 401].includes(res.status), JSON.stringify(body));
      assert.equal(res.headers['set-cookie'], undefined);
    }
  });

  test('the old prototype\'s hard-coded admin login does not work', async () => {
    const res = await request(ctx.app).post('/api/auth/login').send({ email: 'admin@gmail.com', password: 'admin' });
    assert.equal(res.status, 401);
  });

  test('/me needs a session, then returns the user without secrets', async () => {
    assert.equal((await request(ctx.app).get('/api/auth/me')).status, 401);
    const { agent } = await buyer(ctx.app);
    const res = await agent.get('/api/auth/me');
    assert.equal(res.status, 200);
    assert.equal(res.body.user.role, 'buyer');
    assert.ok(!('password_hash' in res.body.user));
  });

  test('logout clears the cookie', async () => {
    const { agent } = await signUp(ctx.app);
    const out = await agent.post('/api/auth/logout');
    assert.equal(out.status, 204);
    assert.equal((await agent.get('/api/auth/me')).status, 401);
  });

  test('a tampered token is treated as anonymous', async () => {
    const res = await request(ctx.app).get('/api/auth/me').set('Cookie', 'token=not.a.jwt');
    assert.equal(res.status, 401);
  });

  test('malformed JSON gives 400, not a stack trace', async () => {
    const res = await request(ctx.app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'Malformed JSON body');
  });
});
