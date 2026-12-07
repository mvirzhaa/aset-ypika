'use strict';
/*
 * Pembuat kode QR (ISO/IEC 18004) tanpa dependensi: mode byte, koreksi galat M, versi 1-10.
 * qrMatrix(teks) -> matriks boolean; qrSvg(teks, ukuran) -> string SVG.
 */
const EC_M = { // versi: [ecPerBlok, [[jumlahBlok, dataPerBlok], ...]]
  1: [10, [[1, 16]]], 2: [16, [[1, 28]]], 3: [26, [[1, 44]]], 4: [18, [[2, 32]]], 5: [24, [[2, 43]]],
  6: [16, [[4, 27]]], 7: [18, [[4, 31]]], 8: [22, [[2, 38], [2, 39]]], 9: [22, [[3, 36], [2, 37]]], 10: [26, [[4, 43], [1, 44]]],
};
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };

const EXP = new Array(512); const LOG = new Array(256);
(() => { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
const gmul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

function rsGenerator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const ng = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= gmul(g[j], EXP[i]); }
    g = ng;
  }
  return g;
}
function rsEncode(data, n) {
  const g = rsGenerator(n); const res = data.concat(new Array(n).fill(0));
  for (let i = 0; i < data.length; i++) {
    const c = res[i]; if (c === 0) continue;
    for (let j = 0; j < g.length; j++) res[i + j] ^= gmul(g[j], c);
  }
  return res.slice(data.length);
}
function bch(value, poly, bits) {
  let v = value << bits; const deg = Math.floor(Math.log2(poly));
  while (v && Math.floor(Math.log2(v)) >= deg) v ^= poly << (Math.floor(Math.log2(v)) - deg);
  return (value << bits) | v;
}

function qrMatrix(text) {
  const bytes = Array.from(Buffer.from(String(text), 'utf8'));
  let ver = 0;
  for (let v = 1; v <= 10; v++) {
    const cap = EC_M[v][1].reduce((s, [n, d]) => s + n * d, 0);
    const need = 4 + (v < 10 ? 8 : 16) + bytes.length * 8;
    if (need <= cap * 8) { ver = v; break; }
  }
  if (!ver) throw new Error('Teks terlalu panjang untuk kode QR');
  const [ecLen, groups] = EC_M[ver];
  const capBytes = groups.reduce((s, [n, d]) => s + n * d, 0);
  // aliran bit
  const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capBytes * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let p = 0; data.length < capBytes; p++) data.push(p % 2 ? 0x11 : 0xec);
  // blok dan koreksi galat
  const blocks = []; let off = 0;
  for (const [n, d] of groups) for (let i = 0; i < n; i++) { const b = data.slice(off, off + d); off += d; blocks.push({ d: b, e: rsEncode(b, ecLen) }); }
  const final = [];
  const maxD = Math.max(...blocks.map(b => b.d.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) final.push(b.d[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) final.push(b.e[i]);
  // matriks dasar
  const size = 17 + ver * 4;
  const M = Array.from({ length: size }, () => new Array(size).fill(null));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (r, c, v) => { M[r][c] = v; fixed[r][c] = true; };
  const finder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const rr = r0 + r, cc = c0 + c; if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
      const on = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6)) || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
      set(rr, cc, on);
    }
  };
  finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const al = ALIGN[ver];
  const L = al.length - 1;
  for (let i = 0; i <= L; i++) for (let j = 0; j <= L; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === L) || (i === L && j === 0)) continue;
    const r = al[i], c = al[j];
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  set(size - 8, 8, true); // modul gelap
  // cadangan area format & versi
  for (let i = 0; i < 9; i++) { if (!fixed[8][i]) set(8, i, false); if (!fixed[i][8]) set(i, 8, false); }
  for (let i = 0; i < 8; i++) { if (!fixed[8][size - 1 - i]) set(8, size - 1 - i, false); if (!fixed[size - 1 - i][8]) set(size - 1 - i, 8, false); }
  if (ver >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { set(i, size - 11 + j, false); set(size - 11 + j, i, false); }
  // penempatan data (zig-zag)
  const dbits = []; for (const b of final) for (let i = 7; i >= 0; i--) dbits.push((b >> i) & 1);
  let k = 0, up = true;
  for (let c = size - 1; c > 0; c -= 2) {
    if (c === 6) c = 5;
    for (let i = 0; i < size; i++) {
      const r = up ? size - 1 - i : i;
      for (let j = 0; j < 2; j++) {
        const cc = c - j; if (fixed[r][cc]) continue;
        M[r][cc] = k < dbits.length ? dbits[k] === 1 : false; k++;
      }
    }
    up = !up;
  }
  const MASKS = [
    (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];
  const build = (mask) => {
    const X = M.map(row => row.slice());
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!fixed[r][c] && MASKS[mask](r, c)) X[r][c] = !X[r][c];
    // informasi format: EC M = 00
    const fmt = bch((0 << 3) | mask, 0x537, 10) ^ 0x5412;
    const fb = i => ((fmt >> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) X[i][8] = fb(i);
    X[7][8] = fb(6); X[8][8] = fb(7); X[8][7] = fb(8);
    for (let i = 9; i < 15; i++) X[8][14 - i] = fb(i);
    for (let i = 0; i < 8; i++) X[8][size - 1 - i] = fb(i);
    for (let i = 8; i < 15; i++) X[size - 15 + i][8] = fb(i);
    X[size - 8][8] = true;
    if (ver >= 7) {
      const vi = bch(ver, 0x1f25, 12);
      for (let i = 0; i < 18; i++) {
        const b = ((vi >> i) & 1) === 1; const a = Math.floor(i / 3), bb = size - 11 + (i % 3);
        X[a][bb] = b; X[bb][a] = b;
      }
    }
    return X;
  };
  const penalty = (X) => {
    let p = 0;
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < size; i++) {
      let run = 1;
      for (let j = 1; j < size; j++) {
        const a = pass ? X[j][i] : X[i][j], b = pass ? X[j - 1][i] : X[i][j - 1];
        if (a === b) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
      }
    }
    for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) { const v = X[r][c]; if (v === X[r + 1][c] && v === X[r][c + 1] && v === X[r + 1][c + 1]) p += 3; }
    const pat = [true, false, true, true, true, false, true, false, false, false, false];
    const pat2 = pat.slice().reverse();
    for (let r = 0; r < size; r++) for (let c = 0; c <= size - 11; c++) {
      let m1 = true, m2 = true, m3 = true, m4 = true;
      for (let k2 = 0; k2 < 11; k2++) {
        if (X[r][c + k2] !== pat[k2]) m1 = false; if (X[r][c + k2] !== pat2[k2]) m2 = false;
        if (X[c + k2][r] !== pat[k2]) m3 = false; if (X[c + k2][r] !== pat2[k2]) m4 = false;
      }
      p += 40 * (m1 + m2 + m3 + m4);
    }
    let dark = 0; for (const row of X) for (const v of row) if (v) dark++;
    p += Math.floor(Math.abs(dark * 100 / (size * size) - 50) / 5) * 10;
    return p;
  };
  let best = null, bestP = Infinity;
  for (let m = 0; m < 8; m++) { const X = build(m); const p = penalty(X); if (p < bestP) { bestP = p; best = X; } }
  return best;
}

function qrSvg(text, opts = {}) {
  const m = qrMatrix(text); const n = m.length; const q = opts.quiet === undefined ? 2 : opts.quiet; const tot = n + q * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (m[r][c]) { const s = c; while (c < n && m[r][c]) c++; d += `M${s + q} ${r + q}h${c - s}v1h${s - c}z`; } else c++;
    }
  }
  const sz = opts.size || '100%';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${tot} ${tot}" width="${sz}" height="${sz}" shape-rendering="crispEdges"><rect width="${tot}" height="${tot}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

module.exports = { qrMatrix, qrSvg };
