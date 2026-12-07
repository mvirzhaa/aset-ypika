'use strict';
/* Inventarisasi (F-06; UC-13, UC-14, UC-15): penetapan tim, sensus fisik dengan pemindaian, temuan, berita acara, pengesahan. */
const db = require('../db');
const ref = require('../services/ref');
const L = require('../services/lainnya');
const { HttpError } = require('../core/http');
const U = require('./_util');
const { daftar } = require('../core/daftar');
const { h, raw, num, tgl, select, input, field, form, button, badge, today } = require('../core/html');

const HASIL = [['sesuai', 'Sesuai (ada di ruangan tercatat)'], ['lokasi_berbeda', 'Ada, lokasi berbeda'], ['hilang', 'Tidak ditemukan (hilang)']];

async function getInv(ctx, id) {
  const i = await db.one('SELECT i.*, u.kode unit_kode, u.nama unit_nama, p.nama_lengkap pengesah FROM inventarisasi i JOIN unit_kerja u ON u.id=i.lingkup_unit_id LEFT JOIN pengguna p ON p.id=i.pengesah_id WHERE i.id=$1', [id]);
  if (!i) throw new HttpError(404, 'Inventarisasi tidak ditemukan');
  const anggota = await db.all('SELECT a.*, p.nama_lengkap, p.id pid FROM inventarisasi_anggota a JOIN pengguna p ON p.id=a.pengguna_id WHERE a.inventarisasi_id=$1 ORDER BY a.peran_tim', [id]);
  i.anggota = anggota; i.saya = anggota.some(a => a.pid === ctx.user.id);
  if (!i.saya && !ctx.user.canUnit(i.unit_kode, ...U.ALL) && !ctx.user.has('A11')) throw new HttpError(403, 'Di luar lingkup Anda.');
  return i;
}
const bolehSahkan = (ctx, i) => (i.penetap === 'pengurus' ? ctx.user.has('A1') : (U.can(ctx, i.unit_kode, 'A5') || ctx.user.has('A4')));

module.exports = (r) => {
  r.get('/inventarisasi', async ctx => {
    const rows = await db.all(`SELECT i.*, u.kode unit_kode, u.nama unit_nama, (SELECT count(*) FROM inventarisasi_hasil h WHERE h.inventarisasi_id=i.id) n, (SELECT count(*) FROM inventarisasi_hasil h WHERE h.inventarisasi_id=i.id AND h.hasil IS NOT NULL) diperiksa
      FROM inventarisasi i JOIN unit_kerja u ON u.id=i.lingkup_unit_id ORDER BY i.tanggal_mulai DESC`);
    const vis = rows.filter(i => ctx.user.has('A11', 'A1', 'A14', 'A15') || ctx.user.canUnit(i.unit_kode, ...U.ALL) || (ctx.user.has('A3', 'A4') && i.unit_kode.startsWith('1')));
    const bisa = ctx.user.has('A1', 'A3');
    const tabel = await daftar(ctx, {
      judul: 'Daftar Kegiatan Inventarisasi Aset', data: vis, nomor: true, kosong: 'Belum ada kegiatan inventarisasi.',
      kolom: [{ t: 'Nama kegiatan', k: 'nama', f: i => h`<a href="/inventarisasi/${i.id}">${i.nama}</a>` }, { t: 'Lingkup', k: 'unit_kode', f: i => `${i.unit_kode} ${i.unit_nama}`, x: i => `${i.unit_kode} ${i.unit_nama}` },
        { t: 'Surat keputusan', k: 'nomor_sk', f: i => `${i.nomor_sk} (${i.penetap})`, x: i => `${i.nomor_sk} (${i.penetap})` }, { t: 'Mulai', k: 'tanggal_mulai', tgl: true }, { t: 'Selesai', k: 'tanggal_selesai', tgl: true },
        { t: 'Diperiksa', k: 'diperiksa', angka: true }, { t: 'Jumlah aset', k: 'n', angka: true }, { t: 'Status', k: 'status', f: i => badge(i.status), x: i => i.status }],
    });
    if (!tabel) return;
    const c = await ref.load();
    const unitOpt = c.units.filter(u => u.tingkat <= 2 && (ctx.user.has('A1') || u.kode === '1' || u.kode.startsWith('1.'))).map(u => [u.id, `${u.kode} ${u.nama}`]);
    const tim = (await db.all("SELECT DISTINCT p.id, p.nama_lengkap FROM pengguna p JOIN pengguna_peran pp ON pp.pengguna_id=p.id WHERE pp.peran_kode='A11' AND p.status='aktif' ORDER BY 2")).map(p => [p.id, p.nama_lengkap]);
    ctx.page('Inventarisasi aset', h`<p class="muted">Inventarisasi dilakukan sekurang-kurangnya lima tahun sekali atau sesuai kebutuhan, oleh tim yang ditetapkan Keputusan Pengurus Yayasan (seluruh aset Yayasan) atau Keputusan Rektor (aset di lingkungan UIKA).</p>
      ${tabel}
      ${bisa ? h`<div class="card narrow"><h2>Tetapkan inventarisasi baru</h2>${form(ctx, '/inventarisasi', h`${field('Nama kegiatan', input('nama', 'Inventarisasi Aset Tetap ' + today().slice(0, 4), 'required'))}${field('Lingkup unit', select('lingkup_unit_id', unitOpt, ''))}
        ${field('Nomor SK', input('nomor_sk', '', 'required'))}${field('Tanggal SK', input('tanggal_sk', today(), 'type="date"'))}${field('Ditetapkan oleh', select('penetap', ctx.user.has('A1') ? [['pengurus', 'Pengurus Yayasan'], ['rektor', 'Rektor']] : [['rektor', 'Rektor']], ''))}
        ${field('Tanggal mulai', input('tanggal_mulai', today(), 'type="date"'))}${field('Anggota tim (anggota pertama menjadi ketua)', raw(`<select name="anggota" multiple size="5" required>${tim.map(([id, n]) => `<option value="${id}">${U.h`${n}`}</option>`).join('')}</select>`))}
        <button class="btn primary">Tetapkan</button>`)}</div>` : ''}`);
  });
  r.post('/inventarisasi', async ctx => {
    if (ctx.body.penetap === 'pengurus' && !ctx.user.has('A1')) throw new HttpError(403, 'Inventarisasi seluruh Yayasan ditetapkan Pengurus.');
    const i = await db.tx(t => L.buatInventarisasi(t, ctx.who(), { ...ctx.body, tanggal_sk: U.tanggal(ctx.body.tanggal_sk), tanggal_mulai: U.tanggal(ctx.body.tanggal_mulai) }));
    ctx.flash('ok', 'Inventarisasi ditetapkan. Tim dapat memulai sensus.'); ctx.redirect('/inventarisasi/' + i.id);
  }, { roles: ['A1', 'A3'] });
  r.get('/inventarisasi/:id', async ctx => {
    const i = await getInv(ctx, ctx.params.id); const q = ctx.query;
    const p = [i.id]; let w = 'h.inventarisasi_id = $1';
    if (q.f === 'belum') w += ' AND h.hasil IS NULL'; else if (q.f) { p.push(q.f); w += ` AND h.hasil = $${p.length}`; }
    const rek = await db.all('SELECT coalesce(hasil, \'belum\') hasil, count(*) n FROM inventarisasi_hasil WHERE inventarisasi_id=$1 GROUP BY 1', [i.id]);
    const rooms = (await db.all("SELECT r.id, r.kode_ruangan, r.nama FROM ruangan r JOIN unit_kerja u ON u.id=r.unit_id WHERE u.kode = $1 OR u.kode LIKE $2 ORDER BY 2", [i.unit_kode, i.unit_kode + '.%'])).map(x => [x.id, `${x.kode_ruangan} ${x.nama}`]);
    const tim = i.saya && i.status === 'berjalan';
    const FL = [['', 'Semua'], ['belum', 'Belum diperiksa'], ['sesuai', 'Sesuai'], ['lokasi_berbeda', 'Lokasi berbeda'], ['hilang', 'Hilang'], ['belum_tercatat', 'Belum tercatat']];
    const tabel = await daftar(ctx, {
      judul: 'Hasil Inventarisasi: ' + i.nama, sub: [`Lingkup: ${i.unit_kode} ${i.unit_nama}`, `Saringan: ${(FL.find(x => x[0] === (q.f || '')) || [, q.f])[1]}`], nomor: true, per: 50,
      sql: `SELECT h.*, a.nama, rt.kode_ruangan rt, rf.kode_ruangan rf, p.nama_lengkap pemeriksa FROM inventarisasi_hasil h LEFT JOIN aset a ON a.id=h.aset_id LEFT JOIN ruangan rt ON rt.id=h.ruangan_tercatat_id LEFT JOIN ruangan rf ON rf.id=h.ruangan_temuan_id LEFT JOIN pengguna p ON p.id=h.diperiksa_oleh WHERE ${w}`,
      params: p, urut: 'hasil NULLS FIRST, nomor_aset',
      kolom: [{ t: 'Nomor aset', k: 'nomor_aset', f: x => (x.aset_id ? h`<a class="mono" href="/aset/${x.aset_id}">${x.nomor_aset}</a>` : '-'), x: x => x.nomor_aset || '-' }, { t: 'Nama', k: 'nama', f: x => x.nama || x.uraian_temuan, x: x => x.nama || x.uraian_temuan },
        { t: 'Ruangan tercatat', k: 'rt' }, { t: 'Kondisi tercatat', k: 'kondisi_tercatat', f: x => U.KONDISI_SINGKAT[x.kondisi_tercatat] || '', x: x => U.KONDISI_SINGKAT[x.kondisi_tercatat] || '' },
        { t: 'Hasil', k: 'hasil', f: x => h`${x.hasil ? badge(x.hasil) : badge('belum')}${x.dipindai ? ' (pindai)' : ''}`, x: x => String(x.hasil || 'belum diperiksa').replace(/_/g, ' ') + (x.dipindai ? ' (pindai)' : '') },
        { t: 'Ruangan temuan', k: 'rf' }, { t: 'Kondisi temuan', k: 'kondisi_temuan', f: x => U.KONDISI_SINGKAT[x.kondisi_temuan] || '', x: x => U.KONDISI_SINGKAT[x.kondisi_temuan] || '' },
        { t: 'Tindak lanjut', k: 'tindak_lanjut', f: x => (x.tindak_lanjut || '').replace(/_/g, ' '), x: x => (x.tindak_lanjut || '').replace(/_/g, ' ') }, { t: 'Pemeriksa', k: 'pemeriksa' }]
        .concat(tim ? [{ t: 'Periksa', ekspor: false, f: x => (x.aset_id ? form(ctx, `/inventarisasi/hasil/${x.id}`, h`${select('hasil', HASIL, x.hasil || 'sesuai')}${select('kondisi_temuan', U.KONDISI, x.kondisi_temuan || x.kondisi_tercatat)}${select('ruangan_temuan_id', [['', '(tercatat)']].concat(rooms), x.ruangan_temuan_id || '')}<button class="btn sm">Simpan</button>`, { cls: 'inline' }) : '') }] : []),
    });
    if (!tabel) return;
    ctx.page(i.nama, h`<div class="grid2"><div class="card"><dl class="kv"><dt>Lingkup</dt><dd>${i.unit_kode} ${i.unit_nama}</dd><dt>Dasar</dt><dd>${i.nomor_sk} tanggal ${tgl(i.tanggal_sk)} (${i.penetap === 'pengurus' ? 'Keputusan Pengurus Yayasan' : 'Keputusan Rektor'})</dd><dt>Pelaksanaan</dt><dd>${tgl(i.tanggal_mulai)} s.d. ${i.tanggal_selesai ? tgl(i.tanggal_selesai) : 'berjalan'}</dd>
        <dt>Status</dt><dd>${badge(i.status)} ${i.nomor_berita_acara || ''} ${i.pengesah ? 'disahkan ' + i.pengesah : ''}</dd><dt>Tim</dt><dd>${i.anggota.map(a => h`${a.nama_lengkap} (${a.peran_tim}${a.tanda_tangan ? ', sudah tanda tangan' : ''})<br>`)}</dd>
        <dt>Rekap</dt><dd>${rek.map(x => h`${badge(x.hasil)} ${x.n} `)}</dd></dl>
        <p>${i.status === 'direncanakan' && (i.saya || ctx.user.has('A1', 'A3')) ? button(ctx, `/inventarisasi/${i.id}/mulai`, 'Mulai sensus (buat daftar periksa)', { cls: 'btn primary' }) : ''}
        ${tim && !i.anggota.find(a => a.pid === ctx.user.id).tanda_tangan ? button(ctx, `/inventarisasi/${i.id}/tandatangan`, 'Tanda tangani berita acara', { cls: 'btn' }) : ''}
        ${i.status === 'berjalan' && bolehSahkan(ctx, i) ? button(ctx, `/inventarisasi/${i.id}/sahkan`, 'Sahkan hasil inventarisasi', { cls: 'btn primary', confirm: 'Kondisi dan ruangan aset akan diperbarui sesuai hasil. Lanjutkan?' }) : ''}
        <a class="btn" href="/laporan/inventarisasi?id=${i.id}" target="_blank">Berita acara dan laporan hasil</a></p></div>
        ${tim ? h`<div class="card"><h3>Pindai label</h3>${form(ctx, `/inventarisasi/${i.id}/pindai`, h`${field('Isi QR / nomor aset', input('kode', '', 'autofocus required'))}${field('Ditemukan di ruangan', select('ruangan_temuan_id', [['', '(ruangan tercatat)']].concat(rooms), ''))}${field('Kondisi ditemukan', select('kondisi_temuan', [['', '(sama dengan tercatat)']].concat(U.KONDISI), ''))}<button class="btn primary">Catat</button>`)}
          <h3>Barang belum tercatat</h3>${form(ctx, `/inventarisasi/${i.id}/temuan`, h`${field('Uraian barang', input('uraian_temuan', '', 'required'))}${field('Ruangan', select('ruangan_temuan_id', rooms, ''))}${field('Kondisi', select('kondisi_temuan', U.KONDISI, 'baik'))}<button class="btn">Tambah temuan</button>`)}</div>` : ''}</div>
      <form class="filters">${select('f', FL, q.f)}<button class="btn">Saring</button></form>
      ${tabel}`, { crumbs: [['Inventarisasi', '/inventarisasi'], [i.nama]] });
  });
  r.post('/inventarisasi/:id/mulai', async ctx => { const i = await getInv(ctx, ctx.params.id); if (!i.saya && !ctx.user.has('A1', 'A3')) throw new HttpError(403, 'Hanya tim atau penetap.'); await db.tx(t => L.mulaiInventarisasi(t, ctx.who(), i.id)); ctx.flash('ok', 'Daftar periksa dibuat dari seluruh aset dalam lingkup.'); ctx.redirect('/inventarisasi/' + i.id); });
  r.post('/inventarisasi/:id/pindai', async ctx => {
    const i = await getInv(ctx, ctx.params.id); if (!i.saya) throw new HttpError(403, 'Hanya anggota tim.');
    const kode = String(ctx.body.kode || '').replace(/^YPIKA-ASET:/, '').trim();
    let h1 = await db.one('SELECT * FROM inventarisasi_hasil WHERE inventarisasi_id=$1 AND nomor_aset=$2', [i.id, kode]);
    if (!h1) { const al = await db.one('SELECT aset_id FROM riwayat_nomor WHERE nomor_lama=$1', [kode]); if (al) h1 = await db.one('SELECT * FROM inventarisasi_hasil WHERE inventarisasi_id=$1 AND aset_id=$2', [i.id, al.aset_id]); if (h1) ctx.flash('warn', 'Label memakai nomor lama; ganti label.'); }
    if (!h1) { ctx.flash('err', `Nomor ${kode} tidak ada dalam daftar inventarisasi ini (aset unit lain atau belum tercatat).`); return ctx.redirect('/inventarisasi/' + i.id); }
    await db.tx(t => L.periksa(t, ctx.who(), h1.id, { ruangan_temuan_id: ctx.body.ruangan_temuan_id || null, kondisi_temuan: ctx.body.kondisi_temuan || null, dipindai: true }));
    ctx.flash('ok', `${kode} dicatat.`); ctx.redirect('/inventarisasi/' + i.id);
  });
  r.post('/inventarisasi/hasil/:hid', async ctx => {
    const hh = await db.one('SELECT inventarisasi_id FROM inventarisasi_hasil WHERE id=$1', [ctx.params.hid]); const i = await getInv(ctx, hh.inventarisasi_id);
    if (!i.saya) throw new HttpError(403, 'Hanya anggota tim.');
    await db.tx(t => L.periksa(t, ctx.who(), ctx.params.hid, { hasil: ctx.body.hasil, kondisi_temuan: ctx.body.kondisi_temuan, ruangan_temuan_id: ctx.body.hasil === 'lokasi_berbeda' ? ctx.body.ruangan_temuan_id : null }));
    ctx.back('/inventarisasi/' + i.id);
  });
  r.post('/inventarisasi/:id/temuan', async ctx => { const i = await getInv(ctx, ctx.params.id); if (!i.saya) throw new HttpError(403, 'Hanya anggota tim.'); await db.tx(t => L.temuanBaru(t, ctx.who(), i.id, ctx.body)); ctx.flash('ok', 'Temuan dicatat; daftarkan sebagai aset setelah diverifikasi.'); ctx.redirect('/inventarisasi/' + i.id + '?f=belum_tercatat'); });
  r.post('/inventarisasi/:id/tandatangan', async ctx => { const i = await getInv(ctx, ctx.params.id); await db.tx(t => L.tandatanganTim(t, ctx.who(), i.id)); ctx.flash('ok', 'Tanda tangan tercatat.'); ctx.redirect('/inventarisasi/' + i.id); });
  r.post('/inventarisasi/:id/sahkan', async ctx => {
    const i = await getInv(ctx, ctx.params.id); if (!bolehSahkan(ctx, i)) throw new HttpError(403, 'Pengesahan oleh penanggung jawab (Dekan/Direktur, Wakil Rektor Bidang Sumber Daya, atau Ketua Pengurus).');
    await db.tx(t => L.sahkanInventarisasi(t, ctx.who(), i.id, today())); ctx.flash('ok', 'Hasil inventarisasi disahkan dan tindak lanjut kondisi/ruangan diterapkan. Aset hilang diproses lewat usulan penghapusan.'); ctx.redirect('/inventarisasi/' + i.id);
  });
};
