const isProd = process.env.NODE_ENV === 'production';

export const config = {
  isProd,
  isTest: process.env.NODE_ENV === 'test',
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://krishi:krishi@localhost:5434/krishikraft',
  jwtSecret: process.env.JWT_SECRET ?? (isProd ? undefined : 'dev-only-secret-change-me'),
  tokenTtlSeconds: 60 * 60 * 24 * 7,
  // Number of reverse proxies in front of the API (nginx = 1; Railway edge + proxy + nginx = 3).
  trustProxy: Number(process.env.TRUST_PROXY ?? 1),
  // When set, the API also serves the built React app from this folder (used by the single-service Railway image).
  staticDir: process.env.STATIC_DIR || null,
  // NASA FIRMS "MAP_KEY" (free, https://firms.modaps.eosdis.nasa.gov/api/map_key/). Without it the app
  // uses clearly labelled sample hotspots instead of real satellite detections.
  firmsMapKey: process.env.FIRMS_MAP_KEY || null,
  // Only the test suite may let the FIRMS client call a local fixture server.
  firmsBaseUrl: process.env.NODE_ENV === 'test' && process.env.FIRMS_BASE_URL
    ? process.env.FIRMS_BASE_URL
    : 'https://firms.modaps.eosdis.nasa.gov',
};

if (!config.jwtSecret) {
  throw new Error('JWT_SECRET must be set in production');
}
