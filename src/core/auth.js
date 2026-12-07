'use strict';
/* Kata sandi (scrypt), sesi berbasis basis data, CSRF, Masuk sebagai, dan hak akses per peran/unit. */
const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const { HttpError } = require('./http');

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
}
function verifyPassword(pw, stored) {
  try {
    const [alg, N, r, p, salt, key] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const k = Buffer.from(key, 'base64');
    const got = crypto.scryptSync(String(pw), Buffer.from(salt, 'base64'), k.length, { N: Number(N), r: Number(r), p: Number(p) });
    return crypto.timingSafeEqual(k, got);
  } catch (e) { return false; }
}
function passwordProblem(pw) {
  if (String(pw).length < 8) return 'Kata sandi minimal 8 karakter.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Kata sandi harus mengandung huruf dan angka.';
  return null;
}

/* ---------------- Sesi ---------------- */
const sign = v => v + '.' + crypto.createHmac('sha256', config.secret).update(v).digest('base64url').slice(0, 22);
const unsign = s => { const i = String(s || '').lastIndexOf('.'); if (i < 0) return null; const v = s.slice(0, i); return sign(v) === s ? v : null; };

async function loadSession(ctx) {
  const id = unsign(ctx.cookies.sid);
  let row = id ? await db.one('SELECT id, data FROM sesi WHERE id = $1 AND kedaluwarsa > now()', [id]) : null;
  if (!row) {
    const nid = crypto.randomBytes(24).toString('base64url');
    row = { id: nid, data: { csrf: crypto.randomBytes(18).toString('base64url') }, baru: true };
  }
  ctx.sessionId = row.id; ctx.session = row.data; ctx._sessionStr = JSON.stringify(row.data);
  if (row.baru) ctx._sessionNew = true;
}
async function saveSession(ctx) {
  const s = JSON.stringify(ctx.session);
  if (s === ctx._sessionStr && !ctx._sessionNew && !ctx._touch) return;
  await db.query(`INSERT INTO sesi (id, data, kedaluwarsa) VALUES ($1, $2, now() + make_interval(hours => $3))
                  ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, kedaluwarsa = EXCLUDED.kedaluwarsa`, [ctx.sessionId, s, config.sessionHours]);
  if (ctx._sessionNew) ctx.setCookie('sid', sign(ctx.sessionId), { secure: config.secureCookie });
  ctx._sessionNew = false; ctx._sessionStr = s;
}
async function regenerate(ctx) {
  await db.query('DELETE FROM sesi WHERE id = $1', [ctx.sessionId]);
  ctx.sessionId = crypto.randomBytes(24).toString('base64url'); ctx._sessionNew = true;
  ctx.session = { csrf: crypto.randomBytes(18).toString('base64url') };
}
function flash(ctx, type, msg) { (ctx.session.flash = ctx.session.flash || []).push({ type, msg }); }

/* ---------------- Pengguna, peran, lingkup ---------------- */
async function loadUser(id) {
  const u = await db.one(`SELECT p.id, p.email, p.nama_lengkap, p.jabatan, p.nip_pegawai, p.unit_id, p.status, p.harus_ganti_sandi, uk.nama AS unit_nama, uk.kode AS unit_kode
                          FROM pengguna p LEFT JOIN unit_kerja uk ON uk.id = p.unit_id WHERE p.id = $1`, [id]);
  if (!u || u.status !== 'aktif') return null;
  u.roles = await db.all(`SELECT pp.peran_kode AS kode, r.nama, pp.unit_id, pp.keterangan, uk.kode AS unit_kode, uk.nama AS unit_nama, uk.tingkat AS unit_tingkat
                          FROM pengguna_peran pp JOIN peran r ON r.kode = pp.peran_kode LEFT JOIN unit_kerja uk ON uk.id = pp.unit_id
                          WHERE pp.pengguna_id = $1 AND pp.berlaku_dari <= current_date AND (pp.berlaku_sampai IS NULL OR pp.berlaku_sampai >= current_date)
                          ORDER BY length(pp.peran_kode), pp.peran_kode`, [id]);
  return decorate(u);
}

/* Lingkup unit: daftar kode unit (awalan) yang boleh diakses per peran. null = seluruh Yayasan. */
function decorate(u) {
  u.has = (...codes) => u.roles.some(r => codes.includes(r.kode));
  // kode unit untuk peran tertentu; null jika salah satu peran tidak dibatasi unit
  // program studi (tingkat 3) membaca dan mengusulkan dalam lingkup sub unit induknya
  const kodeLingkup = r => (r.unit_tingkat === 3 ? r.unit_kode.split('.').slice(0, 2).join('.') : r.unit_kode);
  u.unitsFor = (...codes) => {
    const rs = u.roles.filter(r => codes.includes(r.kode));
    if (!rs.length) return [];
    if (rs.some(r => !r.unit_id)) return null;
    return [...new Set(rs.map(kodeLingkup))];
  };
  // Hak baca data aset: peran mana pun memberi hak baca pada lingkupnya
  u.readScope = () => u.unitsFor(...u.roles.map(r => r.kode));
  u.canUnit = (unitKode, ...codes) => {
    const s = u.unitsFor(...codes);
    if (s === null) return true;
    return s.some(k => unitKode === k || String(unitKode).startsWith(k + '.'));
  };
  u.roleLabel = u.roles.map(r => r.kode).filter((v, i, a) => a.indexOf(v) === i).join(', ');
  return u;
}
/* Kondisi SQL untuk membatasi baris berdasar kode unit. col = ekspresi kode unit (mis. u.kode). */
function scopeSql(scope, col, params) {
  if (scope === null) return 'TRUE';
  if (!scope.length) return 'FALSE';
  const parts = scope.map(k => { params.push(k); params.push(k + '.%'); return `(${col} = $${params.length - 1} OR ${col} LIKE $${params.length})`; });
  return '(' + parts.join(' OR ') + ')';
}

function requireRole(ctx, ...codes) {
  if (!ctx.user) throw new HttpError(401, 'Silakan masuk terlebih dahulu');
  if (!ctx.user.has(...codes)) throw new HttpError(403, 'Anda tidak memiliki hak untuk tindakan ini (perlu peran ' + codes.join(' atau ') + ').');
}
function requireUnit(ctx, unitKode, ...codes) {
  requireRole(ctx, ...codes);
  if (!ctx.user.canUnit(unitKode, ...codes)) throw new HttpError(403, 'Data ini berada di luar unit kerja Anda.');
}

module.exports = { hashPassword, verifyPassword, passwordProblem, loadSession, saveSession, regenerate, flash, loadUser, decorate, scopeSql, requireRole, requireUnit };
