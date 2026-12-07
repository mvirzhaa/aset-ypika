'use strict';
/* Modul akuntansi (F-18 s.d. F-20; UC-34 s.d. UC-44): jurnal, posting, buku besar, neraca saldo, laporan keuangan, anggaran, periode, impor. */
const crypto = require('crypto');
const db = require('../db');
const ref = require('../services/ref');
const J = require('../services/jurnal');
const K = require('../services/akuntansi');
const LP = require('../services/laporan');
const R = require('../core/report');
const audit = require('../core/audit');
const { HttpError } = require('../core/http');
const U = require('./_util');
const { daftar } = require('../core/daftar');
const { h, raw, num, rp, acc, tgl, tglPanjang, waktu, select, input, field, form, button, badge, pager, today, esc } = require('../core/html');
const { penandaTangan } = require('./laporan');

const BACA = ['A10', 'A16', 'A14', 'A15'];
async function unitOpsi(ctx) { return (await U.unitFilterOptions(ctx)).map(([k, l]) => [k, k ? l : 'Seluruh Yayasan (konsolidasi)']); }
function unitQ(ctx) { const u = ctx.query.unit || null; return u; }
async function akunOpsi() { const c = await ref.load(); return c.akun.filter(a => a.bisa_diposting && a.aktif).map(a => [a.kode, `${a.kode} ${a.nama}`]); }
const KAT = [['', '(otomatis)'], ['operasi', 'Operasi'], ['investasi', 'Investasi'], ['pendanaan', 'Pendanaan']];
async function judulUnit(u) { if (!u) return 'Yayasan Pendidikan Islam Ibn Khaldun Bogor (konsolidasi)'; const x = await ref.unitKode(u); return `${x.nama} (${x.kode})`; }

module.exports = (r) => {
  /* ------------------------------------------------ jurnal */
  r.get('/akuntansi/jurnal', async ctx => {
    const q = ctx.query; const p = []; const w = ['TRUE'];
    if (q.status) { p.push(q.status); w.push(`j.status = $${p.length}`); }
    if (q.aturan) { p.push(q.aturan); w.push(`j.aturan_kode = $${p.length}`); }
    if (q.dari) { p.push(q.dari); w.push(`j.tanggal >= $${p.length}`); }
    if (q.sampai) { p.push(q.sampai); w.push(`j.tanggal <= $${p.length}`); }
    if (q.unit) { p.push(q.unit); p.push(q.unit + '.%'); w.push(`EXISTS (SELECT 1 FROM jurnal_baris b JOIN unit_kerja u ON u.id=b.unit_id WHERE b.jurnal_id=j.id AND (u.kode=$${p.length - 1} OR u.kode LIKE $${p.length}))`); }
    if (q.cari) { p.push('%' + q.cari + '%'); w.push(`(j.nomor ILIKE $${p.length} OR j.uraian ILIKE $${p.length})`); }
    const c = await ref.load(); const aturan = [['', 'Semua aturan']].concat((await db.all('SELECT kode, transaksi FROM aturan_jurnal ORDER BY kode')).map(a => [a.kode, `${a.kode} ${a.transaksi}`]));
    const bisaPost = ctx.user.has('A16');
    const sub = [q.status ? 'Status: ' + q.status : '', q.aturan ? 'Aturan: ' + q.aturan : '', q.unit ? 'Unit: ' + q.unit : '', q.dari || q.sampai ? `Periode: ${q.dari ? tgl(q.dari) : '...'} s.d. ${q.sampai ? tgl(q.sampai) : '...'}` : '', q.cari ? 'Pencarian: ' + q.cari : ''];
    const tabel = await daftar(ctx, {
      judul: 'Daftar Jurnal', sub, nomor: true, jumlah: ['total'], per: 20,
      sql: `SELECT j.id, j.nomor, j.tanggal, j.jenis, j.aturan_kode, j.uraian, j.status, j.pembuat_id, (SELECT sum(debit) FROM jurnal_baris WHERE jurnal_id=j.id) total, p1.nama_lengkap pembuat, p2.nama_lengkap penyetuju FROM jurnal j LEFT JOIN pengguna p1 ON p1.id=j.pembuat_id LEFT JOIN pengguna p2 ON p2.id=j.penyetuju_id WHERE ${w.join(' AND ')}`,
      params: p, urut: 'tanggal DESC, nomor DESC',
      kolom: (bisaPost ? [{ t: raw('<input type="checkbox" title="Pilih semua di halaman ini" onclick="document.querySelectorAll(\'.pilj\').forEach(x=>x.checked=this.checked)">'), ekspor: false, f: j => (j.status === 'menunggu' && !(j.jenis === 'manual' && j.pembuat_id === ctx.user.id) ? raw(`<input type="checkbox" class="pilj" name="id" value="${esc(j.id)}">`) : '') }] : [])
        .concat([{ t: 'Nomor', k: 'nomor', f: j => h`<a href="/akuntansi/jurnal/${j.id}">${j.nomor}</a>` }, { t: 'Tanggal', k: 'tanggal', tgl: true }, { t: 'Jenis', k: 'jenis', f: j => j.jenis.replace('_', ' '), x: j => j.jenis.replace('_', ' ') }, { t: 'Aturan', k: 'aturan_kode' },
          { t: 'Uraian', k: 'uraian' }, { t: 'Jumlah (Rp)', k: 'total', uang: true }, { t: 'Pembuat', k: 'pembuat', f: j => j.pembuat || 'sistem', x: j => j.pembuat || 'sistem' }, { t: 'Penyetuju', k: 'penyetuju', tampil: false }, { t: 'Status', k: 'status', f: j => badge(j.status), x: j => j.status }]),
      bungkus: bisaPost ? tbl => h`<form method="post" action="/akuntansi/jurnal/posting-massal"><input type="hidden" name="_csrf" value="${ctx.session.csrf}">${tbl}<p><button class="btn primary">Posting jurnal terpilih</button></p></form>` : null,
    });
    if (!tabel) return;
    ctx.page('Jurnal', h`<form class="filters">${select('status', [['', 'Semua status'], ['menunggu', 'Menunggu posting'], ['diposting', 'Diposting'], ['ditolak', 'Ditolak']], q.status)}${select('aturan', aturan, q.aturan)}${select('unit', await unitOpsi(ctx), q.unit)}
        ${input('dari', q.dari, 'type="date"')}${input('sampai', q.sampai, 'type="date"')}${input('cari', q.cari, 'placeholder="nomor / uraian"')}<button class="btn">Saring</button>
        ${ctx.user.has('A10') ? h`<a class="btn primary" href="/akuntansi/jurnal/baru">+ Jurnal manual</a> <a class="btn" href="/akuntansi/impor">Impor jurnal</a>` : ''}</form>
      <p class="muted">Jurnal otomatis dibentuk dari transaksi aset (aturan J-01 s.d. J-23) dan menunggu verifikasi Kepala Unit Akuntansi (A16). Jurnal manual tidak dapat diposting oleh pembuatnya. Jurnal terposting tidak dapat diubah; koreksi lewat jurnal pembalik.</p>
      ${tabel}`);
  }, { roles: BACA });
  r.post('/akuntansi/jurnal/posting-massal', async ctx => {
    const ids = [].concat(ctx.body.id || []); let n = 0;
    await db.tx(async t => { for (const id of ids) { await J.post(t, ctx.who(), id, ctx.user.id); n++; } });
    ctx.flash('ok', `${n} jurnal diposting.`); ctx.back('/akuntansi/jurnal');
  }, { roles: ['A16'] });
  r.get('/akuntansi/jurnal/baru', async ctx => {
    const akun = await akunOpsi(); const units = await U.subUnitOptions(ctx);
    const baris = Array.from({ length: 4 }, () => h`<tr><td>${select('akun', [['', '(pilih akun)']].concat(akun), '')}</td><td>${select('unit_id', units, '')}</td><td>${input('debit', '', 'type="number" step="0.01" min="0" class="nd"')}</td><td>${input('kredit', '', 'type="number" step="0.01" min="0" class="nk"')}</td><td>${input('ket', '')}</td></tr>`);
    ctx.page('Jurnal manual', form(ctx, '/akuntansi/jurnal', h`<div class="cols">${field('Tanggal', input('tanggal', today(), 'type="date" required'))}${field('Jenis', select('jenis', [['manual', 'Manual'], ['penyesuaian', 'Penyesuaian']], 'manual'))}${field('Kategori arus kas', select('kategori_arus', KAT, ''))}${field('Uraian', input('uraian', '', 'required'))}</div>
      <table class="data jurnal-input"><thead><tr><th>Akun</th><th>Unit</th><th>Debit</th><th>Kredit</th><th>Keterangan baris</th></tr></thead><tbody id="baris">${baris}</tbody><tfoot><tr><td colspan="2"><button type="button" class="btn sm" id="tambahBaris">+ baris</button></td><td class="r" id="td">0</td><td class="r" id="tk">0</td><td id="tb"></td></tr></tfoot></table>
      <p class="muted small">Jumlah debit harus sama dengan jumlah kredit. Jurnal akan berstatus menunggu posting oleh Kepala Unit Akuntansi Keuangan.</p><button class="btn primary">Simpan jurnal</button>`), { crumbs: [['Jurnal', '/akuntansi/jurnal'], ['Baru']] });
  }, { roles: ['A10'] });
  r.post('/akuntansi/jurnal', async ctx => {
    const b = ctx.body; const arr = k => [].concat(b[k] === undefined ? [] : b[k]);
    const akun = arr('akun'), unit = arr('unit_id'), d = arr('debit'), k = arr('kredit'), ket = arr('ket');
    const baris = akun.map((a, i) => ({ akun: a, unit_id: unit[i], debit: Number(d[i] || 0), kredit: Number(k[i] || 0), uraian: ket[i] })).filter(x => x.akun && (x.debit || x.kredit));
    for (const x of baris) { const u = await ref.unit(x.unit_id); if (!u || u.tingkat !== 2) throw U.uerr('Unit baris jurnal harus sub unit.'); }
    const jr = await db.tx(t => J.create(t, ctx.who(), { tanggal: U.tanggal(b.tanggal), jenis: b.jenis === 'penyesuaian' ? 'penyesuaian' : 'manual', uraian: b.uraian, kategori_arus: b.kategori_arus || null, baris }));
    if (!jr) throw U.uerr('Jurnal kosong.');
    ctx.flash('ok', 'Jurnal ' + jr.nomor + ' disimpan dan menunggu posting.'); ctx.redirect('/akuntansi/jurnal/' + jr.id);
  }, { roles: ['A10'] });
  r.get('/akuntansi/jurnal/:id', async ctx => {
    const j = await db.one('SELECT j.*, p1.nama_lengkap pembuat, p2.nama_lengkap penyetuju, a.transaksi aturan_nama FROM jurnal j LEFT JOIN pengguna p1 ON p1.id=j.pembuat_id LEFT JOIN pengguna p2 ON p2.id=j.penyetuju_id LEFT JOIN aturan_jurnal a ON a.kode=j.aturan_kode WHERE j.id=$1', [ctx.params.id]);
    if (!j) throw new HttpError(404, 'Jurnal tidak ditemukan');
    if (!ctx.user.has(...BACA) && ctx.user.readScope() !== null) {
      const sc = ctx.user.readScope(); const us = await db.all('SELECT DISTINCT u.kode FROM jurnal_baris b JOIN unit_kerja u ON u.id=b.unit_id WHERE b.jurnal_id=$1', [j.id]);
      if (!us.some(x => sc.some(k => x.kode === k || x.kode.startsWith(k + '.')))) throw new HttpError(403, 'Jurnal di luar lingkup unit Anda.');
    }
    const rows = await db.all('SELECT b.*, a.nama akun_nama, u.kode unit_kode, s.nomor_aset FROM jurnal_baris b JOIN akun a ON a.kode=b.akun_kode JOIN unit_kerja u ON u.id=b.unit_id LEFT JOIN aset s ON s.id=b.aset_id WHERE b.jurnal_id=$1 ORDER BY b.urut', [j.id]);
    const aksi = [];
    if (j.status === 'menunggu' && ctx.user.has('A16')) {
      if (j.jenis === 'manual' && j.pembuat_id === ctx.user.id) aksi.push(h`<p class="muted">Anda pembuat jurnal ini; posting harus oleh pejabat lain (pemisahan tugas).</p>`);
      else aksi.push(button(ctx, `/akuntansi/jurnal/${j.id}/posting`, 'Verifikasi dan posting', { cls: 'btn primary' }));
      aksi.push(form(ctx, `/akuntansi/jurnal/${j.id}/tolak`, h`${input('alasan', '', 'placeholder="alasan penolakan" required')}<button class="btn danger">Tolak</button>`, { cls: 'inline' }));
    }
    if (j.status === 'diposting' && !j.dibalik_oleh_id && ctx.user.has('A10', 'A16')) aksi.push(form(ctx, `/akuntansi/jurnal/${j.id}/balik`, h`${input('tanggal', today(), 'type="date"')}${input('alasan', '', 'placeholder="alasan koreksi" required')}<button class="btn">Buat jurnal pembalik (J-18)</button>`, { cls: 'inline', confirm: 'Buat jurnal pembalik?' }));
    const rujukan = j.rujukan_tabel === 'aset' ? h`<a href="/aset/${j.rujukan_id}">aset</a>` : j.rujukan_tabel === 'usulan_penghapusan' ? h`<a href="/penghapusan/${j.rujukan_id}">usulan penghapusan</a>` : j.rujukan_tabel === 'mutasi_aset' ? h`<a href="/mutasi/${j.rujukan_id}">mutasi</a>` : j.rujukan_tabel === 'jurnal' ? h`<a href="/akuntansi/jurnal/${j.rujukan_id}">jurnal asal</a>` : (j.rujukan_tabel || '-');
    const tBaris = await daftar(ctx, {
      judul: 'Jurnal ' + j.nomor, sub: [`Tanggal ${tgl(j.tanggal)}; ${j.jenis}${j.aturan_kode ? ' / ' + j.aturan_kode : ''}`, j.uraian, 'Status: ' + j.status], data: rows, per: 50, jumlah: ['debit', 'kredit'],
      kolom: [{ t: 'Akun', k: 'akun_kode', f: b => `${b.akun_kode} ${b.akun_nama}`, x: b => `${b.akun_kode} ${b.akun_nama}` }, { t: 'Unit', k: 'unit_kode' }, { t: 'Aset', k: 'nomor_aset', cls: 'mono' }, { t: 'Keterangan', k: 'uraian' }, { t: 'Debit (Rp)', k: 'debit', uang: true }, { t: 'Kredit (Rp)', k: 'kredit', uang: true }],
    });
    if (!tBaris) return;
    ctx.page('Jurnal ' + j.nomor, h`<div class="card"><dl class="kv"><dt>Tanggal</dt><dd>${tgl(j.tanggal)} (periode ${j.periode_kode})</dd><dt>Jenis / aturan</dt><dd>${j.jenis} ${j.aturan_kode ? h`/ ${j.aturan_kode} ${j.aturan_nama}` : ''}</dd><dt>Uraian</dt><dd>${j.uraian}</dd><dt>Kategori arus kas</dt><dd>${j.kategori_arus || '(otomatis)'}</dd>
      <dt>Rujukan</dt><dd>${rujukan}</dd><dt>Pembuat</dt><dd>${j.pembuat || 'sistem'} ${waktu(j.dibuat_pada)}</dd><dt>Status</dt><dd>${badge(j.status)} ${j.penyetuju ? h`oleh ${j.penyetuju} ${waktu(j.diposting_pada)}` : ''} ${j.catatan_penolakan || ''}</dd>
      ${j.dibalik_oleh_id ? h`<dt>Dibalik oleh</dt><dd><a href="/akuntansi/jurnal/${j.dibalik_oleh_id}">jurnal pembalik</a></dd>` : ''}</dl>
      ${tBaris}${aksi}</div>`, { crumbs: [['Jurnal', '/akuntansi/jurnal'], [j.nomor]] });
  }, { roles: ['A10', 'A16', 'A14', 'A15', 'A7', 'A1', 'A3'] });
  r.post('/akuntansi/jurnal/:id/posting', async ctx => { await db.tx(t => J.post(t, ctx.who(), ctx.params.id, ctx.user.id)); ctx.flash('ok', 'Jurnal diposting.'); ctx.redirect('/akuntansi/jurnal/' + ctx.params.id); }, { roles: ['A16'] });
  r.post('/akuntansi/jurnal/:id/tolak', async ctx => { await db.tx(t => J.reject(t, ctx.who(), ctx.params.id, ctx.body.alasan)); ctx.flash('ok', 'Jurnal ditolak.'); ctx.redirect('/akuntansi/jurnal/' + ctx.params.id); }, { roles: ['A16'] });
  r.post('/akuntansi/jurnal/:id/balik', async ctx => { const nj = await db.tx(t => J.reverse(t, ctx.who(), ctx.params.id, U.tanggal(ctx.body.tanggal), ctx.body.alasan)); ctx.flash('ok', 'Jurnal pembalik ' + nj.nomor + ' dibuat (menunggu posting).'); ctx.redirect('/akuntansi/jurnal/' + nj.id); }, { roles: ['A10', 'A16'] });

  /* ------------------------------------------------ impor jurnal (UC-44) */
  r.get('/akuntansi/impor', async ctx => {
    const tabel = await daftar(ctx, {
      judul: 'Riwayat Impor Jurnal', nomor: true, jumlah: ['jumlah_baris', 'jumlah_jurnal', 'ditolak'], kosong: 'Belum ada impor.',
      sql: 'SELECT i.*, p.nama_lengkap FROM impor_jurnal i LEFT JOIN pengguna p ON p.id=i.pengimpor_id', urut: 'dibuat_pada DESC',
      kolom: [{ t: 'Waktu', k: 'dibuat_pada', f: i => waktu(i.dibuat_pada), x: i => waktu(i.dibuat_pada) }, { t: 'Sumber', k: 'sumber' }, { t: 'Berkas', k: 'nama_berkas' }, { t: 'Baris', k: 'jumlah_baris', angka: true }, { t: 'Jurnal', k: 'jumlah_jurnal', angka: true }, { t: 'Ditolak', k: 'ditolak', angka: true }, { t: 'Catatan', k: 'catatan' }, { t: 'Oleh', k: 'nama_lengkap' }],
    });
    if (!tabel) return;
    ctx.page('Impor jurnal dari sistem lain', h`<div class="card narrow"><p>Format CSV (pemisah titik koma atau koma, baris pertama judul): <code>kelompok;tanggal;kode_unit;akun;debit;kredit;uraian</code>. Baris dengan kelompok sama menjadi satu jurnal dan harus seimbang. Berkas yang sama tidak dapat diimpor dua kali.</p>
      ${form(ctx, '/akuntansi/impor', h`${field('Sumber', select('sumber', [['penggajian', 'Penggajian'], ['keuangan_akademik', 'Keuangan akademik'], ['persediaan', 'Persediaan'], ['lainnya', 'Lainnya']], 'penggajian'))}${field('Kategori arus kas', select('kategori_arus', KAT, 'operasi'))}${field('Berkas CSV', raw('<input type="file" name="berkas" accept=".csv,text/csv" required>'))}<button class="btn primary">Impor</button>`, { multipart: true })}</div>
      ${tabel}`);
  }, { roles: ['A10', 'A15', 'A16'] });
  r.post('/akuntansi/impor', async ctx => {
    const f = (ctx.files || [])[0]; if (!f) throw U.uerr('Pilih berkas CSV.');
    const txt = f.data.toString('utf8').replace(/^﻿/, ''); const hash = crypto.createHash('sha256').update(f.data).digest('hex');
    if (await db.one('SELECT 1 FROM impor_jurnal WHERE hash_berkas=$1', [hash])) throw U.uerr('Berkas ini sudah pernah diimpor.');
    const lines = txt.split(/\r?\n/).filter(l => l.trim()); const sep = lines[0].includes(';') ? ';' : ',';
    const c = await ref.load(); const groups = {}; const err = [];
    lines.slice(1).forEach((l, i) => {
      const [kel, tanggal, unit, akun, debit, kredit, uraian] = l.split(sep).map(s => s.trim().replace(/^"|"$/g, ''));
      const u = c.unitByKode[unit]; const a = c.akunByKode[akun];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal || '') || !u || u.tingkat !== 2 || !a || !a.bisa_diposting) { err.push(`baris ${i + 2}`); return; }
      (groups[kel] = groups[kel] || { tanggal, uraian: uraian || 'Impor ' + ctx.body.sumber, baris: [] }).baris.push({ akun, unit_id: u.id, debit: Number(String(debit || 0).replace(/\./g, '').replace(',', '.')) || 0, kredit: Number(String(kredit || 0).replace(/\./g, '').replace(',', '.')) || 0, uraian });
    });
    let n = 0;
    await db.tx(async t => {
      for (const [kel, g] of Object.entries(groups)) await J.create(t, ctx.who(), { tanggal: g.tanggal, jenis: 'impor', kategori_arus: ctx.body.kategori_arus || null, uraian: `${g.uraian} (impor ${ctx.body.sumber}, kelompok ${kel})`, baris: g.baris }).then(() => n++);
      await t.query('INSERT INTO impor_jurnal (sumber, nama_berkas, hash_berkas, jumlah_baris, jumlah_jurnal, ditolak, catatan, pengimpor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [ctx.body.sumber, f.filename, hash, lines.length - 1, n, err.length, err.length ? 'Ditolak: ' + err.slice(0, 20).join(', ') : null, ctx.user.id]);
      await audit.log(t, ctx.who(), 'impor', 'impor_jurnal', hash.slice(0, 16), `Impor ${f.filename}: ${n} jurnal, ${err.length} baris ditolak`, null, null);
    });
    ctx.flash(err.length ? 'warn' : 'ok', `${n} jurnal diimpor (menunggu posting); ${err.length} baris ditolak.`); ctx.redirect('/akuntansi/impor');
  }, { roles: ['A10', 'A15'] });

  /* ------------------------------------------------ buku besar dan neraca saldo */
  r.get('/akuntansi/buku-besar', async ctx => {
    const q = ctx.query; const akun = q.akun || '1-11-002'; const u = unitQ(ctx); const dari = q.dari || today().slice(0, 4) + '-01-01'; const sampai = q.sampai || today();
    const p = [akun, dari, sampai]; const cond = LP.lingkup(u, 'un', p);
    const pa = [akun, dari]; const ca = LP.lingkup(u, 'un', pa);
    const awal = await db.one(`SELECT coalesce(sum(b.debit - b.kredit),0) s FROM jurnal_baris b JOIN jurnal j ON j.id=b.jurnal_id JOIN unit_kerja un ON un.id=b.unit_id WHERE j.status='diposting' AND b.akun_kode=$1 AND j.tanggal < $2 AND ${ca}`, pa);
    const rows = await db.all(`SELECT j.id, j.nomor, j.tanggal, j.uraian, b.debit, b.kredit, un.kode unit_kode, b.uraian ket FROM jurnal_baris b JOIN jurnal j ON j.id=b.jurnal_id JOIN unit_kerja un ON un.id=b.unit_id WHERE j.status='diposting' AND b.akun_kode=$1 AND j.tanggal BETWEEN $2 AND $3 AND ${cond} ORDER BY j.tanggal, j.nomor`, p);
    const a = (await ref.load()).akunByKode[akun]; const kred = a && a.saldo_normal === 'kredit';
    let s = Number(awal.s); const data = rows.map(x => { s += Number(x.debit) - Number(x.kredit); return [tgl(x.tanggal), x.nomor, x.uraian + (x.ket && x.ket !== x.uraian ? ' - ' + x.ket : ''), x.unit_kode, Number(x.debit), Number(x.kredit), { v: kred ? -s : s, acc: true }]; });
    const B = [{ judul: ['BUKU BESAR', `${akun} ${a ? a.nama : ''}`, `${tglPanjang(dari)} s.d. ${tglPanjang(sampai)}`] }, { kv: [['Entitas', await judulUnit(u)], ['Saldo normal', a ? a.saldo_normal : '']] },
      { tabel: { head: [[{ t: 'Tanggal' }, { t: 'Nomor jurnal' }, { t: 'Uraian' }, { t: 'Unit' }, { t: 'Debit' }, { t: 'Kredit' }, { t: 'Saldo' }]], rows: [['', '', 'Saldo awal', '', null, null, { v: kred ? -Number(awal.s) : Number(awal.s), acc: true }]].concat(data),
        foot: [[{ v: 'Jumlah mutasi', cs: 4 }, rows.reduce((t, x) => t + Number(x.debit), 0), rows.reduce((t, x) => t + Number(x.kredit), 0), { v: kred ? -s : s, acc: true }]], nama: 'Buku besar' } }];
    R.send(ctx, 'Buku besar ' + akun, B, { landscape: true, back: '/', filters: h`<form class="inline">${select('akun', await akunOpsi(), akun)}${select('unit', await unitOpsi(ctx), u || '')}${input('dari', dari, 'type="date"')}${input('sampai', sampai, 'type="date"')}<button class="btn sm">Tampilkan</button></form>` });
  }, { roles: BACA });
  r.get('/akuntansi/neraca-saldo', async ctx => {
    const u = unitQ(ctx); const dari = ctx.query.dari || today().slice(0, 4) + '-01-01'; const sampai = ctx.query.sampai || today();
    const rows = await K.neracaSaldo(u, dari, sampai);
    const S = k => rows.reduce((t, x) => t + x[k], 0);
    const B = [{ judul: ['NERACA SALDO', `${tglPanjang(dari)} s.d. ${tglPanjang(sampai)}`] }, { kv: [['Entitas', await judulUnit(u)]] },
      { tabel: { head: [[{ t: 'Kode akun' }, { t: 'Nama akun' }, { t: 'Saldo awal' }, { t: 'Debit' }, { t: 'Kredit' }, { t: 'Saldo akhir' }]], rows: rows.map(x => [x.kode, x.nama, { v: x.awal, acc: true }, x.debit, x.kredit, { v: x.akhir, acc: true }]), foot: [[{ v: 'Jumlah (harus nol untuk saldo, sama untuk debit-kredit)', cs: 2 }, { v: S('awal'), acc: true }, S('debit'), S('kredit'), { v: S('akhir'), acc: true }]], nama: 'Neraca saldo' } },
      { teks: 'Saldo bertanda: positif = saldo debit, dalam kurung = saldo kredit. Hanya jurnal yang sudah diposting.' }];
    R.send(ctx, 'Neraca saldo', B, { back: '/', filters: h`<form class="inline">${select('unit', await unitOpsi(ctx), u || '')}${input('dari', dari, 'type="date"')}${input('sampai', sampai, 'type="date"')}<button class="btn sm">Tampilkan</button></form>` });
  }, { roles: BACA });

  /* ------------------------------------------------ laporan keuangan */
  r.get('/akuntansi/laporan', async ctx => {
    const tahun = Number(ctx.query.tahun || today().slice(0, 4)); const rows = await db.all('SELECT l.*, u.kode unit_kode, p1.nama_lengkap penelaah, p2.nama_lengkap pengesah FROM laporan_keuangan l LEFT JOIN unit_kerja u ON u.id=l.unit_id LEFT JOIN pengguna p1 ON p1.id=l.penelaah_id LEFT JOIN pengguna p2 ON p2.id=l.disahkan_oleh ORDER BY l.tahun DESC, l.bulan_akhir DESC');
    const opsi = await unitOpsi(ctx);
    const tabel = await daftar(ctx, {
      judul: 'Versi Laporan Keuangan yang Ditelaah dan Disahkan', data: rows, nomor: true, kosong: 'Belum ada versi laporan yang ditelaah.',
      kolom: [{ t: 'Tahun', k: 'tahun', x: l => String(l.tahun) }, { t: 'Sampai bulan', k: 'bulan_akhir', angka: true }, { t: 'Tingkat', k: 'unit_kode', f: l => l.unit_kode || 'Yayasan', x: l => l.unit_kode || 'Yayasan' }, { t: 'Status', k: 'status', f: l => badge(l.status), x: l => l.status },
        { t: 'Penelaah', k: 'penelaah' }, { t: 'Pengesah', k: 'pengesah' },
        { t: '', ekspor: false, f: l => h`<a class="btn xs" target="_blank" href="/akuntansi/laporan/paket?unit=${l.unit_kode || ''}&tahun=${l.tahun}&bulan=${l.bulan_akhir}">lihat</a> ${l.status === 'ditelaah' && ((!l.unit_kode && ctx.user.has('A1')) || (l.unit_kode && ctx.user.has('A3', 'A1'))) ? button(ctx, `/akuntansi/laporan/${l.id}/sahkan`, 'Sahkan', { cls: 'btn xs primary' }) : ''}` }],
    });
    if (!tabel) return;
    ctx.page('Laporan keuangan', h`<div class="card"><form method="get" action="/akuntansi/laporan/paket" target="_blank" class="filters">${select('unit', opsi, '')}${input('tahun', tahun, 'type="number" style="width:6em"')}${select('bulan', [[12, 'Tahunan (s.d. Desember)'], [6, 'Semester I (s.d. Juni)'], [Number(today().slice(5, 7)) - 1 || 1, 'Sampai bulan lalu']], 12)}
      ${select('lap', [['paket', 'Paket lengkap (5 laporan)'], ['posisi', 'Laporan Posisi Keuangan'], ['penghasilan', 'Laporan Penghasilan Komprehensif'], ['aset-neto', 'Laporan Perubahan Aset Neto'], ['arus-kas', 'Laporan Arus Kas'], ['catatan', 'Catatan atas Laporan Keuangan']], 'paket')}<button class="btn primary">Tampilkan</button></form>
      <p class="muted">Penyajian mengikuti entitas berorientasi nirlaba (aset neto tanpa dan dengan pembatasan; asumsi ISAK 35 yang perlu dikonfirmasi akuntan/auditor). Konsolidasi unit menjadi Universitas dan Yayasan: mutasi antar unit saling hapus otomatis karena dicatat dengan dimensi unit.</p></div>
      ${ctx.user.has('A16') ? h`<div class="card narrow"><h3>Telaah dan simpan versi</h3>${form(ctx, '/akuntansi/laporan/telaah', h`${field('Tingkat', select('unit', opsi, ''))}${field('Tahun', input('tahun', tahun - 1, 'type="number"'))}${field('Sampai bulan', input('bulan', 12, 'type="number" min="1" max="12"'))}${field('Catatan tambahan untuk CaLK', raw('<textarea name="catatan"></textarea>'))}<button class="btn">Simpan versi telaah</button>`)}</div>` : ''}
      ${tabel}`);
  }, { roles: ['A10', 'A16', 'A14', 'A15', 'A1', 'A3'] });
  r.post('/akuntansi/laporan/telaah', async ctx => {
    const u = ctx.body.unit || null; const unit = u ? await ref.unitKode(u) : null; const tahun = Number(ctx.body.tahun); const bulan = Number(ctx.body.bulan || 12);
    const d2 = new Date(Date.UTC(tahun, bulan, 0)).toISOString().slice(0, 10); const d1 = `${tahun}-01-01`;
    const isi = { posisi: await K.posisi(u, d2), penghasilan: await K.penghasilan(u, d1, d2), asetNeto: await K.perubahanAsetNeto(u, d1, d2), arusKas: await K.arusKas(u, d1, d2), catatan: ctx.body.catatan || '' };
    const tingkat = !u ? 'yayasan' : unit.tingkat === 1 ? 'unit_kerja' : 'unit';
    await db.tx(async t => {
      const ex = await t.one('SELECT * FROM laporan_keuangan WHERE tingkat=$1 AND unit_id IS NOT DISTINCT FROM $2 AND tahun=$3 AND bulan_akhir=$4', [tingkat, unit ? unit.id : null, tahun, bulan]);
      if (ex && ex.status === 'disahkan') throw U.uerr('Laporan periode ini sudah disahkan dan terkunci.');
      if (ex) await t.query('UPDATE laporan_keuangan SET isi=$2, penelaah_id=$3, ditelaah_pada=now() WHERE id=$1', [ex.id, isi, ctx.user.id]);
      else await t.query('INSERT INTO laporan_keuangan (tingkat, unit_id, tahun, bulan_akhir, penelaah_id, ditelaah_pada, isi) VALUES ($1,$2,$3,$4,$5,now(),$6)', [tingkat, unit ? unit.id : null, tahun, bulan, ctx.user.id, isi]);
      await audit.log(t, ctx.who(), 'telaah', 'laporan_keuangan', `${tingkat}/${u || 'Y'}/${tahun}-${bulan}`, `Telaah laporan keuangan ${u || 'Yayasan'} ${tahun} s.d. bulan ${bulan}`, null, { jumlahAset: isi.posisi.jumlahAset });
    });
    ctx.flash('ok', 'Versi telaah disimpan; menunggu pengesahan.'); ctx.redirect('/akuntansi/laporan');
  }, { roles: ['A16'] });
  r.post('/akuntansi/laporan/:id/sahkan', async ctx => {
    await db.tx(async t => { const l = await t.one("UPDATE laporan_keuangan SET status='disahkan', disahkan_oleh=$2, disahkan_pada=now() WHERE id=$1 AND status='ditelaah' RETURNING *", [ctx.params.id, ctx.user.id]); if (!l) throw U.uerr('Tidak dapat disahkan.'); await audit.log(t, ctx.who(), 'sahkan', 'laporan_keuangan', l.id, `Sahkan laporan keuangan ${l.tahun}`, null, null); });
    ctx.flash('ok', 'Laporan keuangan disahkan.'); ctx.redirect('/akuntansi/laporan');
  }, { roles: ['A1', 'A3'] });

  r.get('/akuntansi/laporan/:jenis', async ctx => {
    const u = unitQ(ctx); const tahun = Number(ctx.query.tahun || today().slice(0, 4)); const bulan = Number(ctx.query.bulan || 12);
    if (ctx.user.readScope() !== null && !ctx.user.has('A10', 'A16', 'A14', 'A15', 'A1')) { const s = ctx.user.readScope(); if (!u || !s.some(k => u === k || u.startsWith(k + '.'))) throw new HttpError(403, 'Di luar lingkup.'); }
    const d2 = new Date(Date.UTC(tahun, bulan, 0)).toISOString().slice(0, 10); const d1 = `${tahun}-01-01`; const pb = `${tahun - 1}-12-31`;
    const jenis = ctx.params.jenis === 'paket' ? (ctx.query.lap || 'paket') : ctx.params.jenis;
    const ent = await judulUnit(u); const per = `untuk periode yang berakhir ${tglPanjang(d2)}`;
    const B = []; const head2 = [[{ t: 'Uraian' }, { t: 'Akun' }, { t: tglPanjang(d2) }, { t: tglPanjang(pb) }]];
    const A = (v) => ({ v, acc: true });
    if (['paket', 'posisi'].includes(jenis)) {
      const p = await K.posisi(u, d2); const q = await K.posisi(u, pb);
      const row = (l, k, f, b) => ({ cls: b ? 'b' : '', cells: [b ? { v: l, b: true } : l, k, A(f(p)), A(f(q))] });
      B.push({ kop: ent }, { judul: ['LAPORAN POSISI KEUANGAN', `per ${tglPanjang(d2)} dan ${tglPanjang(pb)}`, '(dalam rupiah)'] },
        { tabel: { head: head2, rows: [
          { cls: 'grp', cells: [{ v: 'ASET', b: true, cs: 4 }] }, { cls: 'grp', cells: [{ v: 'Aset lancar', b: true, cs: 4 }] },
          row('Kas dan setara kas', '1-11', x => x.lancar.kas), row('Piutang usaha dan piutang mahasiswa', '1-12', x => x.lancar.piutang), row('Persediaan', '1-13', x => x.lancar.persediaan), row('Biaya dibayar di muka', '1-14', x => x.lancar.dimuka), row('Jumlah aset lancar', '', x => x.lancar.jumlah, true),
          { cls: 'grp', cells: [{ v: 'Aset tidak lancar', b: true, cs: 4 }] },
          row('Tanah', '1-21', x => x.tetap.tanah), row('Bangunan', '1-22', x => x.tetap.bangunan), row('Peralatan dan mesin', '1-23', x => x.tetap.peralatan), row('Bangunan dalam pengerjaan', '1-24', x => x.tetap.bdp), row('Aset tetap lainnya', '1-25', x => x.tetap.lainnya), row('Akumulasi penyusutan', '1-29', x => x.tetap.akum), row('Aset tetap neto', '', x => x.tetap.neto, true),
          row('Aset tak berwujud', '1-27', x => x.atb.nilai), row('Akumulasi amortisasi', '1-29-007', x => x.atb.akum), row('Aset tak berwujud neto', '', x => x.atb.neto, true), row('Jumlah aset tidak lancar', '', x => x.tidakLancar, true),
          row('JUMLAH ASET', '', x => x.jumlahAset, true),
          { cls: 'grp', cells: [{ v: 'LIABILITAS DAN ASET NETO', b: true, cs: 4 }] }, { cls: 'grp', cells: [{ v: 'Liabilitas jangka pendek', b: true, cs: 4 }] },
          row('Utang usaha', '2-11-001', x => x.pendek.usaha), row('Utang gaji dan beban akrual', '2-11-002', x => x.pendek.gaji), row('Utang retensi pekerjaan', '2-11-003', x => x.pendek.retensi), row('Pendapatan diterima di muka', '2-12', x => x.pendek.dimuka), row('Jumlah liabilitas jangka pendek', '', x => x.pendek.jumlah, true),
          row('Utang jangka panjang', '2-21', x => x.panjang), row('Jumlah liabilitas', '', x => x.liabilitas, true),
          { cls: 'grp', cells: [{ v: 'Aset neto', b: true, cs: 4 }] }, row('Tanpa pembatasan dari pemberi sumber daya', '3-11', x => x.an.tanpa), row('Dengan pembatasan dari pemberi sumber daya', '3-12', x => x.an.dengan), row('Jumlah aset neto', '', x => x.an.tanpa + x.an.dengan, true),
          row('JUMLAH LIABILITAS DAN ASET NETO', '', x => x.jumlahPasiva, true)], nama: 'Posisi keuangan' } });
      if (!p.seimbang) B.push({ teks: 'PERINGATAN: jumlah aset tidak sama dengan jumlah liabilitas dan aset neto.' });
      if (jenis === 'paket') B.push({ putus: true });
    }
    if (['paket', 'penghasilan'].includes(jenis)) {
      const p = await K.penghasilan(u, d1, d2); const q = await K.penghasilan(u, `${tahun - 1}-01-01`, `${tahun - 1}-${String(bulan).padStart(2, '0')}-${new Date(Date.UTC(tahun - 1, bulan, 0)).getUTCDate()}`);
      const row = (l, k, f, b) => ({ cells: [b ? { v: l, b: true } : l, k, A(f(p)), A(f(q))] });
      B.push({ kop: ent }, { judul: ['LAPORAN PENGHASILAN KOMPREHENSIF', per, '(dalam rupiah)'] },
        { tabel: { head: [[{ t: 'Uraian' }, { t: 'Akun' }, { t: `${tahun}` }, { t: `${tahun - 1}` }]], rows: [
          { cls: 'grp', cells: [{ v: 'PERUBAHAN ASET NETO TANPA PEMBATASAN DARI PEMBERI SUMBER DAYA', b: true, cs: 4 }] }, { cls: 'grp', cells: [{ v: 'Pendapatan', b: true, cs: 4 }] },
          row('Pendapatan uang kuliah dan pendidikan', '4-11', x => x.pend.kuliah), row('Sumbangan dan hibah tanpa pembatasan', '4-12-001', x => x.pend.sumbangan), row('Pendapatan pemanfaatan aset (sewa, pinjam pakai, KSO)', '4-13', x => x.pend.pemanfaatan), row('Pendapatan lain-lain', '4-14', x => x.pend.lain), row('Aset neto yang dibebaskan dari pembatasan', 'J-10', x => x.pend.pelepasan), row('Jumlah pendapatan', '', x => x.pend.jumlah, true),
          { cls: 'grp', cells: [{ v: 'Beban', b: true, cs: 4 }] },
          row('Beban gaji dan tunjangan', '5-11', x => x.beban.gaji), row('Beban pemeliharaan aset', '5-12-001', x => x.beban.pemeliharaan), row('Beban langganan dan lisensi', '5-12-002', x => x.beban.langganan), row('Beban penyusutan aset tetap', '5-21', x => x.beban.susut), row('Beban amortisasi aset tak berwujud', '5-21-007', x => x.beban.amortisasi), row('Beban umum dan administrasi', '5-31', x => x.beban.umum), row('Jumlah beban', '', x => x.beban.jumlah, true),
          { cls: 'grp', cells: [{ v: 'Pendapatan (beban) nonoperasi', b: true, cs: 4 }] }, row('Laba (rugi) pelepasan aset', '6-11', x => x.nonop.pelepasanAset), row('Rugi aset hilang atau rusak berat', '6-12', x => x.nonop.hilang), row('Rugi penurunan nilai', '6-13', x => x.nonop.penurunan),
          row('SURPLUS (DEFISIT) TANPA PEMBATASAN', '', x => x.surplusTanpa, true),
          { cls: 'grp', cells: [{ v: 'PERUBAHAN ASET NETO DENGAN PEMBATASAN DARI PEMBERI SUMBER DAYA', b: true, cs: 4 }] }, row('Sumbangan dan hibah dengan pembatasan', '4-12-002', x => x.dengan.sumbangan), row('Aset neto yang dibebaskan dari pembatasan', 'J-10', x => x.dengan.pelepasan), row('Kenaikan (penurunan) aset neto dengan pembatasan', '', x => x.dengan.jumlah, true),
          row('PENGHASILAN KOMPREHENSIF LAIN', '', x => x.pkl), row('TOTAL PENGHASILAN KOMPREHENSIF', '', x => x.total, true)], nama: 'Penghasilan komprehensif' } });
      if (jenis === 'paket') B.push({ putus: true });
    }
    if (['paket', 'aset-neto'].includes(jenis)) {
      const p = await K.perubahanAsetNeto(u, d1, d2);
      B.push({ kop: ent }, { judul: ['LAPORAN PERUBAHAN ASET NETO', per, '(dalam rupiah)'] },
        { tabel: { head: [[{ t: 'Uraian' }, { t: 'Tanpa pembatasan' }, { t: 'Dengan pembatasan' }, { t: 'Jumlah' }]], rows: [
          ['Saldo awal ' + tglPanjang(d1), A(p.tanpa.awal), A(p.dengan.awal), A(p.tanpa.awal + p.dengan.awal)],
          ...(p.tanpa.saldoAwalSistem ? [['Saldo awal sistem (pembukaan)', A(p.tanpa.saldoAwalSistem), A(0), A(p.tanpa.saldoAwalSistem)]] : []),
          ['Surplus (defisit) periode berjalan', A(p.tanpa.surplus), A(0), A(p.tanpa.surplus)], ['Sumbangan dengan pembatasan', A(0), A(p.dengan.sumbangan), A(p.dengan.sumbangan)],
          ['Aset neto yang dibebaskan dari pembatasan', A(p.tanpa.pelepasan), A(p.dengan.pelepasan), A(p.tanpa.pelepasan + p.dengan.pelepasan)], ['Penghasilan komprehensif lain', A(0), A(0), A(0)],
          ['Koreksi nilai aset dan koreksi periode lalu (jurnal tercatat)', A(p.tanpa.koreksi), A(0), A(p.tanpa.koreksi)],
          { cells: [{ v: 'Saldo akhir ' + tglPanjang(d2), b: true }, A(p.tanpa.akhir), A(p.dengan.akhir), A(p.tanpa.akhir + p.dengan.akhir)] }], nama: 'Perubahan aset neto' } });
      if (!p.tanpa.cek || !p.dengan.cek) B.push({ teks: 'PERINGATAN: saldo akhir tidak sama dengan saldo awal ditambah perubahan.' });
      if (jenis === 'paket') B.push({ putus: true });
    }
    if (['paket', 'arus-kas'].includes(jenis)) {
      const k = await K.arusKas(u, d1, d2); const L = k.L;
      const row = (l, v, b) => ({ cells: [b ? { v: l, b: true } : l, A(v || 0)] });
      B.push({ kop: ent }, { judul: ['LAPORAN ARUS KAS', per, 'Metode langsung (dalam rupiah)'] },
        { tabel: { head: [[{ t: 'Uraian' }, { t: String(tahun) }]], rows: [
          { cls: 'grp', cells: [{ v: 'ARUS KAS DARI AKTIVITAS OPERASI', b: true, cs: 2 }] }, row('Penerimaan uang kuliah dan pendidikan', L.op.kuliah), row('Penerimaan sumbangan dan pendapatan lain', L.op.sumbangan), row('Penerimaan pemanfaatan aset', L.op.pemanfaatan), row('Pembayaran gaji dan tunjangan', L.op.gaji), row('Pembayaran kepada pemasok dan beban lain', L.op.pemasok), row('Kas bersih dari aktivitas operasi', k.op, true),
          { cls: 'grp', cells: [{ v: 'ARUS KAS DARI AKTIVITAS INVESTASI', b: true, cs: 2 }] }, row('Pembayaran perolehan aset tetap, BDP, dan ATB', L.inv.beli), row('Penerimaan penjualan aset tetap', L.inv.jual), row('Kas bersih dari aktivitas investasi', k.inv, true),
          { cls: 'grp', cells: [{ v: 'ARUS KAS DARI AKTIVITAS PENDANAAN', b: true, cs: 2 }] }, row('Penerimaan (pembayaran) utang jangka panjang', L.fin.utang), row('Penerimaan sumbangan terikat jangka panjang', L.fin.terikat), row('Kas bersih dari aktivitas pendanaan', k.fin, true),
          row('KENAIKAN (PENURUNAN) BERSIH KAS DAN SETARA KAS', k.naik, true), row('Kas dan setara kas awal periode', k.kasAwal), row('KAS DAN SETARA KAS AKHIR PERIODE', k.kasAkhir, true)], nama: 'Arus kas' } },
        { sub: 'Rekonsiliasi perubahan aset neto ke kas bersih dari aktivitas operasi (metode tidak langsung)' },
        { tabel: { head: [[{ t: 'Uraian' }, { t: String(tahun) }]], rows: [row('Perubahan aset neto (total penghasilan komprehensif)', k.ind.perubahan), row('Penyesuaian: beban penyusutan dan amortisasi', k.ind.susut), row('Penyesuaian: rugi (laba) pelepasan, kehilangan, penurunan nilai aset', k.ind.pelepasan), row('Penyesuaian: pendapatan hibah dan kerja sama aset nonkas', k.ind.nonkas), row('Penyesuaian: sumbangan terikat (pendanaan)', k.ind.terikat), row('Kenaikan piutang, persediaan, dan biaya dibayar di muka', k.ind.wca), row('Kenaikan utang usaha, akrual, dan pendapatan diterima di muka', k.ind.wcl), ...(Math.abs(k.ind.selisih) >= 1 ? [row('Selisih klasifikasi (perlu ditelusuri)', k.ind.selisih)] : []), row('Kas bersih dari aktivitas operasi', k.op, true)], nama: 'Rekonsiliasi arus kas' } });
      if (!k.cek) B.push({ teks: 'PERINGATAN: kas akhir tidak sama dengan saldo kas dan bank di Laporan Posisi Keuangan.' });
      if (jenis === 'paket') B.push({ putus: true });
    }
    if (['paket', 'catatan'].includes(jenis)) {
      const ra = await K.rincianAsetTetap(u, d1, d2); const c = await ref.load(); const kh = c.kh;
      const saved = await db.one('SELECT isi FROM laporan_keuangan WHERE unit_id IS NOT DISTINCT FROM $1 AND tahun=$2 AND bulan_akhir=$3', [u ? (await ref.unitKode(u)).id : null, tahun, bulan]);
      const terikat = await db.all("SELECT s.*, a.nomor_aset FROM sumbangan_terikat s LEFT JOIN aset a ON a.id=s.aset_id JOIN unit_kerja un ON un.id=s.unit_id WHERE " + LP.lingkup(u, 'un', []).replace(/\$\d+/g, (m) => m), u ? [u, u + '.%'] : []);
      const pb4 = [d2]; const cb4 = LP.lingkup(u, 'un', pb4);
      const bdp = await db.all(`SELECT min(tx.nomor_aset) nomor_aset, a.nama, max(b.nilai_kontrak) nilai_kontrak, sum(CASE WHEN tx.arah='tambah' THEN tx.nilai ELSE -tx.nilai END) harga_perolehan
        FROM transaksi_aset tx JOIN klasifikasi_aset k ON k.id=tx.klasifikasi_id JOIN aset a ON a.id=tx.aset_id LEFT JOIN aset_bdp b ON b.aset_id=a.id JOIN unit_kerja un ON un.id=tx.unit_id
        WHERE k.golongan=4 AND tx.tanggal <= $1 AND ${cb4} GROUP BY a.id, a.nama HAVING sum(CASE WHEN tx.arah='tambah' THEN tx.nilai ELSE -tx.nilai END) > 0 ORDER BY 1`, pb4);
      B.push({ kop: ent }, { judul: ['CATATAN ATAS LAPORAN KEUANGAN', per] },
        { sub: '1. Gambaran umum' }, { teks: `${ent} adalah ${!u ? 'Yayasan Pendidikan Islam Ibn Khaldun Bogor beserta seluruh unit kerja di bawahnya' : 'unit di bawah Yayasan Pendidikan Islam Ibn Khaldun Bogor'}. Laporan ini disusun dari aplikasi pengelolaan aset tetap dan modul akuntansinya.` },
        { sub: '2. Kebijakan akuntansi' }, { teks: 'Laporan keuangan disusun sebagai entitas berorientasi nirlaba dengan pemisahan aset neto tanpa dan dengan pembatasan dari pemberi sumber daya (asumsi penerapan ISAK 35; perlu dikonfirmasi akuntan/auditor). Basis akrual dan biaya historis.' },
        { teks: `Aset tetap dicatat sebesar harga perolehan; aset hibah sebesar nilai wajar. Batas kapitalisasi: peralatan dan mesin Rp${rp(await ref.paramNum('batas_kapitalisasi_peralatan'))}, gedung dan bangunan Rp${rp(await ref.paramNum('batas_kapitalisasi_bangunan'))}, aset tetap lainnya Rp${rp(await ref.paramNum('batas_kapitalisasi_lainnya'))}, aset tak berwujud Rp${rp(await ref.paramNum('batas_kapitalisasi_atb'))}. Pengeluaran setelah perolehan yang menambah masa manfaat, kapasitas, mutu, atau kinerja dikapitalisasi; selainnya dibebankan.` },
        { teks: 'Penyusutan dan amortisasi memakai metode garis lurus berdasarkan masa manfaat yang ditetapkan per aset, dimulai bulan berikutnya setelah perolehan. Tanah dan bangunan dalam pengerjaan tidak disusutkan. Masa manfaat acuan (Peraturan Menteri Keuangan Nomor 96/PMK.03/2009): ' + kh.map(x => `${x.nama} ${x.masa_manfaat_tahun} tahun (${num(x.tarif_garis_lurus)}%)`).join('; ') + '.' },
        { sub: '3. Rincian aset tetap dan aset tak berwujud' },
        { tabel: { head: [[{ t: 'Golongan', rs: 2 }, { t: 'Harga perolehan', cs: 5 }, { t: 'Akumulasi penyusutan / amortisasi', cs: 5 }, { t: 'Nilai buku', rs: 2 }], [{ t: 'Saldo awal' }, { t: 'Penambahan' }, { t: 'Pengurangan' }, { t: 'Transfer / reklasifikasi' }, { t: 'Saldo akhir' }, { t: 'Saldo awal' }, { t: 'Beban periode' }, { t: 'Pengurangan' }, { t: 'Transfer' }, { t: 'Saldo akhir' }]],
          rows: ra.rows.map(x => [`${x.golongan} ${x.nama}`, x.awal, x.tambah, -x.kurang, x.transfer, x.akhir, x.akumAwal, x.beban, x.akumKurang, x.akumTransfer, x.akumAkhir, x.akhir - x.akumAkhir]),
          foot: [['Jumlah'].concat(['awal', 'tambah', 'kurang', 'transfer', 'akhir', 'akumAwal', 'beban', 'akumKurang', 'akumTransfer', 'akumAkhir'].map(f => ra.rows.reduce((t, x) => t + (f === 'kurang' ? -x[f] : x[f]), 0))).concat([ra.rows.reduce((t, x) => t + x.akhir - x.akumAkhir, 0)])], cls: 'kecil', nama: 'Rincian aset tetap' } },
        { teks: 'Saldo harga perolehan di atas sama dengan akun aset di buku besar setelah rekonsiliasi semester (lihat Hasil Rekonsiliasi).' },
        { sub: '4. Aset neto dengan pembatasan' }, { tabel: { head: [[{ t: 'Pemberi' }, { t: 'Tanggal' }, { t: 'Aset' }, { t: 'Syarat' }, { t: 'Jumlah' }, { t: 'Sudah dilepas' }, { t: 'Sisa' }]], rows: terikat.map(s => [s.pemberi, tgl(s.tanggal), s.nomor_aset || '-', s.syarat, Number(s.jumlah), Number(s.dilepas), Number(s.jumlah) - Number(s.dilepas)]), nama: 'Terikat', kosong: 'Tidak ada' } },
        { sub: '5. Komitmen' }, { tabel: { head: [[{ t: 'Pekerjaan' }, { t: 'Nilai kontrak' }, { t: 'Realisasi' }, { t: 'Sisa komitmen' }]], rows: bdp.map(b => [`${b.nomor_aset} ${b.nama}`, Number(b.nilai_kontrak), Number(b.harga_perolehan), Number(b.nilai_kontrak) - Number(b.harga_perolehan)]), nama: 'Komitmen', kosong: 'Tidak ada bangunan dalam pengerjaan' } },
        { sub: '6. Catatan tambahan' }, { teks: (saved && saved.isi && saved.isi.catatan) || 'Belum ada catatan tambahan dari akuntan.' });
    }
    const pengesah = await (async () => {
      const q = (peran, kode) => db.one(`SELECT p.nama_lengkap nama, coalesce(pp.keterangan, pr.nama) jabatan FROM pengguna_peran pp JOIN pengguna p ON p.id=pp.pengguna_id JOIN peran pr ON pr.kode=pp.peran_kode LEFT JOIN unit_kerja un ON un.id=pp.unit_id
        WHERE pp.peran_kode=$1 AND p.status='aktif' AND ($2::text IS NULL OR un.kode=$2) ORDER BY pp.berlaku_dari LIMIT 1`, [peran, kode]);
      if (!u) return (await q('A1', null)) || { jabatan: 'Ketua Pengurus Yayasan' };
      if (u === '1') return (await q('A3', null)) || { jabatan: 'Rektor' };
      const sub = u.includes('.') ? u : ((await ref.subUnits(u))[0] || {}).kode;
      return (await q('A5', sub)) || { jabatan: 'Pimpinan unit' };
    })();
    B.push({ ttd: { kiri: { atas: 'Disahkan oleh,', jabatan: pengesah.jabatan, nama: pengesah.nama || '' }, kanan: { atas: `${await ref.param('kota_tanda_tangan', 'Bogor')}, ${tglPanjang(today())}`, jabatan: 'Kepala Unit Akuntansi Keuangan', nama: (await db.one("SELECT p.nama_lengkap FROM pengguna p JOIN pengguna_peran pp ON pp.pengguna_id=p.id WHERE pp.peran_kode='A16' LIMIT 1") || {}).nama_lengkap } } });
    R.send(ctx, `Laporan keuangan ${jenis} ${u || 'Yayasan'} ${tahun}`, B, { back: '/akuntansi/laporan', filters: h`<form class="inline">${select('unit', await unitOpsi(ctx), u || '')}${input('tahun', tahun, 'type="number" style="width:5em"')}${input('bulan', bulan, 'type="number" min="1" max="12" style="width:4em"')}<input type="hidden" name="lap" value="${jenis}"><button class="btn sm">Tampilkan</button></form>` });
  }, { roles: ['A10', 'A16', 'A14', 'A15', 'A1', 'A3'] });

  /* ------------------------------------------------ anggaran dan realisasi (UC-43) */
  r.get('/akuntansi/anggaran', async ctx => {
    const u = ctx.query.unit === undefined ? '1' : ctx.query.unit || null; const tahun = Number(ctx.query.tahun || today().slice(0, 4));
    const rows = await K.anggaranRealisasi(u, tahun);
    const B = [{ judul: ['LAPORAN ANGGARAN DAN REALISASI', `Tahun ${tahun}`] }, { kv: [['Entitas', await judulUnit(u)]] },
      { tabel: { head: [[{ t: 'Akun' }, { t: 'Nama' }, { t: 'Anggaran' }, { t: 'Realisasi' }, { t: 'Sisa' }, { t: '% realisasi' }]], rows: rows.map(x => [x.akun, x.nama, x.anggaran, x.realisasi, x.sisa, x.persen === null ? '-' : { v: x.persen, dec: 1 }]), nama: 'Anggaran' } },
      { teks: 'Realisasi pendapatan/beban dari buku besar; realisasi belanja modal (akun 1-2x) dari jurnal perolehan aset J-01, J-02, J-03, J-05, J-19, J-20.' }];
    if (ctx.query.cetak) return R.send(ctx, 'Anggaran ' + tahun, B, { back: '/akuntansi/anggaran' });
    const tabel = await daftar(ctx, {
      judul: 'Laporan Anggaran dan Realisasi Tahun ' + tahun, sub: ['Entitas: ' + await judulUnit(u)], data: rows, per: 50, jumlah: ['anggaran', 'realisasi', 'sisa'],
      kolom: [{ t: 'Akun', k: 'akun' }, { t: 'Nama', k: 'nama' }, { t: 'Anggaran (Rp)', k: 'anggaran', uang: true }, { t: 'Realisasi (Rp)', k: 'realisasi', uang: true }, { t: 'Sisa (Rp)', k: 'sisa', uang: true },
        { t: '% realisasi', k: 'persen', angka: true, dec: 1, f: x => (x.persen === null ? '-' : num(x.persen, 1)) }],
    });
    if (!tabel) return;
    const units = await U.subUnitOptions(ctx);
    ctx.page('Anggaran dan realisasi', h`<form class="filters">${select('unit', await unitOpsi(ctx), u || '')}${input('tahun', tahun, 'type="number" style="width:6em"')}<button class="btn">Tampilkan</button> <a class="btn" target="_blank" href="?unit=${u || ''}&tahun=${tahun}&cetak=1">Cetak</a></form>
      ${tabel}<p class="muted small">Realisasi pendapatan/beban dari buku besar; realisasi belanja modal (akun 1-2x) dari jurnal perolehan aset J-01, J-02, J-03, J-05, J-19, J-20.</p>
      ${ctx.user.has('A10') ? h`<div class="card narrow"><h3>Isi atau ubah anggaran</h3>${form(ctx, '/akuntansi/anggaran', h`${field('Sub unit', select('unit_id', units, ''))}${field('Tahun', input('tahun', tahun, 'type="number"'))}${field('Akun', select('akun', await akunOpsi(), '5-11-001'))}${field('Jumlah (Rp)', input('jumlah', '', 'type="number" step="0.01" required'))}<button class="btn primary">Simpan</button>`)}</div>` : ''}`);
  }, { roles: ['A10', 'A16', 'A14', 'A15', 'A3'] });
  r.post('/akuntansi/anggaran', async ctx => {
    await db.tx(async t => { await t.query('INSERT INTO anggaran (tahun, unit_id, akun_kode, jumlah, dibuat_oleh) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tahun, unit_id, akun_kode) DO UPDATE SET jumlah=EXCLUDED.jumlah', [Number(ctx.body.tahun), ctx.body.unit_id, ctx.body.akun, Number(ctx.body.jumlah), ctx.user.id]); await audit.log(t, ctx.who(), 'ubah', 'anggaran', `${ctx.body.tahun}/${ctx.body.akun}`, `Anggaran ${ctx.body.akun} ${ctx.body.tahun} Rp${rp(ctx.body.jumlah)}`, null, ctx.body); });
    ctx.flash('ok', 'Anggaran disimpan.'); ctx.back('/akuntansi/anggaran');
  }, { roles: ['A10'] });

  /* ------------------------------------------------ periode (UC-39) */
  r.get('/akuntansi/periode', async ctx => {
    const tabel = await daftar(ctx, {
      judul: 'Daftar Periode Akuntansi', per: 20, jumlah: ['n', 'menunggu'],
      sql: `SELECT p.kode, p.status, p.alasan_buka_kunci, u.nama_lengkap, (SELECT count(*) FROM jurnal j WHERE j.periode_kode=p.kode AND j.status='menunggu') menunggu, (SELECT count(*) FROM jurnal j WHERE j.periode_kode=p.kode) n FROM periode_akuntansi p LEFT JOIN pengguna u ON u.id=p.dikunci_oleh WHERE p.kode <= to_char(current_date + 31, 'YYYY-MM')`, urut: 'kode DESC',
      kolom: [{ t: 'Periode', k: 'kode' }, { t: 'Jurnal', k: 'n', angka: true }, { t: 'Menunggu', k: 'menunggu', angka: true }, { t: 'Status', k: 'status', f: p => badge(p.status), x: p => p.status },
        { t: 'Dikunci oleh', k: 'nama_lengkap', f: p => h`${p.nama_lengkap || ''} ${p.alasan_buka_kunci ? h`<small>(dibuka: ${p.alasan_buka_kunci})</small>` : ''}`, x: p => (p.nama_lengkap || '') + (p.alasan_buka_kunci ? ` (dibuka: ${p.alasan_buka_kunci})` : '') },
        { t: '', ekspor: false, f: p => (ctx.user.has('A16') ? (p.status === 'terbuka' ? button(ctx, `/akuntansi/periode/${p.kode}/kunci`, 'Kunci', { cls: 'btn xs', confirm: Number(p.menunggu) ? 'Masih ada jurnal menunggu; tetap kunci?' : null }) : form(ctx, `/akuntansi/periode/${p.kode}/buka`, h`${input('alasan', '', 'placeholder="alasan buka kunci" required')}<button class="btn xs">Buka</button>`, { cls: 'inline' })) : '') }],
    });
    if (!tabel) return;
    ctx.page('Periode akuntansi', h`<p class="muted">Periode terkunci tidak menerima jurnal baru maupun posting. Kunci periode setelah rekonsiliasi; buka kunci hanya dengan alasan (tercatat di log audit).</p>${tabel}`);
  }, { roles: ['A10', 'A16', 'A15'] });
  r.post('/akuntansi/periode/:kode/kunci', async ctx => { await db.tx(async t => { await t.query("UPDATE periode_akuntansi SET status='terkunci', dikunci_oleh=$2, dikunci_pada=now() WHERE kode=$1", [ctx.params.kode, ctx.user.id]); await audit.log(t, ctx.who(), 'kunci', 'periode_akuntansi', ctx.params.kode, 'Kunci periode ' + ctx.params.kode, null, null); }); ctx.flash('ok', 'Periode dikunci.'); ctx.redirect('/akuntansi/periode'); }, { roles: ['A16'] });
  r.post('/akuntansi/periode/:kode/buka', async ctx => { await db.tx(async t => { await t.query("UPDATE periode_akuntansi SET status='terbuka', alasan_buka_kunci=$2 WHERE kode=$1", [ctx.params.kode, ctx.body.alasan]); await audit.log(t, ctx.who(), 'buka_kunci', 'periode_akuntansi', ctx.params.kode, 'Buka kunci periode ' + ctx.params.kode + ': ' + ctx.body.alasan, null, null); }); ctx.flash('ok', 'Periode dibuka.'); ctx.redirect('/akuntansi/periode'); }, { roles: ['A16'] });
};
