'use strict';
/* Templat HTML aman: semua nilai di-escape kecuali dibungkus raw(). Juga format angka dan tanggal Indonesia. */

class Safe { constructor(s) { this.s = String(s); } toString() { return this.s; } }
const raw = s => (s instanceof Safe ? s : new Safe(s == null ? '' : s));
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function part(v) {
  if (v == null || v === false) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  return esc(v);
}
function h(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += part(vals[i]) + strings[i + 1];
  return new Safe(out);
}

const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function grp(intStr) { return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
/* 1234567.5 -> "1.234.567,50"; bilangan bulat tanpa desimal. */
function num(n, dec) {
  if (n === null || n === undefined || n === '') return '';
  const v = Number(n); if (!isFinite(v)) return String(n);
  const neg = v < 0; const a = Math.abs(v);
  const d = dec === undefined ? (Math.round(a * 100) % 100 === 0 ? 0 : 2) : dec;
  const [i, f] = a.toFixed(d).split('.');
  return (neg ? '-' : '') + grp(i) + (f ? ',' + f : '');
}
const rp = n => (n === null || n === undefined || n === '' ? '' : num(n, 0));
/* Angka akuntansi: negatif dalam kurung, nol sebagai strip. */
function acc(n) {
  if (n === null || n === undefined || n === '') return '';
  const v = Math.round(Number(n)); if (v === 0) return '-';
  return v < 0 ? '(' + grp(String(-v)) + ')' : grp(String(v));
}
function tgl(d) { // 'YYYY-MM-DD' -> 'DD-MM-YYYY'
  if (!d) return ''; const s = String(d).slice(0, 10); const [y, m, dd] = s.split('-'); return dd && m ? `${dd}-${m}-${y}` : s;
}
function tglPanjang(d) {
  if (!d) return ''; const s = String(d).slice(0, 10); const [y, m, dd] = s.split('-');
  return `${Number(dd)} ${BULAN[Number(m) - 1]} ${y}`;
}
function waktu(ts) { if (!ts) return ''; const s = String(ts); return tgl(s) + ' ' + s.slice(11, 16); }
const today = () => {
  const d = new Date(Date.now() + 7 * 3600 * 1000); return d.toISOString().slice(0, 10); // WIB
};

function opt(options, value) {
  const v = value == null ? '' : String(value);
  return options.map(o => {
    const [val, label] = Array.isArray(o) ? o : [o.value, o.label];
    return h`<option value="${val}"${raw(String(val) === v ? ' selected' : '')}>${label}</option>`;
  });
}
function select(name, options, value, attrs = '') {
  return h`<select name="${name}" ${raw(attrs)}>${opt(options, value)}</select>`;
}
function input(name, value, attrs = '') {
  return h`<input name="${name}" value="${value == null ? '' : value}" ${raw(attrs)}>`;
}
function field(label, control, hint) {
  return h`<label class="fld"><span>${label}</span>${control}${hint ? h`<small>${hint}</small>` : ''}</label>`;
}
function badge(status) {
  const cls = {
    aktif: 'ok', diterima: 'ok', disetujui: 'ok', selesai: 'ok', diposting: 'ok', disahkan: 'ok', terpasang: 'ok', dikonfirmasi: 'ok', berlaku: 'ok', dikunci: 'ok', terkunci: 'ok', ditandatangani: 'ok', dikirim: 'ok', baik: 'ok', sesuai: 'ok', berjalan: 'info',
    diajukan: 'warn', menunggu: 'warn', draf: 'warn', pratinjau: 'warn', direkomendasi: 'info', dipertimbangkan: 'info', ditaksir: 'info', tercetak: 'info', belum_cetak: 'warn', rusak_ringan: 'warn', akan_berakhir: 'warn', usulan_hapus: 'warn', terbuka: 'info', ditelaah: 'info', dilaksanakan: 'info', terlambat: 'bad',
    ditolak: 'bad', dihapus: 'bad', dibatalkan: 'bad', rusak_berat: 'bad', hilang: 'bad', berakhir: 'bad', rusak: 'bad', nonaktif: 'mute', dialihkan: 'mute', lokasi_berbeda: 'warn', belum_tercatat: 'warn',
  }[status] || 'mute';
  return h`<span class="badge ${cls}">${String(status || '').replace(/_/g, ' ')}</span>`;
}
function table(cols, rows, opts = {}) {
  // cols: [{t: judul, k: kunci | f: fungsi(row), cls}]
  if (!rows.length) return h`<p class="muted">${opts.empty || 'Belum ada data.'}</p>`;
  return h`<div class="tbl-wrap"><table class="data ${opts.cls || ''}"><thead><tr>${cols.map(c => h`<th class="${c.cls || ''}">${c.t}</th>`)}</tr></thead>
  <tbody>${rows.map(r => h`<tr>${cols.map(c => h`<td class="${c.cls || ''}">${c.f ? c.f(r) : r[c.k]}</td>`)}</tr>`)}</tbody>
  ${opts.foot ? h`<tfoot>${opts.foot}</tfoot>` : ''}</table></div>`;
}
function pager(ctx, total, per) {
  const page = Math.max(1, Number(ctx.query.hal || 1)); const pages = Math.max(1, Math.ceil(total / per));
  if (pages <= 1) return '';
  const q = Object.assign({}, ctx.query);
  const link = p => { q.hal = p; return '?' + new URLSearchParams(q).toString(); };
  return h`<div class="pager">${page > 1 ? h`<a href="${link(page - 1)}">&laquo; Sebelumnya</a>` : ''} Halaman ${page} dari ${pages} (${num(total)} data) ${page < pages ? h`<a href="${link(page + 1)}">Berikutnya &raquo;</a>` : ''}</div>`;
}
function csrf(ctx) { return h`<input type="hidden" name="_csrf" value="${ctx.session.csrf}">`; }
function form(ctx, action, body, opts = {}) {
  return h`<form method="post" action="${action}" class="${opts.cls || 'frm'}" ${raw(opts.multipart ? 'enctype="multipart/form-data"' : '')} ${raw(opts.confirm ? `onsubmit="return confirm('${esc(opts.confirm)}')"` : '')}>${csrf(ctx)}${body}</form>`;
}
function button(ctx, action, label, opts = {}) {
  return form(ctx, action, h`${opts.fields || ''}<button class="${opts.cls || 'btn'}">${label}</button>`, { cls: 'inline', confirm: opts.confirm });
}

module.exports = { h, raw, esc, Safe, num, rp, acc, tgl, tglPanjang, waktu, today, BULAN, select, input, field, opt, badge, table, pager, csrf, form, button };
