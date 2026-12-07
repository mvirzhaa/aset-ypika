'use strict';
/* Pemanfaatan aset (F-16; UC-32) dan perencanaan kebutuhan (F-17; UC-33) */
const db = require('../db');
const ref = require('../services/ref');
const L = require('../services/lainnya');
const { HttpError } = require('../core/http');
const U = require('./_util');
const { daftar } = require('../core/daftar');
const { h, raw, num, rp, tgl, select, input, field, form, button, badge, today } = require('../core/html');

const JENIS = [['sewa', 'Sewa'], ['pinjam_pakai', 'Pinjam pakai'], ['kso', 'Kerja Sama Operasi (KSO)'], ['kerja_sama', 'Kerja sama lain']];

module.exports = (r) => {
  r.get('/pemanfaatan', async ctx => {
    const p = []; const sc = U.scopeCond(ctx, 'u.kode', p);
    const rows = await db.all(`SELECT pm.*, a.nomor_aset, a.nama, u.kode unit_kode, (SELECT coalesce(sum(jumlah),0) FROM pemanfaatan_penerimaan WHERE pemanfaatan_id=pm.id) diterima
      FROM pemanfaatan_aset pm JOIN aset a ON a.id=pm.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE ${sc} ORDER BY pm.tanggal_ajuan DESC`, p);
    const aksiOf = x => {
      const uika = x.unit_kode.startsWith('1.'); const aksi = [];
      if (x.status === 'diajukan' && uika && ctx.user.canUnit(x.unit_kode, 'A3')) aksi.push(form(ctx, `/pemanfaatan/${x.id}/rekomendasi`, h`<button class="btn sm primary" name="k" value="setuju">Rekomendasikan</button><button class="btn sm danger" name="k" value="tolak">Tolak</button>`, { cls: 'inline' }));
      if ((x.status === 'direkomendasi' || (x.status === 'diajukan' && !uika)) && ctx.user.has('A1')) aksi.push(form(ctx, `/pemanfaatan/${x.id}/setujui`, h`${input('nomor_perjanjian', '', 'placeholder="nomor perjanjian"')}<button class="btn sm primary" name="k" value="setuju">Setujui</button><button class="btn sm danger" name="k" value="tolak">Tolak</button>`, { cls: 'inline' }));
      if (['disetujui', 'berakhir'].includes(x.status) && ctx.user.has('A10')) aksi.push(form(ctx, `/pemanfaatan/${x.id}/terima`, h`${input('jumlah', '', 'type="number" step="0.01" placeholder="jumlah diterima" required')}${input('tanggal', today(), 'type="date"')}${input('keterangan', '', 'placeholder="keterangan"')}<button class="btn sm">Catat penerimaan (J-17)</button>`, { cls: 'inline' }));
      if (x.status === 'disetujui' && U.can(ctx, x.unit_kode, 'A7')) aksi.push(button(ctx, `/pemanfaatan/${x.id}/akhiri`, 'Akhiri', { cls: 'btn sm' }));
      return aksi;
    };
    const tabel = await daftar(ctx, {
      judul: 'Daftar Pemanfaatan Aset', data: rows, nomor: true, jumlah: ['nilai', 'diterima'], kosong: 'Belum ada pemanfaatan aset.',
      kolom: [{ t: 'Nomor', k: 'nomor' }, { t: 'Aset', k: 'nomor_aset', f: x => h`<a href="/aset/${x.aset_id}" class="mono">${x.nomor_aset}</a> ${x.nama}`, x: x => `${x.nomor_aset} ${x.nama}` }, { t: 'Jenis', k: 'jenis', f: x => x.jenis.replace('_', ' '), x: x => x.jenis.replace('_', ' ') },
        { t: 'Mitra', k: 'mitra' }, { t: 'Masa', f: x => `${tgl(x.mulai)} s.d. ${tgl(x.berakhir)}`, x: x => `${tgl(x.mulai)} s.d. ${tgl(x.berakhir)}` }, { t: 'Nilai (Rp)', k: 'nilai', uang: true }, { t: 'Diterima (Rp)', k: 'diterima', uang: true },
        { t: 'Status', k: 'status', f: x => h`${badge(x.status)} ${x.nomor_perjanjian || ''}`, x: x => x.status + (x.nomor_perjanjian ? ' ' + x.nomor_perjanjian : '') }, { t: '', ekspor: false, f: aksiOf }],
    });
    if (!tabel) return;
    const asets = ctx.user.has('A7') ? await (async () => { const q = []; const s = U.scopeCond(ctx, 'u.kode', q, ['A7']); return db.all(`SELECT a.id, a.nomor_aset, a.nama FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE a.status='aktif' AND k.golongan IN (1,2,3) AND ${s} ORDER BY k.golongan, a.nomor_aset LIMIT 400`, q); })() : [];
    ctx.page('Pemanfaatan aset', h`<p class="muted">Sewa, pinjam pakai, dan Kerja Sama Operasi atas aset Yayasan: diajukan Pengelola Aset Tetap, direkomendasikan Rektor (aset di UIKA), disetujui Ketua Pengurus. Penerimaan dicatat Unit Akuntansi dengan jurnal J-17.</p>
      ${tabel}
      ${asets.length ? h`<div class="card narrow"><h2>Ajukan pemanfaatan</h2>${form(ctx, '/pemanfaatan', h`${field('Aset', select('aset_id', asets.map(a => [a.id, `${a.nomor_aset} ${a.nama}`]), ''))}${field('Jenis', select('jenis', JENIS, 'sewa'))}${field('Mitra', input('mitra', '', 'required'))}${field('Nilai perjanjian (Rp)', input('nilai', '0', 'type="number" step="0.01"'))}
        ${field('Mulai', input('mulai', today(), 'type="date"'))}${field('Berakhir', input('berakhir', '', 'type="date" required'))}${field('Keterangan', raw('<textarea name="keterangan"></textarea>'))}<button class="btn primary">Ajukan</button>`)}</div>` : ''}`);
  });
  r.post('/pemanfaatan', async ctx => {
    const a = await U.getAset(ctx, ctx.body.aset_id); if (!U.can(ctx, a.unit_kode, 'A7')) throw new HttpError(403, 'Hanya Pengelola Aset Tetap unit aset.');
    await db.tx(t => L.ajukanPemanfaatan(t, ctx.who(), { ...ctx.body, tanggal: today() })); ctx.flash('ok', 'Pemanfaatan diajukan.'); ctx.redirect('/pemanfaatan');
  }, { roles: ['A7'] });
  r.post('/pemanfaatan/:id/rekomendasi', async ctx => { await db.tx(t => L.putuskanPemanfaatan(t, ctx.who(), ctx.params.id, 'rekomendasi', ctx.body.k === 'setuju')); ctx.flash('ok', 'Keputusan tercatat.'); ctx.redirect('/pemanfaatan'); }, { roles: ['A3'] });
  r.post('/pemanfaatan/:id/setujui', async ctx => { await db.tx(t => L.putuskanPemanfaatan(t, ctx.who(), ctx.params.id, 'persetujuan', ctx.body.k === 'setuju', ctx.body)); ctx.flash('ok', 'Keputusan tercatat.'); ctx.redirect('/pemanfaatan'); }, { roles: ['A1'] });
  r.post('/pemanfaatan/:id/terima', async ctx => { await db.tx(t => L.terimaPemanfaatan(t, ctx.who(), ctx.params.id, { ...ctx.body, tanggal: U.tanggal(ctx.body.tanggal) })); ctx.flash('ok', 'Penerimaan dicatat; jurnal J-17 menunggu posting.'); ctx.redirect('/pemanfaatan'); }, { roles: ['A10'] });
  r.post('/pemanfaatan/:id/akhiri', async ctx => { await db.tx(t => L.akhiriPemanfaatan(t, ctx.who(), ctx.params.id)); ctx.flash('ok', 'Pemanfaatan diakhiri; aset kembali aktif.'); ctx.redirect('/pemanfaatan'); }, { roles: ['A7'] });

  r.get('/perencanaan', async ctx => {
    const p = []; const sc = U.scopeCond(ctx, 'u.kode', p);
    const rows = await db.all(`SELECT k.*, u.kode unit_kode, up.nama pemakai, kl.kode klas_kode, kl.nama klas_nama, pg.nama_lengkap pengaju, ps.nama_lengkap penyetuju FROM perencanaan_kebutuhan k JOIN unit_kerja u ON u.id=k.unit_id LEFT JOIN unit_kerja up ON up.id=k.unit_pemakai_id JOIN klasifikasi_aset kl ON kl.id=k.klasifikasi_id JOIN pengguna pg ON pg.id=k.pengaju_id LEFT JOIN pengguna ps ON ps.id=k.penyetuju_id WHERE ${sc} ORDER BY k.tanggal_ajuan DESC`, p);
    const bisaPutus = ctx.user.has('A3', 'A4');
    const units = await U.subUnitOptions(ctx, ['A7', 'A9', 'A5']);
    const tabel = await daftar(ctx, {
      judul: 'Daftar Usulan Kebutuhan Aset', data: rows.map(k => ({ ...k, total: Number(k.jumlah) * Number(k.harga_satuan) })), nomor: true, jumlah: ['total'], kosong: 'Belum ada usulan kebutuhan.',
      kolom: [{ t: 'Tanggal', k: 'tanggal_ajuan', tgl: true }, { t: 'Unit / pemakai', k: 'unit_kode', f: k => `${k.unit_kode} ${k.pemakai || ''}`, x: k => `${k.unit_kode} ${k.pemakai || ''}` }, { t: 'Tahun anggaran', k: 'tahun_anggaran', x: k => String(k.tahun_anggaran) },
        { t: 'Uraian', k: 'uraian', f: k => h`${k.uraian}<br><small>${k.klas_kode} ${k.klas_nama}${k.spesifikasi ? '; ' + k.spesifikasi : ''}</small>`, x: k => `${k.uraian} (${k.klas_kode} ${k.klas_nama}${k.spesifikasi ? '; ' + k.spesifikasi : ''})` },
        { t: 'Jumlah', k: 'jumlah', angka: true }, { t: 'Harga satuan (Rp)', k: 'harga_satuan', uang: true, tampil: false }, { t: 'Total (Rp)', k: 'total', uang: true }, { t: 'Ketersediaan', k: 'ketersediaan', f: k => h`<small>${k.ketersediaan}</small>` }, { t: 'Pengaju', k: 'pengaju' },
        { t: 'Status', k: 'status', f: k => h`${badge(k.status)} ${k.penyetuju ? h`<small>${k.penyetuju}: ${k.catatan_penyetuju || ''}</small>` : ''}`, x: k => k.status + (k.penyetuju ? ` (${k.penyetuju}: ${k.catatan_penyetuju || ''})` : '') },
        { t: '', ekspor: false, f: k => (bisaPutus && k.status === 'diajukan' ? form(ctx, `/perencanaan/${k.id}`, h`${input('catatan', '', 'placeholder="catatan"')}<button class="btn sm primary" name="status" value="disetujui">Setujui</button><button class="btn sm danger" name="status" value="ditolak">Tolak</button>`, { cls: 'inline' }) : '') }],
    });
    if (!tabel) return;
    ctx.page('Perencanaan kebutuhan aset', h`<p class="muted">Usulan kebutuhan dari unit pemakai (program studi, Wakil Dekan II) atau pengelola. Sistem mencatat ketersediaan aset sejenis di unit sebagai bahan pertimbangan.</p>
      ${tabel}
      ${units.length ? h`<div class="card narrow"><h2>Ajukan kebutuhan</h2>${form(ctx, '/perencanaan', h`${field('Sub unit', select('unit_id', units, ''))}${field('Tahun anggaran', input('tahun_anggaran', Number(today().slice(0, 4)) + 1, 'type="number"'))}${field('Sub kelompok', select('klasifikasi_id', await U.klasOptions(), ''))}
        ${field('Uraian', input('uraian', '', 'required'))}${field('Spesifikasi', input('spesifikasi', ''))}${field('Jumlah', input('jumlah', '1', 'type="number" min="1"'))}${field('Harga satuan perkiraan (Rp)', input('harga_satuan', '', 'type="number" step="0.01" required'))}${field('Alasan', raw('<textarea name="alasan"></textarea>'))}<button class="btn primary">Ajukan</button>`)}</div>` : ''}`);
  });
  r.post('/perencanaan', async ctx => {
    const u = await ref.unit(ctx.body.unit_id); if (!u || !['A7', 'A9', 'A5'].some(x => U.can(ctx, u.kode, x))) throw new HttpError(403, 'Bukan unit Anda.');
    const mine = ctx.user.roles.find(x => x.kode === 'A9' && x.unit_tingkat === 3 && x.unit_kode.startsWith(u.kode + '.'));
    await db.tx(t => L.ajukanKebutuhan(t, ctx.who(), { ...ctx.body, unit_pemakai_id: mine ? mine.unit_id : null, tanggal: today() })); ctx.flash('ok', 'Kebutuhan diajukan.'); ctx.redirect('/perencanaan');
  });
  r.post('/perencanaan/:id', async ctx => { await db.tx(t => L.putuskanKebutuhan(t, ctx.who(), ctx.params.id, ctx.body.status, ctx.body.catatan)); ctx.flash('ok', 'Keputusan tercatat.'); ctx.redirect('/perencanaan'); }, { roles: ['A3', 'A4'] });
};
