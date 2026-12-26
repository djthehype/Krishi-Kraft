import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { query } from './db.js';
import { authenticate } from './middleware/auth.js';
import { errorHandler } from './middleware/validate.js';
import adminRoutes from './routes/admin.js';
import authRoutes from './routes/auth.js';
import hotspotRoutes from './routes/hotspots.js';
import impactRoutes from './routes/impact.js';
import listingRoutes from './routes/listings.js';
import meRoutes from './routes/me.js';
import offerRoutes from './routes/offers.js';

// Map tiles come from OpenStreetMap; everything else stays locked to our own origin.
const OSM_TILES = ['https://tile.openstreetmap.org', 'https://*.tile.openstreetmap.org'];

export function createApp({ staticDir = config.staticDir } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(helmet({
    // OpenStreetMap's tile policy requires a valid Referer, so send our origin (never the full URL) cross-origin.
    // helmet's default, no-referrer, made the browser strip it and OSM answered 403 "Access blocked".
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    contentSecurityPolicy: {
      useDefaults: true,
      directives: { 'img-src': ["'self'", 'data:', ...OSM_TILES] },
    },
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(authenticate);

  app.get('/api/health', async (_req, res) => {
    await query('SELECT 1');
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/hotspots', hotspotRoutes);
  app.use('/api/listings', listingRoutes);
  app.use('/api/offers', offerRoutes);
  app.use('/api/me', meRoutes);
  app.use('/api/impact', impactRoutes);
  app.use('/api/admin', adminRoutes);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // Single-service deployments: serve the built SPA and fall back to index.html for client-side routes.
  if (staticDir && fs.existsSync(path.join(staticDir, 'index.html'))) {
    const root = path.resolve(staticDir);
    app.use(express.static(root, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => (req.method === 'GET' || req.method === 'HEAD' ? res.sendFile(path.join(root, 'index.html')) : next()));
  }
  app.use(errorHandler);
  return app;
}
