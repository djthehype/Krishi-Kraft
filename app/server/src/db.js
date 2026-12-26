import fs from 'node:fs/promises';
import pg from 'pg';
import { config } from './config.js';

// NUMERIC (1700) comes back as a string by default; money and tonnes are safe as doubles at this scale.
pg.types.setTypeParser(1700, (v) => Number(v));
// DATE (1082): keep the plain 'YYYY-MM-DD' string instead of a timezone-shifted Date.
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

export const query = (text, params) => pool.query(text, params);

/** Run `fn(client)` inside a transaction; rolls back if it throws. */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function migrate() {
  const sql = await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
}
