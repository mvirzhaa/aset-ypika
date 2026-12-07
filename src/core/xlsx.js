'use strict';
/*
 * Penulis berkas Excel (.xlsx) tanpa dependensi: ZIP (deflate bawaan Node) + SpreadsheetML minimal.
 * build([{ name, title: [baris judul], head: [[{t, cs, rs}]], rows: [[nilai]], foot: [[nilai]], money: [indeks kolom], widths: [lebar] }]) -> Buffer
 * Nilai sel: angka, teks, null, atau { v, b: true } untuk tebal.
 */
const zlib = require('zlib');
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const KOP_ALAMAT = 'Jalan KH. Sholeh Iskandar Km 2 Bogor';

const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function zip(files) {
  const parts = []; const central = []; let off = 0;
  for (const [name, content] of files) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8'); const comp = zlib.deflateRawSync(data); const nm = Buffer.from(name, 'utf8'); const crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, nm, comp);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36); ch.writeUInt32LE(0, 38); ch.writeUInt32LE(off, 42);
    central.push(ch, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
const x = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
function col(n) { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

// gaya: 0 biasa, 1 kepala tabel, 2 angka berbingkai, 3 teks berbingkai, 4 judul, 5 angka tebal, 6 teks tebal berbingkai, 7 subjudul
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0;(#,##0);&quot;-&quot;"/></numFmts>
<fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="12"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF3B4C75"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF999999"/></left><right style="thin"><color rgb="FF999999"/></right><top style="thin"><color rgb="FF999999"/></top><bottom style="thin"><color rgb="FF999999"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function sheetXml(s, logo) {
  const rows = []; const merges = []; let r = 0; let maxC = 0;
  const cell = (c, v, st) => {
    if (v === null || v === undefined || v === '') return st ? `<c r="${col(c)}${r + 1}" s="${st}"/>` : '';
    if (typeof v === 'number' && isFinite(v)) return `<c r="${col(c)}${r + 1}" s="${st === 3 ? 2 : st === 6 ? 5 : st}"><v>${v}</v></c>`;
    return `<c r="${col(c)}${r + 1}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  };
  if (logo) {
    // kop Yayasan: logo di kolom A baris 1-3, teks di kolom B
    const kop = [['YAYASAN PENDIDIKAN ISLAM IBN KHALDUN BOGOR', 4], [KOP_ALAMAT, 0], ['Aplikasi Pengelolaan Aset Tetap', 0]];
    for (const [t, st] of kop) { rows.push(`<row r="${r + 1}" ht="15" customHeight="1">${cell(1, t, st)}</row>`); r++; }
    r++;
  }
  for (const [i, t] of (s.title || []).entries()) { rows.push(`<row r="${r + 1}">${cell(0, t, i === 0 ? 4 : 7)}</row>`); r++; }
  if ((s.title || []).length) r++;
  // kepala tabel dengan sel gabungan
  const occ = {};
  for (const hr of s.head || []) {
    let c = 0; const cells = [];
    for (const h of hr) {
      while (occ[r + ':' + c]) c++;
      const cs = h.cs || 1; const rs = h.rs || 1;
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) occ[(r + i) + ':' + (c + j)] = true;
      cells.push(cell(c, h.t, 1)); for (let j = 1; j < cs; j++) cells.push(`<c r="${col(c + j)}${r + 1}" s="1"/>`);
      if (cs > 1 || rs > 1) merges.push(`${col(c)}${r + 1}:${col(c + cs - 1)}${r + rs}`);
      c += cs; maxC = Math.max(maxC, c);
    }
    for (let j = 0; j < maxC; j++) if (occ[r + ':' + j] && !cells.some(cc => cc.includes(`r="${col(j)}${r + 1}"`))) cells.push(`<c r="${col(j)}${r + 1}" s="1"/>`);
    cells.sort((a, b) => { const ca = a.match(/r="([A-Z]+)/)[1], cb = b.match(/r="([A-Z]+)/)[1]; return ca.length - cb.length || ca.localeCompare(cb); });
    rows.push(`<row r="${r + 1}">${cells.join('')}</row>`); r++;
  }
  const body = (list, bold) => {
    for (const row of list || []) {
      const cells = []; let c = 0;
      row.forEach((v) => {
        const o = v && typeof v === 'object' && 'v' in v ? v : { v };
        const b = bold || o.b; const cs = o.cs || 1; maxC = Math.max(maxC, c + cs);
        cells.push(cell(c, o.v, b ? 6 : 3));
        if (cs > 1) { merges.push(`${col(c)}${r + 1}:${col(c + cs - 1)}${r + 1}`); for (let j = 1; j < cs; j++) cells.push(`<c r="${col(c + j)}${r + 1}" s="${b ? 6 : 3}"/>`); }
        c += cs;
      });
      rows.push(`<row r="${r + 1}">${cells.join('')}</row>`); r++;
    }
  };
  body(s.rows); body(s.foot, true);
  for (const t of s.after || []) { r++; rows.push(`<row r="${r + 1}">${cell(0, t, 0)}</row>`); }
  const widths = (s.widths || Array.from({ length: maxC }, (_, i) => (s.money || []).includes(i) ? 16 : i === 0 ? 8 : 22)).slice();
  if (logo) { widths[0] = Math.max(widths[0] || 0, 8.5); if (widths.length < 2) widths.push(40); }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="14"/><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rows.join('')}</sheetData>${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>${logo ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
}

const LOGO_W = 46; // piksel
let LOGO = null;
function logoPng() {
  if (!LOGO) { const fs = require('fs'); const path = require('path'); const f = path.join(__dirname, '..', '..', 'public', 'logo-ypika-kecil.png'); const d = fs.readFileSync(f); LOGO = { data: d, w: d.readUInt32BE(16), h: d.readUInt32BE(20) }; }
  return LOGO;
}
function drawingXml() {
  const L = logoPng(); const cx = LOGO_W * 9525; const cy = Math.round(LOGO_W * L.h / L.w) * 9525;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>28575</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>19050</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo YPIKA"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
}
function build(sheets, opts = {}) {
  const logo = opts.logo !== false;
  const names = []; const used = new Set();
  for (const s of sheets) { let n = String(s.name || 'Lembar').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31); let i = 2; while (used.has(n)) n = n.slice(0, 28) + ' ' + i++; used.add(n); names.push(n); }
  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${logo ? '<Default Extension="png" ContentType="image/png"/>' : ''}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${logo ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : ''}`).join('')}</Types>`],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
  ];
  sheets.forEach((s, i) => {
    files.push([`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s, logo)]);
    if (logo) {
      files.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${i + 1}.xml"/></Relationships>`]);
      files.push([`xl/drawings/drawing${i + 1}.xml`, drawingXml()]);
      files.push([`xl/drawings/_rels/drawing${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo-ypika.png"/></Relationships>`]);
    }
  });
  if (logo) files.push(['xl/media/logo-ypika.png', logoPng().data]);
  return zip(files);
}

module.exports = { build, MIME, zip, crc32 };
