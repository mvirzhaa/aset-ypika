'use strict';
/*
 * Penyusun laporan berbasis blok: satu definisi menghasilkan HTML siap cetak dan berkas Excel.
 * Blok: { kop }, { judul: [baris] }, { kv: [[label, nilai]] }, { tabel: { head, nomor, rows, foot, money, widths, cls, nama } },
 *       { teks }, { ttd: { kiri: {atas, jabatan, nama}, kanan: {...} } }, { putus: true }, { html }
 */
const { h, raw, num, acc } = require('./html');
const xlsx = require('./xlsx');

function cellHtml(v, i, money) {
  const o = v && typeof v === 'object' && !Array.isArray(v) && 'v' in v ? v : { v };
  let s = o.v;
  if (typeof s === 'number') s = o.acc ? acc(s) : Math.abs(s) < 0.005 ? '-' : num(s, o.dec);
  const cls = [typeof o.v === 'number' || (money || []).includes(i) ? 'r' : '', o.b ? 'b' : '', o.c ? 'c' : '', o.cls || ''].join(' ').trim();
  return h`<td${raw(o.cs ? ` colspan="${o.cs}"` : '')}${raw(cls ? ` class="${cls}"` : '')}>${s === null || s === undefined ? '' : s}</td>`;
}
function tableHtml(t) {
  const ncol = t.head ? t.head[0].reduce((s, c) => s + (c.cs || 1), 0) : (t.rows[0] || []).length;
  return h`<table class="rep ${t.cls || ''}"><thead>${(t.head || []).map(r => h`<tr>${r.map(c => h`<th${raw(c.cs ? ` colspan="${c.cs}"` : '')}${raw(c.rs ? ` rowspan="${c.rs}"` : '')}>${c.t}</th>`)}</tr>`)}
    ${t.nomor ? h`<tr class="nomor">${Array.from({ length: ncol }, (_, i) => h`<th>${i + 1}</th>`)}</tr>` : ''}</thead>
    <tbody>${t.rows.length ? t.rows.map(r => h`<tr${raw(r.cls ? ` class="${r.cls}"` : '')}>${(r.cells || r).map((v, i) => cellHtml(v, i, t.money))}</tr>`) : h`<tr><td colspan="${ncol}" class="c muted">${t.kosong || 'Nihil'}</td></tr>`}</tbody>
    ${t.foot ? h`<tfoot>${t.foot.map(r => h`<tr>${r.map((v, i) => cellHtml(typeof v === 'object' && v !== null && 'v' in v ? { ...v, b: true } : { v, b: true }, i, t.money))}</tr>`)}</tfoot>` : ''}</table>`;
}
function ttdHtml(t) {
  const one = (s, judulSaja) => s ? (judulSaja ? h`<div>${s.atas || raw('&nbsp;')}<br>${s.jabatan}</div>` : h`<div>${s.atas || raw('&nbsp;')}<br>${s.jabatan}<br><br><br><br><b><u>${s.nama || '..............................'}</u></b>${s.nip ? h`<br>NIP ${s.nip}` : ''}</div>`) : h`<div></div>`;
  // bila penanda tangan dirinci di baris "lain" (anggota tim), kolom tanpa nama hanya menjadi judul
  const judul = s => !!(t.lain && t.lain.length && s && s.nama === '');
  return h`<div class="ttd2" style="break-inside:avoid">${one(t.kiri, judul(t.kiri))}${one(t.kanan, judul(t.kanan))}</div>${t.lain ? h`<div class="ttdn">${t.lain.map(one)}</div>` : ''}`;
}
function html(blocks) {
  return blocks.map(b => {
    if (b.kop) return h`<div class="kop"><img src="/static/logo-ypika.png" alt=""><div><b>YAYASAN PENDIDIKAN ISLAM IBN KHALDUN BOGOR</b>${b.kop === true ? '' : h`<br>${b.kop}`}</div></div>`;
    if (b.judul) return h`<div class="judul">${b.judul.map((l, i) => i === 0 ? h`<h2>${l}</h2>` : h`<p>${l}</p>`)}</div>`;
    if (b.kv) return h`<table class="kvrep">${b.kv.map(([k, v]) => h`<tr><td>${k}</td><td>:</td><td>${v}</td></tr>`)}</table>`;
    if (b.tabel) return tableHtml(b.tabel);
    if (b.sub) return h`<h3 class="sub">${b.sub}</h3>`;
    if (b.teks !== undefined) return h`<p class="teks">${b.teks}</p>`;
    if (b.ttd) return ttdHtml(b.ttd);
    if (b.putus) return h`<div class="pb"></div>`;
    if (b.sampul) return h`<div class="sampul">${b.sampul.map((l, i) => h`<p class="${i < 2 ? 'big' : ''}">${l}</p>`)}<img src="/static/logo-ypika.png" alt=""><p class="big">${b.bawah[0]}</p><p>${b.bawah[1]}</p></div>`;
    if (b.html) return b.html;
    return '';
  });
}
function plain(v) { if (v && typeof v === 'object' && 'v' in v) return v; return v && v.toString && v.constructor && v.constructor.name === 'Safe' ? String(v).replace(/<[^>]+>/g, '') : v; }
function toXlsx(blocks, fallbackName) {
  const sheets = []; let title = []; let after = [];
  for (const b of blocks) {
    if (b.judul) title = title.concat(b.judul.map(String));
    else if (b.kv) title = title.concat(b.kv.map(([k, v]) => `${k} : ${String(v).replace(/<[^>]+>/g, '')}`));
    else if (b.sub) title.push(String(b.sub));
    else if (b.teks !== undefined && sheets.length && !title.length) sheets[sheets.length - 1].after.push(String(b.teks).replace(/<[^>]+>/g, ''));
    else if (b.tabel) {
      const t = b.tabel; const ncol = t.head ? t.head[0].reduce((s, c) => s + (c.cs || 1), 0) : 0;
      const head = (t.head || []).map(r => r.map(c => ({ ...c, t: String(c.t) })));
      if (t.nomor) head.push(Array.from({ length: ncol }, (_, i) => ({ t: String(i + 1) })));
      sheets.push({ name: t.nama || (title[0] || fallbackName || 'Laporan').slice(0, 31), title, head, rows: t.rows.map(r => (r.cells || r).map(plain)), foot: t.foot && t.foot.map(r => r.map(plain)), money: t.money, widths: t.widths, after });
      title = []; after = sheets[sheets.length - 1].after;
    }
  }
  if (!sheets.length) sheets.push({ name: fallbackName || 'Laporan', title, head: [], rows: [] });
  return xlsx.build(sheets);
}
/* Mengirim laporan: HTML siap cetak atau Excel bila ?format=xlsx */
function send(ctx, title, blocks, opts = {}) {
  if (ctx.query.format === 'xlsx') return ctx.download((opts.file || title).replace(/[^\w\- ]+/g, ' ').trim().replace(/\s+/g, '-').toLowerCase() + '.xlsx', toXlsx(blocks, title), xlsx.MIME);
  return ctx.report(title, h`<div class="doc">${html(blocks)}</div>`, opts);
}

module.exports = { html, tableHtml, send, toXlsx };
