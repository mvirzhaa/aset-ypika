'use strict';
/* Administrasi (A15): pengguna dan peran, Masuk sebagai, unit dan ruangan, klasifikasi, parameter dan akun, log audit (UC-01 s.d. UC-04, UC-30, UC-31, UC-35). */
const crypto = require('crypto');
const db = require('../db');
const ref = require('../services/ref');
const auth = require('../core/auth');
const audit = require('../core/audit');
const { HttpError } = require('../core/http');
const U = require('./_util');
const { h, raw, num, rp, tgl, waktu, select, input, field, form, button, badge, pager, today, esc } = require('../core/html');

const ADM = ['A15'];
async function peranOpsi() { return (await db.all('SELECT kode, nama FROM peran ORDER BY length(kode), kode')).map(r => [r.kode, `${r.kode} ${r.nama}`]); }
async function unitSemua() { const c = await ref.load(); return [['', '(seluruh Yayasan / tidak dibatasi)']].concat(c.units.map(u => [u.id, `${'  '.repeat(u.tingkat - 1)}${u.kode} ${u.nama}`])); }

module.exports = (r) => {
  /* ------------------------------------------------ pengguna */
  r.get('/admin/pengguna', async ctx => {
    const q = ctx.query; const p = []; const w = ['TRUE'];
    if (q.q) { p.push('%' + q.q + '%'); w.push(`(p.nama_lengkap ILIKE $${p.length} OR p.email ILIKE $${p.length} OR p.jabatan ILIKE $${p.length})`); }
    if (q.peran) { p.push(q.peran); w.push(`EXISTS (SELECT 1 FROM pengguna_peran x WHERE x.pengguna_id=p.id AND x.peran_kode=$${p.length})`); }
    if (q.unit) { p.push(q.unit); p.push(q.unit + '.%'); w.push(`EXISTS (SELECT 1 FROM pengguna_peran x JOIN unit_kerja ux ON ux.id=x.unit_id WHERE x.pengguna_id=p.id AND (ux.kode=$${p.length - 1} OR ux.kode LIKE $${p.length}))`); }
    const rows = await db.all(`SELECT p.*, u.kode unit_kode, (SELECT string_agg(x.peran_kode || coalesce(' ' || ux.kode, ''), ', ' ORDER BY length(x.peran_kode), x.peran_kode) FROM pengguna_peran x LEFT JOIN unit_kerja ux ON ux.id=x.unit_id WHERE x.pengguna_id=p.id) peran
      FROM pengguna p LEFT JOIN unit_kerja u ON u.id=p.unit_id WHERE ${w.join(' AND ')} ORDER BY u.kode NULLS FIRST, p.nama_lengkap`, p);
    const c = await ref.load();
    ctx.page('Pengguna dan peran', h`<form class="filters">${input('q', q.q, 'placeholder="nama, surel, jabatan"')}${select('peran', [['', 'Semua peran']].concat(await peranOpsi()), q.peran)}${select('unit', [['', 'Semua unit']].concat(c.units.filter(u => u.tingkat <= 2).map(u => [u.kode, `${u.kode} ${u.nama}`])), q.unit)}<button class="btn">Saring</button> <a class="btn primary" href="/admin/pengguna/baru">+ Pengguna</a></form>
      <p class="muted">Setiap unit memiliki aktor pengelola aset: pimpinan unit (A5), Kepala TU sebagai Pengelola Aset Tetap (A7) dan Penanggung Jawab Ruangan (A8), serta unit pemakai (A9: program studi dan Wakil Dekan II). Peran bertanda unit hanya berlaku pada unit tersebut dan unit di bawahnya.</p>
      ${U.h`<table class="data compact"><thead><tr><th>Nama</th><th>Surel</th><th>Jabatan</th><th>Unit</th><th>Peran (unit)</th><th>Status</th><th>Terakhir masuk</th><th></th></tr></thead><tbody>
      ${rows.map(x => h`<tr><td><a href="/admin/pengguna/${x.id}">${x.nama_lengkap}</a></td><td>${x.email}</td><td>${x.jabatan || ''}</td><td>${x.unit_kode || ''}</td><td><small>${x.peran || '-'}</small></td><td>${badge(x.status)}</td><td>${waktu(x.terakhir_masuk)}</td>
        <td>${x.id !== ctx.user.id && !(x.peran || '').includes('A15') && x.status === 'aktif' ? form(ctx, '/masuk-sebagai', h`<input type="hidden" name="pengguna_id" value="${x.id}">${input('alasan', '', 'placeholder="alasan Masuk sebagai" required minlength="10" style="width:12em"')}<button class="btn xs">Masuk sebagai</button>`, { cls: 'inline' }) : ''}</td></tr>`)}</tbody></table>`}`);
  }, { roles: ADM });
  const formPengguna = async (ctx, x) => {
    const roles = x.id ? await db.all('SELECT pp.*, u.kode, u.nama unit_nama FROM pengguna_peran pp LEFT JOIN unit_kerja u ON u.id=pp.unit_id WHERE pengguna_id=$1 ORDER BY length(peran_kode), peran_kode', [x.id]) : [];
    const sesi = x.id ? await db.all('SELECT s.*, a.nama_lengkap admin FROM sesi_masuk_sebagai s JOIN pengguna a ON a.id=s.admin_id WHERE s.pengguna_target_id=$1 ORDER BY s.mulai DESC LIMIT 10', [x.id]) : [];
    return h`<div class="grid2"><div class="card">${form(ctx, x.id ? `/admin/pengguna/${x.id}` : '/admin/pengguna', h`
      ${field('Nama lengkap', input('nama_lengkap', x.nama_lengkap, 'required'))}${field('Surel (untuk masuk)', input('email', x.email, 'type="email" required'))}${field('NIP / nomor pegawai', input('nip_pegawai', x.nip_pegawai))}
      ${field('Jabatan', input('jabatan', x.jabatan))}${field('Unit asal', select('unit_id', await unitSemua(), x.unit_id))}${x.id ? field('Status', select('status', [['aktif', 'Aktif'], ['nonaktif', 'Nonaktif']], x.status)) : ''}
      ${field(x.id ? 'Setel ulang kata sandi (kosongkan bila tidak diubah)' : 'Kata sandi awal', raw(`<input type="password" name="password" ${x.id ? '' : 'required'} minlength="8" autocomplete="new-password">`), 'Pengguna diminta mengganti kata sandi saat masuk pertama.')}
      <button class="btn primary">Simpan</button>`)}</div>
      ${x.id ? h`<div class="card"><h3>Peran</h3><table class="data compact">${roles.map(rl => h`<tr><td><b>${rl.peran_kode}</b></td><td>${rl.kode ? `${rl.kode} ${rl.unit_nama}` : 'seluruh Yayasan'}</td><td>${rl.keterangan || ''}</td><td>${tgl(rl.berlaku_dari)}${rl.berlaku_sampai ? ' s.d. ' + tgl(rl.berlaku_sampai) : ''}</td><td>${button(ctx, `/admin/pengguna/${x.id}/peran/${rl.id}/hapus`, 'Cabut', { cls: 'btn xs danger', confirm: 'Cabut peran ini?' })}</td></tr>`)}</table>
        ${form(ctx, `/admin/pengguna/${x.id}/peran`, h`${field('Peran', select('peran_kode', await peranOpsi(), 'A7'))}${field('Unit (batas lingkup)', select('unit_id', await unitSemua(), x.unit_id))}${field('Keterangan (misal Kepala TU FEB)', input('keterangan', ''))}<button class="btn">Tambah peran</button>`)}
        <h3>Riwayat Masuk sebagai terhadap pengguna ini</h3>${sesi.length ? h`<ul class="log">${sesi.map(s => h`<li>${waktu(s.mulai)} oleh ${s.admin}: ${s.alasan} (${s.status})</li>`)}</ul>` : h`<p class="muted">Belum pernah.</p>`}</div>` : ''}</div>`;
  };
  r.get('/admin/pengguna/baru', async ctx => ctx.page('Pengguna baru', await formPengguna(ctx, {}), { crumbs: [['Pengguna', '/admin/pengguna'], ['Baru']] }), { roles: ADM });
  r.get('/admin/pengguna/:id', async ctx => { const x = await db.one('SELECT * FROM pengguna WHERE id=$1', [ctx.params.id]); if (!x) throw new HttpError(404, 'Tidak ditemukan'); ctx.page(x.nama_lengkap, await formPengguna(ctx, x), { crumbs: [['Pengguna', '/admin/pengguna'], [x.nama_lengkap]] }); }, { roles: ADM });
  r.post('/admin/pengguna', async ctx => {
    const b = ctx.body; const e = auth.passwordProblem(b.password || ''); if (e) throw U.uerr(e);
    const x = await db.tx(async t => { const n = await t.one('INSERT INTO pengguna (email, nama_lengkap, nip_pegawai, jabatan, unit_id, kata_sandi_hash, harus_ganti_sandi, dibuat_oleh) VALUES (lower($1),$2,$3,$4,$5,$6,true,$7) RETURNING *', [b.email.trim(), b.nama_lengkap, b.nip_pegawai || null, b.jabatan || null, b.unit_id || null, auth.hashPassword(b.password), ctx.user.id]); await audit.log(t, ctx.who(), 'tambah', 'pengguna', n.id, 'Tambah pengguna ' + n.email, null, { email: n.email, nama: n.nama_lengkap }); return n; });
    ctx.flash('ok', 'Pengguna dibuat. Tambahkan perannya.'); ctx.redirect('/admin/pengguna/' + x.id);
  }, { roles: ADM });
  r.post('/admin/pengguna/:id', async ctx => {
    const b = ctx.body; const old = await db.one('SELECT * FROM pengguna WHERE id=$1', [ctx.params.id]);
    if (b.password) { const e = auth.passwordProblem(b.password); if (e) throw U.uerr(e); }
    await db.tx(async t => {
      await t.query('UPDATE pengguna SET email=lower($2), nama_lengkap=$3, nip_pegawai=$4, jabatan=$5, unit_id=$6, status=$7, diubah_pada=now(), diubah_oleh=$8 WHERE id=$1', [old.id, b.email.trim(), b.nama_lengkap, b.nip_pegawai || null, b.jabatan || null, b.unit_id || null, b.status || 'aktif', ctx.user.id]);
      if (b.password) { await t.query('UPDATE pengguna SET kata_sandi_hash=$2, harus_ganti_sandi=true, gagal_masuk=0, terkunci_sampai=NULL WHERE id=$1', [old.id, auth.hashPassword(b.password)]); await t.query("DELETE FROM sesi WHERE data->>'user_id' = $1", [old.id]); }
      if (b.status === 'nonaktif') await t.query("DELETE FROM sesi WHERE data->>'user_id' = $1", [old.id]);
      await audit.log(t, ctx.who(), 'ubah', 'pengguna', old.id, 'Ubah pengguna ' + old.email + (b.password ? ' (setel ulang kata sandi)' : ''), { email: old.email, jabatan: old.jabatan, status: old.status }, { email: b.email, jabatan: b.jabatan, status: b.status });
    });
    ctx.flash('ok', 'Pengguna diperbarui.'); ctx.redirect('/admin/pengguna/' + old.id);
  }, { roles: ADM });
  r.post('/admin/pengguna/:id/peran', async ctx => {
    await db.tx(async t => { const x = await t.one('INSERT INTO pengguna_peran (pengguna_id, peran_kode, unit_id, keterangan, dibuat_oleh) VALUES ($1,$2,$3,$4,$5) RETURNING *', [ctx.params.id, ctx.body.peran_kode, ctx.body.unit_id || null, ctx.body.keterangan || null, ctx.user.id]); await audit.log(t, ctx.who(), 'tambah_peran', 'pengguna', ctx.params.id, `Beri peran ${x.peran_kode}`, null, x); });
    ctx.flash('ok', 'Peran ditambahkan.'); ctx.redirect('/admin/pengguna/' + ctx.params.id);
  }, { roles: ADM });
  r.post('/admin/pengguna/:id/peran/:pid/hapus', async ctx => {
    await db.tx(async t => { const x = await t.one('DELETE FROM pengguna_peran WHERE id=$1 AND pengguna_id=$2 RETURNING *', [ctx.params.pid, ctx.params.id]); if (x && x.peran_kode === 'A15' && x.pengguna_id === ctx.user.id) throw U.uerr('Tidak dapat mencabut peran Administrator dari diri sendiri.'); await audit.log(t, ctx.who(), 'cabut_peran', 'pengguna', ctx.params.id, `Cabut peran ${x && x.peran_kode}`, x, null); });
    ctx.flash('ok', 'Peran dicabut.'); ctx.redirect('/admin/pengguna/' + ctx.params.id);
  }, { roles: ADM });

  /* ------------------------------------------------ unit dan ruangan */
  r.get('/admin/unit', async ctx => {
    const c = await ref.load();
    const pj = (await db.all("SELECT DISTINCT p.id, p.nama_lengkap, uk.kode FROM pengguna p JOIN pengguna_peran pp ON pp.pengguna_id=p.id LEFT JOIN unit_kerja uk ON uk.id=pp.unit_id WHERE pp.peran_kode IN ('A8','A5','A7') ORDER BY 2"));
    const rooms = await db.all('SELECT r.*, u.kode unit_kode, p1.nama_lengkap pj, p2.nama_lengkap atasan FROM ruangan r JOIN unit_kerja u ON u.id=r.unit_id LEFT JOIN pengguna p1 ON p1.id=r.penanggung_jawab_id LEFT JOIN pengguna p2 ON p2.id=r.atasan_id ORDER BY u.kode, r.kode_ruangan');
    const aktor = await db.all("SELECT uk.kode, pp.peran_kode, p.nama_lengkap FROM pengguna_peran pp JOIN pengguna p ON p.id=pp.pengguna_id JOIN unit_kerja uk ON uk.id=pp.unit_id WHERE pp.peran_kode IN ('A5','A7','A8','A9') ORDER BY uk.kode, pp.peran_kode");
    const ak = {}; for (const a of aktor) (ak[a.kode] = ak[a.kode] || []).push(`${a.peran_kode}: ${a.nama_lengkap}`);
    ctx.page('Unit kerja dan ruangan', h`<p class="muted">Kode lokasi tiga digit (digit pertama unit kerja, digit kedua dan ketiga sub unit) dipakai dalam nomor aset. Program studi / bagian adalah unit pemakai di bawah sub unit. Perubahan kode lokasi tidak mengubah nomor aset yang sudah terbit.</p>
      ${U.h`<table class="data compact"><thead><tr><th>Kode</th><th>Nama</th><th>Singkatan</th><th>Jenis</th><th>Aktor pengelola aset</th><th>Status</th></tr></thead><tbody>
      ${c.units.map(u => h`<tr class="t${u.tingkat}"><td>${u.kode}</td><td>${'  '.repeat(u.tingkat - 1)}${u.nama}</td><td>${u.singkatan || ''}</td><td>${u.jenis}</td><td><small>${(ak[u.kode] || []).join('; ')}</small></td><td>${u.aktif ? 'aktif' : 'nonaktif'}</td></tr>`)}</tbody></table>`}
      <div class="grid2"><div class="card"><h3>Tambah unit</h3>${form(ctx, '/admin/unit', h`${field('Induk', select('induk_id', c.units.filter(u => u.tingkat <= 2).map(u => [u.id, `${u.kode} ${u.nama}`]), ''))}${field('Kode (sub unit: kode lokasi 3 digit, mis. 1.15; program studi: 1.08.03)', input('kode', '', 'required'))}${field('Nama', input('nama', '', 'required'))}${field('Singkatan', input('singkatan', ''))}
        ${field('Jenis', select('jenis', ['fakultas', 'pascasarjana', 'biro', 'lembaga', 'kantor', 'perpustakaan', 'rektorat', 'sekretariat', 'pesantren', 'masjid', 'panti', 'prodi', 'bagian', 'universitas', 'yayasan'].map(x => [x, x]), 'prodi'))}<button class="btn primary">Simpan</button>`)}</div>
      <div class="card"><h3>Tambah ruangan</h3>${form(ctx, '/admin/ruangan', h`${field('Sub unit', select('unit_id', c.units.filter(u => u.tingkat === 2).map(u => [u.id, `${u.kode} ${u.nama}`]), ''))}${field('Kode ruangan', input('kode_ruangan', '', 'required'))}${field('Nama ruangan', input('nama', '', 'required'))}${field('Gedung', input('gedung', ''))}${field('Lantai', input('lantai', ''))}
        ${field('Penanggung jawab ruangan (A8)', select('penanggung_jawab_id', [['', '-']].concat(pj.map(x => [x.id, `${x.nama_lengkap} ${x.kode || ''}`])), ''))}${field('Atasan langsung', select('atasan_id', [['', '-']].concat(pj.map(x => [x.id, `${x.nama_lengkap} ${x.kode || ''}`])), ''))}<button class="btn primary">Simpan</button>`)}</div></div>
      <h2>Ruangan</h2>${U.h`<table class="data compact"><thead><tr><th>Kode</th><th>Nama</th><th>Sub unit</th><th>Gedung / lantai</th><th>Penanggung jawab</th><th>Atasan</th></tr></thead><tbody>${rooms.map(x => h`<tr><td>${x.kode_ruangan}</td><td>${x.nama}</td><td>${x.unit_kode}</td><td>${x.gedung || ''} ${x.lantai || ''}</td><td>${x.pj || ''}</td><td>${x.atasan || ''}</td></tr>`)}</tbody></table>`}`);
  }, { roles: ADM });
  r.post('/admin/unit', async ctx => {
    const b = ctx.body; const ind = await ref.unit(b.induk_id); const tingkat = ind.tingkat + 1;
    if (tingkat === 2 && !/^\d\.\d\d$/.test(b.kode)) throw U.uerr('Kode lokasi sub unit harus berbentuk 1 digit, titik, 2 digit (mis. 1.15).');
    if (!b.kode.startsWith(ind.kode + '.')) throw U.uerr('Kode harus diawali kode induk ' + ind.kode + '.');
    await db.tx(async t => { const x = await t.one('INSERT INTO unit_kerja (kode, kode_lokasi, nama, singkatan, jenis, induk_id, tingkat, dibuat_oleh) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *', [b.kode, tingkat === 2 ? b.kode : null, b.nama, b.singkatan || null, b.jenis, ind.id, tingkat, ctx.user.id]); await audit.log(t, ctx.who(), 'tambah', 'unit_kerja', x.id, 'Tambah unit ' + x.kode + ' ' + x.nama, null, x); });
    ref.clear(); ctx.flash('ok', 'Unit ditambahkan.'); ctx.redirect('/admin/unit');
  }, { roles: ADM });
  r.post('/admin/ruangan', async ctx => {
    const b = ctx.body;
    await db.tx(async t => { const x = await t.one('INSERT INTO ruangan (unit_id, kode_ruangan, nama, gedung, lantai, penanggung_jawab_id, atasan_id, dibuat_oleh) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *', [b.unit_id, b.kode_ruangan, b.nama, b.gedung || null, b.lantai || null, b.penanggung_jawab_id || null, b.atasan_id || null, ctx.user.id]); await audit.log(t, ctx.who(), 'tambah', 'ruangan', x.id, 'Tambah ruangan ' + x.kode_ruangan, null, x); });
    ctx.flash('ok', 'Ruangan ditambahkan.'); ctx.redirect('/admin/unit');
  }, { roles: ADM });

  /* ------------------------------------------------ klasifikasi */
  r.get('/admin/klasifikasi', async ctx => {
    const c = await ref.load(); const kh = [['', '(tidak disusutkan)']].concat(c.kh.map(k => [k.id, `${k.nama} (${k.masa_manfaat_tahun} th)`]));
    const pakai = Object.fromEntries((await db.all('SELECT klasifikasi_id, count(*) n FROM aset GROUP BY 1')).map(x => [x.klasifikasi_id, Number(x.n)]));
    ctx.page('Klasifikasi aset', h`<p class="muted">Golongan, kelompok, dan sub kelompok (Appendix 1). Kode sub kelompok dapat ditambah atau diubah dengan Peraturan Yayasan; kode ganda pada draft (2.07.01, 2.08.01, 3.05.01) sudah dibedakan menjadi 2.07.02, 2.08.02, 3.05.02. Golongan 7 dan 8 untuk aset tak berwujud adalah usulan.</p>
      ${U.h`<table class="data compact"><thead><tr><th>Kode</th><th>5 digit</th><th>Nama</th><th>Satuan</th><th>Kelompok harta</th><th>Label fisik</th><th>Disusutkan</th><th>Bergerak</th><th class="r">Aset</th><th>Aktif</th><th></th></tr></thead><tbody>
      ${c.klas.map(k => h`<tr class="t${k.tingkat}"><td>${k.kode}</td><td>${k.kode_lima_digit || ''}</td><td>${k.nama}</td>${k.tingkat === 3 ? h`<td colspan="8">${form(ctx, `/admin/klasifikasi/${k.id}`, h`${input('nama', k.nama, 'style="width:16em"')}${input('satuan', k.satuan, 'style="width:5em"')}${select('kelompok_harta_id', kh, k.kelompok_harta_id)}
        ${select('label_fisik', [['true', 'label'], ['false', 'tanpa label']], String(k.label_fisik))}${select('disusutkan', [['true', 'disusutkan'], ['false', 'tidak']], String(k.disusutkan))}${select('bergerak', [['true', 'bergerak'], ['false', 'tidak bergerak']], String(k.bergerak))} ${pakai[k.id] || 0} aset ${select('aktif', [['true', 'aktif'], ['false', 'nonaktif']], String(k.aktif))}${input('dasar_peraturan', k.dasar_peraturan, 'placeholder="dasar Peraturan Yayasan" style="width:10em"')}<button class="btn xs">Simpan</button>`, { cls: 'inline' })}</td>` : h`<td>${k.satuan}</td><td colspan="7"></td>`}</tr>`)}</tbody></table>`}
      <div class="card narrow"><h3>Tambah sub kelompok</h3>${form(ctx, '/admin/klasifikasi', h`${field('Kelompok', select('induk_id', c.klas.filter(k => k.tingkat === 2).map(k => [k.id, `${k.kode} ${k.nama}`]), ''))}${field('Kode sub kelompok (mis. 3.01.07)', input('kode', '', 'required pattern="\\d\\.\\d\\d\\.\\d\\d"'))}${field('Nama', input('nama', '', 'required'))}${field('Satuan', input('satuan', 'unit'))}${field('Kelompok harta', select('kelompok_harta_id', kh, 1))}${field('Dasar Peraturan Yayasan', input('dasar_peraturan', '', 'required'))}<button class="btn primary">Tambah</button>`)}</div>`);
  }, { roles: ADM });
  r.post('/admin/klasifikasi', async ctx => {
    const b = ctx.body; const ind = await ref.klas(b.induk_id); if (!b.kode.startsWith(ind.kode + '.')) throw U.uerr('Kode harus diawali ' + ind.kode);
    await db.tx(async t => { const x = await t.one('INSERT INTO klasifikasi_aset (kode, kode_lima_digit, nama, tingkat, golongan, induk_id, satuan, kelompok_harta_id, label_fisik, disusutkan, bergerak, dasar_peraturan, dibuat_oleh) VALUES ($1,$2,$3,3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *', [b.kode, b.kode.replace(/\./g, ''), b.nama, ind.golongan, ind.id, b.satuan || 'unit', b.kelompok_harta_id || null, ind.label_fisik, !!b.kelompok_harta_id, ind.bergerak, b.dasar_peraturan, ctx.user.id]); await audit.log(t, ctx.who(), 'tambah', 'klasifikasi_aset', x.id, 'Tambah sub kelompok ' + x.kode, null, x); });
    ref.clear(); ctx.flash('ok', 'Sub kelompok ditambahkan.'); ctx.redirect('/admin/klasifikasi');
  }, { roles: ADM });
  r.post('/admin/klasifikasi/:id', async ctx => {
    const b = ctx.body; const old = await ref.klas(ctx.params.id);
    await db.tx(async t => { await t.query('UPDATE klasifikasi_aset SET nama=$2, satuan=$3, kelompok_harta_id=$4, label_fisik=$5, disusutkan=$6, bergerak=$7, aktif=$8, dasar_peraturan=$9, diubah_pada=now(), diubah_oleh=$10 WHERE id=$1', [old.id, b.nama, b.satuan, b.kelompok_harta_id || null, b.label_fisik === 'true', b.disusutkan === 'true', b.bergerak === 'true', b.aktif === 'true', b.dasar_peraturan || null, ctx.user.id]); await audit.log(t, ctx.who(), 'ubah', 'klasifikasi_aset', old.id, 'Ubah klasifikasi ' + old.kode, { nama: old.nama, satuan: old.satuan, disusutkan: old.disusutkan }, b); });
    ref.clear(); ctx.flash('ok', 'Klasifikasi ' + old.kode + ' diperbarui.'); ctx.redirect('/admin/klasifikasi');
  }, { roles: ADM });

  /* ------------------------------------------------ parameter, kelompok harta, akun */
  r.get('/admin/parameter', async ctx => {
    const ps = await db.all('SELECT * FROM parameter_sistem ORDER BY kunci'); const c = await ref.load();
    const map = await db.all('SELECT * FROM pemetaan_akun_aset ORDER BY 1'); const at = await db.all('SELECT * FROM aturan_jurnal ORDER BY kode');
    ctx.page('Parameter, kelompok harta, dan akun', h`<div class="grid2"><div class="card"><h3>Parameter sistem</h3>${ps.map(p => form(ctx, '/admin/parameter', h`<input type="hidden" name="kunci" value="${p.kunci}">${field(p.keterangan || p.kunci, input('nilai', p.nilai))}<button class="btn xs">Simpan</button>`, { cls: 'frm row' }))}</div>
      <div class="card"><h3>Kelompok harta dan masa manfaat acuan (garis lurus)</h3><table class="data compact"><tr><th>Kelompok</th><th>Masa manfaat</th><th>Tarif</th><th>Contoh</th></tr>${c.kh.map(k => h`<tr><td>${k.nama}</td><td>${k.masa_manfaat_tahun} tahun</td><td>${num(k.tarif_garis_lurus)}%</td><td><small>${k.contoh}</small></td></tr>`)}</table>
        <p class="muted small">Nilai acuan muncul otomatis saat registrasi; masa manfaat sebenarnya diisi pengguna per aset.</p>
        <h3>Pemetaan klasifikasi ke akun</h3><table class="data compact"><tr><th>Klasifikasi</th><th>Akun aset</th><th>Akumulasi</th><th>Beban</th></tr>${map.map(m => h`<tr><td>${m.kode_klasifikasi}</td><td>${m.akun_aset}</td><td>${m.akun_akumulasi || '-'}</td><td>${m.akun_beban || '-'}</td></tr>`)}</table></div></div>
      <div class="grid2"><div class="card"><h3>Bagan akun</h3><table class="data compact"><tr><th>Kode</th><th>Nama</th><th>Jenis</th><th>Saldo normal</th></tr>${c.akun.map(a => h`<tr class="${a.bisa_diposting ? '' : 'b'}"><td>${a.kode}</td><td>${a.nama}</td><td>${a.jenis}</td><td>${a.saldo_normal}</td></tr>`)}</table>
        ${form(ctx, '/admin/akun', h`<h3>Tambah akun</h3>${field('Kode (X-XX-NNN)', input('kode', '', 'required pattern="\\d-\\d\\d-\\d\\d\\d"'))}${field('Nama', input('nama', '', 'required'))}${field('Saldo normal', select('saldo_normal', [['debit', 'Debit'], ['kredit', 'Kredit']], 'debit'))}<button class="btn">Tambah</button>`)}</div>
      <div class="card"><h3>Aturan jurnal otomatis</h3><table class="data compact"><tr><th>Kode</th><th>Transaksi</th><th>Debit</th><th>Kredit</th></tr>${at.map(a => h`<tr><td>${a.kode}</td><td>${a.transaksi}</td><td><small>${a.sisi_debit}</small></td><td><small>${a.sisi_kredit}</small></td></tr>`)}</table></div></div>`);
  }, { roles: ADM });
  r.post('/admin/parameter', async ctx => {
    await db.tx(async t => { const o = await t.one('SELECT * FROM parameter_sistem WHERE kunci=$1', [ctx.body.kunci]); await t.query('UPDATE parameter_sistem SET nilai=$2, diubah_pada=now(), diubah_oleh=$3 WHERE kunci=$1', [ctx.body.kunci, ctx.body.nilai, ctx.user.id]); await audit.log(t, ctx.who(), 'ubah', 'parameter_sistem', ctx.body.kunci, `Parameter ${ctx.body.kunci}: ${o.nilai} menjadi ${ctx.body.nilai}`, { nilai: o.nilai }, { nilai: ctx.body.nilai }); });
    ref.clear(); ctx.flash('ok', 'Parameter disimpan.'); ctx.redirect('/admin/parameter');
  }, { roles: ADM });
  r.post('/admin/akun', async ctx => {
    const b = ctx.body; const jenis = { 1: 'aset', 2: 'liabilitas', 3: 'aset_neto', 4: 'pendapatan', 5: 'beban', 6: 'nonoperasi' }[b.kode[0]];
    await db.tx(async t => { await t.query('INSERT INTO akun (kode, nama, jenis, saldo_normal, induk_kode) VALUES ($1,$2,$3,$4,$5)', [b.kode, b.nama, jenis, b.saldo_normal, b.kode[0]]); await audit.log(t, ctx.who(), 'tambah', 'akun', b.kode, 'Tambah akun ' + b.kode, null, b); });
    ref.clear(); ctx.flash('ok', 'Akun ditambahkan.'); ctx.redirect('/admin/parameter');
  }, { roles: ADM });

  /* ------------------------------------------------ log audit (UC-31) */
  r.get('/admin/audit', async ctx => {
    const q = ctx.query; const p = []; const w = ['TRUE'];
    if (q.pengguna) { p.push('%' + q.pengguna + '%'); w.push(`(pe.nama_lengkap ILIKE $${p.length} OR pe.email ILIKE $${p.length} OR an.nama_lengkap ILIKE $${p.length})`); }
    if (q.aksi) { p.push(q.aksi); w.push(`l.aksi = $${p.length}`); }
    if (q.tabel) { p.push(q.tabel); w.push(`l.objek_tabel = $${p.length}`); }
    if (q.cari) { p.push('%' + q.cari + '%'); w.push(`(l.ringkasan ILIKE $${p.length} OR l.objek_id ILIKE $${p.length})`); }
    if (q.dari) { p.push(q.dari); w.push(`l.waktu >= $${p.length}::date`); }
    if (q.sampai) { p.push(q.sampai); w.push(`l.waktu < $${p.length}::date + 1`); }
    if (q.ms === '1') w.push('l.sesi_masuk_sebagai_id IS NOT NULL');
    const per = 100; const hal = Math.max(1, Number(q.hal || 1));
    const from = `FROM log_audit l LEFT JOIN pengguna pe ON pe.id=l.pelaku_id LEFT JOIN pengguna an ON an.id=l.atas_nama_id WHERE ${w.join(' AND ')}`;
    const tot = await db.one(`SELECT count(*) n ${from}`, p);
    const rows = await db.all(`SELECT l.*, pe.nama_lengkap pelaku, an.nama_lengkap atas_nama ${from} ORDER BY l.id DESC LIMIT ${per} OFFSET ${(hal - 1) * per}`, p);
    const aksi = (await db.all('SELECT DISTINCT aksi FROM log_audit ORDER BY 1')).map(x => [x.aksi, x.aksi]); const tabel = (await db.all('SELECT DISTINCT objek_tabel FROM log_audit WHERE objek_tabel IS NOT NULL ORDER BY 1')).map(x => [x.objek_tabel, x.objek_tabel]);
    const v = q.verifikasi ? await audit.verify() : null;
    ctx.page('Log audit', h`<form class="filters">${input('pengguna', q.pengguna, 'placeholder="pengguna"')}${select('aksi', [['', 'Semua aksi']].concat(aksi), q.aksi)}${select('tabel', [['', 'Semua objek']].concat(tabel), q.tabel)}${input('cari', q.cari, 'placeholder="ringkasan / id objek"')}${input('dari', q.dari, 'type="date"')}${input('sampai', q.sampai, 'type="date"')}
      <label><input type="checkbox" name="ms" value="1" ${raw(q.ms === '1' ? 'checked' : '')}> hanya Masuk sebagai</label><button class="btn">Saring</button> <a class="btn" href="?verifikasi=1">Periksa keutuhan rantai</a></form>
      ${v ? h`<div class="flash ${v.ok ? 'ok' : 'err'}">${v.ok ? `Rantai hash utuh: ${num(v.jumlah)} catatan diperiksa, tidak ada yang diubah atau dihapus.` : `Ditemukan ${v.rusak.length} catatan rusak: id ${v.rusak.slice(0, 20).join(', ')}`}</div>` : ''}
      <p class="muted">Log hanya dapat ditambah (dikunci di basis data). Setiap catatan menyimpan hash gabungan dengan catatan sebelumnya. Tindakan saat Masuk sebagai mencatat pelaku asli dan pengguna yang dimasuki.</p>
      ${U.h`<table class="data compact"><thead><tr><th>#</th><th>Waktu</th><th>Pelaku</th><th>Atas nama</th><th>Aksi</th><th>Objek</th><th>Ringkasan</th><th>IP</th><th>Perubahan</th></tr></thead><tbody>
      ${rows.map(l => h`<tr class="${l.sesi_masuk_sebagai_id ? 'ms' : ''}"><td>${l.id}</td><td>${waktu(l.waktu)}</td><td>${l.pelaku || 'sistem'}</td><td>${l.atas_nama || ''}</td><td>${l.aksi}</td><td><small>${l.objek_tabel || ''}</small></td><td>${l.ringkasan || ''}</td><td><small>${l.alamat_ip || ''}</small></td>
        <td>${l.nilai_lama || l.nilai_baru ? h`<details><summary>lihat</summary><pre>${JSON.stringify({ lama: l.nilai_lama, baru: l.nilai_baru }, null, 1).slice(0, 2000)}</pre></details>` : ''}</td></tr>`)}</tbody></table>`}${pager(ctx, Number(tot.n), per)}`);
  }, { roles: ['A15', 'A14'] });
};
