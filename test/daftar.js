'use strict';
/*
 * Uji komponen daftar: setiap halaman daftar memiliki pilihan 10/20/50/100 data per halaman, paging,
 * dan tombol ekspor Excel/PDF yang menghasilkan berkas sah dengan logo Yayasan.
 * Jalankan saat server hidup (data contoh): node test/daftar.js
 */
const http = require('http');
const zlib = require('zlib');
const BASE = process.env.BASE || 'http://localhost:3000';
const PW = process.env.SEED_PASSWORD || 'Aset2026!';
let fails = 0; let berkas = 0;
const gagal = (m) => { fails++; console.log('  GAGAL:', m); };

function req(method, path, cookie, body) {
  return new Promise((resolve, reject) => {
    const data = body ? new URLSearchParams(body).toString() : null;
    const r = http.request(new URL(path, BASE), { method, headers: { cookie: cookie || '', ...(data ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data) } : {}) } }, res => {
      const c = []; res.on('data', x => c.push(x)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c) }));
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
async function login(email) {
  const g = await req('GET', '/masuk'); let c = g.headers['set-cookie'].map(x => x.split(';')[0]).join('; ');
  const t = g.body.toString().match(/name="_csrf" value="([^"]+)"/)[1];
  const l = await req('POST', '/masuk', c, { _csrf: t, email, password: PW });
  if (l.headers['set-cookie']) c = l.headers['set-cookie'].map(x => x.split(';')[0]).join('; ');
  if (l.status !== 303) throw new Error('gagal masuk ' + email);
  return c;
}
const unesc = s => s.replace(/&amp;/g, '&');
/* daftar isi ZIP (xlsx) */
function zipNames(buf) {
  const out = []; let i = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(i + 10); let off = buf.readUInt32LE(i + 16);
  for (let k = 0; k < n; k++) { const ln = buf.readUInt16LE(off + 28); const ex = buf.readUInt16LE(off + 30); const cm = buf.readUInt16LE(off + 32); out.push(buf.slice(off + 46, off + 46 + ln).toString()); off += 46 + ln + ex + cm; }
  return out;
}

async function periksa(cookie, path) {
  const r = await req('GET', path, cookie);
  if (r.status !== 200) return gagal(`${r.status} ${path}`);
  const html = r.body.toString();
  const daftar = (html.match(/<div class="daftar"/g) || []).length;
  // tabel data di luar komponen daftar (kecuali yang memang bukan daftar)
  const luar = html.replace(/<div class="daftar"[\s\S]*?<\/table><\/div>/g, '').match(/<table class="data(?! jurnal-input| lapidx| compact">\s*<thead><tr><th>Kode<\/th><th>Sub unit<\/th>)/g);
  if (luar && !/\/penghapusan\/baru|\/akuntansi\/jurnal\/baru/.test(path)) gagal(`${path}: ${luar.length} tabel data tanpa paging/ekspor`);
  if (!daftar) return { path, daftar: 0 };
  if (!/<select name="\w*per" onchange/.test(html)) gagal(`${path}: tidak ada pilihan jumlah per halaman`);
  for (const n of [10, 20, 50, 100]) if (!html.includes(`<option value="${n}"`)) gagal(`${path}: pilihan ${n} tidak ada`);
  const links = [...html.matchAll(/<a class="btn sm (xl|pdf)" href="([^"]+)"/g)].map(m => [m[1], unesc(m[2])]);
  if (links.length !== daftar * 2) gagal(`${path}: ${daftar} daftar tetapi ${links.length} tautan ekspor`);
  for (const [jenis, href] of links) {
    const url = href.startsWith('?') ? path.split('?')[0] + href : href;
    const e = await req('GET', url, cookie); berkas++;
    const ct = e.headers['content-type'] || '';
    if (e.status !== 200) { gagal(`${e.status} ${url}`); continue; }
    if (jenis === 'pdf') {
      if (!ct.includes('application/pdf') || e.body.slice(0, 5).toString() !== '%PDF-') gagal(`${url}: bukan PDF`);
      else if (!e.body.includes('/Subtype /Image')) gagal(`${url}: PDF tanpa logo`);
      else if (!/attachment; filename=".+\.pdf"/.test(e.headers['content-disposition'] || '')) gagal(`${url}: nama berkas PDF`);
    } else {
      if (!ct.includes('spreadsheetml') || e.body.slice(0, 2).toString() !== 'PK') { gagal(`${url}: bukan XLSX`); continue; }
      const names = zipNames(e.body);
      if (!names.includes('xl/media/logo-ypika.png')) gagal(`${url}: XLSX tanpa logo`);
    }
  }
  // paging: halaman 2 dengan 10 data per halaman bila ada
  const pg = html.match(/<nav class="pager">/);
  if (pg) {
    const nav = html.slice(html.indexOf('<nav class="pager">')); const key = ((nav.match(/[?&;](\w*)hal=\d/) || [])[1]) || '';
    const u = path + (path.includes('?') ? '&' : '?') + `${key}per=10&${key}hal=2`;
    const r2 = await req('GET', u, cookie); const s2 = r2.body.toString();
    if (r2.status !== 200 || !/Menampilkan 11&ndash;/.test(s2)) gagal(`${u}: paging halaman 2 tidak sesuai`);
  }
  return { path, daftar };
}

(async () => {
  const halaman = {
    'tu.feb@uika-bogor.ac.id': ['/', '/aset', '/aset?unit=1.08&golongan=3', '/mutasi', '/koreksi', '/label', '/label?status=belum', '/dir', '/inventarisasi', '/penghapusan', '/pemanfaatan', '/perencanaan', '/laporan/status', '/rekonsiliasi',
      '/beranda/nilai-perolehan', '/beranda/nilai-buku', '/beranda/sub-unit', '/beranda/golongan', '/beranda/tugas', '/beranda/pemberitahuan', '/beranda/aktivitas'],
    'akuntansi@ypika.or.id': ['/penyusutan', '/akuntansi/jurnal', '/akuntansi/impor', '/akuntansi/laporan', '/akuntansi/anggaran', '/akuntansi/periode', '/koreksi'],
    'ketua.pengurus@ypika.or.id': ['/', '/beranda/nilai-perolehan?golongan=2', '/beranda/nilai-buku?unit=1', '/beranda/sub-unit', '/beranda/golongan?unit=1.11', '/beranda/aktivitas?q=aset', '/penghapusan', '/inventarisasi', '/laporan/status?tahun=2025'],
    'inventarisasi2@uika-bogor.ac.id': ['/inventarisasi'],
    'admin@uika-bogor.ac.id': ['/admin/pengguna', '/admin/unit', '/admin/klasifikasi', '/admin/parameter', '/admin/audit', '/admin/audit?aksi=ubah_kondisi'],
  };
  const { one } = require('../src/db');
  const ids = {
    aset: (await one('SELECT aset_id id FROM transaksi_aset GROUP BY aset_id ORDER BY count(*) DESC LIMIT 1')).id,
    inv: (await one("SELECT id FROM inventarisasi WHERE status='berjalan'")).id,
    uph: (await one("SELECT id FROM usulan_penghapusan WHERE nomor_usulan='UPH/2025/001'")).id,
    jurnal: (await one("SELECT id FROM jurnal WHERE status='diposting' ORDER BY nomor LIMIT 1")).id,
    atb: (await one("SELECT a.id FROM aset a JOIN keterkaitan_aset k ON k.atb_id=a.id LIMIT 1")).id,
    pg: (await one("SELECT id FROM pengguna WHERE email='tu.fts@uika-bogor.ac.id'")).id,
  };
  halaman['ketua.pengurus@ypika.or.id'].push('/aset/' + ids.aset, '/aset/' + ids.atb, '/inventarisasi/' + ids.inv, '/penghapusan/' + ids.uph);
  halaman['akuntansi@ypika.or.id'].push('/akuntansi/jurnal/' + ids.jurnal);
  halaman['admin@uika-bogor.ac.id'].push('/admin/pengguna/' + ids.pg);
  for (const [email, list] of Object.entries(halaman)) {
    const c = await login(email); let n = 0;
    for (const p of list) { const r = await periksa(c, p); if (r) n += r.daftar; }
    console.log('ok', email, list.length, 'halaman,', n, 'daftar');
  }
  console.log(`${berkas} berkas ekspor diperiksa`);
  console.log(fails ? `SELESAI DENGAN ${fails} KEGAGALAN` : 'SEMUA UJI DAFTAR LULUS');
  await require('../src/db').pool.end(); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
