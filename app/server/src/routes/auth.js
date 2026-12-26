import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { config } from '../config.js';
import { conflict, unauthorized } from '../errors.js';
import { COOKIE_NAME, requireAuth, setAuthCookie } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { findDistrict } from '../services/districts.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 10_000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later' },
});

const districtName = z.string().trim().refine((v) => findDistrict(v), 'Choose a district from the list');

const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.email().max(254).transform((e) => e.toLowerCase()),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(72)
      .regex(/[A-Za-z]/, 'Password needs a letter')
      .regex(/\d/, 'Password needs a digit'),
    role: z.enum(['farmer', 'buyer']), // admin accounts are never self-service
    orgName: z.string().trim().min(2).max(120).optional(),
    district: districtName.optional(),
  })
  .refine((v) => v.role !== 'buyer' || v.orgName, {
    path: ['orgName'],
    message: 'Company name is required for buyer accounts',
  })
  .refine((v) => v.role !== 'farmer' || v.district, {
    path: ['district'],
    message: 'District is required for farmer accounts',
  });

const loginSchema = z.object({
  email: z.email().transform((e) => e.toLowerCase()),
  password: z.string().min(1),
});

const profileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  district: districtName.optional(),
});

export const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  orgName: u.org_name ?? undefined,
  state: u.state,
  district: u.district,
  lat: u.lat,
  lng: u.lng,
});

router.post('/register', authLimiter, validate(registerSchema), async (req, res) => {
  const v = req.valid.body;
  const hash = await bcrypt.hash(v.password, 12);
  const d = v.district ? findDistrict(v.district) : null;

  const user = await withTransaction(async (c) => {
    const exists = await c.query('SELECT 1 FROM users WHERE email = $1', [v.email]);
    if (exists.rowCount) throw conflict('An account with this email already exists');
    const { rows } = await c.query(
      `INSERT INTO users (email, password_hash, name, role, org_name, state, district, lat, lng)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [v.email, hash, v.name, v.role, v.orgName ?? null, d?.state ?? null, d?.name ?? null, d?.lat ?? null, d?.lng ?? null],
    );
    return rows[0];
  });

  setAuthCookie(res, user);
  res.status(201).json({ user: publicUser(user) });
});

router.post('/login', authLimiter, validate(loginSchema), async (req, res) => {
  const { email, password } = req.valid.body;
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [email]);
  const user = rows[0];

  // Always run a bcrypt comparison so response time doesn't reveal whether the email exists.
  const hash = user?.password_hash ?? '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
  const ok = await bcrypt.compare(password, hash);
  if (!user || !ok) throw unauthorized('Invalid email or password');

  setAuthCookie(res, user);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (_req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.status(204).end();
});

router.get('/me', requireAuth(), async (req, res) => {
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [req.auth.id]);
  if (!rows[0]) throw unauthorized('Account no longer exists');
  res.json({ user: publicUser(rows[0]) });
});

router.patch('/me', requireAuth(), validate(profileSchema), async (req, res) => {
  const v = req.valid.body;
  const d = v.district ? findDistrict(v.district) : null;
  const { rows } = await query(
    `UPDATE users SET
       name     = COALESCE($2, name),
       state    = COALESCE($3, state),
       district = COALESCE($4, district),
       lat      = COALESCE($5::float8, lat),
       lng      = COALESCE($6::float8, lng)
     WHERE id = $1 RETURNING *`,
    [req.auth.id, v.name ?? null, d?.state ?? null, d?.name ?? null, d?.lat ?? null, d?.lng ?? null],
  );
  res.json({ user: publicUser(rows[0]) });
});

export default router;
