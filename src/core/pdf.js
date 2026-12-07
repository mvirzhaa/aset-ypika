'use strict';
/*
 * Pembuat PDF tanpa dependensi untuk ekspor daftar/tabel: kop dengan logo Yayasan di setiap halaman,
 * judul, kepala tabel yang diulang di setiap halaman, pemenggalan teks dalam sel, nomor halaman.
 * Huruf standar PDF Helvetica (WinAnsi), sehingga tidak perlu menyematkan berkas huruf.
 *
 * tabel({ judul, sub: [baris], kolom: [{ t, align: 'l'|'r'|'c' }], rows: [[teks]], foot: [[teks]], kaki, orientasi }) -> Buffer
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const M = require('./pdf-metrik');
const config = require('../config');

const CP = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
function enc(s) {
  const out = [];
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if ((c >= 32 && c < 127) || (c >= 0xa0 && c <= 0xff)) out.push(c);
    else if (CP[c]) out.push(CP[c]);
    else if (c === 9 || c === 10 || c === 13) out.push(32);
    else if (c === 0x2212) out.push(45);
    else out.push(63);
  }
  return out;
}
function lebar(s, bold, size) { const t = bold ? M.bold : M.regular; let w = 0; for (const b of enc(s)) w += t[b - 32] || 556; return w * size / 1000; }
const hex = s => '<' + enc(s).map(b => b.toString(16).padStart(2, '0')).join('') + '>';
const f2 = n => (Math.round(n * 100) / 100).toString();

/* Memenggal teks menjadi baris-baris selebar w */
function penggal(text, w, bold, size) {
  const out = [];
  for (const para of String(text == null ? '' : text).split(/\n/)) {
    const words = para.split(/\s+/).filter(Boolean); let line = '';
    if (!words.length) { out.push(''); continue; }
    for (let word of words) {
      const cand = line ? line + ' ' + word : word;
      if (lebar(cand, bold, size) <= w) { line = cand; continue; }
      if (line) out.push(line);
      line = '';
      while (lebar(word, bold, size) > w && word.length > 1) {
        let k = word.length - 1; while (k > 1 && lebar(word.slice(0, k), bold, size) > w) k--;
        out.push(word.slice(0, k)); word = word.slice(k);
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}

let LOGO = null;
function logo() {
  if (LOGO) return LOGO;
  const data = fs.readFileSync(path.join(config.root, 'public', 'logo-ypika-cetak.jpg'));
  let i = 2; let w = 0; let h = 0;
  while (i < data.length) {
    if (data[i] !== 0xff) { i++; continue; }
    const m = data[i + 1]; const len = data.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xc3) { h = data.readUInt16BE(i + 5); w = data.readUInt16BE(i + 7); break; }
    i += 2 + len;
  }
  LOGO = { data, w, h };
  return LOGO;
}

const NAVY = '0.231 0.298 0.459';

function tabel(o) {
  const kolom = o.kolom; const n = kolom.length; const rows = o.rows || []; const foot = o.foot || [];
  const size = n > 12 ? 6.2 : n > 8 ? 7 : 7.8; const lh = size * 1.22; const pad = 2.6; const m = 28;
  // lebar alami dan minimum tiap kolom
  const sampel = rows.slice(0, 1500).concat(foot);
  const nat = []; const min = [];
  for (let i = 0; i < n; i++) {
    const head = String(kolom[i].t);
    let isi = 0; let kata = 0;
    for (const r of sampel) {
      const s = String(r[i] == null ? '' : r[i]);
      isi = Math.max(isi, lebar(s, false, size));
      for (const w of s.split(/\s+/)) kata = Math.max(kata, lebar(w, false, size));
    }
    const hk = Math.max(...head.split(/\s+/).map(w => lebar(w, true, size)));
    nat[i] = Math.min(Math.max(Math.min(lebar(head, true, size), 120), isi), 240) + 2 * pad;
    min[i] = Math.max(hk, Math.min(kata, kolom[i].align === 'r' ? 90 : 60), 14) + 2 * pad;
  }
  const sumNat = nat.reduce((a, b) => a + b, 0);
  const landscape = o.orientasi === 'landscape' || (o.orientasi !== 'portrait' && sumNat > (595.28 - 2 * m) * 1.05);
  const W = landscape ? 841.89 : 595.28; const H = landscape ? 595.28 : 841.89; const avail = W - 2 * m;
  let lw;
  const sumMin = min.reduce((a, b) => a + b, 0);
  if (sumNat <= avail) lw = nat.map(x => x * avail / sumNat);
  else if (sumMin >= avail) lw = min.map(x => x * avail / sumMin);
  else { const flex = sumNat - sumMin; lw = min.map((x, i) => x + (nat[i] - x) * (avail - sumMin) / flex); }

  const pages = []; let c = null; let y = 0;
  const text = (s, x, yy, bold, sz, warna) => c.push(`BT /${bold ? 'F2' : 'F1'} ${f2(sz)} Tf ${warna || '0 g'} ${f2(x)} ${f2(yy)} Td ${hex(s)} Tj ET`);
  const kop = (pertama) => {
    const L = logo(); const lh0 = 34; const lw0 = lh0 * L.w / L.h;
    c.push(`q ${f2(lw0)} 0 0 ${f2(lh0)} ${f2(m)} ${f2(H - m - lh0)} cm /Im1 Do Q`);
    const tx = m + lw0 + 8;
    text('YAYASAN PENDIDIKAN ISLAM IBN KHALDUN BOGOR', tx, H - m - 12, true, 11);
    text(config.univAddress, tx, H - m - 22, false, 7.5);
    text('Aplikasi Pengelolaan Aset Tetap', tx, H - m - 31, false, 7, '0.35 g');
    c.push(`0 g 1.2 w ${f2(m)} ${f2(H - m - 39)} m ${f2(W - m)} ${f2(H - m - 39)} l S 0.4 w ${f2(m)} ${f2(H - m - 41.5)} m ${f2(W - m)} ${f2(H - m - 41.5)} l S`);
    y = H - m - 52;
    if (pertama) {
      for (const l of penggal(o.judul || '', avail, true, 12)) { text(l, (W - lebar(l, true, 12)) / 2, y - 10, true, 12); y -= 15; }
      for (const s of o.sub || []) for (const l of penggal(s, avail, false, 8.5)) { text(l, (W - lebar(l, false, 8.5)) / 2, y - 8, false, 8.5); y -= 11; }
      y -= 6;
    } else {
      text(`${o.judul || ''} (lanjutan)`, m, y - 8, true, 8.5); y -= 14;
    }
  };
  const baris = (cells, opt) => {
    const lines = cells.map((v, i) => penggal(v, lw[i] - 2 * pad, opt.bold, size));
    const tinggi = Math.max(1, ...lines.map(l => l.length)) * lh + 2 * pad - 1;
    return { lines, tinggi };
  };
  const gambar = (b, opt) => {
    let x = m;
    if (opt.isi) c.push(`${opt.isi} rg ${f2(m)} ${f2(y - b.tinggi)} ${f2(avail)} ${f2(b.tinggi)} re f`);
    c.push(`0.55 G 0.35 w`);
    for (let i = 0; i < n; i++) {
      c.push(`${f2(x)} ${f2(y - b.tinggi)} ${f2(lw[i])} ${f2(b.tinggi)} re S`);
      const al = opt.align ? opt.align : (kolom[i].align || 'l');
      b.lines[i].forEach((l, k) => {
        const tw = lebar(l, opt.bold, size);
        const tx = al === 'r' ? x + lw[i] - pad - tw : al === 'c' ? x + (lw[i] - tw) / 2 : x + pad;
        text(l, tx, y - pad - size * 0.8 - k * lh, opt.bold, size, opt.warna);
      });
      x += lw[i];
    }
    y -= b.tinggi;
  };
  const kepala = baris(kolom.map(k => k.t), { bold: true });
  const bawah = m + 16;
  const halamanBaru = () => { c = []; pages.push(c); kop(pages.length === 1); gambar(kepala, { bold: true, isi: NAVY, warna: '1 g', align: 'c' }); };
  halamanBaru();
  if (!rows.length) {
    const b = { lines: [[o.kosong || 'Tidak ada data.']].concat(Array.from({ length: n - 1 }, () => [])), tinggi: lh + 2 * pad };
    const lwSave = lw.slice(); lw.splice(0, n, avail, ...Array(n - 1).fill(0));
    gambar(b, { align: 'c' }); lw.splice(0, n, ...lwSave);
  }
  rows.forEach((r, idx) => {
    const b = baris(r, {});
    if (y - b.tinggi < bawah) halamanBaru();
    gambar(b, { isi: idx % 2 ? '0.965 0.969 0.98' : null });
  });
  for (const r of foot) {
    const b = baris(r, { bold: true });
    if (y - b.tinggi < bawah) halamanBaru();
    gambar(b, { bold: true, isi: '0.9 0.92 0.95' });
  }
  for (const t of o.catatan || []) {
    for (const l of penggal(t, avail, false, 7.5)) { if (y - 12 < bawah) halamanBaru(); text(l, m, y - 10, false, 7.5); y -= 10; }
  }
  // kaki halaman
  pages.forEach((p, i) => {
    c = p;
    c.push(`0.6 G 0.4 w ${f2(m)} ${f2(m + 9)} m ${f2(W - m)} ${f2(m + 9)} l S`);
    text(o.kaki || '', m, m, false, 6.5, '0.35 g');
    const hl = `Halaman ${i + 1} dari ${pages.length}`;
    text(hl, W - m - lebar(hl, false, 6.5), m, false, 6.5, '0.35 g');
  });
  return tulis(pages, W, H, o.judul);
}

function tulis(pages, W, H, judul) {
  const L = logo();
  const objs = [];
  const add = (body) => { objs.push(body); return objs.length; };
  const cat = add(null); const pg = add(null);
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fb = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const im = add({ dict: `<< /Type /XObject /Subtype /Image /Width ${L.w} /Height ${L.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${L.data.length} >>`, data: L.data });
  const kids = [];
  for (const p of pages) {
    const data = zlib.deflateSync(Buffer.from(p.join('\n'), 'latin1'));
    const cs = add({ dict: `<< /Length ${data.length} /Filter /FlateDecode >>`, data });
    kids.push(add(`<< /Type /Page /Parent ${pg} 0 R /MediaBox [0 0 ${f2(W)} ${f2(H)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${fb} 0 R >> /XObject << /Im1 ${im} 0 R >> >> /Contents ${cs} 0 R >>`));
  }
  objs[cat - 1] = `<< /Type /Catalog /Pages ${pg} 0 R >>`;
  objs[pg - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title ${hex(judul || 'Laporan')} /Producer (Aplikasi Aset Tetap YPIKA) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`);
  const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]; let off = parts[0].length; const xref = [];
  objs.forEach((b, i) => {
    xref.push(off);
    const head = Buffer.from(`${i + 1} 0 obj\n${typeof b === 'string' ? b : b.dict + '\nstream\n'}`, 'latin1');
    const chunk = typeof b === 'string' ? [head, Buffer.from('\nendobj\n')] : [head, b.data, Buffer.from('\nendstream\nendobj\n')];
    for (const x of chunk) { parts.push(x); off += x.length; }
  });
  const xs = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${xref.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R /Info ${info} 0 R >>\nstartxref\n${off}\n%%EOF\n`;
  parts.push(Buffer.from(xs, 'latin1'));
  return Buffer.concat(parts);
}

module.exports = { tabel, lebar, penggal, MIME: 'application/pdf' };
