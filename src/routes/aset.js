'use strict';
/* Daftar, registrasi, detail, dan tindakan atas aset (UC-05 s.d. UC-12, UC-29, UC-46, UC-47, UC-48). */
const fs = require('fs');
const path = require('path');
const db = require('../db');
const ref = require('../services/ref');
const A = require('../services/aset');
const config = require('../config');
const audit = require('../core/audit');
const xlsx = require('../core/xlsx');
const { qrSvg } = require('../core/qr');
const { HttpError } = require('../core/http');
const { daftar } = require('../core/daftar');
const U = require('./_util');
const { h, raw, num, rp, tgl, waktu, select, input, field, form, button, badge, pager, today } = require('../core/html');

const SUMBER = [['pengadaan', 'Pengadaan / pembelian'], ['hibah', 'Hibah / sumbangan'], ['kerja_sama', 'Hasil kerja sama (KSO, penelitian, pengabdian)'], ['tukar_menukar', 'Tukar menukar'], ['inventarisasi', 'Temuan inventarisasi (belum tercatat)'], ['putusan_pengadilan', 'Putusan pengadilan'], ['lainnya', 'Lainnya']];
const CARA = [['tunai', 'Tunai / transfer bank'], ['kredit', 'Kredit (utang usaha)'], ['hibah', 'Hibah (bukan kas)'], ['nonkas', 'Bukan kas lainnya']];
const yn = [['false', 'Tidak'], ['true', 'Ya']];

/* Isian KIAT per golongan: [nama, label, jenis, pilihan] */
const DET = {
  1: [['luas_m2', 'Luas tanah (m2)', 'number'], ['letak_alamat', 'Letak / alamat', 'text'], ['status_hak', 'Status hak', 'select', [['Hak Milik', 'Hak Milik'], ['Hak Pakai', 'Hak Pakai'], ['Hak Pengelolaan', 'Hak Pengelolaan'], ['Hak Guna Bangunan', 'Hak Guna Bangunan'], ['Wakaf', 'Wakaf'], ['Girik', 'Girik']]],
    ['sertifikat_tanggal', 'Tanggal sertifikat', 'date'], ['sertifikat_nomor', 'Nomor sertifikat', 'text'], ['penggunaan', 'Penggunaan', 'text'], ['koordinat', 'Koordinat (lintang, bujur)', 'text'], ['njop', 'NJOP per m2 (Rp)', 'number']],
  2: [['bertingkat', 'Bertingkat', 'select', yn], ['jumlah_lantai', 'Jumlah lantai', 'number'], ['beton', 'Konstruksi beton', 'select', yn], ['luas_lantai_m2', 'Luas lantai (m2)', 'number'], ['letak_alamat', 'Letak / alamat', 'text'],
    ['dokumen_tanggal', 'Tanggal dokumen gedung', 'date'], ['dokumen_nomor', 'Nomor dokumen (IMB/PBG/sertifikat)', 'text'], ['luas_tanah_m2', 'Luas tanah bangunan (m2)', 'number'], ['status_tanah', 'Status tanah', 'select', [['Hak Milik Yayasan', 'Tanah Hak Milik'], ['Wakaf', 'Tanah Wakaf'], ['Girik', 'Girik']]], ['tanah_aset_id', 'Nomor kode tanah', 'tanah'],
    ['jenis_bangunan', 'Jenis bangunan', 'select', [['permanen', 'Permanen'], ['semi_permanen', 'Semi permanen'], ['tidak_permanen', 'Tidak permanen / darurat']]]],
  3: [['merk_tipe', 'Merk / tipe', 'text'], ['ukuran_cc', 'Ukuran / CC', 'text'], ['bahan', 'Bahan', 'text'], ['nomor_pabrik', 'Nomor pabrik / seri', 'text'], ['nomor_rangka', 'Nomor rangka', 'text'], ['nomor_mesin', 'Nomor mesin', 'text'], ['nomor_polisi', 'Nomor polisi', 'text'], ['nomor_bpkb', 'Nomor BPKB', 'text']],
  4: [['jenis_bangunan', 'Bangunan', 'select', [['P', 'Permanen (P)'], ['SP', 'Semi permanen (SP)'], ['D', 'Darurat (D)']]], ['bertingkat', 'Bertingkat', 'select', yn], ['beton', 'Beton', 'select', yn], ['luas_lantai_m2', 'Luas lantai (m2)', 'number'],
    ['letak_alamat', 'Letak / alamat', 'text'], ['kontrak_tanggal', 'Tanggal kontrak', 'date'], ['kontrak_nomor', 'Nomor kontrak (SPK)', 'text'], ['tanggal_mulai', 'Tanggal mulai pekerjaan', 'date'], ['status_tanah', 'Status tanah', 'select', [['Hak Milik Yayasan', 'Tanah Hak Milik'], ['Wakaf', 'Tanah Wakaf'], ['Girik', 'Girik']]],
    ['tanah_aset_id', 'Nomor kode tanah', 'tanah'], ['nilai_kontrak', 'Nilai kontrak (Rp)', 'number'], ['persen_fisik', 'Capaian fisik (%)', 'number']],
  5: [['judul_penulis', 'Judul / penulis (buku)', 'text'], ['spesifikasi_buku', 'Spesifikasi buku (kertas, CD, ...)', 'text'], ['asal_daerah', 'Asal daerah (kesenian)', 'text'], ['pencipta', 'Pencipta', 'text'], ['spesifikasi_bahan', 'Spesifikasi bahan', 'text'],
    ['jenis_hewan_tumbuhan', 'Jenis hewan / tumbuhan', 'text'], ['ukuran', 'Ukuran', 'text'], ['tahun_cetak', 'Tahun cetak', 'number']],
  7: [['jenis', 'Jenis ATB', 'select', [['perangkat_lunak', 'Perangkat lunak'], ['lisensi', 'Lisensi'], ['hak_cipta', 'Hak cipta'], ['paten_merek', 'Paten / merek'], ['domain', 'Nama domain'], ['basis_data', 'Basis data / konten'], ['lainnya', 'Lainnya']]],
    ['penerbit', 'Penerbit / pengembang', 'text'], ['versi', 'Versi', 'text'], ['cara_perolehan', 'Cara perolehan', 'select', [['beli', 'Beli'], ['kembangkan_sendiri', 'Dikembangkan sendiri'], ['pesan', 'Dipesan'], ['hibah', 'Hibah'], ['berlangganan', 'Berlangganan']]],
    ['nomor_lisensi', 'Nomor lisensi / perjanjian (bukan kunci aktivasi)', 'text'], ['jumlah_pengguna', 'Jumlah pengguna', 'number'], ['berlaku_mulai', 'Berlaku mulai', 'date'], ['berlaku_sampai', 'Berlaku sampai (kosong = tetap)', 'date'], ['lokasi_pasang', 'Lokasi pemasangan', 'text']],
};
async function detailFields(golongan, val = {}) {
  const spec = DET[golongan] || []; if (!spec.length) return '';
  const tanah = spec.some(s => s[2] === 'tanah') ? [['', '(tidak ada)']].concat((await db.all("SELECT a.id, a.nomor_aset, a.nama FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE k.golongan = 1 AND a.status <> 'dihapus' ORDER BY a.nomor_aset")).map(t => [t.id, `${t.nomor_aset} ${t.nama}`])) : [];
  return spec.map(([n, l, tp, o]) => {
    const v = val[n] === null || val[n] === undefined ? '' : String(val[n]);
    let ctl;
    if (tp === 'select') ctl = select('detail[' + n + ']', o, v);
    else if (tp === 'tanah') ctl = select('detail[' + n + ']', tanah, v);
    else ctl = input('detail[' + n + ']', tp === 'date' ? v.slice(0, 10) : v, `type="${tp}"${tp === 'number' ? ' step="any"' : ''}`);
    return field(l, ctl);
  });
}
function bodyDetail(b) { const d = {}; for (const [k, v] of Object.entries(b)) { const m = k.match(/^detail\[(.+)\]$/); if (m) d[m[1]] = v; } return d; }

function asetQuery(ctx) {
  const q = ctx.query; const p = []; const w = [U.scopeCond(ctx, 'u.kode', p)];
  if (q.unit) { p.push(q.unit); p.push(q.unit + '.%'); w.push(`(u.kode = $${p.length - 1} OR u.kode LIKE $${p.length})`); }
  if (q.status) { p.push(q.status); w.push(`a.status = $${p.length}`); } else w.push("a.status NOT IN ('dihapus','dibatalkan')");
  if (q.golongan) { p.push(Number(q.golongan)); w.push(`k.golongan = $${p.length}`); }
  if (q.klas) { p.push(q.klas + '%'); w.push(`k.kode LIKE $${p.length}`); }
  if (q.kondisi) { p.push(q.kondisi); w.push(`a.kondisi = $${p.length}`); }
  if (q.ruangan) { p.push(q.ruangan); w.push(`a.ruangan_id = $${p.length}`); }
  if (q.q) {
    p.push('%' + String(q.q).trim().replace(/[%_]/g, '') + '%');
    w.push(`(a.nomor_aset ILIKE $${p.length} OR a.nama ILIKE $${p.length} OR EXISTS (SELECT 1 FROM aset_peralatan pr WHERE pr.aset_id = a.id AND (pr.merk_tipe ILIKE $${p.length} OR pr.nomor_pabrik ILIKE $${p.length} OR pr.nomor_polisi ILIKE $${p.length})) OR EXISTS (SELECT 1 FROM riwayat_nomor rn WHERE rn.aset_id = a.id AND rn.nomor_lama ILIKE $${p.length}))`);
  }
  return { where: w.join(' AND '), p };
}

module.exports = (r) => {
  r.get('/aset', async ctx => {
    const q = ctx.query;
    const { where, p } = asetQuery(ctx);
    const c = await ref.load();
    const sub = [];
    if (q.unit) sub.push('Unit: ' + q.unit + ' ' + ((c.units.find(x => x.kode === q.unit) || {}).nama || ''));
    else sub.push('Lingkup: ' + (ctx.user.readScope() === null ? 'seluruh Yayasan' : 'unit dalam lingkup pengguna'));
    if (q.golongan) { const g = c.klas.find(k => k.tingkat === 1 && k.golongan === Number(q.golongan)); if (g) sub.push(`Golongan: ${g.kode} ${g.nama}`); }
    if (q.klas) sub.push('Klasifikasi: ' + q.klas); if (q.kondisi) sub.push('Kondisi: ' + U.KONDISI_SINGKAT[q.kondisi]); if (q.status) sub.push('Status: ' + q.status); if (q.q) sub.push('Pencarian: ' + q.q);
    const tabel = await daftar(ctx, {
      judul: 'Daftar Aset Tetap', sub, nomor: true, jumlah: ['harga_perolehan', 'akumulasi_penyusutan', 'nb'], kosong: 'Tidak ada aset yang cocok dengan saringan.',
      sql: `SELECT a.id, a.nomor_aset, a.nama, a.jumlah, a.satuan, a.tahun_perolehan, a.harga_perolehan, a.akumulasi_penyusutan, a.harga_perolehan - a.akumulasi_penyusutan nb, a.kondisi, a.status, a.nup,
          k.kode klas_kode, k.nama klas_nama, u.kode unit_kode, u.singkatan unit_singkat, u.nama unit_nama, r.kode_ruangan
        FROM aset a JOIN klasifikasi_aset k ON k.id = a.klasifikasi_id JOIN unit_kerja u ON u.id = a.lokasi_id LEFT JOIN ruangan r ON r.id = a.ruangan_id WHERE ${where}`,
      params: p, urut: 'unit_kode, klas_kode, tahun_perolehan, nup',
      kolom: [
        { t: 'Nomor aset', k: 'nomor_aset', f: a => h`<a class="mono" href="/aset/${a.id}">${a.nomor_aset}</a>` },
        { t: 'Nama', k: 'nama' },
        { t: 'Sub kelompok', k: 'klas_kode', f: a => `${a.klas_kode} ${a.klas_nama}`, x: a => `${a.klas_kode} ${a.klas_nama}` },
        { t: 'Unit', k: 'unit_kode', f: a => `${a.unit_kode} ${a.unit_singkat || ''}`, x: a => `${a.unit_kode} ${a.unit_nama}` },
        { t: 'Ruangan', k: 'kode_ruangan' },
        { t: 'Tahun', k: 'tahun_perolehan', x: a => String(a.tahun_perolehan) },
        { t: 'Jumlah', k: 'jumlah', cls: 'r', f: a => `${num(a.jumlah)} ${a.satuan}`, x: a => `${num(a.jumlah)} ${a.satuan}` },
        { t: 'Harga perolehan (Rp)', k: 'harga_perolehan', uang: true },
        { t: 'Akumulasi penyusutan (Rp)', k: 'akumulasi_penyusutan', uang: true, tampil: false },
        { t: 'Nilai buku (Rp)', k: 'nb', uang: true },
        { t: 'Kondisi', k: 'kondisi', f: a => U.KONDISI_SINGKAT[a.kondisi], x: a => U.KONDISI_SINGKAT[a.kondisi], tengah: true },
        { t: 'Status', k: 'status', f: a => badge(a.status), x: a => String(a.status).replace(/_/g, ' ') },
      ],
    });
    if (!tabel) return;
    const gol = [['', 'Semua golongan']].concat(c.klas.filter(k => k.tingkat === 1 && ![6, 8].includes(k.golongan)).map(k => [k.golongan, `${k.kode} ${k.nama}`]));
    ctx.page('Daftar aset', h`
      <form class="filters" method="get">${input('q', q.q, 'placeholder="Nomor, nama, merk, nomor polisi"')}
        ${select('unit', await U.unitFilterOptions(ctx), q.unit)}${select('golongan', gol, q.golongan)}${select('kondisi', [['', 'Semua kondisi']].concat(U.KONDISI), q.kondisi)}${select('status', U.STATUS_ASET, q.status)}${q.klas ? h`<input type="hidden" name="klas" value="${q.klas}">` : ''}
        <button class="btn">Saring</button> ${ctx.user.has('A7') ? h`<a class="btn primary" href="/aset/baru">+ Registrasi aset</a>` : ''} <a class="btn" href="/pindai">Pindai QR</a></form>
      ${tabel}`);
  });

  r.get('/aset/baru', async ctx => {
    const units = await U.subUnitOptions(ctx, ['A7']);
    const q = ctx.query;
    if (!q.klas || !q.lokasi) {
      const c = await ref.load();
      const groups = {};
      for (const k of c.klas.filter(x => x.tingkat === 3 && x.aktif)) (groups[k.golongan] = groups[k.golongan] || []).push(k);
      const klasSel = h`<select name="klas" required><option value="">Pilih sub kelompok...</option>${Object.entries(groups).map(([g, ks]) => h`<optgroup label="${g} ${c.klasByKode[g].nama}">${ks.map(k => h`<option value="${k.id}">${k.kode} ${k.nama}</option>`)}</optgroup>`)}</select>`;
      return ctx.page('Registrasi aset', h`<div class="card narrow"><p>Langkah 1: pilih sub unit (kode lokasi) dan sub kelompok klasifikasi. Isian Kartu Inventaris Aset Tetap (KIAT) menyesuaikan golongan.</p>
        <form method="get" class="frm">${field('Sub unit / kode lokasi', select('lokasi', units, units[0] && units[0][0], 'required'))}${field('Sub kelompok klasifikasi', klasSel)}<button class="btn primary">Lanjut</button></form></div>`, { crumbs: [['Aset', '/aset'], ['Registrasi']] });
    }
    const k = await ref.klas(q.klas); const lok = await ref.unit(q.lokasi);
    if (!k || !lok || !ctx.user.canUnit(lok.kode, 'A7')) throw new HttpError(403, 'Anda tidak berwenang mencatat aset di sub unit ini.');
    const c = await ref.load(); const kh = c.khById[k.kelompok_harta_id];
    const khOpt = [['', '(tidak disusutkan)']].concat(c.kh.map(x => [x.id, `${x.nama} - ${x.masa_manfaat_tahun} tahun (${num(x.tarif_garis_lurus)}%)`]));
    const batas = await ref.batasKapitalisasi(k);
    const nomorContoh = A.formatNomor(lok.kode_lokasi, today().slice(0, 4), k.kode_lima_digit, 1).replace(/\.001$/, '.NUP');
    ctx.page('Registrasi aset', h`<form method="post" action="/aset" class="frm card" enctype="multipart/form-data">${U.h`<input type="hidden" name="_csrf" value="${ctx.session.csrf}">`}
      <input type="hidden" name="lokasi_id" value="${lok.id}"><input type="hidden" name="klasifikasi_id" value="${k.id}">
      <p><b>${lok.kode} ${lok.nama}</b> &middot; <b>${k.kode} ${k.nama}</b> (golongan ${k.golongan}) &middot; contoh nomor: <span class="mono">${nomorContoh}</span>
      ${batas ? h` &middot; batas kapitalisasi Rp${rp(batas)} per satuan` : ''} &middot; <a href="/aset/baru">ganti</a></p>
      <div class="cols">
      ${field('Nama / jenis aset', input('nama', '', 'required maxlength="200"'))}
      ${field('Jumlah', input('jumlah', k.golongan === 1 ? '' : '1', 'type="number" step="any" min="0"'), k.golongan === 1 ? 'Untuk tanah, kosongkan: jumlah diambil dari luas (m2).' : 'Barang tanpa nomor pabrik yang sama jenis, harga, dan lokasi boleh dicatat satu baris (KIAT kolom 1).')}
      ${field('Satuan', input('satuan', k.satuan))}
      ${field('Tanggal perolehan (BAST / serah terima)', input('tanggal_perolehan', today(), 'type="date" required'))}
      ${field('Tahun perolehan diperkirakan?', select('tahun_perkiraan', [['false', 'Tidak'], ['true', 'Ya (aset hasil inventarisasi)']], 'false'))}
      ${field('Sumber perolehan', select('sumber_perolehan', SUMBER, 'pengadaan'))}
      ${field('Cara pembayaran', select('cara_bayar', CARA, 'tunai'))}
      ${field('Pembatasan dari pemberi (hibah)', select('pembatasan', [['tanpa', 'Tanpa pembatasan'], ['dengan', 'Dengan pembatasan']], 'tanpa'))}
      ${field('Pemberi hibah / mitra', input('pemberi', ''))}
      ${field('Sumber dana', input('dana', 'Anggaran ' + (lok.singkatan || lok.nama)))}
      ${field('Harga perolehan total (Rp)', input('harga_perolehan', '', 'type="number" step="0.01" min="0" required'), 'Semua biaya sampai siap pakai. Bila harga tidak diketahui, isi taksiran nilai wajar.')}
      ${field('Nilai wajar / taksiran?', select('nilai_wajar', [['false', 'Tidak'], ['true', 'Ya']], 'false'))}
      ${k.disusutkan ? h`${field('Kelompok harta (acuan)', select('kelompok_harta_id', khOpt, k.kelompok_harta_id))}
        ${field('Masa manfaat (bulan)', input('masa_manfaat_bulan', kh ? kh.masa_manfaat_tahun * 12 : '', 'type="number" min="1" required'), 'Diisi pengguna; nilai awal dari kelompok harta. Penyusutan garis lurus mulai bulan berikutnya.')}
        ${field('Nilai sisa (Rp)', input('nilai_sisa', '0', 'type="number" step="0.01" min="0"'))}` : h`<p class="muted">Sub kelompok ini tidak disusutkan.</p>`}
      ${field('Kondisi', select('kondisi', U.KONDISI, 'baik'))}
      ${field('Ruangan', select('ruangan_id', await U.ruanganOptions(lok.id), ''))}
      ${field('Unit pemakai (program studi)', select('unit_pemakai_id', await U.pemakaiOptions(lok.id), ''))}
      ${field('Dasar dokumen (nomor BAST / bukti)', input('dasar_dokumen', '', 'required'))}
      ${field('Keterangan', input('keterangan', ''))}
      </div><h3>Isian KIAT ${k.golongan === 7 ? '6 (aset tak berwujud)' : k.golongan}</h3><div class="cols">${await detailFields(k.golongan)}</div>
      ${k.golongan === 7 ? h`<h3>Keterkaitan dengan aset tetap (opsional)</h3><div class="cols">${field('Nomor aset induk / perangkat (terpasang pada)', input('kaitan_nomor', '', 'placeholder="mis. 1.04.2022.30701.001"'))}</div>` : ''}
      <h3>Dokumen</h3>${field('Unggah BAST, faktur, foto (PDF/JPG/PNG, boleh lebih dari satu)', raw('<input type="file" name="berkas" multiple accept=".pdf,.jpg,.jpeg,.png,.webp">'))}
      <button class="btn primary">Simpan dan terbitkan nomor</button></form>`, { crumbs: [['Aset', '/aset'], ['Registrasi']] });
  }, { roles: ['A7'] });

  r.post('/aset', async ctx => {
    const b = ctx.body; const lok = await ref.unit(b.lokasi_id);
    if (!lok || !ctx.user.canUnit(lok.kode, 'A7')) throw new HttpError(403, 'Anda tidak berwenang mencatat aset di sub unit ini.');
    const d = { ...b, detail: bodyDetail(b), tahun_perkiraan: b.tahun_perkiraan === 'true', nilai_wajar: b.nilai_wajar === 'true' };
    const a = await db.tx(async t => {
      if (b.kaitan_nomor) {
        const ind = await t.one('SELECT id FROM aset WHERE nomor_aset = $1', [String(b.kaitan_nomor).trim()]);
        if (!ind) throw U.uerr('Nomor aset induk tidak ditemukan.'); d.kaitan = [{ aset_berwujud_id: ind.id }];
      }
      const x = await A.registrasi(t, ctx.who(), d);
      await U.simpanBerkas(t, ctx, 'bast', 'aset', x.id, 'Dokumen perolehan');
      return x;
    });
    ctx.flash('ok', `Aset tercatat dengan nomor ${a.nomor_aset}. Jurnal perolehan menunggu verifikasi Kepala Unit Akuntansi.` + (a.peringatan_nup ? ' ' + a.peringatan_nup : ''));
    ctx.redirect('/aset/' + a.id);
  }, { roles: ['A7'] });

  r.get('/a/:nomor', async ctx => {
    const n = String(ctx.params.nomor).replace(/^YPIKA-ASET:/, '').trim();
    const a = await db.one('SELECT id FROM aset WHERE nomor_aset = $1', [n]) || await db.one('SELECT aset_id AS id FROM riwayat_nomor WHERE nomor_lama = $1', [n]);
    if (!a) throw new HttpError(404, 'Nomor aset ' + n + ' tidak ditemukan.');
    const lab = await db.one("SELECT status FROM label_aset WHERE nomor_aset = $1 ORDER BY versi DESC LIMIT 1", [n]);
    if (lab && ['nonaktif', 'rusak', 'hilang'].includes(lab.status)) ctx.flash('warn', 'Label yang dipindai sudah tidak aktif (nomor lama atau label diganti). Periksa label fisik.');
    ctx.redirect('/aset/' + a.id);
  });
  r.get('/pindai', async ctx => {
    ctx.page('Pindai kode QR aset', h`<div class="card narrow"><p>Arahkan pemindai (scanner) atau kamera ke kode QR label. Pemindai USB akan mengetik isi kode dan menekan Enter otomatis.</p>
      <form method="get" action="/pindai/buka" class="frm">${field('Isi kode QR / nomor aset', input('kode', '', 'autofocus required placeholder="YPIKA-ASET:1.08.2024.30104.001"'))}<button class="btn primary">Buka aset</button></form>
      <div id="kamera" class="kamera"><button type="button" class="btn" id="mulaiKamera">Pindai dengan kamera</button><video id="video" playsinline hidden></video><p class="muted small" id="infoKamera"></p></div></div>`);
  });
  r.get('/pindai/buka', async ctx => ctx.redirect('/a/' + encodeURIComponent(String(ctx.query.kode || '').trim())));

  r.get('/aset/:id', async ctx => {
    const a = await U.getAset(ctx, ctx.params.id); const k = await ref.klas(a.klasifikasi_id); const kode = a.unit_kode;
    const [det, tx, rn, rk, kp, kor, mut, lab, pen, kt, dk, dok, logs, atbFor] = await Promise.all([
      U.h && (DET[k.golongan] ? db.one(`SELECT * FROM ${A.DETAIL[k.golongan][0]} WHERE aset_id = $1`, [a.id]) : null),
      db.all('SELECT t.*, kk.kode klas_kode, u.kode unit_kode FROM transaksi_aset t JOIN klasifikasi_aset kk ON kk.id=t.klasifikasi_id JOIN unit_kerja u ON u.id=t.unit_id WHERE t.aset_id=$1 ORDER BY t.tanggal, t.id', [a.id]),
      db.all('SELECT * FROM riwayat_nomor WHERE aset_id=$1 ORDER BY tanggal', [a.id]),
      db.all('SELECT r.*, p.nama_lengkap FROM riwayat_kondisi r LEFT JOIN pengguna p ON p.id=r.dilaporkan_oleh WHERE aset_id=$1 ORDER BY tanggal DESC', [a.id]),
      db.all('SELECT * FROM kapitalisasi_pengeluaran WHERE aset_id=$1 ORDER BY tanggal', [a.id]),
      db.all('SELECT * FROM koreksi_nilai WHERE aset_id=$1 ORDER BY tanggal', [a.id]),
      db.all('SELECT m.*, ua.kode asal, ut.kode tujuan FROM mutasi_aset m JOIN unit_kerja ua ON ua.id=m.unit_asal_id JOIN unit_kerja ut ON ut.id=m.unit_tujuan_id WHERE aset_id=$1 ORDER BY tanggal_ajuan', [a.id]),
      db.all('SELECT l.*, t.nama templat FROM label_aset l JOIN templat_label t ON t.id=l.templat_id WHERE aset_id=$1 ORDER BY versi DESC', [a.id]),
      db.all("SELECT p.periode, d.beban, d.akumulasi_akhir, d.nilai_buku_akhir, d.bulan_ke FROM penyusutan_detail d JOIN penyusutan_periode p ON p.id=d.periode_id WHERE d.aset_id=$1 AND p.status<>'pratinjau' ORDER BY p.periode DESC LIMIT 13", [a.id]),
      db.all('SELECT ka.*, ab.nomor_aset b_nomor, ab.nama b_nama, ab.id b_id, at.nomor_aset t_nomor, at.nama t_nama, at.id t_id, r.kode_ruangan, uk.nama unit_nama FROM keterkaitan_aset ka LEFT JOIN aset ab ON ab.id=ka.aset_berwujud_id JOIN aset at ON at.id=ka.atb_id LEFT JOIN ruangan r ON r.id=ka.ruangan_id LEFT JOIN unit_kerja uk ON uk.id=ka.unit_id WHERE ka.atb_id=$1 OR ka.aset_berwujud_id=$1 ORDER BY ka.berlaku_dari', [a.id]),
      db.all('SELECT * FROM dokumen_kepemilikan WHERE aset_id=$1', [a.id]),
      db.all("SELECT * FROM dokumen WHERE rujukan_tabel='aset' AND rujukan_id=$1 ORDER BY dibuat_pada", [a.id]),
      db.all("SELECT l.*, p.nama_lengkap pelaku, q.nama_lengkap atas_nama FROM log_audit l LEFT JOIN pengguna p ON p.id=l.pelaku_id LEFT JOIN pengguna q ON q.id=l.atas_nama_id WHERE l.objek_id=$1 ORDER BY l.id DESC LIMIT 20", [a.id]),
      k.golongan === 7 ? null : null,
    ]);
    const judulAset = `${a.nomor_aset} ${a.nama}`;
    const tabelTx = await daftar(ctx, {
      kunci: 'tx', judul: 'Buku Transaksi Aset', sub: [judulAset], per: 10, nomor: true, data: tx,
      kolom: [{ t: 'Tanggal', k: 'tanggal', tgl: true }, { t: 'Jenis', k: 'jenis_transaksi' }, { t: 'Bagian', k: 'bagian_laporan' }, { t: 'Nomor saat itu', k: 'nomor_aset', cls: 'mono' }, { t: 'Unit', k: 'unit_kode' }, { t: 'Klasifikasi', k: 'klas_kode' },
        { t: 'Jumlah', k: 'jumlah', angka: true, f: t => (t.arah === 'kurang' ? '-' : '') + num(t.jumlah), x: t => (t.arah === 'kurang' ? -1 : 1) * Number(t.jumlah) },
        { t: 'Nilai (Rp)', k: 'nilai', uang: true, f: t => (t.arah === 'kurang' ? '-' : '') + rp(t.nilai), x: t => (t.arah === 'kurang' ? -1 : 1) * Number(t.nilai) },
        { t: 'Akumulasi (Rp)', k: 'akumulasi', uang: true }, { t: 'Keterangan', k: 'keterangan', f: t => h`${t.keterangan || ''}${t.jurnal_id ? h` <a href="/akuntansi/jurnal/${t.jurnal_id}">jurnal</a>` : ''}`, x: t => t.keterangan || '' }],
    });
    if (!tabelTx) return;
    const tabelPs = await daftar(ctx, {
      kunci: 'ps', judul: 'Riwayat Penyusutan / Amortisasi Aset', sub: [judulAset], per: 10, kosong: 'Belum ada penyusutan yang disetujui.',
      sql: "SELECT p.periode, d.bulan_ke, d.beban, d.akumulasi_akhir, d.nilai_buku_akhir FROM penyusutan_detail d JOIN penyusutan_periode p ON p.id=d.periode_id WHERE d.aset_id=$1 AND p.status<>'pratinjau'", params: [a.id], urut: 'periode DESC', jumlah: ['beban'],
      kolom: [{ t: 'Periode', k: 'periode' }, { t: 'Bulan ke', k: 'bulan_ke', angka: true }, { t: 'Beban (Rp)', k: 'beban', uang: true }, { t: 'Akumulasi (Rp)', k: 'akumulasi_akhir', uang: true }, { t: 'Nilai buku (Rp)', k: 'nilai_buku_akhir', uang: true }],
    });
    if (!tabelPs) return;
    const tabelLog = await daftar(ctx, {
      kunci: 'lg', judul: 'Log Audit Aset', sub: [judulAset], per: 10, nomor: true,
      sql: 'SELECT l.id, l.waktu, l.aksi, l.ringkasan, p.nama_lengkap pelaku, q.nama_lengkap atas_nama FROM log_audit l LEFT JOIN pengguna p ON p.id=l.pelaku_id LEFT JOIN pengguna q ON q.id=l.atas_nama_id WHERE l.objek_id=$1', params: [a.id], urut: 'id DESC',
      kolom: [{ t: 'Waktu', k: 'waktu', f: l => waktu(l.waktu), x: l => waktu(l.waktu) }, { t: 'Aksi', k: 'aksi' }, { t: 'Ringkasan', k: 'ringkasan' }, { t: 'Pelaku', k: 'pelaku' }, { t: 'Atas nama', k: 'atas_nama' }],
    });
    if (!tabelLog) return;
    const tabelKt = await daftar(ctx, {
      kunci: 'kt', judul: 'Keterkaitan Aset Tak Berwujud dan Aset Tetap', sub: [judulAset], data: kt, per: 10,
      kolom: [{ t: 'ATB', k: 't_nomor', f: x => h`<a href="/aset/${x.t_id}">${x.t_nomor}</a> ${x.t_nama}`, x: x => `${x.t_nomor} ${x.t_nama}` }, { t: 'Jenis kaitan', k: 'jenis_kaitan', f: x => x.jenis_kaitan.replace(/_/g, ' '), x: x => x.jenis_kaitan.replace(/_/g, ' ') },
        { t: 'Aset / ruangan / unit', f: x => (x.b_id ? h`<a href="/aset/${x.b_id}">${x.b_nomor}</a> ${x.b_nama}` : x.kode_ruangan || x.unit_nama || '-'), x: x => (x.b_id ? `${x.b_nomor} ${x.b_nama}` : x.kode_ruangan || x.unit_nama || '-') },
        { t: 'Berlaku', f: x => `${tgl(x.berlaku_dari)} s.d. ${x.berlaku_sampai ? tgl(x.berlaku_sampai) : 'sekarang'} ${x.catatan || ''}`, x: x => `${tgl(x.berlaku_dari)} s.d. ${x.berlaku_sampai ? tgl(x.berlaku_sampai) : 'sekarang'} ${x.catatan || ''}`.trim() },
        { t: '', ekspor: false, f: x => (!x.berlaku_sampai && U.can(ctx, kode, 'A7') ? button(ctx, `/aset/${a.id}/kaitan/${x.id}/lepas`, 'Lepas', { cls: 'btn sm' }) : '') }],
    });
    if (!tabelKt) return;
    const edit = U.can(ctx, kode, 'A7') && ['aktif', 'dimanfaatkan'].includes(a.status);
    const aktif = ['aktif', 'dimanfaatkan'].includes(a.status);
    const labelAktif = lab.find(l => ['belum_cetak', 'tercetak', 'terpasang'].includes(l.status));
    const bebanBln = a.masa_manfaat_bulan > a.bulan_tersusut ? (a.harga_perolehan - a.nilai_sisa - a.akumulasi_penyusutan) / (a.masa_manfaat_bulan - a.bulan_tersusut) : 0;
    const detRows = (DET[k.golongan] || []).map(([n, l, tp, o]) => {
      let v = det ? det[n] : null;
      if (tp === 'select' && o) { const f = o.find(x => String(x[0]) === String(v)); if (f) v = f[1]; }
      if (tp === 'tanah' && v) v = h`<a href="/aset/${v}">lihat tanah</a>`;
      if (tp === 'date') v = tgl(v); if (tp === 'number' && v !== null && v !== '') v = num(v);
      return h`<dt>${l}</dt><dd>${v === null || v === undefined || v === '' ? '-' : v}</dd>`;
    });
    const klasTujuan = (await U.klasOptions()).filter(([id]) => { const kk = (ref.load && true) && id !== k.id; return kk; });
    const c = await ref.load();
    const klasTujuanF = klasTujuan.filter(([id]) => (c.klasById[id].golongan === 7) === (k.golongan === 7));
    const unitTujuan = (await U.subUnitOptions(ctx)).filter(([id]) => id !== a.lokasi_id);
    const tindakan = [];
    if (aktif && (U.can(ctx, kode, 'A7') || U.can(ctx, kode, 'A8'))) tindakan.push(h`<details><summary>Ubah kondisi</summary>${form(ctx, `/aset/${a.id}/kondisi`, h`${field('Kondisi baru', select('kondisi', U.KONDISI, a.kondisi))}${field('Tanggal', input('tanggal', today(), 'type="date"'))}${field('Catatan', input('catatan', ''))}<p class="small muted">Kriteria: B utuh dan berfungsi baik; RR utuh tetapi perlu perbaikan ringan tanpa mengganti komponen pokok; RB tidak utuh/tidak berfungsi atau perlu perbaikan besar yang tidak ekonomis.</p><button class="btn">Simpan kondisi</button>`)}</details>`);
    if (edit) {
      tindakan.push(h`<details><summary>${k.golongan === 4 || k.kode === '7.04.01' ? 'Catat pembayaran termin / pengerjaan' : 'Catat pengeluaran (kapitalisasi atau pemeliharaan)'}</summary>${form(ctx, `/aset/${a.id}/pengeluaran`, h`
        ${field('Uraian', input('uraian', '', 'required'))}${field('Jumlah (Rp)', input('jumlah', '', 'type="number" step="0.01" min="1" required'))}${field('Tanggal', input('tanggal', today(), 'type="date"'))}
        ${field('Cara bayar', select('cara_bayar', [['tunai', 'Tunai / bank'], ['kredit', 'Kredit']], 'tunai'))}
        ${k.golongan === 4 ? field('Capaian fisik (%)', input('persen_fisik', '', 'type="number" min="0" max="100"')) : h`${field('Kategori', select('kategori', [['renovasi', 'Renovasi'], ['rehabilitasi', 'Rehabilitasi'], ['restorasi', 'Restorasi'], ['pengembangan', 'Pengembangan'], ['penambahan', 'Penambahan'], ['pemeliharaan', 'Pemeliharaan rutin']], 'renovasi'))}
        ${field('Menambah masa manfaat, kapasitas, mutu, atau kinerja?', select('menambah_manfaat', [['false', 'Tidak (dibebankan sebagai pemeliharaan)'], ['true', 'Ya (dikapitalisasi bila di atas batas)']], 'false'))}
        ${field('Tambahan masa manfaat (bulan)', input('tambah_masa_bulan', '0', 'type="number" min="0"'))}`}
        <button class="btn">Simpan</button>`)}</details>`);
      tindakan.push(h`<details><summary>Ajukan koreksi nilai</summary>${form(ctx, `/aset/${a.id}/koreksi`, h`${field('Arah', select('arah', [['tambah', 'Menambah nilai'], ['kurang', 'Mengurangi nilai']], 'tambah'))}${field('Nilai (Rp)', input('nilai', '', 'type="number" step="0.01" min="1" required'))}${field('Tanggal', input('tanggal', today(), 'type="date"'))}${field('Alasan dan dasar dokumen', raw('<textarea name="alasan" required minlength="10"></textarea>'))}<button class="btn">Ajukan ke Unit Akuntansi</button>`)}</details>`);
      tindakan.push(h`<details><summary>${k.golongan === 4 ? 'Alihkan BDP menjadi bangunan (selesai 100%)' : k.kode === '7.04.01' ? 'Alihkan ATB dalam pengerjaan menjadi ATB jadi' : 'Reklasifikasi'}</summary>${form(ctx, `/aset/${a.id}/reklasifikasi`, h`
        ${field('Sub kelompok tujuan', select('klasifikasi_id', klasTujuanF.filter(([id]) => k.golongan === 4 ? c.klasById[id].golongan === 2 : true), ''))}${field('Tanggal', input('tanggal', today(), 'type="date"'))}
        ${field('Masa manfaat baru (bulan, kosong = otomatis)', input('masa_manfaat_bulan', k.golongan === 4 ? '240' : '', 'type="number" min="0"'))}${field('Alasan / dasar (BAST)', input('alasan', '', 'required'))}
        <p class="small muted">Nomor baru diterbitkan (NUP dihitung ulang); nomor lama menjadi alias; label lama dinonaktifkan.</p><button class="btn">Proses</button>`, { confirm: 'Nomor aset akan berubah. Lanjutkan?' })}</details>`);
    }
    if (a.status === 'aktif' && (U.can(ctx, kode, 'A7') || U.can(ctx, kode, 'A9'))) tindakan.push(h`<details><summary>Ajukan mutasi ke sub unit lain</summary>${form(ctx, `/aset/${a.id}/mutasi`, h`${field('Sub unit tujuan', select('unit_tujuan_id', unitTujuan, ''))}${field('Tanggal', input('tanggal', today(), 'type="date"'))}${field('Alasan', input('alasan', '', 'required'))}<p class="small muted">Disetujui pimpinan unit asal (A5) lalu dikonfirmasi Pengelola Aset unit tujuan; nomor aset berubah mengikuti lokasi tujuan.</p><button class="btn">Ajukan mutasi</button>`)}</details>`);
    if (edit && k.golongan === 7) {
      tindakan.push(h`<details><summary>Kaitkan dengan aset tetap / ruangan</summary>${form(ctx, `/aset/${a.id}/kaitan`, h`${field('Jenis kaitan', select('jenis_kaitan', [['terpasang_pada', 'Terpasang pada aset (perangkat)'], ['dipakai_ruangan_unit', 'Dipakai ruangan atau unit']], 'terpasang_pada'))}
        ${field('Nomor aset perangkat', input('nomor', ''))}${field('atau ruangan', select('ruangan_id', await U.ruanganOptions(a.lokasi_id), ''))}${field('Berlaku dari', input('tanggal', today(), 'type="date"'))}<button class="btn">Simpan kaitan</button>`)}</details>`);
      if (det && det.berlaku_sampai) tindakan.push(h`<details><summary>Perpanjang lisensi</summary>${form(ctx, `/aset/${a.id}/lisensi`, h`${field('Berlaku sampai', input('sampai', '', 'type="date" required'))}${field('Nomor lisensi baru', input('nomor', ''))}<p class="small muted">Biaya perpanjangan dicatat lewat "Catat pengeluaran": berjangka sampai 1 tahun dibebankan.</p><button class="btn">Simpan</button>`)}</details>`);
    }
    if (edit) {
      tindakan.push(h`<details><summary>Ubah data umum dan isian KIAT</summary><p><a class="btn" href="/aset/${a.id}/ubah">Buka formulir ubah</a></p></details>`);
      tindakan.push(h`<details><summary>Dokumen kepemilikan dan berkas</summary>${form(ctx, `/aset/${a.id}/dokumen`, h`${field('Jenis', select('jenis', [['', '(hanya unggah berkas)'], ['sertifikat_tanah', 'Sertifikat tanah'], ['bpkb', 'BPKB'], ['imb', 'IMB / PBG'], ['akta', 'Akta'], ['lainnya', 'Lainnya']], ''))}${field('Nomor dokumen', input('nomor', ''))}
        ${field('Tempat simpan asli', select('tempat_simpan', [['pengurus_yayasan', 'Pengurus Yayasan (sertifikat tanah dan BPKB)'], ['pengelola_aset', 'Pengelola Aset Tetap']], 'pengurus_yayasan'))}${field('Unggah berkas', raw('<input type="file" name="berkas" multiple accept=".pdf,.jpg,.jpeg,.png,.webp">'))}<button class="btn">Simpan</button>`, { multipart: true })}</details>`);
    }
    const nilaiRow = (l, v) => h`<dt>${l}</dt><dd class="r">${v}</dd>`;
    ctx.page(`${a.nomor_aset}`, h`
      <div class="aset-head"><div><h2 class="nm">${a.nama}</h2><p>${a.klas_kode} ${a.klas_nama} &middot; ${a.kode_lokasi} ${a.lokasi_nama}${a.ruangan_nama ? h` &middot; ruangan ${a.kode_ruangan} ${a.ruangan_nama}` : ''}${a.unit_pemakai_nama ? h` &middot; pemakai: ${a.unit_pemakai_nama}` : ''}</p>
        <p>${badge(a.status)} ${badge(a.kondisi)} ${rn.length ? h`<span class="muted">Alias: ${rn.map(x => x.nomor_lama).join(', ')}</span>` : ''}</p></div>
        <div class="qr">${raw(qrSvg('YPIKA-ASET:' + a.nomor_aset, { size: 120 }))}<small class="mono">${a.nomor_aset}</small></div></div>
      <div class="grid3">
        <div class="card"><h3>Identitas</h3><dl class="kv"><dt>Nomor aset</dt><dd class="mono">${a.nomor_aset}</dd><dt>Kode lokasi / tahun</dt><dd>${a.kode_lokasi} / ${a.tahun_perolehan}${a.tahun_perkiraan ? ' (perkiraan)' : ''}</dd><dt>Kode klasifikasi / NUP</dt><dd>${a.klas5} / ${String(a.nup).padStart(3, '0')}</dd>
          <dt>Jumlah</dt><dd>${num(a.jumlah)} ${a.satuan}</dd><dt>Sumber perolehan</dt><dd>${a.sumber_perolehan.replace(/_/g, ' ')}${a.pembatasan === 'dengan' ? ' (dengan pembatasan)' : ''}</dd><dt>Tanggal perolehan</dt><dd>${tgl(a.tanggal_perolehan)}</dd>
          <dt>Dasar dokumen</dt><dd>${a.dasar_dokumen || '-'}</dd><dt>Dana</dt><dd>${a.dana || '-'}</dd><dt>Keterangan</dt><dd>${a.keterangan || '-'}</dd>${a.tanggal_hapus ? h`<dt>Tanggal hapus</dt><dd>${tgl(a.tanggal_hapus)}</dd>` : ''}</dl></div>
        <div class="card"><h3>Nilai</h3><dl class="kv">${nilaiRow('Harga perolehan', 'Rp' + rp(a.harga_perolehan))}${nilaiRow('Akumulasi penyusutan', 'Rp' + rp(a.akumulasi_penyusutan))}${nilaiRow('Nilai buku', h`<b>Rp${rp(a.nilai_buku)}</b>`)}${nilaiRow('Nilai sisa', 'Rp' + rp(a.nilai_sisa))}
          ${nilaiRow('Masa manfaat', a.masa_manfaat_bulan ? `${a.masa_manfaat_bulan} bulan (${num(a.masa_manfaat_bulan / 12, 1)} tahun; tarif ${num(1200 / a.masa_manfaat_bulan, 2)}% per tahun)` : 'tidak disusutkan')}
          ${nilaiRow('Sudah disusutkan', a.masa_manfaat_bulan ? `${a.bulan_tersusut} bulan sejak ${tgl(a.mulai_susut)}` : '-')}${nilaiRow('Beban per bulan berikutnya', bebanBln > 0 ? 'Rp' + rp(bebanBln) : '-')}</dl>
          ${pen.length ? h`<p><a href="#daftar-ps">Riwayat penyusutan per bulan &darr;</a></p>` : ''}</div>
        <div class="card"><h3>Label</h3>${!k.label_fisik ? h`<p class="muted">${k.golongan === 7 ? 'Aset tak berwujud memakai label digital (kode QR di atas dapat ditampilkan di halaman Tentang aplikasi).' : 'Golongan ini tidak diberi label fisik (tanah, bangunan, kendaraan bermotor).'}</p>` : ''}
          ${lab.map(l => h`<p>v${l.versi} ${l.templat} ${badge(l.status)} <span class="mono small">${l.nomor_aset}</span>${l.dipasang_pada ? h` <span class="small muted">dipasang ${tgl(l.dipasang_pada)}</span>` : ''}</p>`)}
          ${labelAktif ? h`<p><a class="btn" href="/label/cetak?aset=${a.id}" target="_blank">Cetak label</a>
            ${U.can(ctx, kode, 'A7', 'A8', 'A11') && labelAktif.status !== 'terpasang' ? button(ctx, `/label/${labelAktif.id}/status`, 'Tandai terpasang', { fields: raw('<input type="hidden" name="status" value="terpasang">') }) : ''}
            ${U.can(ctx, kode, 'A7') ? button(ctx, `/label/${labelAktif.id}/status`, 'Label rusak, cetak ulang', { cls: 'btn sm', fields: raw('<input type="hidden" name="status" value="rusak">'), confirm: 'Label lama dinonaktifkan dan versi baru dibuat. Lanjutkan?' }) : ''}</p>` : ''}</div>
      </div>
      <div class="grid2"><div class="card"><h3>Isian KIAT ${k.golongan === 7 ? '6' : k.golongan}</h3><dl class="kv">${detRows}</dl></div>
        <div class="card"><h3>Tindakan</h3>${tindakan.length ? tindakan : h`<p class="muted">Tidak ada tindakan yang tersedia untuk peran Anda atau status aset ini.</p>`}</div></div>
      ${kt.length ? h`<div class="card"><h3>Keterkaitan ATB dan aset tetap</h3>${tabelKt}</div>` : ''}
      <div class="card"><h3>Buku transaksi aset (sumber Laporan Semester dan Tahunan)</h3>${tabelTx}</div>
      ${pen.length ? h`<div class="card"><h3>Riwayat penyusutan / amortisasi</h3>${tabelPs}</div>` : ''}
      <div class="grid2">
        <div class="card"><h3>Riwayat</h3>
          ${rn.map(x => h`<p>${tgl(x.tanggal)} nomor <span class="mono">${x.nomor_lama}</span> menjadi <span class="mono">${x.nomor_baru}</span> (${x.alasan})</p>`)}
          ${rk.map(x => h`<p>${tgl(x.tanggal)} kondisi ${x.kondisi_lama} &rarr; ${x.kondisi_baru} ${x.catatan ? '(' + x.catatan + ')' : ''} oleh ${x.nama_lengkap}</p>`)}
          ${mut.map(x => h`<p>${tgl(x.tanggal_ajuan)} mutasi <a href="/mutasi/${x.id}">${x.nomor}</a> ${x.asal} &rarr; ${x.tujuan} ${badge(x.status)}</p>`)}
          ${kp.map(x => h`<p>${tgl(x.tanggal)} ${x.jenis.replace('_', ' ')}: ${x.uraian} Rp${rp(x.jumlah)}</p>`)}
          ${kor.map(x => h`<p>${tgl(x.tanggal)} koreksi ${x.arah} Rp${rp(x.nilai)} ${badge(x.status)} ${x.alasan}</p>`)}
          ${!rn.length && !rk.length && !mut.length && !kp.length && !kor.length ? h`<p class="muted">Belum ada riwayat perubahan.</p>` : ''}</div>
        <div class="card"><h3>Dokumen</h3>${dk.map(x => h`<p>${x.jenis.replace('_', ' ')} ${x.nomor} &middot; asli di ${x.tempat_simpan.replace('_', ' ')} ${badge(x.status)}</p>`)}
          ${dok.map(x => h`<p><a href="/dokumen/${x.id}">${x.nama_berkas}</a> <span class="muted small">${x.jenis}, ${num(x.ukuran_byte / 1024, 0)} KB</span></p>`)}${!dk.length && !dok.length ? h`<p class="muted">Belum ada dokumen.</p>` : ''}
          </div></div>
      <div class="card"><h3>Log audit aset ini</h3>${tabelLog}</div>`, { crumbs: [['Aset', '/aset'], [a.nomor_aset]] });
  });

  r.get('/aset/:id/ubah', async ctx => {
    const a = await U.getAset(ctx, ctx.params.id); if (!U.can(ctx, a.unit_kode, 'A7')) throw new HttpError(403, 'Hanya Pengelola Aset Tetap unit ini.');
    const k = await ref.klas(a.klasifikasi_id); const det = A.DETAIL[k.golongan] ? await db.one(`SELECT * FROM ${A.DETAIL[k.golongan][0]} WHERE aset_id=$1`, [a.id]) : {};
    ctx.page('Ubah ' + a.nomor_aset, form(ctx, `/aset/${a.id}/ubah`, h`<div class="cols">
      ${field('Nama', input('nama', a.nama, 'required'))}${field('Ruangan', select('ruangan_id', await U.ruanganOptions(a.lokasi_id), a.ruangan_id))}${field('Unit pemakai', select('unit_pemakai_id', await U.pemakaiOptions(a.lokasi_id), a.unit_pemakai_id))}
      ${field('Sumber dana', input('dana', a.dana))}${field('Dasar dokumen', input('dasar_dokumen', a.dasar_dokumen))}${field('Keterangan', input('keterangan', a.keterangan))}
      ${k.disusutkan ? h`${field('Masa manfaat (bulan)', input('masa_manfaat_bulan', a.masa_manfaat_bulan, 'type="number" min="1"'), 'Perubahan berlaku ke depan: sisa nilai disebar pada sisa bulan baru.')}${field('Nilai sisa (Rp)', input('nilai_sisa', a.nilai_sisa, 'type="number" step="0.01"'))}` : ''}
      </div><h3>Isian KIAT</h3><div class="cols">${await detailFields(k.golongan, det || {})}</div><p class="muted small">Nomor aset, tahun, klasifikasi, dan harga perolehan tidak dapat diubah di sini; gunakan reklasifikasi, mutasi, atau koreksi nilai agar tercatat di buku transaksi.</p><button class="btn primary">Simpan perubahan</button>`), { crumbs: [['Aset', '/aset'], [a.nomor_aset, '/aset/' + a.id], ['Ubah']] });
  });
  r.post('/aset/:id/ubah', async ctx => {
    const a = await U.getAset(ctx, ctx.params.id); if (!U.can(ctx, a.unit_kode, 'A7')) throw new HttpError(403, 'Hanya Pengelola Aset Tetap unit ini.');
    const b = ctx.body;
    await db.tx(async t => {
      await A.ubah(t, ctx.who(), a.id, { nama: b.nama, ruangan_id: b.ruangan_id, unit_pemakai_id: b.unit_pemakai_id, dana: b.dana, dasar_dokumen: b.dasar_dokumen, keterangan: b.keterangan, masa_manfaat_bulan: b.masa_manfaat_bulan, nilai_sisa: b.nilai_sisa });
      const d = bodyDetail(b); if (Object.keys(d).length) await A.ubahDetail(t, ctx.who(), a.id, d);
    });
    ctx.flash('ok', 'Data aset diperbarui.'); ctx.redirect('/aset/' + a.id);
  });

  const act = (pathSuffix, roles, fn, msg) => r.post('/aset/:id/' + pathSuffix, async ctx => {
    const a = await U.getAset(ctx, ctx.params.id);
    if (!roles.some(rl => U.can(ctx, a.unit_kode, rl))) throw new HttpError(403, 'Tindakan ini memerlukan peran ' + roles.join('/') + ' pada unit aset.');
    const res = await db.tx(t => fn(t, ctx, a));
    ctx.flash('ok', typeof msg === 'function' ? msg(res) : msg); ctx.redirect('/aset/' + a.id);
  });
  act('kondisi', ['A7', 'A8'], (t, ctx, a) => A.ubahKondisi(t, ctx.who(), a.id, ctx.body.kondisi, ctx.body.catatan, U.tanggal(ctx.body.tanggal)), 'Kondisi aset diperbarui.');
  act('pengeluaran', ['A7'], (t, ctx, a) => A.pengeluaran(t, ctx.who(), a.id, { ...ctx.body, tanggal: U.tanggal(ctx.body.tanggal) }), r => r.jenis === 'pemeliharaan' ? 'Dicatat sebagai beban pemeliharaan (tidak menambah nilai aset).' : r.jenis === 'termin_bdp' ? 'Pembayaran termin menambah nilai aset dalam pengerjaan.' : 'Pengeluaran dikapitalisasi ke nilai aset.');
  act('koreksi', ['A7'], (t, ctx, a) => A.ajukanKoreksi(t, ctx.who(), a.id, { ...ctx.body, tanggal: U.tanggal(ctx.body.tanggal) }), 'Koreksi nilai diajukan dan menunggu persetujuan Unit Akuntansi Keuangan.');
  act('reklasifikasi', ['A7'], (t, ctx, a) => A.reklasifikasi(t, ctx.who(), a.id, ctx.body.klasifikasi_id, { ...ctx.body, tanggal: U.tanggal(ctx.body.tanggal) }), r => 'Nomor aset baru: ' + r.nomor_aset + '. Cetak label baru.');
  act('mutasi', ['A7', 'A9'], (t, ctx, a) => A.ajukanMutasi(t, ctx.who(), a.id, { ...ctx.body, tanggal: U.tanggal(ctx.body.tanggal) }), r => 'Mutasi ' + r.nomor + ' diajukan; menunggu persetujuan pimpinan unit asal.');
  act('kaitan', ['A7', 'A8'], async (t, ctx, a) => {
    const b = ctx.body; let id = null;
    if (b.nomor) { const x = await t.one('SELECT id FROM aset WHERE nomor_aset=$1', [b.nomor.trim()]); if (!x) throw U.uerr('Nomor aset perangkat tidak ditemukan.'); id = x.id; }
    if (!id && !b.ruangan_id) throw U.uerr('Isi nomor aset perangkat atau pilih ruangan.');
    return A.kaitkan(t, ctx.who(), a, { jenis_kaitan: id ? 'terpasang_pada' : 'dipakai_ruangan_unit', aset_berwujud_id: id, ruangan_id: id ? null : b.ruangan_id, berlaku_dari: U.tanggal(b.tanggal) });
  }, 'Keterkaitan disimpan.');
  r.post('/aset/:id/kaitan/:kid/lepas', async ctx => {
    const a = await U.getAset(ctx, ctx.params.id); if (!U.can(ctx, a.unit_kode, 'A7')) throw new HttpError(403, 'Hanya Pengelola Aset Tetap.');
    await db.tx(t => A.lepasKaitan(t, ctx.who(), ctx.params.kid, today())); ctx.flash('ok', 'Keterkaitan dilepas.'); ctx.redirect('/aset/' + a.id);
  });
  act('lisensi', ['A7'], (t, ctx, a) => A.perpanjangLisensi(t, ctx.who(), a.id, U.tanggal(ctx.body.sampai), ctx.body.nomor), 'Masa berlaku lisensi diperbarui.');
  act('dokumen', ['A7'], async (t, ctx, a) => {
    const files = await U.simpanBerkas(t, ctx, ctx.body.jenis || 'lainnya', 'aset', a.id, ctx.body.nomor);
    if (ctx.body.jenis && ctx.body.nomor) await A.catatDokumenKepemilikan(t, ctx.who(), a.id, { jenis: ctx.body.jenis, nomor: ctx.body.nomor, tempat_simpan: ctx.body.tempat_simpan, dokumen_id: files[0] && files[0].id });
    else if (!files.length) throw U.uerr('Pilih berkas atau isi jenis dan nomor dokumen.');
    for (const f of files) await audit.log(t, ctx.who(), 'unggah', 'dokumen', f.id, `Unggah ${f.nama_berkas} untuk ${a.nomor_aset}`, null, { nama: f.nama_berkas, hash: f.hash_isi });
  }, 'Dokumen disimpan.');

  r.get('/dokumen/:id', async ctx => {
    const d = await db.one('SELECT * FROM dokumen WHERE id = $1', [ctx.params.id]);
    if (!d) throw new HttpError(404, 'Dokumen tidak ditemukan');
    if (d.rujukan_tabel === 'aset') await U.getAset(ctx, d.rujukan_id);
    const f = path.join(config.storage, d.lokasi_simpan);
    if (!f.startsWith(config.storage) || !fs.existsSync(f)) throw new HttpError(404, 'Berkas tidak ada di penyimpanan');
    ctx.res.setHeader('Content-Disposition', `inline; filename="${d.nama_berkas.replace(/[^\w.\- ]/g, '_')}"`);
    ctx.send(fs.readFileSync(f), d.tipe_mime);
  });
};
module.exports.DET = DET;
