'use strict';
/* Data acuan dengan cache: klasifikasi, unit, parameter, pemetaan akun. Panggil clear() setelah data induk berubah. */
const db = require('../db');

let cache = null;
async function load() {
  if (cache) return cache;
  const [klas, units, params, map, akun, kh] = await Promise.all([
    db.all('SELECT k.*, p.kode AS induk_kode, p.nama AS induk_nama FROM klasifikasi_aset k LEFT JOIN klasifikasi_aset p ON p.id = k.induk_id ORDER BY k.kode'),
    db.all('SELECT u.*, p.kode AS induk_kode, p.nama AS induk_nama FROM unit_kerja u LEFT JOIN unit_kerja p ON p.id = u.induk_id ORDER BY u.kode'),
    db.all('SELECT kunci, nilai FROM parameter_sistem'),
    db.all('SELECT * FROM pemetaan_akun_aset'),
    db.all('SELECT * FROM akun ORDER BY kode'),
    db.all('SELECT * FROM kelompok_harta ORDER BY id'),
  ]);
  const c = { klas, units, akun, kh, params: Object.fromEntries(params.map(p => [p.kunci, p.nilai])), map: Object.fromEntries(map.map(m => [m.kode_klasifikasi, m])) };
  c.klasById = Object.fromEntries(klas.map(k => [k.id, k]));
  c.klasByKode = Object.fromEntries(klas.map(k => [k.kode, k]));
  c.unitById = Object.fromEntries(units.map(u => [u.id, u]));
  c.unitByKode = Object.fromEntries(units.map(u => [u.kode, u]));
  c.akunByKode = Object.fromEntries(akun.map(a => [a.kode, a]));
  c.khById = Object.fromEntries(kh.map(k => [k.id, k]));
  cache = c; return c;
}
function clear() { cache = null; }

async function klas(id) { return (await load()).klasById[id]; }
async function klasKode(kode) { return (await load()).klasByKode[kode]; }
async function unit(id) { return (await load()).unitById[id]; }
async function unitKode(kode) { return (await load()).unitByKode[kode]; }
async function param(k, d) { const v = (await load()).params[k]; return v === undefined ? d : v; }
async function paramNum(k, d) { return Number(await param(k, d)); }
/* Akun aset/akumulasi/beban untuk sebuah klasifikasi (sub kelompok): kelompok dulu (7.01), lalu golongan (3). */
async function akunAset(k) {
  const c = await load(); const kk = typeof k === 'string' ? c.klasById[k] : k;
  const m = c.map[kk.kode.slice(0, 4)] || c.map[String(kk.golongan)];
  if (!m) throw new Error('Pemetaan akun untuk klasifikasi ' + kk.kode + ' belum ada');
  return m;
}
async function batasKapitalisasi(k) {
  const g = k.golongan;
  if (g === 2) return paramNum('batas_kapitalisasi_bangunan', 10000000);
  if (g === 3) return paramNum('batas_kapitalisasi_peralatan', 500000);
  if (g === 5) return paramNum('batas_kapitalisasi_lainnya', 100000);
  if (g === 7 && k.kode !== '7.04.01') return paramNum('batas_kapitalisasi_atb', 5000000);
  return 0;
}
/* Sub unit (kode lokasi) di dalam lingkup kode unit */
async function subUnits(prefix) {
  const c = await load();
  return c.units.filter(u => u.tingkat === 2 && (!prefix || u.kode === prefix || u.kode.startsWith(prefix + '.') || prefix === u.kode.split('.')[0]));
}

module.exports = { load, clear, klas, klasKode, unit, unitKode, param, paramNum, akunAset, batasKapitalisasi, subUnits };
