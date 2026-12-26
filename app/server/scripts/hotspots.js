// Hotspot data CLI.
//   npm run hotspots -- sync [days]     real detections from NASA FIRMS (needs FIRMS_MAP_KEY; days 1-30)
//   npm run hotspots -- sample          replace sample detections with a fresh 30-day set
import { migrate, pool } from '../src/db.js';
import { loadSampleHotspots, syncFirms } from '../src/services/hotspots.js';

const [cmd, arg] = process.argv.slice(2);
await migrate();
try {
  if (cmd === 'sync') {
    const days = Math.min(30, Math.max(1, Number(arg ?? 5)));
    console.log(await syncFirms({ days }));
  } else if (cmd === 'sample') {
    console.log(`Loaded ${await loadSampleHotspots()} sample detections.`);
  } else {
    console.log('Usage: npm run hotspots -- sync [days] | sample');
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
