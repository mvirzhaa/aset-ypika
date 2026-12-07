'use strict';
/* Log audit berantai hash (FR log audit, NFR-03). Ditulis dalam transaksi yang sama dengan perubahan data. */
const crypto = require('crypto');
const db = require('../db');

function canon(v) {
  if (v === null || v === undefined) return 'null';
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (typeof v === 'object') return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
function digest(prev, rec) {
  return crypto.createHash('sha256').update(prev + '|' + canon(rec)).digest('hex');
}

/*
 * who: { pelaku_id, atas_nama_id, peran_kode, ip, sesi_masuk_sebagai_id } - dari ctx (lihat actorOf)
 * t: objek transaksi (db.tx) atau db.direct
 */
async function log(t, who, aksi, objek_tabel, objek_id, ringkasan, nilai_lama, nilai_baru) {
  t = t || db.direct;
  await t.query('SELECT pg_advisory_xact_lock(7340021)');
  const last = await t.one('SELECT hash_rantai FROM log_audit ORDER BY id DESC LIMIT 1');
  const prev = last ? last.hash_rantai : '0'.repeat(64);
  const rec = {
    pelaku_id: who.pelaku_id || null, atas_nama_id: who.atas_nama_id || null, peran_kode: who.peran_kode || null, aksi,
    objek_tabel: objek_tabel || null, objek_id: objek_id == null ? null : String(objek_id), ringkasan: ringkasan ? String(ringkasan).slice(0, 300) : null,
    nilai_lama: nilai_lama || null, nilai_baru: nilai_baru || null, alamat_ip: who.ip || null, sesi_masuk_sebagai_id: who.sesi_masuk_sebagai_id || null,
  };
  const hash = digest(prev, rec);
  const r = await t.one(`INSERT INTO log_audit (pelaku_id, atas_nama_id, peran_kode, aksi, objek_tabel, objek_id, ringkasan, nilai_lama, nilai_baru, alamat_ip, sesi_masuk_sebagai_id, hash_sebelum, hash_rantai)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
  [rec.pelaku_id, rec.atas_nama_id, rec.peran_kode, aksi, rec.objek_tabel, rec.objek_id, rec.ringkasan, rec.nilai_lama, rec.nilai_baru, rec.alamat_ip, rec.sesi_masuk_sebagai_id, prev, hash]);
  return r.id;
}

/* Memeriksa keutuhan rantai: mengembalikan { ok, jumlah, rusak: [id...] } */
async function verify() {
  const rows = await db.all('SELECT * FROM log_audit ORDER BY id');
  let prev = '0'.repeat(64); const rusak = [];
  for (const r of rows) {
    const rec = { pelaku_id: r.pelaku_id, atas_nama_id: r.atas_nama_id, peran_kode: r.peran_kode, aksi: r.aksi, objek_tabel: r.objek_tabel, objek_id: r.objek_id, ringkasan: r.ringkasan, nilai_lama: r.nilai_lama, nilai_baru: r.nilai_baru, alamat_ip: r.alamat_ip, sesi_masuk_sebagai_id: r.sesi_masuk_sebagai_id };
    if (r.hash_sebelum !== prev || digest(prev, rec) !== r.hash_rantai) rusak.push(r.id);
    prev = r.hash_rantai;
  }
  return { ok: rusak.length === 0, jumlah: rows.length, rusak };
}

/* Identitas pelaku dari konteks permintaan (memperhitungkan Masuk sebagai) */
function actorOf(ctx) {
  if (!ctx || !ctx.user) return { pelaku_id: null };
  const ls = ctx.session && ctx.session.loginAs;
  return {
    pelaku_id: ls ? ls.admin_id : ctx.user.id,
    atas_nama_id: ls ? ctx.user.id : null,
    peran_kode: ctx.user.roleLabel ? ctx.user.roleLabel.slice(0, 40) : null,
    ip: ctx.ip, sesi_masuk_sebagai_id: ls ? ls.sesi_id : null,
    user_id: ctx.user.id,
  };
}

module.exports = { log, verify, actorOf };
