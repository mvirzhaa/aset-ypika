'use strict';
/* Bantuan bersama untuk rute: akses aset dengan pemeriksaan lingkup, pilihan unit/klasifikasi/ruangan, unggah berkas. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../db');
const ref = require('../services/ref');
const auth = require('../core/auth');
const config = require('../config');
const { HttpError } = require('../core/http');
const { h, today } = require('../core/html');

const ALL = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15', 'A16'];
const uerr = m => Object.assign(new Error(m), { user: true });

async function getAset(ctx, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) throw new HttpError(404, 'Aset tidak ditemukan');
  const a = await db.one('SELECT * FROM v_aset WHERE id = $1', [id]);
  if (!a) throw new HttpError(404, 'Aset tidak ditemukan');
  const u = await ref.unit(a.lokasi_id);
  a.unit_kode = u.kode;
  if (!ctx.user.canUnit(u.kode, ...ALL)) throw new HttpError(403, 'Aset ini berada di luar lingkup unit Anda.');
  return a;
}
const can = (ctx, unitKode, ...codes) => ctx.user.has(...codes) && ctx.user.canUnit(unitKode, ...codes);

/* Sub unit (tingkat 2) yang boleh dipakai pengguna untuk peran tertentu */
async function subUnitOptions(ctx, codes) {
  const c = await ref.load();
  return c.units.filter(u => u.tingkat === 2 && u.aktif && (!codes || ctx.user.canUnit(u.kode, ...codes))).map(u => [u.id, `${u.kode} ${u.nama}`]);
}
async function unitFilterOptions(ctx) {
  const c = await ref.load(); const s = ctx.user.readScope();
  const ok = u => s === null || s.some(k => u.kode === k || u.kode.startsWith(k + '.') || k.startsWith(u.kode + '.'));
  return [['', 'Semua unit dalam lingkup']].concat(c.units.filter(u => u.tingkat <= 2 && ok(u)).map(u => [u.kode, `${u.tingkat === 1 ? '' : '  '}${u.kode} ${u.nama}`]));
}
async function klasOptions(opts = {}) {
  const c = await ref.load();
  return c.klas.filter(k => k.tingkat === 3 && k.aktif && (!opts.golongan || k.golongan === opts.golongan)).map(k => [k.id, `${k.kode} ${k.nama}`]);
}
async function ruanganOptions(unitId) {
  return [['', '(tanpa ruangan)']].concat((await db.all('SELECT id, kode_ruangan, nama FROM ruangan WHERE unit_id = $1 AND aktif ORDER BY kode_ruangan', [unitId])).map(r => [r.id, `${r.kode_ruangan} ${r.nama}`]));
}
async function pemakaiOptions(unitId) {
  return [['', '(seluruh sub unit)']].concat((await db.all('SELECT id, kode, nama FROM unit_kerja WHERE induk_id = $1 AND tingkat = 3 AND aktif ORDER BY kode', [unitId])).map(r => [r.id, `${r.kode} ${r.nama}`]));
}

/* Menyimpan berkas unggahan ke folder penyimpanan dan tabel dokumen */
const BOLEH = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
async function simpanBerkas(t, ctx, jenis, rujukanTabel, rujukanId, keterangan) {
  const out = [];
  for (const f of ctx.files || []) {
    if (!f.data.length) continue;
    if (!BOLEH.includes(f.type)) throw uerr(`Jenis berkas ${f.filename} tidak diizinkan (PDF, JPG, PNG, WEBP, DOCX, XLSX).`);
    const hash = crypto.createHash('sha256').update(f.data).digest('hex');
    const dir = path.join(config.storage, hash.slice(0, 2)); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, hash); if (!fs.existsSync(file)) fs.writeFileSync(file, f.data);
    out.push(await t.one('INSERT INTO dokumen (jenis, nama_berkas, tipe_mime, ukuran_byte, lokasi_simpan, hash_isi, rujukan_tabel, rujukan_id, keterangan, dibuat_oleh) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *',
      [jenis, f.filename, f.type, f.data.length, path.relative(config.storage, file), hash, rujukanTabel, String(rujukanId), keterangan || null, ctx.user.id]));
  }
  return out;
}
function tanggal(v) { const s = String(v || '').trim(); if (!s) return today(); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw uerr('Format tanggal tidak valid.'); return s; }
const STATUS_ASET = [['', 'Semua status tercatat'], ['aktif', 'Aktif'], ['dimanfaatkan', 'Dimanfaatkan pihak lain'], ['usulan_hapus', 'Dalam usulan penghapusan'], ['dihapus', 'Dihapus']];
const KONDISI = [['baik', 'Baik (B)'], ['rusak_ringan', 'Rusak Ringan (RR)'], ['rusak_berat', 'Rusak Berat (RB)']];
const KONDISI_SINGKAT = { baik: 'B', rusak_ringan: 'RR', rusak_berat: 'RB' };
function unitLabel(u) { return u ? `${u.kode} ${u.nama}` : ''; }
function scopeCond(ctx, col, params, codes) { return auth.scopeSql(codes ? ctx.user.unitsFor(...codes) : ctx.user.readScope(), col, params); }

module.exports = { ALL, uerr, getAset, can, subUnitOptions, unitFilterOptions, klasOptions, ruanganOptions, pemakaiOptions, simpanBerkas, tanggal, STATUS_ASET, KONDISI, KONDISI_SINGKAT, unitLabel, scopeCond, h };
