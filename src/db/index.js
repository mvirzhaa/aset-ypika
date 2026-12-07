'use strict';
/*
 * Akses basis data. Memakai paket "pg" bila terpasang (disarankan untuk produksi),
 * dan klien bawaan src/db/pgwire.js bila tidak. Kedua jalur menghasilkan tipe data yang sama:
 * numeric/int8 -> Number, date/timestamp -> string, json -> objek.
 */
const config = require('../config');

let Pool, driver;
try {
  const pg = require('pg');
  for (const oid of [20, 1700]) pg.types.setTypeParser(oid, v => (v === null ? null : Number(v)));
  for (const oid of [1082, 1114, 1184]) pg.types.setTypeParser(oid, v => v);
  Pool = pg.Pool; driver = 'pg';
} catch (e) {
  Pool = require('./pgwire').Pool; driver = 'pgwire (bawaan)';
}

const pool = new Pool({
  host: config.db.host, port: config.db.port, user: config.db.user, password: config.db.password,
  database: config.db.database, max: config.db.max, timezone: config.db.timezone,
  options: '-c TimeZone=' + config.db.timezone,
});
if (pool.on) pool.on('error', e => console.error('[db]', e.message));

async function query(text, params) { return pool.query(text, params); }
async function one(text, params) { const r = await pool.query(text, params); return r.rows[0] || null; }
async function all(text, params) { const r = await pool.query(text, params); return r.rows; }

/* Menjalankan fungsi di dalam transaksi. fn menerima objek t dengan query/one/all. */
async function tx(fn) {
  const c = await pool.connect();
  const t = {
    query: (s, p) => c.query(s, p),
    one: async (s, p) => (await c.query(s, p)).rows[0] || null,
    all: async (s, p) => (await c.query(s, p)).rows,
    client: c,
  };
  try {
    await c.query('BEGIN');
    const r = await fn(t);
    await c.query('COMMIT');
    c.release();
    return r;
  } catch (e) {
    try { await c.query('ROLLBACK'); c.release(); } catch (e2) { c.release(true); }
    throw e;
  }
}

/* Objek t yang sama dipakai di luar transaksi (langsung ke pool). */
const direct = { query, one, all };

module.exports = { pool, query, one, all, tx, direct, driver: () => driver };
