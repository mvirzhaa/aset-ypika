'use strict';
/*
 * Komponen daftar (list) bersama untuk seluruh tabel daftar di aplikasi:
 * - paging dengan pilihan jumlah data per halaman 10, 20, 50, 100;
 * - ekspor seluruh data hasil saringan ke Excel (.xlsx) dan PDF, keduanya dengan kop dan logo Yayasan.
 *
 * await daftar(ctx, {
 *   kunci: '',            awalan parameter bila satu halaman memuat lebih dari satu daftar (misal 'tx')
 *   judul, sub: [..],     judul dan keterangan untuk berkas ekspor
 *   kolom: [{ t, k, f(r) -> html, x(r) -> nilai ekspor, uang, angka, tgl, cls, ekspor: false, tampil: false }],
 *   sql, params, urut     sumber data SQL (tanpa ORDER BY; kolom diurutkan memakai nama alias), atau
 *   data: [..]            sumber data larik
 *   jumlah: ['kolom']     kolom yang dijumlahkan di baris kaki (seluruh data, bukan hanya halaman ini)
 *   nomor: true           tambahkan kolom nomor urut
 *   per: 20, kosong, cls, bungkus(htmlTabel), kelasBaris(r), orientasi
 * })
 * Mengembalikan HTML, atau null bila permintaan adalah ekspor (respons sudah dikirim).
 */
const db = require('../db');
const xlsx = require('./xlsx');
const pdf = require('./pdf');
const { h, raw, num, rp, tgl, tglPanjang, today } = require('./html');

const PER = [10, 20, 50, 100];
const MAKS_EKSPOR = 50000;

const strip = v => String(v == null ? '' : v).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, ' ').trim();
const nilai = (r, c) => (c.k ? r[c.k] : undefined);

function selHtml(r, c) {
  if (c.f) return c.f(r);
  const v = nilai(r, c);
  if (v === null || v === undefined || v === '') return c.uang || c.angka ? '-' : '';
  if (c.uang) return rp(v);
  if (c.angka) return num(v);
  if (c.tgl) return tgl(v);
  return v;
}
function selEkspor(r, c) {
  if (c.x) return c.x(r);
  const v = nilai(r, c);
  if (c.uang || c.angka) return v === null || v === undefined || v === '' ? null : Number(v);
  if (c.tgl) return v ? tgl(v) : '';
  if (c.k && !c.f) return v === null || v === undefined ? '' : String(v);
  return c.f ? strip(String(c.f(r))) : '';
}
const teksPdf = (v, c) => (v === null || v === undefined || v === '' ? (c.uang || c.angka ? '-' : '') : typeof v === 'number' ? (c.uang ? rp(v) : num(v, c.dec)) : String(v));

function qsTanpa(query, buang, tambah = {}) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (!buang.includes(k) && v !== undefined && v !== '') for (const x of [].concat(v)) u.append(k, x);
  for (const [k, v] of Object.entries(tambah)) if (v !== undefined && v !== null) u.set(k, v);
  return u.toString();
}
function berkas(judul, ext) { return `${String(judul || 'daftar').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'daftar'}-${today().replace(/-/g, '')}.${ext}`; }
function jamWib() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(11, 16); }

async function daftar(ctx, d) {
  const k = d.kunci || ''; const q = ctx.query;
  const P = { per: k + 'per', hal: k + 'hal' };
  const per = PER.includes(Number(q[P.per])) ? Number(q[P.per]) : (d.per || 20);
  const fmt = q.format; const ekspor = (fmt === 'xlsx' || fmt === 'pdf') && (q.tabel || '') === k;
  const sumKeys = d.jumlah || [];
  let total; const sums = {}; let rows; let hal = Math.max(1, Number(q[P.hal]) || 1);

  if (d.sql) {
    const agg = await db.one(`SELECT count(*) n${sumKeys.map((s, i) => `, sum(q."${s}") s${i}`).join('')} FROM (${d.sql}) q`, d.params || []);
    total = Number(agg.n); sumKeys.forEach((s, i) => { sums[s] = Number(agg['s' + i] || 0); });
    const pages = Math.max(1, Math.ceil(total / per)); if (hal > pages) hal = pages;
    rows = await db.all(`SELECT * FROM (${d.sql}) q ORDER BY ${d.urut || '1'} ${ekspor ? `LIMIT ${MAKS_EKSPOR}` : `LIMIT ${per} OFFSET ${(hal - 1) * per}`}`, d.params || []);
  } else {
    const all = d.data || []; total = all.length;
    sumKeys.forEach(s => { sums[s] = all.reduce((t, r) => t + Number(r[s] || 0), 0); });
    const pages = Math.max(1, Math.ceil(total / per)); if (hal > pages) hal = pages;
    rows = ekspor ? all : all.slice((hal - 1) * per, hal * per);
  }
  const offset = ekspor ? 0 : (hal - 1) * per;
  const kolom = (d.nomor ? [{ t: 'No', nomor: true, cls: 'r', lebar: 5 }] : []).concat(d.kolom);
  const nomorDari = (i) => offset + i + 1;

  if (ekspor) {
    const kx = kolom.filter(c => c.ekspor !== false && !c.hanyaTampil);
    const data = rows.map((r, i) => kx.map(c => (c.nomor ? i + 1 : selEkspor(r, c))));
    let foot = null;
    if (sumKeys.length) {
      const fr = kx.map(c => (c.k && sumKeys.includes(c.k) ? sums[c.k] : ''));
      const li = kx.findIndex((c, i) => !c.nomor && fr[i] === '');
      if (li >= 0 && li < fr.findIndex(v => v !== '')) fr[li] = 'Jumlah'; else if (fr[0] === '') fr[0] = 'Jumlah';
      foot = [fr];
    }
    const sub = (d.sub || []).filter(Boolean);
    const ket = `Jumlah data: ${num(total)}${total > rows.length ? ` (diekspor ${num(rows.length)} data pertama)` : ''}`;
    const dicetak = `Dicetak ${tglPanjang(today())} pukul ${jamWib()} WIB oleh ${ctx.user ? ctx.user.nama_lengkap : '-'} dari Aplikasi Pengelolaan Aset Tetap YPIKA`;
    if (fmt === 'xlsx') {
      const money = kx.map((c, i) => (c.uang || c.angka ? i : -1)).filter(i => i >= 0);
      const widths = kx.map((c, i) => {
        if (c.lebar) return c.lebar; if (c.nomor) return 6; if (c.uang) return 17; if (c.angka) return 11;
        let mx = String(c.t).length; for (const r of data.slice(0, 500)) mx = Math.max(mx, Math.min(60, String(r[i] == null ? '' : r[i]).split('\n')[0].length));
        return Math.min(60, Math.max(8, mx + 2));
      });
      const buf = xlsx.build([{ name: (d.lembar || d.judul || 'Daftar').slice(0, 31), title: [d.judul, ...sub, ket, dicetak], head: [kx.map(c => ({ t: strip(c.t) }))], rows: data, foot: foot && foot.map(r => r.map(v => (v === '' ? null : v))), money, widths }]);
      ctx.download(berkas(d.judul, 'xlsx'), buf, xlsx.MIME);
    } else {
      const buf = pdf.tabel({
        judul: d.judul, sub: [...sub, ket], orientasi: d.orientasi, kosong: d.kosong,
        kolom: kx.map(c => ({ t: strip(c.t), align: c.uang || c.angka || c.nomor ? 'r' : c.tengah ? 'c' : 'l' })),
        rows: data.map(r => r.map((v, i) => teksPdf(v, kx[i]))),
        foot: foot && foot.map(r => r.map((v, i) => (v === '' ? '' : typeof v === 'number' ? teksPdf(v, kx[i]) : v))),
        kaki: dicetak,
      });
      ctx.download(berkas(d.judul, 'pdf'), buf, pdf.MIME);
    }
    return null;
  }

  // tampilan HTML
  const kt = kolom.filter(c => c.tampil !== false);
  const pages = Math.max(1, Math.ceil(total / per));
  const link = (extra) => '?' + qsTanpa(q, ['format', 'tabel'], extra);
  const hidden = Object.entries(q).filter(([x]) => ![P.per, P.hal, 'format', 'tabel'].includes(x)).flatMap(([x, v]) => [].concat(v).map(vv => h`<input type="hidden" name="${x}" value="${vv}">`));
  const dari = total ? offset + 1 : 0; const sampai = Math.min(total, offset + per);
  const ekspLink = f => link({ format: f, tabel: k || undefined, [P.hal]: undefined });
  const toolbar = h`<div class="dtool">
    <form method="get" class="inline perform">${hidden}<label>Tampilkan <select name="${P.per}" onchange="this.form.submit()">${PER.map(n => h`<option value="${n}"${raw(n === per ? ' selected' : '')}>${n}</option>`)}</select> data</label><noscript><button class="btn sm">OK</button></noscript></form>
    <span class="muted">${total ? h`Menampilkan ${num(dari)}&ndash;${num(sampai)} dari ${num(total)} data` : 'Tidak ada data'}</span>
    <span class="sp"></span>
    <a class="btn sm xl" href="${ekspLink('xlsx')}" title="Unduh seluruh data sebagai Excel">&#11015; Excel</a>
    <a class="btn sm pdf" href="${ekspLink('pdf')}" title="Unduh seluruh data sebagai PDF">&#11015; PDF</a></div>`;
  let body;
  if (!rows.length) body = h`<p class="muted kosong">${d.kosong || 'Belum ada data.'}</p>`;
  else {
    const li = kt.findIndex(c => !c.nomor);
    const footRow = sumKeys.length ? h`<tfoot><tr>${kt.map((c, i) => h`<td class="${c.uang || c.angka ? 'r' : ''}">${c.k && sumKeys.includes(c.k) ? (c.uang ? rp(sums[c.k]) : num(sums[c.k])) : i === li ? 'Jumlah (seluruh data)' : ''}</td>`)}</tr></tfoot>` : '';
    body = h`<div class="tbl-wrap"><table class="data ${d.cls || ''}"><thead><tr>${kt.map(c => h`<th class="${c.uang || c.angka || c.nomor ? 'r' : c.cls || ''}">${c.t}</th>`)}</tr></thead>
      <tbody>${rows.map((r, i) => h`<tr${raw(d.kelasBaris ? ` class="${d.kelasBaris(r) || ''}"` : '')}>${kt.map(c => h`<td class="${c.uang || c.angka || c.nomor ? 'r' : c.cls || ''}">${c.nomor ? nomorDari(i) : selHtml(r, c)}</td>`)}</tr>`)}</tbody>${footRow}</table></div>`;
    if (d.bungkus) body = d.bungkus(body);
  }
  let pager = '';
  if (pages > 1) {
    const nums = new Set([1, pages]); for (let i = hal - 2; i <= hal + 2; i++) if (i >= 1 && i <= pages) nums.add(i);
    const list = [...nums].sort((a, b) => a - b); const parts = []; let prev = 0;
    for (const n of list) { if (n - prev > 1) parts.push(h`<span class="gap">&hellip;</span>`); parts.push(n === hal ? h`<b class="cur">${n}</b>` : h`<a href="${link({ [P.hal]: n })}">${n}</a>`); prev = n; }
    pager = h`<nav class="pager">${hal > 1 ? h`<a href="${link({ [P.hal]: 1 })}" title="Halaman pertama">&laquo;</a><a href="${link({ [P.hal]: hal - 1 })}" title="Sebelumnya">&lsaquo;</a>` : h`<span class="dis">&laquo;</span><span class="dis">&lsaquo;</span>`}${parts}${hal < pages ? h`<a href="${link({ [P.hal]: hal + 1 })}" title="Berikutnya">&rsaquo;</a><a href="${link({ [P.hal]: pages })}" title="Halaman terakhir">&raquo;</a>` : h`<span class="dis">&rsaquo;</span><span class="dis">&raquo;</span>`}<span class="muted">Halaman ${hal} dari ${pages}</span></nav>`;
  }
  return h`<div class="daftar"${raw(k ? ` id="daftar-${k}"` : '')}>${toolbar}${body}${pager}</div>`;
}

module.exports = { daftar, PER, strip };
