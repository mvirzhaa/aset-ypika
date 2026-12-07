'use strict';
/* Penghapusan dan pemindahtanganan (F-10, F-11; UC-22 s.d. UC-27) */
const db = require('../db');
const ref = require('../services/ref');
const H = require('../services/penghapusan');
const { HttpError } = require('../core/http');
const U = require('./_util');
const { daftar } = require('../core/daftar');
const { h, raw, num, rp, tgl, select, input, field, form, button, badge, today, esc } = require('../core/html');

const CARA = Object.entries(H.CARA_LABEL);
const RUMUS = [['kondisi_fisik', 'Aset bergerak: harga perolehan x % kondisi fisik'], ['besi_tua', 'Besi tua: berat x harga per kg'], ['bangunan', 'Bangunan: harga perolehan x % kondisi fisik'], ['tanah', 'Tanah: tertinggi antara harga pasar dan NJOP (penilai independen)'], ['kendaraan', 'Kendaraan: harga pasar x % kondisi x 90%'], ['kendaraan_besi_tua', 'Kendaraan rusak berat: berat x harga per kg']];

async function getUsulan(ctx, id) {
  const u = await db.one('SELECT u.*, uk.kode unit_kode, uk.nama unit_nama, p.nama_lengkap pengusul, p.jabatan pengusul_jab FROM usulan_penghapusan u JOIN unit_kerja uk ON uk.id=u.unit_id JOIN pengguna p ON p.id=u.pengusul_id WHERE u.id=$1', [id]);
  if (!u) throw new HttpError(404, 'Usulan tidak ditemukan');
  if (!ctx.user.canUnit(u.unit_kode, ...U.ALL)) throw new HttpError(403, 'Di luar lingkup Anda.');
  u.aset = await db.all(`SELECT ua.*, a.nomor_aset, a.nama, a.harga_perolehan, a.akumulasi_penyusutan, a.tahun_perolehan, a.jumlah, a.satuan, a.status, k.kode klas_kode, k.nama klas_nama, k.bergerak,
      p.taksiran, p.rumus, p.persen_kondisi, p.berat_kg, p.harga_per_kg, p.harga_pasar, p.njop, p.penilai_independen, pl.nilai_realisasi, pl.pihak_lain, pl.tanggal tgl_laksana, pl.keterangan ket_laksana
    FROM usulan_aset ua JOIN aset a ON a.id=ua.aset_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id LEFT JOIN penaksiran_harga p ON p.usulan_id=ua.usulan_id AND p.aset_id=ua.aset_id LEFT JOIN pelaksanaan_pemindahtanganan pl ON pl.usulan_id=ua.usulan_id AND pl.aset_id=ua.aset_id
    WHERE ua.usulan_id=$1 ORDER BY a.nomor_aset`, [id]);
  u.keputusan = await db.all('SELECT k.*, p.nama_lengkap, p.jabatan FROM persetujuan_penghapusan k JOIN pengguna p ON p.id=k.pengambil_id WHERE usulan_id=$1 ORDER BY k.dibuat_pada', [id]);
  u.next = await H.tahapBerikut(u);
  return u;
}

module.exports = (r) => {
  r.get('/penghapusan', async ctx => {
    const p = []; const sc = U.scopeCond(ctx, 'uk.kode', p);
    const rows = await db.all(`SELECT u.*, uk.kode unit_kode, (SELECT count(*) FROM usulan_aset WHERE usulan_id=u.id) n, (SELECT sum(nilai_buku_saat_usul) FROM usulan_aset WHERE usulan_id=u.id) nb FROM usulan_penghapusan u JOIN unit_kerja uk ON uk.id=u.unit_id WHERE ${sc} ORDER BY u.tanggal DESC`, p);
    for (const x of rows) x.next = await H.tahapBerikut(x);
    const bisa = ctx.user.has('A5', 'A7');
    const tabel = await daftar(ctx, {
      judul: 'Daftar Usulan Penghapusan Aset Tetap', data: rows, nomor: true, jumlah: ['n', 'nb'], kosong: 'Belum ada usulan penghapusan.',
      kolom: [{ t: 'Nomor', k: 'nomor_usulan', f: x => h`<a href="/penghapusan/${x.id}">${x.nomor_usulan}</a>` }, { t: 'Tanggal', k: 'tanggal', tgl: true }, { t: 'Unit', k: 'unit_kode' }, { t: 'Cara', k: 'cara', f: x => H.CARA_LABEL[x.cara], x: x => H.CARA_LABEL[x.cara] },
        { t: 'Jumlah aset', k: 'n', angka: true }, { t: 'Nilai buku saat usul (Rp)', k: 'nb', uang: true }, { t: 'Status', k: 'status', f: x => badge(x.status), x: x => x.status },
        { t: 'Menunggu / berita acara', f: x => (x.next ? h`${x.next.label} (${x.next.peran})` : x.nomor_berita_acara || ''), x: x => (x.next ? `${x.next.label} (${x.next.peran})` : x.nomor_berita_acara || '') }],
    });
    if (!tabel) return;
    ctx.page('Penghapusan aset', h`<p class="muted">Alur: usulan unit (dengan kajian legalitas dan ekonomis) &rarr; rekomendasi Rektor &rarr; pertimbangan Pengawas dan Pembina (aset tidak bergerak) &rarr; keputusan Ketua Pengurus &rarr; penaksiran harga minimum (penjualan/tukar menukar) &rarr; pelaksanaan oleh tim &rarr; persetujuan bukti oleh Rektor &rarr; aset dihapus dan berita acara terbit.</p>
      ${bisa ? h`<p><a class="btn primary" href="/penghapusan/baru">+ Ajukan penghapusan</a></p>` : ''}
      ${tabel}`);
  });
  r.get('/penghapusan/baru', async ctx => {
    const units = await U.subUnitOptions(ctx, ['A5', 'A7']);
    const unitId = ctx.query.unit || (units[0] && units[0][0]);
    const asets = unitId ? await db.all("SELECT a.id, a.nomor_aset, a.nama, a.kondisi, a.harga_perolehan - a.akumulasi_penyusutan nb FROM aset a WHERE a.lokasi_id=$1 AND a.status='aktif' ORDER BY a.kondisi DESC, a.nomor_aset", [unitId]) : [];
    ctx.page('Ajukan penghapusan', h`<form method="get" class="filters">${select('unit', units, unitId)}<button class="btn">Pilih unit</button></form>
      ${form(ctx, '/penghapusan', h`<input type="hidden" name="unit_id" value="${unitId}"><div class="cols">${field('Cara penghapusan', select('cara', CARA, 'penjualan'))}${field('Tanggal', input('tanggal', today(), 'type="date"'))}</div>
      ${field('Alasan penghapusan', raw('<textarea name="alasan" required></textarea>'))}${field('Kajian legalitas (wajib untuk pemindahtanganan)', raw('<textarea name="kajian_legalitas"></textarea>'))}${field('Kajian ekonomis: manfaat, potensi, nilai tambah', raw('<textarea name="kajian_ekonomis"></textarea>'))}
      ${field('Rencana pembangunan kembali (bila dibongkar)', raw('<textarea name="rencana_pembangunan"></textarea>'))}
      <p class="muted small">Kondisi tertentu: barang hilang wajib dilampiri surat keterangan hilang dari Kepolisian dan/atau pernyataan kesanggupan mengganti; barang musnah dilampiri pernyataan ahli; putusan pengadilan dilampiri salinan putusan.</p>
      ${field('Lampiran (foto kondisi terakhir, surat keterangan)', raw('<input type="file" name="berkas" multiple accept=".pdf,.jpg,.jpeg,.png,.webp">'))}
      <h3>Pilih aset</h3><table class="data compact"><tr><th></th><th>Nomor aset</th><th>Nama</th><th>Kondisi</th><th class="r">Nilai buku</th></tr>${asets.map(a => h`<tr><td>${raw(`<input type="checkbox" name="aset_ids" value="${esc(a.id)}">`)}</td><td class="mono">${a.nomor_aset}</td><td>${a.nama}</td><td>${badge(a.kondisi)}</td><td class="r">${rp(a.nb)}</td></tr>`)}</table>
      <button class="btn primary">Ajukan usulan</button>`, { multipart: true })}`, { crumbs: [['Penghapusan', '/penghapusan'], ['Usulan baru']] });
  }, { roles: ['A5', 'A7'] });
  r.post('/penghapusan', async ctx => {
    const unit = await ref.unit(ctx.body.unit_id);
    if (!unit || !(U.can(ctx, unit.kode, 'A5') || U.can(ctx, unit.kode, 'A7'))) throw new HttpError(403, 'Bukan unit Anda.');
    const u = await db.tx(async t => { const x = await H.buatUsulan(t, ctx.who(), { ...ctx.body, aset_ids: [].concat(ctx.body.aset_ids || []), tanggal: U.tanggal(ctx.body.tanggal) }); await U.simpanBerkas(t, ctx, 'surat', 'usulan_penghapusan', x.id, 'Lampiran usulan'); return x; });
    ctx.flash('ok', `Usulan ${u.nomor_usulan} diajukan.`); ctx.redirect('/penghapusan/' + u.id);
  }, { roles: ['A5', 'A7'] });
  r.get('/penghapusan/:id', async ctx => {
    const u = await getUsulan(ctx, ctx.params.id); const nx = u.next;
    const me = nx && ctx.user.has(nx.peran) && (nx.peran !== 'A3' || ctx.user.canUnit(u.unit_kode, 'A3'));
    let aksi = '';
    if (me && ['rekomendasi_rektor', 'pertimbangan', 'keputusan_pengurus'].includes(nx.tahap)) {
      aksi = form(ctx, `/penghapusan/${u.id}/putuskan`, h`<h3>${nx.label}</h3>${nx.tahap === 'pertimbangan' ? field('Sebagai', select('sebagai', [['pengawas', 'Pengawas Yayasan'], ['pembina', 'Pembina Yayasan']], '')) : ''}
        ${field(nx.tahap === 'keputusan_pengurus' ? 'Nomor Surat Keputusan Ketua Pengurus' : 'Nomor surat', input('nomor_surat', ''))}${field('Tanggal', input('tanggal', today(), 'type="date"'))}${field('Catatan / pertimbangan', raw('<textarea name="catatan"></textarea>'))}
        <button class="btn primary" name="keputusan" value="setuju">${nx.tahap === 'pertimbangan' ? 'Beri pertimbangan setuju' : 'Setujui'}</button> <button class="btn danger" name="keputusan" value="tolak">Tolak</button>`);
    }
    const taksirForm = a => form(ctx, `/penghapusan/${u.id}/taksir/${a.aset_id}`, h`${select('rumus', RUMUS, a.rumus || (a.klas_kode.startsWith('3.06') ? 'kendaraan' : a.klas_kode.startsWith('1.') ? 'tanah' : a.klas_kode.startsWith('2.') ? 'bangunan' : 'kondisi_fisik'))}
      ${input('persen_kondisi', a.persen_kondisi, 'type="number" step="0.01" placeholder="% kondisi" style="width:7em"')}${input('harga_pasar', a.harga_pasar, 'type="number" placeholder="harga pasar" style="width:9em"')}${input('njop', a.njop, 'type="number" placeholder="NJOP" style="width:8em"')}
      ${input('berat_kg', a.berat_kg, 'type="number" step="0.01" placeholder="berat kg" style="width:7em"')}${input('harga_per_kg', a.harga_per_kg, 'type="number" placeholder="Rp/kg" style="width:7em"')}${input('penilai_independen', a.penilai_independen, 'placeholder="penilai independen (tanah)"')}<button class="btn sm">Hitung</button>`, { cls: 'inline' });
    const laksForm = a => form(ctx, `/penghapusan/${u.id}/laksanakan/${a.aset_id}`, h`${input('nilai_realisasi', a.nilai_realisasi || (H.PERLU_TAKSIR.includes(u.cara) ? a.taksiran : 0), 'type="number" step="0.01" style="width:9em"')}${input('pihak_lain', a.pihak_lain || '', 'placeholder="pembeli / penerima"')}${input('tanggal', a.tgl_laksana || today(), 'type="date"')}${input('keterangan', a.ket_laksana || '', 'placeholder="keterangan"')}<button class="btn sm">Simpan</button>`, { cls: 'inline' });
    const bolehTaksir = nx && nx.tahap === 'penaksiran' && ctx.user.has('A12');
    const bolehLaks = nx && nx.tahap === 'pelaksanaan' && ctx.user.has('A13');
    if (nx && ['persetujuan_bukti_rektor', 'penyelesaian'].includes(nx.tahap) && ctx.user.has(nx.peran)) {
      aksi = form(ctx, `/penghapusan/${u.id}/selesaikan`, h`<h3>${nx.label}</h3>${field('Nomor surat persetujuan', input('nomor_surat', ''))}${field('Tanggal berita acara', input('tanggal', today(), 'type="date"'))}<p class="muted small">Aset akan dikeluarkan dari daftar aset, jurnal penghapusan dibentuk, label dinonaktifkan, dan Berita Acara Hasil Pelaksanaan Penghapusan diterbitkan.</p><button class="btn primary">Setujui dan hapus aset</button>`, { confirm: 'Aset akan dihapus dari daftar aset. Lanjutkan?' });
    }
    const dok = await db.all("SELECT * FROM dokumen WHERE rujukan_tabel='usulan_penghapusan' AND rujukan_id=$1", [u.id]);
    const tabelAset = await daftar(ctx, {
      judul: 'Aset dalam Usulan Penghapusan ' + u.nomor_usulan, sub: [`${u.unit_kode} ${u.unit_nama}`, `Cara: ${H.CARA_LABEL[u.cara]}`], data: u.aset, nomor: true, jumlah: ['harga_perolehan', 'nilai_buku_saat_usul', 'taksiran', 'nilai_realisasi'],
      kolom: [{ t: 'Nomor aset', k: 'nomor_aset', f: a => h`<a class="mono" href="/aset/${a.aset_id}">${a.nomor_aset}</a>` }, { t: 'Nama', k: 'nama' }, { t: 'Tahun', k: 'tahun_perolehan', x: a => String(a.tahun_perolehan) },
        { t: 'Kondisi', k: 'kondisi_saat_usul', f: a => badge(a.kondisi_saat_usul), x: a => U.KONDISI_SINGKAT[a.kondisi_saat_usul] || a.kondisi_saat_usul }, { t: 'Harga perolehan (Rp)', k: 'harga_perolehan', uang: true },
        { t: 'Nilai buku saat usul (Rp)', k: 'nilai_buku_saat_usul', uang: true }, { t: 'Taksiran minimum (Rp)', k: 'taksiran', uang: true }, { t: 'Realisasi (Rp)', k: 'nilai_realisasi', uang: true }, { t: 'Pihak lain', k: 'pihak_lain' },
        { t: 'Status', k: 'status', f: a => badge(a.status), x: a => a.status }]
        .concat(bolehTaksir || bolehLaks ? [{ t: 'Tindakan', ekspor: false, f: a => h`${bolehTaksir ? h`<div>Taksiran: ${taksirForm(a)}</div>` : ''}${bolehLaks ? h`<div>Pelaksanaan: ${laksForm(a)}</div>` : ''}` }] : []),
    });
    if (!tabelAset) return;
    ctx.page('Usulan penghapusan ' + u.nomor_usulan, h`<div class="grid2"><div class="card"><dl class="kv"><dt>Unit</dt><dd>${u.unit_kode} ${u.unit_nama}</dd><dt>Pengusul</dt><dd>${u.pengusul} (${u.pengusul_jab})</dd><dt>Tanggal</dt><dd>${tgl(u.tanggal)}</dd><dt>Sebab / cara</dt><dd>${u.sebab.replace('_', ' ')} / ${H.CARA_LABEL[u.cara]}</dd>
      <dt>Aset tidak bergerak</dt><dd>${u.ada_tidak_bergerak ? 'Ya (perlu pertimbangan Pengawas dan Pembina)' : 'Tidak'}</dd><dt>Alasan</dt><dd>${u.alasan}</dd><dt>Kajian legalitas</dt><dd>${u.kajian_legalitas || '-'}</dd><dt>Kajian ekonomis</dt><dd>${u.kajian_ekonomis || '-'}</dd>
      <dt>Status</dt><dd>${badge(u.status)} ${nx ? h`menunggu <b>${nx.label}</b> (${nx.peran})` : ''}</dd><dt>SK persetujuan</dt><dd>${u.nomor_sk_persetujuan || '-'}</dd><dt>Berita acara</dt><dd>${u.nomor_berita_acara ? h`${u.nomor_berita_acara} <a href="/laporan/penghapusan?id=${u.id}&dok=ba" target="_blank">cetak</a>` : '-'}</dd>
      <dt>Lampiran</dt><dd>${dok.map(d => h`<a href="/dokumen/${d.id}">${d.nama_berkas}</a> `)}${dok.length ? '' : '-'}</dd></dl>
      <p><a class="btn" href="/laporan/penghapusan?id=${u.id}&dok=usulan" target="_blank">Cetak surat usulan</a> ${u.keputusan.length ? h`<a class="btn" href="/laporan/penghapusan?id=${u.id}&dok=keputusan" target="_blank">Cetak rekomendasi/keputusan</a>` : ''} ${u.aset.some(a => a.taksiran) ? h`<a class="btn" href="/laporan/penghapusan?id=${u.id}&dok=taksiran" target="_blank">Cetak taksiran harga</a>` : ''}</p></div>
      <div class="card"><h3>Riwayat keputusan</h3>${u.keputusan.map(k => h`<p>${tgl(k.tanggal)} <b>${k.tahap.replace(/_/g, ' ')}</b>: ${badge(k.keputusan === 'setuju' ? 'disetujui' : 'ditolak')} ${k.nama_lengkap} (${k.jabatan}) ${k.nomor_surat || ''} ${k.catatan ? '- ' + k.catatan : ''}</p>`)}${u.keputusan.length ? '' : h`<p class="muted">Belum ada keputusan.</p>`}${aksi}</div></div>
      <div class="card"><h3>Aset dalam usulan</h3>${tabelAset}</div>`, { crumbs: [['Penghapusan', '/penghapusan'], [u.nomor_usulan]] });
  });
  r.post('/penghapusan/:id/putuskan', async ctx => {
    const u = await getUsulan(ctx, ctx.params.id); const nx = u.next;
    if (!nx || !ctx.user.has(nx.peran)) throw new HttpError(403, 'Tahap ini menunggu peran ' + (nx ? nx.peran : '-'));
    const st = await db.tx(t => H.putuskan(t, ctx.who(), u.id, { ...ctx.body, tanggal: U.tanggal(ctx.body.tanggal) }));
    ctx.flash('ok', 'Keputusan tercatat; status usulan: ' + st.replace('_', ' ') + '.'); ctx.redirect('/penghapusan/' + u.id);
  });
  r.post('/penghapusan/:id/taksir/:aset', async ctx => {
    const u = await getUsulan(ctx, ctx.params.id);
    const v = await db.tx(t => H.taksir(t, ctx.who(), u.id, ctx.params.aset, { ...ctx.body, tanggal: today() }));
    ctx.flash('ok', 'Taksiran harga minimum Rp' + rp(v)); ctx.redirect('/penghapusan/' + u.id);
  }, { roles: ['A12'] });
  r.post('/penghapusan/:id/laksanakan/:aset', async ctx => {
    const u = await getUsulan(ctx, ctx.params.id);
    await db.tx(t => H.laksanakan(t, ctx.who(), u.id, ctx.params.aset, { ...ctx.body, tanggal: U.tanggal(ctx.body.tanggal) }));
    ctx.flash('ok', 'Pelaksanaan dicatat.'); ctx.redirect('/penghapusan/' + u.id);
  }, { roles: ['A13'] });
  r.post('/penghapusan/:id/selesaikan', async ctx => {
    const u = await getUsulan(ctx, ctx.params.id); const nx = u.next;
    if (!nx || !ctx.user.has(nx.peran)) throw new HttpError(403, 'Tahap ini menunggu peran ' + (nx ? nx.peran : '-'));
    const ba = await db.tx(t => H.selesaikan(t, ctx.who(), u.id, { ...ctx.body, tanggal: U.tanggal(ctx.body.tanggal) }));
    ctx.flash('ok', 'Penghapusan selesai. Berita acara ' + ba + '. Jurnal menunggu posting Unit Akuntansi.'); ctx.redirect('/penghapusan/' + u.id);
  });
};
module.exports.getUsulan = getUsulan;
