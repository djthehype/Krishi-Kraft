import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { forbidden, unauthorized } from '../errors.js';

export const COOKIE_NAME = 'token';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
    expiresIn: config.tokenTtlSeconds,
  });
}

export function setAuthCookie(res, user) {
  res.cookie(COOKIE_NAME, signToken(user), {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    maxAge: config.tokenTtlSeconds * 1000,
  });
}

/** Populates req.auth = { id, role } when a valid cookie is present; never rejects. */
export function authenticate(req, _res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (token) {
    try {
      const payload = jwt.verify(token, config.jwtSecret);
      req.auth = { id: payload.sub, role: payload.role };
    } catch {
      /* invalid or expired token: treat as anonymous */
    }
  }
  next();
}

/** Rejects anonymous requests; optionally restricts to one role. */
export const requireAuth = (role) => (req, _res, next) => {
  if (!req.auth) return next(unauthorized());
  if (role && req.auth.role !== role) return next(forbidden(`Only ${role} accounts can do this`));
  next();
};
