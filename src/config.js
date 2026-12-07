'use strict';
/* Konfigurasi dibaca dari variabel lingkungan atau berkas .env di akar proyek. */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
function normalizeBasePath(p) {
  const s = String(p || '').trim().replace(/\/+$/, '');
  if (!s || s === '/') return '';
  return s.startsWith('/') ? s : '/' + s;
}

module.exports = {
  root: ROOT,
  port: Number(env('PORT', 3000)),
  host: env('HOST', '0.0.0.0'),
  basePath: normalizeBasePath(env('BASE_PATH', '')),
  baseUrl: env('BASE_URL', ''),
  secret: env('SESSION_SECRET', 'ganti-dengan-rahasia-acak-panjang'),
  secureCookie: env('COOKIE_SECURE', 'false') === 'true',
  sessionHours: Number(env('SESSION_HOURS', 8)),
  loginAsMinutes: Number(env('LOGIN_AS_MINUTES', 60)),
  storage: path.resolve(ROOT, env('STORAGE_DIR', 'storage')),
  db: {
    host: env('PGHOST', '127.0.0.1'),
    port: Number(env('PGPORT', 5432)),
    user: env('PGUSER', 'aset'),
    password: env('PGPASSWORD', ''),
    database: env('PGDATABASE', 'aset_ypika'),
    max: Number(env('PGPOOL', 10)),
    timezone: env('TZ_DB', 'Asia/Jakarta'),
  },
  orgName: 'Yayasan Pendidikan Islam Ibn Khaldun Bogor',
  orgShort: 'YPIKA',
  univName: 'Universitas Ibn Khaldun Bogor',
  univAddress: 'Jalan KH. Sholeh Iskandar Km 2 Bogor',
  city: 'Bogor',
};
