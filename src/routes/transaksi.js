'use strict';
/* Mutasi antar unit (F-04), koreksi nilai (UC-48), label aset (F-21, UC-45), Daftar Inventaris Ruangan (F-13, UC-10). */
const db = require('../db');
const ref = require('../services/ref');
const A = require('../services/aset');
const L = require('../services/lainnya');
const { qrSvg } = require('../core/qr');
const { HttpError } = require('../core/http');
const U = require('./_util');
const { daftar } = require('../core/daftar');
const { h, raw, num, rp, tgl, select, input, field, form, button, badge, today, esc } = require('../core/html');

/* Label ukuran sebenarnya (desain 6 x 3 cm, diskalakan untuk 8 x 4 dan 4 x 2 cm) */
function labelHtml(l) {
  const [lok, th] = [l.nomor_aset.split('.').slice(0, 2).join('.'), l.nomor_aset.split('.')[2]];
  const k5 = l.nomor_aset.split('.')[3]; const nup = l.nomor_aset.split('.')[4];
  const baris2 = `${k5[0]}.${k5.slice(1, 3)}.${k5.slice(3, 5)}.${nup}`;
  return h`<div class="lbl" style="--w:${l.lebar_cm}cm;--s:${l.lebar_cm / 6}">
    <img class="lg" src="/static/logo-ypika.png" alt=""><div class="tt">ASET YPIKA</div>
    <div class="b1">${lok}-${th}</div><div class="b2">${baris2}</div>
    <div class="qr">${raw(qrSvg(l.isi_qr, { quiet: 0 }))}</div>
    <div class="un">${l.unit_nama}</div><div class="nf">${l.nomor_aset}${l.versi > 1 ? ' v' + l.versi : ''}</div></div>`;
}

module.exports = (r) => {
  /* ------------------------------------------------ mutasi */
  r.get('/mutasi', async ctx => {
    const p = []; const sa = U.scopeCond(ctx, 'ua.kode', p); const st = U.scopeCond(ctx, 'ut.kode', p);
    let w = `(${sa} OR ${st})`;
    const STAT = [['', 'Semua status'], ['diajukan', 'Menunggu persetujuan unit asal'], ['disetujui', 'Menunggu konfirmasi unit tujuan'], ['dikonfirmasi', 'Selesai'], ['ditolak', 'Ditolak']];
    if (ctx.query.status) { p.push(ctx.query.status); w += ` AND m.status = $${p.length}`; }
    const tabel = await daftar(ctx, {
      judul: 'Daftar Mutasi Aset antar Unit', sub: [ctx.query.status ? 'Status: ' + (STAT.find(x => x[0] === ctx.query.status) || [, ctx.query.status])[1] : 'Semua status'], nomor: true, kosong: 'Belum ada mutasi.',
      sql: `SELECT m.id, m.nomor, m.tanggal_ajuan, m.aset_id, m.nomor_lama, m.nomor_baru, m.status, a.nama, ua.kode asal, ua.nama asal_nama, ut.kode tujuan, ut.nama tujuan_nama, pg.nama_lengkap pengaju FROM mutasi_aset m JOIN aset a ON a.id=m.aset_id JOIN unit_kerja ua ON ua.id=m.unit_asal_id JOIN unit_kerja ut ON ut.id=m.unit_tujuan_id JOIN pengguna pg ON pg.id=m.pengaju_id WHERE ${w}`,
      params: p, urut: 'tanggal_ajuan DESC, nomor DESC',
      kolom: [{ t: 'Nomor', k: 'nomor', f: m => h`<a href="/mutasi/${m.id}">${m.nomor}</a>` }, { t: 'Tanggal', k: 'tanggal_ajuan', tgl: true },
        { t: 'Aset', k: 'nomor_lama', f: m => h`<a href="/aset/${m.aset_id}" class="mono">${m.nomor_lama}</a> ${m.nama}`, x: m => `${m.nomor_lama} ${m.nama}` },
        { t: 'Asal', k: 'asal', x: m => `${m.asal} ${m.asal_nama}` }, { t: 'Tujuan', k: 'tujuan', f: m => `${m.tujuan} ${m.tujuan_nama}`, x: m => `${m.tujuan} ${m.tujuan_nama}` },
        { t: 'Nomor baru', k: 'nomor_baru', cls: 'mono' }, { t: 'Pengaju', k: 'pengaju' }, { t: 'Status', k: 'status', f: m => badge(m.status), x: m => m.status }],
    });
    if (!tabel) return;
    ctx.page('Mutasi antar unit', h`<form class="filters">${select('status', STAT, ctx.query.status)}<button class="btn">Saring</button></form>
      <p class="muted">Pengajuan dilakukan dari halaman aset (tombol "Ajukan mutasi"). Alur: unit pemakai/pengelola mengajukan, pimpinan unit asal (A5) menyetujui, pengelola unit tujuan (A7) mengonfirmasi serah terima; nomor aset berubah mengikuti lokasi tujuan dan label lama ditarik.</p>
      ${tabel}`);
  });
  r.get('/mutasi/:id', async ctx => {
    const m = await db.one(`SELECT m.*, a.nama, ua.kode asal, ua.nama asal_nama, ut.kode tujuan, ut.nama tujuan_nama, p1.nama_lengkap pengaju, p2.nama_lengkap penyetuju, p3.nama_lengkap penerima, ra.nama r_asal, rt.nama r_tujuan
      FROM mutasi_aset m JOIN aset a ON a.id=m.aset_id JOIN unit_kerja ua ON ua.id=m.unit_asal_id JOIN unit_kerja ut ON ut.id=m.unit_tujuan_id JOIN pengguna p1 ON p1.id=m.pengaju_id LEFT JOIN pengguna p2 ON p2.id=m.penyetuju_id LEFT JOIN pengguna p3 ON p3.id=m.penerima_id
      LEFT JOIN ruangan ra ON ra.id=m.ruangan_asal_id LEFT JOIN ruangan rt ON rt.id=m.ruangan_tujuan_id WHERE m.id=$1`, [ctx.params.id]);
    if (!m) throw new HttpError(404, 'Mutasi tidak ditemukan');
    if (!ctx.user.canUnit(m.asal, ...U.ALL) && !ctx.user.canUnit(m.tujuan, ...U.ALL)) throw new HttpError(403, 'Di luar lingkup unit Anda.');
    const aksi = [];
    if (m.status === 'diajukan' && U.can(ctx, m.asal, 'A5')) aksi.push(form(ctx, `/mutasi/${m.id}/putuskan`, h`${field('Catatan', input('catatan', ''))}<button class="btn primary" name="keputusan" value="setuju">Setujui</button> <button class="btn danger" name="keputusan" value="tolak">Tolak</button>`));
    if (m.status === 'disetujui' && U.can(ctx, m.tujuan, 'A7')) aksi.push(form(ctx, `/mutasi/${m.id}/konfirmasi`, h`${field('Tanggal serah terima', input('tanggal', today(), 'type="date"'))}${field('Ruangan tujuan', select('ruangan_tujuan_id', await U.ruanganOptions(m.unit_tujuan_id), m.ruangan_tujuan_id))}${field('Unit pemakai', select('unit_pemakai_id', await U.pemakaiOptions(m.unit_tujuan_id), ''))}<button class="btn primary">Konfirmasi serah terima dan terbitkan nomor baru</button>`));
    ctx.page('Mutasi ' + m.nomor, h`<div class="card"><dl class="kv"><dt>Aset</dt><dd><a href="/aset/${m.aset_id}">${m.nomor_lama}</a> ${m.nama}</dd><dt>Dari</dt><dd>${m.asal} ${m.asal_nama} ${m.r_asal ? '(' + m.r_asal + ')' : ''}</dd><dt>Ke</dt><dd>${m.tujuan} ${m.tujuan_nama} ${m.r_tujuan ? '(' + m.r_tujuan + ')' : ''}</dd>
      <dt>Alasan</dt><dd>${m.alasan}</dd><dt>Diajukan</dt><dd>${tgl(m.tanggal_ajuan)} oleh ${m.pengaju}</dd><dt>Keputusan unit asal</dt><dd>${m.penyetuju ? `${tgl(m.tanggal_setuju)} oleh ${m.penyetuju} ${m.catatan_setuju || ''}` : '-'}</dd>
      <dt>Serah terima</dt><dd>${m.penerima ? `${tgl(m.tanggal_serah)} diterima ${m.penerima}` : '-'}</dd><dt>Nomor baru</dt><dd class="mono">${m.nomor_baru || '-'}</dd><dt>Status</dt><dd>${badge(m.status)}</dd></dl>
      ${m.status === 'dikonfirmasi' ? h`<p><a class="btn" href="/mutasi/${m.id}/berita-acara" target="_blank">Cetak berita acara serah terima</a> <a class="btn" href="/label/cetak?aset=${m.aset_id}" target="_blank">Cetak label baru</a></p>` : ''}${aksi}</div>`, { crumbs: [['Mutasi', '/mutasi'], [m.nomor]] });
  });
  r.post('/mutasi/:id/putuskan', async ctx => {
    const m = await db.one('SELECT m.*, u.kode asal FROM mutasi_aset m JOIN unit_kerja u ON u.id=m.unit_asal_id WHERE m.id=$1', [ctx.params.id]);
    if (!U.can(ctx, m.asal, 'A5')) throw new HttpError(403, 'Hanya pimpinan unit asal (A5).');
    await db.tx(t => A.setujuiMutasi(t, ctx.who(), m.id, ctx.body.keputusan === 'setuju', ctx.body.catatan, today()));
    ctx.flash('ok', ctx.body.keputusan === 'setuju' ? 'Mutasi disetujui; menunggu konfirmasi unit tujuan.' : 'Mutasi ditolak.'); ctx.redirect('/mutasi/' + m.id);
  });
  r.post('/mutasi/:id/konfirmasi', async ctx => {
    const m = await db.one('SELECT m.*, u.kode tujuan FROM mutasi_aset m JOIN unit_kerja u ON u.id=m.unit_tujuan_id WHERE m.id=$1', [ctx.params.id]);
    if (!U.can(ctx, m.tujuan, 'A7')) throw new HttpError(403, 'Hanya Pengelola Aset Tetap unit tujuan (A7).');
    const a = await db.tx(t => A.konfirmasiMutasi(t, ctx.who(), m.id, U.tanggal(ctx.body.tanggal), { ruangan_tujuan_id: ctx.body.ruangan_tujuan_id || null, unit_pemakai_id: ctx.body.unit_pemakai_id || null }));
    ctx.flash('ok', 'Serah terima dikonfirmasi. Nomor aset baru ' + a.nomor_aset + '; cetak dan pasang label baru.'); ctx.redirect('/mutasi/' + m.id);
  });
  r.get('/mutasi/:id/berita-acara', async ctx => {
    const m = await db.one(`SELECT m.*, a.nama, a.jumlah, a.satuan, a.harga_perolehan, ua.nama asal_nama, ut.nama tujuan_nama, p2.nama_lengkap penyetuju, p2.jabatan penyetuju_jab, p3.nama_lengkap penerima, p3.jabatan penerima_jab
      FROM mutasi_aset m JOIN aset a ON a.id=m.aset_id JOIN unit_kerja ua ON ua.id=m.unit_asal_id JOIN unit_kerja ut ON ut.id=m.unit_tujuan_id LEFT JOIN pengguna p2 ON p2.id=m.penyetuju_id LEFT JOIN pengguna p3 ON p3.id=m.penerima_id WHERE m.id=$1`, [ctx.params.id]);
    if (!m || m.status !== 'dikonfirmasi') throw new HttpError(404, 'Berita acara belum tersedia');
    ctx.report('Berita Acara Serah Terima Mutasi ' + m.nomor, h`<div class="doc"><div class="kop"><img src="/static/logo-ypika.png"><div><b>YAYASAN PENDIDIKAN ISLAM IBN KHALDUN BOGOR</b><br>Universitas Ibn Khaldun Bogor</div></div>
      <h2 class="c">BERITA ACARA SERAH TERIMA MUTASI ASET TETAP</h2><p class="c">Nomor: ${m.nomor}</p>
      <p>Pada tanggal ${tgl(m.tanggal_serah)} telah dilakukan serah terima aset tetap dari <b>${m.asal_nama}</b> kepada <b>${m.tujuan_nama}</b> dengan rincian:</p>
      <table class="rep"><tr><th>Nomor lama</th><th>Nomor baru</th><th>Nama aset</th><th>Jumlah</th><th>Nilai perolehan (Rp)</th></tr><tr><td>${m.nomor_lama}</td><td>${m.nomor_baru}</td><td>${m.nama}</td><td class="c">${num(m.jumlah)} ${m.satuan}</td><td class="r">${rp(m.harga_perolehan)}</td></tr></table>
      <p>Alasan mutasi: ${m.alasan}. Label lama ditarik dan diganti label dengan nomor baru.</p>
      <div class="ttd2"><div>Yang menyerahkan,<br>${m.penyetuju_jab}<br><br><br><br><b>${m.penyetuju}</b></div><div>Yang menerima,<br>${m.penerima_jab}<br><br><br><br><b>${m.penerima}</b></div></div></div>`, { back: '/mutasi/' + m.id, excel: false });
  });

  /* ------------------------------------------------ koreksi nilai */
  r.get('/koreksi', async ctx => {
    const p = []; let sc = U.scopeCond(ctx, 'u.kode', p);
    if (ctx.query.status) { p.push(ctx.query.status); sc += ` AND k.status = $${p.length}`; }
    const bisa = ctx.user.has('A10', 'A16');
    const tabel = await daftar(ctx, {
      judul: 'Daftar Koreksi Nilai Aset', sub: [ctx.query.status ? 'Status: ' + ctx.query.status : 'Semua status'], nomor: true, kosong: 'Belum ada koreksi nilai.', jumlah: ['nilai_bertanda'],
      sql: `SELECT k.id, k.tanggal, k.aset_id, k.arah, k.nilai, CASE WHEN k.arah='kurang' THEN -k.nilai ELSE k.nilai END nilai_bertanda, k.alasan, k.status, a.nomor_aset, a.nama, u.kode unit_kode, p1.nama_lengkap pengaju, p2.nama_lengkap penyetuju
        FROM koreksi_nilai k JOIN aset a ON a.id=k.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id JOIN pengguna p1 ON p1.id=k.pengaju_id LEFT JOIN pengguna p2 ON p2.id=k.penyetuju_id WHERE ${sc}`,
      params: p, urut: "status = 'diajukan' DESC, tanggal DESC",
      kolom: [{ t: 'Tanggal', k: 'tanggal', tgl: true }, { t: 'Aset', k: 'nomor_aset', f: k => h`<a href="/aset/${k.aset_id}" class="mono">${k.nomor_aset}</a> ${k.nama}`, x: k => `${k.nomor_aset} ${k.nama}` }, { t: 'Unit', k: 'unit_kode' }, { t: 'Arah', k: 'arah' },
        { t: 'Nilai (Rp)', k: 'nilai_bertanda', uang: true }, { t: 'Alasan', k: 'alasan' }, { t: 'Pengaju', k: 'pengaju' }, { t: 'Status', k: 'status', f: k => h`${badge(k.status)} ${k.penyetuju || ''}`, x: k => k.status + (k.penyetuju ? ' (' + k.penyetuju + ')' : '') },
        { t: '', ekspor: false, f: k => (k.status === 'diajukan' && bisa ? form(ctx, `/koreksi/${k.id}`, h`${input('catatan', '', 'placeholder="catatan"')}<button class="btn sm primary" name="keputusan" value="setuju">Setujui</button><button class="btn sm danger" name="keputusan" value="tolak">Tolak</button>`, { cls: 'inline' }) : '') }],
    });
    if (!tabel) return;
    ctx.page('Koreksi nilai aset', h`<p class="muted">Koreksi menambah masuk Catatan B.3 dan koreksi mengurangi masuk Catatan C.c pada laporan semester/tahunan; jurnal J-23. Pengajuan dari halaman aset oleh Pengelola Aset Tetap; persetujuan oleh Unit Akuntansi Keuangan (pengaju tidak boleh menyetujui sendiri).</p>
      <form class="filters">${select('status', [['', 'Semua status'], ['diajukan', 'Diajukan'], ['disetujui', 'Disetujui'], ['ditolak', 'Ditolak']], ctx.query.status)}<button class="btn">Saring</button></form>${tabel}`);
  });
  r.post('/koreksi/:id', async ctx => {
    await db.tx(t => A.putuskanKoreksi(t, ctx.who(), ctx.params.id, ctx.body.keputusan === 'setuju', ctx.body.catatan));
    ctx.flash('ok', ctx.body.keputusan === 'setuju' ? 'Koreksi disetujui; nilai aset dan jurnal diperbarui.' : 'Koreksi ditolak.'); ctx.redirect('/koreksi');
  }, { roles: ['A10', 'A16'] });

  /* ------------------------------------------------ label */
  r.get('/label', async ctx => {
    const q = ctx.query; const p = []; let w = U.scopeCond(ctx, 'u.kode', p);
    const STAT = [['', 'Semua label aktif'], ['belum', 'Belum terpasang'], ['belum_cetak', 'Belum dicetak'], ['tercetak', 'Tercetak'], ['terpasang', 'Terpasang'], ['nonaktif', 'Nonaktif'], ['rusak', 'Rusak'], ['hilang', 'Hilang']];
    if (q.status === 'belum') w += " AND l.status IN ('belum_cetak','tercetak')"; else if (q.status) { p.push(q.status); w += ` AND l.status = $${p.length}`; } else w += " AND l.status <> 'nonaktif'";
    if (q.unit) { p.push(q.unit); w += ` AND u.kode = $${p.length}`; }
    const units = (await U.subUnitOptions(ctx, U.ALL)); const c = await ref.load();
    const tabel = await daftar(ctx, {
      judul: 'Daftar Label Aset', sub: [`Status: ${(STAT.find(x => x[0] === (q.status || '')) || [, q.status])[1]}`, q.unit ? 'Sub unit: ' + q.unit : ''], per: 50, kosong: 'Tidak ada label.',
      sql: `SELECT l.id, l.aset_id, l.nomor_aset, l.versi, l.status, l.alasan_nonaktif, a.nama, u.kode unit_kode, t.nama templat, r.kode_ruangan FROM label_aset l JOIN aset a ON a.id=l.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id JOIN templat_label t ON t.id=l.templat_id LEFT JOIN ruangan r ON r.id=a.ruangan_id WHERE ${w}`,
      params: p, urut: 'status, unit_kode, nomor_aset', nomor: true,
      kolom: [{ t: raw('<input type="checkbox" title="Pilih semua di halaman ini" onclick="document.querySelectorAll(\'.pil\').forEach(x=>x.checked=this.checked)">'), ekspor: false, f: l => (['belum_cetak', 'tercetak', 'terpasang'].includes(l.status) ? raw(`<input type="checkbox" class="pil" name="id" value="${esc(l.id)}">`) : '') },
        { t: 'Nomor aset', k: 'nomor_aset', f: l => h`<a class="mono" href="/aset/${l.aset_id}">${l.nomor_aset}</a>` }, { t: 'Nama', k: 'nama' }, { t: 'Unit', k: 'unit_kode' }, { t: 'Ruangan', k: 'kode_ruangan' }, { t: 'Versi', k: 'versi', f: l => 'v' + l.versi, x: l => 'v' + l.versi }, { t: 'Templat', k: 'templat' },
        { t: 'Status', k: 'status', f: l => h`${badge(l.status)} ${l.alasan_nonaktif || ''}`, x: l => String(l.status).replace(/_/g, ' ') + (l.alasan_nonaktif ? ' ' + l.alasan_nonaktif : '') },
        { t: '', ekspor: false, f: l => (l.status === 'tercetak' || l.status === 'belum_cetak' ? raw(`<button class="btn sm" formmethod="post" formaction="/label/${esc(l.id)}/status" name="status" value="terpasang">Terpasang</button>`) : '') }],
      bungkus: tbl => h`<form method="get" action="/label/cetak" target="_blank" class="frm">
        <p><button class="btn primary">Cetak label terpilih</button> &nbsp; Ukuran: ${select('ukuran', [['', 'Sesuai templat'], ['1', 'Besar 8x4'], ['2', 'Standar 6x3'], ['3', 'Kecil 4x2']], '')}</p>
        ${tbl}<input type="hidden" name="_csrf" value="${ctx.session.csrf}"></form>`,
    });
    if (!tabel) return;
    ctx.page('Label aset', h`<form class="filters" method="get">${select('status', STAT, q.status)}
      ${select('unit', [['', 'Semua sub unit']].concat(units.map(([id, l]) => [c.unitById[id].kode, l])), q.unit)}<button class="btn">Saring</button></form>
      <p class="muted">Centang label lalu cetak pada kertas label (A4). Label berukuran sebenarnya: Besar 8 x 4 cm, Standar 6 x 3 cm, Kecil 4 x 2 cm. Setelah ditempel, tandai "terpasang".</p>
      ${tabel}`);
  });
  r.get('/label/cetak', async ctx => {
    const q = ctx.query; const ids = [].concat(q.id || []); const p = [];
    let w;
    const uuid = x => /^[0-9a-f-]{36}$/.test(x);
    if (q.aset) { p.push('{' + [].concat(q.aset).filter(uuid).join(',') + '}'); w = `l.aset_id = ANY($1::uuid[]) AND l.status IN ('belum_cetak','tercetak','terpasang')`; }
    else if (ids.length) { p.push('{' + ids.filter(uuid).join(',') + '}'); w = 'l.id = ANY($1::uuid[])'; }
    else throw U.uerr('Pilih label yang akan dicetak.');
    const rows = await db.all(`SELECT l.*, t.lebar_cm, t.tinggi_cm, u.nama unit_nama, u.kode unit_kode FROM label_aset l JOIN templat_label t ON t.id = coalesce($${p.length + 1}::smallint, l.templat_id) JOIN aset a ON a.id=l.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE ${w} ORDER BY l.nomor_aset`, [...p, q.ukuran || null]);
    for (const l of rows) if (!ctx.user.canUnit(l.unit_kode, ...U.ALL)) throw new HttpError(403, 'Label di luar lingkup unit Anda.');
    await db.tx(async t => { for (const l of rows) if (l.status === 'belum_cetak') await A.labelStatus(t, ctx.who(), l.id, 'tercetak'); });
    ctx.report('Cetak label aset', h`<div class="labels">${rows.map(labelHtml)}</div>`, { back: '/label', excel: false });
  });
  r.post('/label/:id/status', async ctx => {
    const l = await db.one('SELECT l.*, u.kode FROM label_aset l JOIN aset a ON a.id=l.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE l.id=$1', [ctx.params.id]);
    if (!l) throw new HttpError(404, 'Label tidak ditemukan');
    if (!['A7', 'A8', 'A11'].some(x => U.can(ctx, l.kode, x))) throw new HttpError(403, 'Hanya Pengelola Aset, Penanggung Jawab Ruangan, atau Tim Inventarisasi.');
    if (['rusak', 'hilang'].includes(ctx.body.status) && !U.can(ctx, l.kode, 'A7')) throw new HttpError(403, 'Cetak ulang label oleh Pengelola Aset Tetap.');
    await db.tx(t => A.labelStatus(t, ctx.who(), l.id, ctx.body.status, ctx.body.alasan, today()));
    ctx.flash('ok', ctx.body.status === 'terpasang' ? 'Label ditandai terpasang.' : 'Label lama dinonaktifkan; label versi baru siap dicetak.'); ctx.back('/label');
  });

  /* ------------------------------------------------ DIR */
  r.get('/dir', async ctx => {
    const p = []; let sc = U.scopeCond(ctx, 'u.kode', p);
    if (ctx.query.unit) { p.push(ctx.query.unit); sc += ` AND u.kode = $${p.length}`; }
    const units = (await U.subUnitOptions(ctx, U.ALL)); const c = await ref.load();
    const tabel = await daftar(ctx, {
      judul: 'Daftar Ruangan dan Daftar Inventaris Ruangan (DIR)', sub: [ctx.query.unit ? 'Sub unit: ' + ctx.query.unit : ''], nomor: true, jumlah: ['n'],
      sql: `SELECT r.id, r.kode_ruangan, r.nama, u.kode unit_kode, u.nama unit_nama, pj.nama_lengkap pj, (SELECT count(*) FROM aset a WHERE a.ruangan_id=r.id AND a.status IN ('aktif','dimanfaatkan','usulan_hapus')) n,
        (SELECT row_to_json(d) FROM (SELECT id, versi, tanggal, status FROM dir_ruangan WHERE ruangan_id=r.id ORDER BY versi DESC LIMIT 1) d) dir
        FROM ruangan r JOIN unit_kerja u ON u.id=r.unit_id LEFT JOIN pengguna pj ON pj.id=r.penanggung_jawab_id WHERE r.aktif AND ${sc}`, params: p, urut: 'unit_kode, kode_ruangan',
      kolom: [{ t: 'Kode ruangan', k: 'kode_ruangan' }, { t: 'Nama ruangan', k: 'nama' }, { t: 'Sub unit', k: 'unit_kode', x: x => `${x.unit_kode} ${x.unit_nama}` }, { t: 'Penanggung jawab', k: 'pj' }, { t: 'Jumlah aset', k: 'n', angka: true },
        { t: 'DIR terakhir', f: x => (x.dir ? h`v${x.dir.versi} ${tgl(x.dir.tanggal)} ${badge(x.dir.status)}` : '-'), x: x => (x.dir ? `v${x.dir.versi} ${tgl(x.dir.tanggal)} ${x.dir.status}` : '-') },
        { t: '', ekspor: false, f: x => h`<a class="btn sm" href="/laporan/dir?ruangan=${x.id}" target="_blank">Lihat isi terkini</a> ${x.dir ? h`<a class="btn sm" href="/laporan/dir?dir=${x.dir.id}" target="_blank">Cetak v${x.dir.versi}</a>` : ''}
        ${U.can(ctx, x.unit_kode, 'A7') ? button(ctx, `/dir/${x.id}/buat`, 'Buat versi baru', { cls: 'btn sm' }) : ''}
        ${x.dir && x.dir.status === 'draf' && (U.can(ctx, x.unit_kode, 'A8')) ? button(ctx, `/dir/${x.dir.id}/tandatangan`, 'Tanda tangani', { cls: 'btn sm primary' }) : ''}` }],
    });
    if (!tabel) return;
    ctx.page('Daftar Inventaris Ruangan (DIR)', h`<p class="muted">DIR memuat aset tetap di setiap ruangan (Appendix 9), ditandatangani penanggung jawab ruangan dan atasan langsungnya. Buat versi baru setelah ada perubahan isi ruangan.</p>
      <form class="filters" method="get">${select('unit', [['', 'Semua sub unit']].concat(units.map(([id, l]) => [c.unitById[id].kode, l])), ctx.query.unit)}<button class="btn">Saring</button></form>${tabel}`);
  });
  r.post('/dir/:ruangan/buat', async ctx => {
    const rr = await db.one('SELECT r.*, u.kode FROM ruangan r JOIN unit_kerja u ON u.id=r.unit_id WHERE r.id=$1', [ctx.params.ruangan]);
    if (!U.can(ctx, rr.kode, 'A7')) throw new HttpError(403, 'Hanya Pengelola Aset Tetap.');
    await db.tx(t => L.buatDir(t, ctx.who(), rr.id, today())); ctx.flash('ok', 'DIR versi baru dibuat; mintakan tanda tangan penanggung jawab ruangan.'); ctx.redirect('/dir');
  });
  r.post('/dir/:id/tandatangan', async ctx => {
    const d = await db.one('SELECT d.*, u.kode FROM dir_ruangan d JOIN ruangan r ON r.id=d.ruangan_id JOIN unit_kerja u ON u.id=r.unit_id WHERE d.id=$1', [ctx.params.id]);
    if (!U.can(ctx, d.kode, 'A8')) throw new HttpError(403, 'Hanya Penanggung Jawab Ruangan.');
    await db.tx(t => L.tandatanganiDir(t, ctx.who(), d.id)); ctx.flash('ok', 'DIR ditandatangani.'); ctx.redirect('/dir');
  });
};
module.exports.labelHtml = labelHtml;
