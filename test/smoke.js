'use strict';
/* Uji asap: masuk sebagai berbagai aktor dan membuka seluruh halaman/laporan utama. Jalankan saat server hidup: node test/smoke.js */
const http = require('http');
const BASE = process.env.BASE || 'http://localhost:3000';
const PW = process.env.SEED_PASSWORD || 'Aset2026!';

function req(method, path, { cookie, body, type } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(path, BASE);
    const data = body ? (typeof body === 'string' ? body : new URLSearchParams(body).toString()) : null;
    const r = http.request(u, { method, headers: { cookie: cookie || '', ...(data ? { 'content-type': type || 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data) } : {}) } }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
class Agent {
  constructor() { this.cookie = ''; }
  async get(p) { const r = await req('GET', p, { cookie: this.cookie }); this.take(r); return r; }
  async post(p, body) { const r = await req('POST', p, { cookie: this.cookie, body: { _csrf: this.csrf, ...body } }); this.take(r); return r; }
  take(r) { const sc = r.headers['set-cookie']; if (sc) this.cookie = sc.map(c => c.split(';')[0]).join('; '); const m = r.body.toString().match(/name="_csrf" value="([^"]+)"/); if (m) this.csrf = m[1]; }
  async login(email) {
    await this.get('/masuk');
    const r = await req('POST', '/masuk', { cookie: this.cookie, body: { _csrf: this.csrf, email, password: PW } }); this.take(r);
    if (r.status !== 303 || r.headers.location !== '/') throw new Error('Gagal masuk ' + email + ' ' + r.status);
    await this.get('/');
  }
}
let fails = 0;
async function check(a, path, expect = 200, contains) {
  const r = await a.get(path); const body = r.body.toString();
  const ok = r.status === expect && (!contains || body.includes(contains));
  if (!ok) { fails++; console.log('GAGAL', r.status, path, contains ? `(mencari "${contains}")` : '', body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 300)); }
  return r;
}

(async () => {
  const pages = {
    'tu.feb@uika-bogor.ac.id': ['/', '/aset', '/aset?unit=1.08&golongan=3', '/aset/baru', '/mutasi', '/koreksi', '/label', '/label?status=belum', '/dir', '/inventarisasi', '/penghapusan', '/penghapusan/baru', '/pemanfaatan', '/perencanaan', '/laporan', '/laporan/status', '/rekonsiliasi',
      '/laporan/kiat?g=1&unit=1.08', '/laporan/kiat?g=2&unit=1.08', '/laporan/kiat?g=3&unit=1.08', '/laporan/kiat?g=7&unit=1.08', '/laporan/biat?unit=1.08', '/laporan/rekap?unit=1.08', '/laporan/aset?jenis=semester_1&tahun=2025&unit=1.08', '/laporan/aset?jenis=tahunan&tahun=2025&unit=1.08',
      '/laporan/atb?unit=1.08', '/laporan/label?unit=1.08', '/laporan/kondisi?unit=1.08', '/laporan/transaksi?unit=1.08', '/laporan/pemanfaatan?unit=1.08', '/pindai', '/sandi'],
    'dekan.feb@uika-bogor.ac.id': ['/', '/mutasi', '/laporan/status', '/penghapusan'],
    'kaprodi.informatika@uika-bogor.ac.id': ['/', '/aset', '/perencanaan', '/laporan/kiat?g=3&unit=1.11'],
    'akuntansi@ypika.or.id': ['/', '/penyusutan', '/akuntansi/jurnal', '/akuntansi/jurnal/baru', '/akuntansi/buku-besar', '/akuntansi/neraca-saldo?dari=2025-01-01&sampai=2025-12-31', '/akuntansi/laporan', '/akuntansi/laporan/paket?tahun=2025&bulan=12',
      '/akuntansi/laporan/paket?unit=1&tahun=2025&bulan=12', '/akuntansi/laporan/paket?unit=1.08&tahun=2026&bulan=6', '/akuntansi/anggaran', '/akuntansi/periode', '/akuntansi/impor', '/laporan/penyusutan?periode=2026-11', '/laporan/penyusutan-tahunan?tahun=2025&unit=1.08', '/koreksi', '/rekonsiliasi'],
    'kepala.akuntansi@ypika.or.id': ['/', '/akuntansi/jurnal?status=menunggu', '/penyusutan'],
    'warek.sd@uika-bogor.ac.id': ['/', '/laporan/aset?jenis=tahunan&tahun=2025&unit=1', '/laporan/rekap-gabungan?unit=1', '/laporan/bii?unit=1', '/perencanaan'],
    'ketua.pengurus@ypika.or.id': ['/', '/laporan/aset?jenis=tahunan&tahun=2025&unit=', '/laporan/aset?jenis=semester_2&tahun=2026&unit=', '/laporan/rekap-gabungan?unit=', '/penghapusan', '/pemanfaatan', '/akuntansi/laporan'],
    'rektor@uika-bogor.ac.id': ['/', '/penghapusan', '/inventarisasi'],
    'inventarisasi1@uika-bogor.ac.id': ['/', '/inventarisasi'],
    'auditor@uika-bogor.ac.id': ['/', '/admin/audit', '/admin/audit?verifikasi=1', '/akuntansi/jurnal'],
    'admin@uika-bogor.ac.id': ['/', '/admin/pengguna', '/admin/unit', '/admin/klasifikasi', '/admin/parameter', '/admin/audit'],
  };
  const fs = require('fs');
  for (const [email, list] of Object.entries(pages)) {
    const a = new Agent();
    try { await a.login(email); } catch (e) { if (email.startsWith('admin@')) { process.env.SEED_PASSWORD = 'Admin2026!'; } fails++; console.log(e.message); continue; }
    for (const p of list) await check(a, p);
    console.log('ok', email, list.length, 'halaman');
  }
  // detail aset, mutasi, penghapusan, inventarisasi, jurnal: ambil tautan dari halaman daftar
  const a = new Agent(); await a.login('akuntansi@ypika.or.id');
  const b = new Agent(); await b.login('ketua.pengurus@ypika.or.id');
  const links = async (ag, page, re) => [...new Set([...(await ag.get(page)).body.toString().matchAll(re)].map(m => m[0]))].slice(0, 6);
  for (const l of await links(b, '/aset?unit=1.11', /\/aset\/[0-9a-f-]{36}/g)) await check(b, l);
  for (const l of await links(b, '/aset?golongan=7', /\/aset\/[0-9a-f-]{36}/g)) await check(b, l);
  for (const l of await links(b, '/penghapusan', /\/penghapusan\/[0-9a-f-]{36}/g)) { await check(b, l); }
  for (const l of await links(b, '/mutasi', /\/mutasi\/[0-9a-f-]{36}/g)) await check(b, l);
  for (const l of await links(b, '/inventarisasi', /\/inventarisasi\/[0-9a-f-]{36}/g)) { await check(b, l); await check(b, '/laporan/inventarisasi?id=' + l.split('/').pop()); }
  for (const l of await links(a, '/akuntansi/jurnal', /\/akuntansi\/jurnal\/[0-9a-f-]{36}/g)) await check(a, l);
  for (const id of (await links(b, '/penghapusan', /\/penghapusan\/[0-9a-f-]{36}/g)).map(x => x.split('/').pop())) for (const d of ['usulan', 'keputusan', 'taksiran', 'ba']) { const r = await b.get(`/laporan/penghapusan?id=${id}&dok=${d}`); if (![200, 303, 400].includes(r.status)) { fails++; console.log('GAGAL dok', d, r.status); } }
  const dirs = await links(b, '/dir', /\/laporan\/dir\?[a-z]+=[0-9a-f-]{36}/g); for (const l of dirs) await check(b, l.replace(/&amp;/g, '&'));
  const rk = await links(a, '/rekonsiliasi', /\/laporan\/rekonsiliasi\?id=[0-9a-f-]{36}/g); for (const l of rk.slice(0, 2)) await check(a, l);
  // Excel
  for (const p of ['/laporan/aset?jenis=tahunan&tahun=2025&unit=1.08&format=xlsx', '/laporan/kiat?g=3&unit=1.08&format=xlsx', '/aset?unit=1.08&format=xlsx', '/akuntansi/laporan/paket?tahun=2025&bulan=12&format=xlsx']) {
    const r = await b.get(p); if (r.status !== 200 || r.body.slice(0, 2).toString() !== 'PK') { fails++; console.log('GAGAL xlsx', p, r.status); } else fs.writeFileSync('/tmp/' + p.split('?')[0].replace(/\W+/g, '_') + '.xlsx', r.body);
  }
  // akses ditolak di luar lingkup
  const k = new Agent(); await k.login('tu.fh@uika-bogor.ac.id');
  const feb = (await links(b, '/aset?unit=1.08', /\/aset\/[0-9a-f-]{36}/g))[0];
  await check(k, feb, 403); await check(k, '/laporan/kiat?g=3&unit=1.08', 403); await check(k, '/admin/pengguna', 403); await check(k, '/akuntansi/jurnal', 403);
  console.log(fails ? `SELESAI DENGAN ${fails} KEGAGALAN` : 'SEMUA UJI ASAP LULUS');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
