import { createApp } from './app.js';
import { config } from './config.js';
import { migrate, pool } from './db.js';

async function connectWithRetry(attempts = 20) {
  for (let i = 1; ; i++) {
    try {
      await migrate();
      return;
    } catch (err) {
      if (i >= attempts) throw err;
      console.log(`Database not ready (${err.code ?? err.message}), retrying ${i}/${attempts}...`);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

await connectWithRetry();

// Opt-in demo data for a demo deployment (never enabled by default):
//   SEED_DEMO_DATA=true   loads the demo data only if there are no users yet, so it can never overwrite real accounts
//   SEED_DEMO_DATA=reset  WIPES all users, listings and offers and reloads the demo data on every boot.
//                         For resetting a demo only; remove the variable right after the deploy that used it.
const seedMode = process.env.SEED_DEMO_DATA;
if (seedMode === 'reset') {
  const { seedDemoData } = await import('../scripts/seed.js');
  console.log('SEED_DEMO_DATA=reset: wiping and reloading demo data');
  await seedDemoData();
} else if (seedMode === 'true') {
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM users');
  if (rows[0].n === 0) {
    const { seedDemoData } = await import('../scripts/seed.js');
    await seedDemoData();
  } else {
    console.log('SEED_DEMO_DATA is set but users already exist; skipping seed.');
  }
}

const server = createApp().listen(config.port, () =>
  console.log(`Krishi Kraft API listening on http://localhost:${config.port}`),
);

// Hotspots: with a FIRMS key, pull real detections now and every 6 hours. Without one, make sure there is
// sample data to show (clearly labelled as such by the API).
async function refreshHotspots() {
  const { syncFirms, loadSampleHotspots } = await import('./services/hotspots.js');
  if (config.firmsMapKey) {
    const r = await syncFirms({ days: 5 });
    console.log(`[hotspots] FIRMS: ${r.fetched} detections in region (${r.inserted} new)`);
  } else {
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM fire_detections');
    if (rows[0].n === 0) console.log(`[hotspots] no FIRMS_MAP_KEY: loaded ${await loadSampleHotspots()} sample detections`);
  }
}
refreshHotspots().catch((err) => console.error('[hotspots] refresh failed:', err.message));
if (config.firmsMapKey) setInterval(() => refreshHotspots().catch((e) => console.error('[hotspots]', e.message)), 6 * 3600_000).unref();

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => server.close(() => pool.end().then(() => process.exit(0))));
}
