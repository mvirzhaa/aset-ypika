'use strict';
/* Beranda: ringkasan aset dalam lingkup pengguna, tugas yang menunggu per peran, dan notifikasi (UC-21, UC-28). */
const db = require('../db');
const ref = require('../services/ref');
const auth = require('../core/auth');
const pg = require('../services/penghapusan');
const { h, num, rp, tgl, badge, today, select, input, waktu } = require('../core/html');
const { daftar } = require('../core/daftar');
const U = require('./_util');

async function tugas(u) {
  const T = [];
  const add = (n, text, href) => { if (Number(n) > 0) T.push({ n: Number(n), text, href }); };
  const sc = (codes, col) => { const p = []; return { sql: auth.scopeSql(u.unitsFor(...codes), col, p), p }; };
  if (u.has('A5')) {
    const s = sc(['A5'], 'ua.kode');
    add((await db.one(`SELECT count(*) n FROM mutasi_aset m JOIN unit_kerja ua ON ua.id = m.unit_asal_id WHERE m.status='diajukan' AND ${s.sql}`, s.p)).n, 'mutasi menunggu persetujuan Anda', '/mutasi?status=diajukan');
  }
  if (u.has('A7')) {
    const s = sc(['A7'], 'ut.kode');
    add((await db.one(`SELECT count(*) n FROM mutasi_aset m JOIN unit_kerja ut ON ut.id = m.unit_tujuan_id WHERE m.status='disetujui' AND ${s.sql}`, s.p)).n, 'mutasi masuk menunggu konfirmasi serah terima', '/mutasi?status=disetujui');
    const s2 = sc(['A7'], 'u.kode');
    add((await db.one(`SELECT count(*) n FROM label_aset l JOIN aset a ON a.id=l.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE l.status IN ('belum_cetak','tercetak') AND ${s2.sql}`, s2.p)).n, 'label aset belum terpasang', '/label?status=belum');
    const s3 = sc(['A7'], 'u.kode');
    add((await db.one(`SELECT count(*) n FROM laporan_aset l JOIN unit_kerja u ON u.id=l.unit_id WHERE l.status='draf' AND ${s3.sql}`, s3.p)).n, 'laporan aset masih draf', '/laporan/status');
  }
  if (u.has('A5', 'A4')) {
    const s = sc(['A5', 'A4'], 'u.kode');
    add((await db.one(`SELECT count(*) n FROM laporan_aset l JOIN unit_kerja u ON u.id=l.unit_id WHERE l.status='draf' AND ${s.sql}`, s.p)).n, 'laporan aset menunggu pengesahan', '/laporan/status');
  }
  if (u.has('A6')) add((await db.one("SELECT count(*) n FROM laporan_aset l JOIN unit_kerja u ON u.id=l.unit_id WHERE l.status='disahkan' AND u.kode LIKE '1.%'")).n, 'laporan disahkan belum dikirim ke Pengurus Yayasan', '/laporan/status');
  if (u.has('A1')) add((await db.one("SELECT count(*) n FROM laporan_aset WHERE status='dikirim'")).n, 'laporan aset belum diterima', '/laporan/status');
  if (u.has('A10', 'A16')) add((await db.one("SELECT count(*) n FROM koreksi_nilai WHERE status='diajukan'")).n, 'koreksi nilai menunggu persetujuan', '/koreksi');
  if (u.has('A16')) {
    add((await db.one("SELECT count(*) n FROM jurnal WHERE status='menunggu'")).n, 'jurnal menunggu verifikasi dan posting', '/akuntansi/jurnal?status=menunggu');
    add((await db.one("SELECT count(*) n FROM penyusutan_periode WHERE status='pratinjau'")).n, 'pratinjau penyusutan menunggu persetujuan', '/penyusutan');
  }
  if (u.has('A10')) {
    const last = await db.one("SELECT max(periode) p FROM penyusutan_periode WHERE status <> 'pratinjau'");
    const cur = today().slice(0, 7);
    if (last && last.p < cur) {
      const [y, m] = last.p.split('-').map(Number); const nx = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
      if (nx < cur) T.push({ n: 1, text: `penyusutan periode ${nx} belum dihitung`, href: '/penyusutan' });
    }
  }
  const usulan = await db.all("SELECT u.*, uk.kode FROM usulan_penghapusan u JOIN unit_kerja uk ON uk.id=u.unit_id WHERE u.status NOT IN ('selesai','ditolak')");
  const cnt = {};
  for (const x of usulan) { const nx = await pg.tahapBerikut(x); if (nx && u.has(nx.peran)) cnt[nx.label] = (cnt[nx.label] || 0) + 1; }
  for (const [k, v] of Object.entries(cnt)) add(v, 'usulan penghapusan menunggu: ' + k.toLowerCase(), '/penghapusan');
  if (u.has('A3')) add((await db.one("SELECT count(*) n FROM pemanfaatan_aset p JOIN aset a ON a.id=p.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE p.status='diajukan' AND u.kode LIKE '1.%'")).n, 'pemanfaatan aset menunggu rekomendasi', '/pemanfaatan');
  if (u.has('A1')) add((await db.one("SELECT count(*) n FROM pemanfaatan_aset p JOIN aset a ON a.id=p.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE p.status='direkomendasi' OR (p.status='diajukan' AND u.kode NOT LIKE '1.%')")).n, 'pemanfaatan aset menunggu persetujuan', '/pemanfaatan');
  if (u.has('A4', 'A3')) add((await db.one("SELECT count(*) n FROM perencanaan_kebutuhan WHERE status='diajukan'")).n, 'usulan kebutuhan aset menunggu keputusan', '/perencanaan');
  if (u.has('A11')) add((await db.one("SELECT count(*) n FROM inventarisasi_hasil h JOIN inventarisasi i ON i.id=h.inventarisasi_id WHERE i.status='berjalan' AND h.hasil IS NULL")).n, 'aset belum diperiksa pada inventarisasi berjalan', '/inventarisasi');
  return T;
}

async function notifikasi(u) {
  const N = [];
  const scope = u.readScope(); const p = [];
  const cond = auth.scopeSql(scope, 'uk.kode', p);
  const lis = await db.all(`SELECT a.id, a.nomor_aset, a.nama, t.berlaku_sampai, (t.berlaku_sampai - current_date) AS sisa FROM aset_atb t JOIN aset a ON a.id=t.aset_id JOIN unit_kerja uk ON uk.id=a.lokasi_id
     WHERE a.status IN ('aktif','dimanfaatkan') AND t.berlaku_sampai IS NOT NULL AND t.berlaku_sampai - current_date <= 90 AND ${cond} ORDER BY t.berlaku_sampai`, p);
  for (const l of lis) N.push({ cls: l.sisa < 0 ? 'err' : l.sisa <= 30 ? 'warn' : 'info', text: h`Lisensi <a href="/aset/${l.id}">${l.nomor_aset} ${l.nama}</a> ${l.sisa < 0 ? 'sudah berakhir' : 'berakhir'} ${tgl(l.berlaku_sampai)} (${l.sisa} hari). Perpanjang atau usulkan penghapusan.` });
  const hari = await ref.paramNum('hari_batas_laporan', 10);
  const d = today(); const [y, m, dd] = d.split('-').map(Number);
  if ((m === 1 || m === 7) && dd <= hari) N.push({ cls: 'warn', text: `Batas pengiriman laporan aset ${m === 1 ? 'Semester II dan Tahunan' : 'Semester I'} ke Pengurus Yayasan: ${hari} ${m === 1 ? 'Januari' : 'Juli'} ${y}.` });
  if (m === 6 || m === 12) N.push({ cls: 'info', text: `Akhir semester: siapkan rekonsiliasi nilai aset dengan akuntansi dan laporan aset ${m === 6 ? 'Semester I' : 'Semester II dan Tahunan'} ${y} (batas kirim ${hari} ${m === 6 ? 'Juli' : 'Januari'} ${m === 6 ? y : y + 1}).` });
  return N;
}

module.exports = (r) => {
  r.get('/', async ctx => {
    const u = ctx.user; const scope = u.readScope(); const p = [];
    const cond = auth.scopeSql(scope, 'u.kode', p);
    const [sum, gol, unit, T, N, akt] = await Promise.all([
      db.one(`SELECT count(*) n, sum(a.harga_perolehan) h, sum(a.harga_perolehan - a.akumulasi_penyusutan) nb FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id WHERE a.status NOT IN ('dihapus','dibatalkan') AND ${cond}`, p),
      db.all(`SELECT k.golongan, g.nama, count(*) n, sum(a.harga_perolehan) h, sum(a.harga_perolehan - a.akumulasi_penyusutan) nb FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id JOIN klasifikasi_aset g ON g.kode = k.golongan::text JOIN unit_kerja u ON u.id=a.lokasi_id WHERE a.status NOT IN ('dihapus','dibatalkan') AND ${cond} GROUP BY 1,2 ORDER BY 1`, p),
      db.all(`SELECT u.kode, u.nama, count(*) n, sum(a.harga_perolehan) h FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id WHERE a.status NOT IN ('dihapus','dibatalkan') AND ${cond} GROUP BY 1,2 ORDER BY 1`, p),
      tugas(u), notifikasi(u),
      db.all(`SELECT l.waktu, l.ringkasan, pg.nama_lengkap FROM log_audit l LEFT JOIN pengguna pg ON pg.id = coalesce(l.atas_nama_id, l.pelaku_id) WHERE l.aksi NOT IN ('masuk','keluar','gagal_masuk') ${scope === null ? '' : 'AND (l.pelaku_id = $1 OR l.atas_nama_id = $1)'} ORDER BY l.id DESC LIMIT 8`, scope === null ? [] : [u.id]),
    ]);
    const maxH = Math.max(1, ...gol.map(g => Number(g.h)));
    const head = (judul, href, label) => h`<div class="card-head"><h2>${judul}</h2><a href="${href}">${label || 'Lihat rincian'} &rsaquo;</a></div>`;
    ctx.page('Beranda', h`
      <p class="lead">Selamat datang, <b>${u.nama_lengkap}</b> &mdash; ${u.roles.map(r => h`<span class="chip">${r.kode} ${r.unit_kode ? r.unit_kode : 'Yayasan'}</span>`)}</p>
      <div class="stats">
        <a class="stat" href="/aset"><b>${num(sum.n)}</b><span>aset tercatat</span><em>Lihat daftar &rsaquo;</em></a>
        <a class="stat" href="/beranda/nilai-perolehan"><b>Rp${rp(sum.h)}</b><span>nilai perolehan</span><em>Lihat rincian &rsaquo;</em></a>
        <a class="stat" href="/beranda/nilai-buku"><b>Rp${rp(sum.nb)}</b><span>nilai buku</span><em>Lihat rincian &rsaquo;</em></a>
        <a class="stat" href="/beranda/sub-unit"><b>${unit.length}</b><span>sub unit dalam lingkup</span><em>Lihat daftar &rsaquo;</em></a></div>
      <div class="grid2">
        <div class="card">${head('Tugas menunggu', '/beranda/tugas', 'Semua tugas')}${T.length ? h`<ul class="tasks">${T.map(t => h`<li><a href="${t.href}"><b>${t.n}</b> ${t.text}</a></li>`)}</ul>` : h`<p class="muted">Tidak ada tugas yang menunggu.</p>`}
          ${N.length ? h`<div class="card-head"><h3>Pemberitahuan</h3><a href="/beranda/pemberitahuan">Semua pemberitahuan &rsaquo;</a></div>${N.slice(0, 5).map(n => h`<div class="flash ${n.cls}">${n.text}</div>`)}` : ''}</div>
        <div class="card">${head('Nilai per golongan', '/beranda/golongan')}<table class="bars">${gol.map(g => h`<tr><td><a href="/beranda/nilai-perolehan?golongan=${g.golongan}">${g.golongan} ${g.nama}</a></td><td class="r"><a href="/aset?golongan=${g.golongan}">${num(g.n)}</a></td><td class="barc"><a href="/beranda/nilai-perolehan?golongan=${g.golongan}"><span style="width:${(Number(g.h) / maxH * 100).toFixed(1)}%"></span></a></td><td class="r"><a href="/beranda/nilai-perolehan?golongan=${g.golongan}">Rp${rp(g.h)}</a></td></tr>`)}</table></div>
      </div>
      <div class="grid2">
        <div class="card">${head('Aset per sub unit', '/beranda/sub-unit')}<div class="tbl-wrap"><table class="data compact"><thead><tr><th>Kode</th><th>Sub unit</th><th class="r">Jumlah</th><th class="r">Nilai perolehan</th></tr></thead><tbody>
          ${unit.map(x => h`<tr><td>${x.kode}</td><td><a href="/aset?unit=${x.kode}">${x.nama}</a></td><td class="r"><a href="/aset?unit=${x.kode}">${num(x.n)}</a></td><td class="r"><a href="/beranda/nilai-perolehan?unit=${x.kode}">${rp(x.h)}</a></td></tr>`)}</tbody></table></div></div>
        <div class="card">${head(scope === null ? 'Aktivitas terbaru' : 'Aktivitas saya', '/beranda/aktivitas', 'Semua aktivitas')}<ul class="log">${akt.map(a => h`<li><small>${String(a.waktu).slice(0, 16).replace('T', ' ')}</small> ${a.ringkasan} <span class="muted">(${a.nama_lengkap || 'sistem'})</span></li>`)}</ul></div>
      </div>`);
  });

  /* ---------- Halaman rincian dari kartu beranda ---------- */
  const lingkup = (ctx, p, alias = 'u') => auth.scopeSql(ctx.user.readScope(), alias + '.kode', p);
  const golonganOpsi = async () => { const c = await ref.load(); return [['', 'Semua golongan']].concat(c.klas.filter(k => k.tingkat === 1 && ![6, 8].includes(k.golongan)).map(k => [k.golongan, `${k.kode} ${k.nama}`])); };
  async function saringAset(ctx) {
    const q = ctx.query; const p = []; const w = [`a.status NOT IN ('dihapus','dibatalkan')`, lingkup(ctx, p)];
    if (q.unit) { p.push(q.unit, q.unit + '.%'); w.push(`(u.kode = $${p.length - 1} OR u.kode LIKE $${p.length})`); }
    if (q.golongan) { p.push(Number(q.golongan)); w.push(`k.golongan = $${p.length}`); }
    if (q.q) { p.push('%' + String(q.q).trim() + '%'); w.push(`(a.nomor_aset ILIKE $${p.length} OR a.nama ILIKE $${p.length})`); }
    const sub = [];
    const c = await ref.load();
    sub.push('Lingkup: ' + (q.unit ? `${q.unit} ${(c.units.find(x => x.kode === q.unit) || {}).nama || ''}` : (ctx.user.readScope() === null ? 'seluruh Yayasan' : 'unit dalam lingkup pengguna')));
    if (q.golongan) { const g = c.klas.find(k => k.tingkat === 1 && k.golongan === Number(q.golongan)); sub.push('Golongan: ' + (g ? `${g.kode} ${g.nama}` : q.golongan)); }
    if (q.q) sub.push('Pencarian: ' + q.q);
    return { where: w.join(' AND '), p, sub };
  }
  const filterAset = async (ctx, urutOpsi) => h`<form class="filters" method="get">${input('q', ctx.query.q, 'placeholder="Nomor atau nama aset"')}${select('unit', await U.unitFilterOptions(ctx), ctx.query.unit)}${select('golongan', await golonganOpsi(), ctx.query.golongan)}${urutOpsi ? select('urut', urutOpsi, ctx.query.urut) : ''}<button class="btn">Saring</button></form>`;
  const kolomAset = [
    { t: 'Nomor aset', k: 'nomor_aset', f: a => h`<a class="mono" href="/aset/${a.id}">${a.nomor_aset}</a>` },
    { t: 'Nama aset', k: 'nama' },
    { t: 'Sub kelompok', k: 'klas', x: a => a.klas },
    { t: 'Sub unit', k: 'unit_kode' },
  ];

  r.get('/beranda/nilai-perolehan', async ctx => {
    const s = await saringAset(ctx);
    const URUT = { nilai: 'harga_perolehan DESC, nomor_aset', nomor: 'nomor_aset', tanggal: 'tanggal_perolehan DESC, nomor_aset' };
    const tabel = await daftar(ctx, {
      judul: 'Rincian Nilai Perolehan Aset Tetap', sub: s.sub, nomor: true, jumlah: ['harga_perolehan'],
      sql: `SELECT a.id, a.nomor_aset, a.nama, k.kode || ' ' || k.nama klas, u.kode unit_kode, a.tanggal_perolehan, a.sumber_perolehan, a.jumlah, a.satuan, a.harga_perolehan
        FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE ${s.where}`, params: s.p, urut: URUT[ctx.query.urut] || URUT.nilai,
      kolom: kolomAset.concat([{ t: 'Tanggal perolehan', k: 'tanggal_perolehan', tgl: true }, { t: 'Sumber', k: 'sumber_perolehan', f: a => String(a.sumber_perolehan || '').replace(/_/g, ' ') }, { t: 'Jumlah', k: 'jumlah', angka: true }, { t: 'Satuan', k: 'satuan' }, { t: 'Nilai perolehan (Rp)', k: 'harga_perolehan', uang: true }]),
    });
    if (tabel) ctx.page('Rincian nilai perolehan', h`${await filterAset(ctx, [['nilai', 'Urut: nilai terbesar'], ['nomor', 'Urut: nomor aset'], ['tanggal', 'Urut: perolehan terbaru']])}${tabel}`, { crumbs: [['Beranda', '/'], ['Nilai perolehan']] });
  });

  r.get('/beranda/nilai-buku', async ctx => {
    const s = await saringAset(ctx);
    const URUT = { nilai: 'nilai_buku DESC, nomor_aset', nomor: 'nomor_aset', susut: 'akumulasi_penyusutan DESC, nomor_aset' };
    const tabel = await daftar(ctx, {
      judul: 'Rincian Nilai Buku Aset Tetap', sub: s.sub, nomor: true, jumlah: ['harga_perolehan', 'akumulasi_penyusutan', 'nilai_buku'],
      sql: `SELECT a.id, a.nomor_aset, a.nama, k.kode || ' ' || k.nama klas, u.kode unit_kode, a.tahun_perolehan, a.masa_manfaat_bulan, a.bulan_tersusut, a.harga_perolehan, a.akumulasi_penyusutan, a.harga_perolehan - a.akumulasi_penyusutan nilai_buku
        FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE ${s.where}`, params: s.p, urut: URUT[ctx.query.urut] || URUT.nilai,
      kolom: kolomAset.concat([{ t: 'Tahun', k: 'tahun_perolehan', x: a => String(a.tahun_perolehan) }, { t: 'Masa manfaat (bulan)', k: 'masa_manfaat_bulan', angka: true }, { t: 'Sudah disusutkan (bulan)', k: 'bulan_tersusut', angka: true },
        { t: 'Nilai perolehan (Rp)', k: 'harga_perolehan', uang: true }, { t: 'Akumulasi penyusutan (Rp)', k: 'akumulasi_penyusutan', uang: true }, { t: 'Nilai buku (Rp)', k: 'nilai_buku', uang: true }]),
    });
    if (tabel) ctx.page('Rincian nilai buku', h`${await filterAset(ctx, [['nilai', 'Urut: nilai buku terbesar'], ['susut', 'Urut: akumulasi terbesar'], ['nomor', 'Urut: nomor aset']])}${tabel}`, { crumbs: [['Beranda', '/'], ['Nilai buku']] });
  });

  r.get('/beranda/sub-unit', async ctx => {
    const p = []; const w = lingkup(ctx, p);
    const tabel = await daftar(ctx, {
      judul: 'Daftar Sub Unit dan Aset', sub: [ctx.user.readScope() === null ? 'Lingkup: seluruh Yayasan' : 'Lingkup: unit dalam lingkup pengguna'], nomor: true, jumlah: ['n', 'h', 'nb'],
      sql: `SELECT u.kode, u.nama, induk.nama induk,
          (SELECT string_agg(DISTINCT pg.nama_lengkap, ', ') FROM pengguna_peran pp JOIN pengguna pg ON pg.id=pp.pengguna_id WHERE pp.unit_id=u.id AND pp.peran_kode='A5' AND pg.status='aktif') pimpinan,
          (SELECT string_agg(DISTINCT pg.nama_lengkap, ', ') FROM pengguna_peran pp JOIN pengguna pg ON pg.id=pp.pengguna_id WHERE pp.unit_id=u.id AND pp.peran_kode='A7' AND pg.status='aktif') pengelola,
          count(a.id) n, coalesce(sum(a.harga_perolehan), 0) h, coalesce(sum(a.harga_perolehan - a.akumulasi_penyusutan), 0) nb
        FROM unit_kerja u LEFT JOIN unit_kerja induk ON induk.id=u.induk_id LEFT JOIN aset a ON a.lokasi_id=u.id AND a.status NOT IN ('dihapus','dibatalkan')
        WHERE u.tingkat = 2 AND u.aktif AND ${w} GROUP BY u.id, u.kode, u.nama, induk.nama`, params: p, urut: 'kode',
      kolom: [{ t: 'Kode', k: 'kode' }, { t: 'Sub unit', k: 'nama', f: x => h`<a href="/aset?unit=${x.kode}">${x.nama}</a>` }, { t: 'Unit kerja', k: 'induk' }, { t: 'Pimpinan unit (A5)', k: 'pimpinan' }, { t: 'Pengelola Aset Tetap (A7)', k: 'pengelola' },
        { t: 'Jumlah aset', k: 'n', angka: true, f: x => h`<a href="/aset?unit=${x.kode}">${num(x.n)}</a>` }, { t: 'Nilai perolehan (Rp)', k: 'h', uang: true, f: x => h`<a href="/beranda/nilai-perolehan?unit=${x.kode}">${rp(x.h)}</a>` }, { t: 'Nilai buku (Rp)', k: 'nb', uang: true, f: x => h`<a href="/beranda/nilai-buku?unit=${x.kode}">${rp(x.nb)}</a>` }],
    });
    if (tabel) ctx.page('Sub unit dalam lingkup', tabel, { crumbs: [['Beranda', '/'], ['Sub unit']] });
  });

  r.get('/beranda/golongan', async ctx => {
    const p = []; const w = lingkup(ctx, p); const qu = ctx.query.unit;
    let wu = ''; if (qu) { p.push(qu, qu + '.%'); wu = ` AND (u.kode = $${p.length - 1} OR u.kode LIKE $${p.length})`; }
    const base = `FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE a.status NOT IN ('dihapus','dibatalkan') AND ${w}${wu}`;
    const sub = ['Lingkup: ' + (qu || (ctx.user.readScope() === null ? 'seluruh Yayasan' : 'unit dalam lingkup pengguna'))];
    const agg = `count(*) n, sum(a.jumlah) jml, sum(a.harga_perolehan) h, sum(a.akumulasi_penyusutan) ak, sum(a.harga_perolehan - a.akumulasi_penyusutan) nb`;
    const kolomNilai = [{ t: 'Jumlah aset (record)', k: 'n', angka: true }, { t: 'Jumlah barang', k: 'jml', angka: true }, { t: 'Nilai perolehan (Rp)', k: 'h', uang: true }, { t: 'Akumulasi penyusutan / amortisasi (Rp)', k: 'ak', uang: true }, { t: 'Nilai buku (Rp)', k: 'nb', uang: true }];
    const t1 = await daftar(ctx, {
      kunci: 'g', judul: 'Nilai Aset Tetap per Golongan', sub, jumlah: ['n', 'h', 'ak', 'nb'],
      sql: `SELECT k.golongan, g.nama, ${agg} FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id JOIN klasifikasi_aset g ON g.kode = k.golongan::text JOIN unit_kerja u ON u.id=a.lokasi_id WHERE a.status NOT IN ('dihapus','dibatalkan') AND ${w}${wu} GROUP BY k.golongan, g.nama`, params: p, urut: 'golongan',
      kolom: [{ t: 'Golongan', k: 'golongan', x: g => String(g.golongan) }, { t: 'Nama golongan', k: 'nama', f: g => h`<a href="/beranda/nilai-perolehan?golongan=${g.golongan}${qu ? '&unit=' + qu : ''}">${g.nama}</a>` }].concat(kolomNilai.filter(c => c.k !== 'jml')),
    });
    if (!t1) return;
    const t2 = await daftar(ctx, {
      kunci: 'k', judul: 'Nilai Aset Tetap per Sub Kelompok', sub, jumlah: ['n', 'h', 'ak', 'nb'],
      sql: `SELECT k.kode, k.nama, k.satuan, k.golongan, ${agg} ${base} GROUP BY k.kode, k.nama, k.satuan, k.golongan`, params: p, urut: 'kode',
      kolom: [{ t: 'Kode', k: 'kode', f: x => h`<a href="/aset?klas=${x.kode}${qu ? '&unit=' + qu : ''}">${x.kode}</a>` }, { t: 'Sub kelompok', k: 'nama' }, { t: 'Satuan', k: 'satuan' }].concat(kolomNilai),
    });
    if (!t2) return;
    ctx.page('Nilai per golongan', h`<form class="filters" method="get">${select('unit', await U.unitFilterOptions(ctx), qu)}<button class="btn">Saring</button></form>
      <div class="card"><h2>Per golongan</h2>${t1}</div><div class="card"><h2>Per sub kelompok</h2>${t2}</div>`, { crumbs: [['Beranda', '/'], ['Nilai per golongan']] });
  });

  r.get('/beranda/tugas', async ctx => {
    const T = await tugas(ctx.user);
    const tabel = await daftar(ctx, {
      judul: 'Tugas Menunggu', sub: [`Pengguna: ${ctx.user.nama_lengkap} (${ctx.user.roleLabel})`], nomor: true, data: T, jumlah: ['n'], kosong: 'Tidak ada tugas yang menunggu.',
      kolom: [{ t: 'Jumlah', k: 'n', angka: true }, { t: 'Tugas', k: 'text' }, { t: 'Tindakan', ekspor: false, f: t => h`<a class="btn sm" href="${t.href}">Buka</a>` }],
    });
    if (tabel) ctx.page('Tugas menunggu', tabel, { crumbs: [['Beranda', '/'], ['Tugas']] });
  });

  r.get('/beranda/pemberitahuan', async ctx => {
    const N = await notifikasi(ctx.user);
    const JENIS = { err: 'Penting', warn: 'Perhatian', info: 'Informasi' };
    const tabel = await daftar(ctx, {
      judul: 'Pemberitahuan', nomor: true, data: N, kosong: 'Tidak ada pemberitahuan.',
      kolom: [{ t: 'Jenis', f: n => h`<span class="badge ${n.cls === 'err' ? 'bad' : n.cls}">${JENIS[n.cls] || n.cls}</span>`, x: n => JENIS[n.cls] || n.cls }, { t: 'Pemberitahuan', f: n => n.text }],
    });
    if (!tabel) return;
    // daftar lengkap lisensi aset tak berwujud beserta masa berlakunya
    const p = []; const w = lingkup(ctx, p, 'uk');
    const lis = await daftar(ctx, {
      kunci: 'l', judul: 'Masa Berlaku Lisensi Aset Tak Berwujud', sub: ['Lisensi berjangka yang masih tercatat'],
      sql: `SELECT a.id, a.nomor_aset, a.nama, uk.kode unit_kode, t.berlaku_mulai, t.berlaku_sampai, (t.berlaku_sampai - current_date) sisa FROM aset_atb t JOIN aset a ON a.id=t.aset_id JOIN unit_kerja uk ON uk.id=a.lokasi_id
        WHERE a.status IN ('aktif','dimanfaatkan') AND t.berlaku_sampai IS NOT NULL AND ${w}`, params: p, urut: 'berlaku_sampai', nomor: true,
      kolom: [{ t: 'Nomor aset', k: 'nomor_aset', f: a => h`<a class="mono" href="/aset/${a.id}">${a.nomor_aset}</a>` }, { t: 'Nama', k: 'nama' }, { t: 'Sub unit', k: 'unit_kode' }, { t: 'Berlaku mulai', k: 'berlaku_mulai', tgl: true }, { t: 'Berlaku sampai', k: 'berlaku_sampai', tgl: true },
        { t: 'Sisa hari', k: 'sisa', angka: true }, { t: 'Status', f: a => badge(a.sisa < 0 ? 'berakhir' : a.sisa <= 90 ? 'akan_berakhir' : 'berlaku'), x: a => (a.sisa < 0 ? 'berakhir' : a.sisa <= 90 ? 'akan berakhir' : 'berlaku') }],
    });
    if (lis) ctx.page('Pemberitahuan', h`${tabel}<div class="card"><h2>Masa berlaku lisensi</h2>${lis}</div>`, { crumbs: [['Beranda', '/'], ['Pemberitahuan']] });
  });

  r.get('/beranda/aktivitas', async ctx => {
    const u = ctx.user; const q = ctx.query; const global = u.readScope() === null; const p = []; const w = [`l.aksi NOT IN ('masuk','keluar','gagal_masuk')`];
    if (!global) { p.push(u.id); w.push(`(l.pelaku_id = $${p.length} OR l.atas_nama_id = $${p.length})`); }
    if (q.q) { p.push('%' + String(q.q).trim() + '%'); w.push(`l.ringkasan ILIKE $${p.length}`); }
    if (q.dari) { p.push(U.tanggal(q.dari)); w.push(`l.waktu >= $${p.length}::date`); }
    if (q.sampai) { p.push(U.tanggal(q.sampai)); w.push(`l.waktu < $${p.length}::date + 1`); }
    const tabel = await daftar(ctx, {
      judul: global ? 'Aktivitas Terbaru' : 'Aktivitas Saya', sub: [q.q ? 'Pencarian: ' + q.q : '', q.dari || q.sampai ? `Periode: ${q.dari ? tgl(q.dari) : '...'} s.d. ${q.sampai ? tgl(q.sampai) : '...'}` : ''], nomor: true,
      sql: `SELECT l.id, l.waktu, l.aksi, l.objek_tabel, l.ringkasan, p1.nama_lengkap pelaku, p2.nama_lengkap atas_nama FROM log_audit l LEFT JOIN pengguna p1 ON p1.id=l.pelaku_id LEFT JOIN pengguna p2 ON p2.id=l.atas_nama_id WHERE ${w.join(' AND ')}`, params: p, urut: 'id DESC',
      kolom: [{ t: 'Waktu', k: 'waktu', f: l => waktu(l.waktu), x: l => waktu(l.waktu) }, { t: 'Pelaku', k: 'pelaku' }, { t: 'Atas nama', k: 'atas_nama' }, { t: 'Aksi', k: 'aksi' }, { t: 'Objek', k: 'objek_tabel' }, { t: 'Ringkasan', k: 'ringkasan' }],
    });
    if (tabel) ctx.page(global ? 'Aktivitas terbaru' : 'Aktivitas saya', h`<form class="filters" method="get">${input('q', q.q, 'placeholder="Cari ringkasan"')}${input('dari', q.dari, 'type="date"')}${input('sampai', q.sampai, 'type="date"')}<button class="btn">Saring</button></form>${tabel}`, { crumbs: [['Beranda', '/'], ['Aktivitas']] });
  });
};
module.exports.tugas = tugas;
