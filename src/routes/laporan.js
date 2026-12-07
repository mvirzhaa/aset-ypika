'use strict';
/*
 * Seluruh laporan aset sesuai format draft Pedoman (Appendix 2 sampai 11) dan laporan tambahan rancangan:
 * KIAT 1-6, BIAT, Rekapitulasi Buku Inventaris, Buku Induk Inventaris, Rekapitulasi Aset Tetap Universitas, DIR,
 * Laporan Aset Tetap Semester I/II dan Tahunan beserta Catatan, berita acara dan laporan hasil inventarisasi,
 * rekonsiliasi, dokumen penghapusan, rincian penyusutan, laporan ATB, label, buku transaksi, kondisi, pemanfaatan.
 */
const db = require('../db');
const ref = require('../services/ref');
const LP = require('../services/laporan');
const L = require('../services/lainnya');
const H = require('../services/penghapusan');
const R = require('../core/report');
const config = require('../config');
const { HttpError } = require('../core/http');
const U = require('./_util');
const { daftar } = require('../core/daftar');
const { h, raw, num, rp, tgl, tglPanjang, select, input, field, form, button, badge, today, esc } = require('../core/html');

const KS = U.KONDISI_SINGKAT;
const ASAL = { pengadaan: 'Pembelian', hibah: 'Hibah', kerja_sama: 'Kerja sama', tukar_menukar: 'Tukar menukar', inventarisasi: 'Hasil inventarisasi', putusan_pengadilan: 'Putusan pengadilan', lainnya: 'Lainnya' };
const asalTxt = a => ASAL[a.sumber_perolehan] + (a.pembatasan === 'dengan' ? ' (terikat)' : '');
const reg = n => String(n).padStart(3, '0');

async function pejabat(kode, unitKode) {
  const r = await db.one(`SELECT p.nama_lengkap nama, p.nip_pegawai nip, coalesce(pp.keterangan, p.jabatan) jabatan FROM pengguna_peran pp JOIN pengguna p ON p.id=pp.pengguna_id LEFT JOIN unit_kerja u ON u.id=pp.unit_id
     WHERE pp.peran_kode=$1 AND p.status='aktif' AND ${unitKode ? 'u.kode = $2' : 'pp.unit_id IS NULL'} ORDER BY p.dibuat_pada LIMIT 1`, unitKode ? [kode, unitKode] : [kode]);
  return r || { nama: null, jabatan: '' };
}
/* Penanda tangan: kanan pembuat laporan, kiri yang mengetahui (atasan) */
async function penandaTangan(unitKode, tanggal) {
  const kota = await ref.param('kota_tanda_tangan', config.city);
  const atas = `${kota}, ${tglPanjang(tanggal || today())}`;
  if (unitKode && unitKode.includes('.')) {
    const kanan = await pejabat('A7', unitKode); const kiri = await pejabat('A5', unitKode);
    return { kiri: { atas: 'Mengetahui,', jabatan: kiri.jabatan, nama: kiri.nama, nip: kiri.nip }, kanan: { atas, jabatan: 'Pengelola Aset Tetap', nama: kanan.nama, nip: kanan.nip } };
  }
  if (unitKode === '1') {
    const kanan = await pejabat('A6', '1'); const kiri = await pejabat('A4', '1');
    return { kiri: { atas: 'Mengetahui,', jabatan: 'Wakil Rektor Bidang Sumber Daya', nama: kiri.nama, nip: kiri.nip }, kanan: { atas, jabatan: 'Biro Administrasi Sumber Daya dan Kerjasama', nama: kanan.nama, nip: kanan.nip } };
  }
  if (unitKode) { const s = (await ref.subUnits(unitKode))[0]; if (s) return penandaTangan(s.kode, tanggal); }
  const kiri = await pejabat('A1'); const kanan = await pejabat('A7', '0.00');
  return { kiri: { atas: 'Mengetahui,', jabatan: 'Ketua Pengurus Yayasan', nama: kiri.nama }, kanan: { atas, jabatan: 'Pengelola Aset Tetap Yayasan', nama: kanan.nama } };
}
async function unitBaris(unitKode) {
  if (!unitKode) return [['Unit Kerja', 'Seluruh unit kerja Yayasan Pendidikan Islam Ibn Khaldun Bogor'], ['Sub Unit Kerja', 'Kompilasi seluruh sub unit (mutasi antar sub unit dieliminasi)']];
  const u = await ref.unitKode(unitKode); if (!u) throw new HttpError(404, 'Unit tidak dikenal');
  if (u.tingkat === 1) return [['Unit Kerja', `${u.nama} (${u.kode})`], ['Sub Unit Kerja', 'Kompilasi seluruh sub unit (mutasi antar sub unit dieliminasi)']];
  const p = await ref.unit(u.induk_id);
  return [['Unit Kerja', `${p.nama} (${p.kode})`], ['Sub Unit Kerja', `${u.nama} (${u.kode})`], ['No. Kode Lokasi', u.kode_lokasi]];
}
function cekLingkup(ctx, unitKode) {
  if (!unitKode) { if (ctx.user.readScope() !== null) throw new HttpError(403, 'Laporan seluruh Yayasan hanya untuk peran tingkat Yayasan.'); return; }
  const s = ctx.user.readScope();
  if (s !== null && !s.some(k => unitKode === k || unitKode.startsWith(k + '.'))) throw new HttpError(403, 'Unit di luar lingkup Anda.');
}
async function unitParam(ctx) {
  let u = ctx.query.unit;
  if (u === undefined) { const s = ctx.user.readScope(); u = s === null ? '' : s[0]; }
  cekLingkup(ctx, u || null); return u || null;
}
async function filterUnit(ctx, u, extra = '') {
  return h`<form method="get" class="inline">${select('unit', await U.unitFilterOptions(ctx), u || '')}${raw(extra)}<button class="btn sm">Tampilkan</button></form>`;
}

/* ---------------------------------------------------------------- KIAT 1 sampai 6 */
const KIAT = {
  1: { judul: 'TANAH (1)', ttl: 'Tanah', head: [[{ t: 'No Urut', rs: 3 }, { t: 'Nama Aset / Jenis Aset', rs: 3 }, { t: 'Nomor', cs: 2 }, { t: 'Luas (M2)', rs: 3 }, { t: 'Tahun Pengadaan', rs: 3 }, { t: 'Letak / Alamat', rs: 3 }, { t: 'Status Tanah', cs: 3 }, { t: 'Penggunaan', rs: 3 }, { t: 'Asal Usul', rs: 3 }, { t: 'Nilai (Rp)', rs: 3 }, { t: 'Keterangan', rs: 3 }],
    [{ t: 'Kode Aset', rs: 2 }, { t: 'Register', rs: 2 }, { t: 'Hak', rs: 2 }, { t: 'Sertifikat', cs: 2 }], [{ t: 'Tanggal' }, { t: 'Nomor' }]],
    row: (a, i) => [i, a.nama, a.klas_kode, reg(a.nup), Number(a.luas_m2), String(a.tahun_perolehan), a.tn_alamat, a.status_hak, tgl(a.sertifikat_tanggal), a.sertifikat_nomor, a.penggunaan, asalTxt(a), Number(a.harga_perolehan), a.nomor_aset], sum: { 4: 'luas_m2', 12: 'harga_perolehan' } },
  2: { judul: 'GEDUNG DAN BANGUNAN (2)', ttl: 'Gedung dan Bangunan', head: [[{ t: 'No Urut', rs: 2 }, { t: 'Nama Aset / Jenis Aset', rs: 2 }, { t: 'Nomor', cs: 2 }, { t: 'Kondisi Bangunan (B, RR, RB)', rs: 2 }, { t: 'Konstruksi', cs: 2 }, { t: 'Luas Lantai (M2)', rs: 2 }, { t: 'Letak / Lokasi Alamat', rs: 2 }, { t: 'Dokumen', cs: 2 }, { t: 'Luas (M2)', rs: 2 }, { t: 'Status Tanah', rs: 2 }, { t: 'Nomor Kode Tanah', rs: 2 }, { t: 'Asal Usul', rs: 2 }, { t: 'Nilai (Rp)', rs: 2 }, { t: 'Ket', rs: 2 }],
    [{ t: 'Kode Aset' }, { t: 'Nomor Register' }, { t: 'Bertingkat / Tidak' }, { t: 'Beton / Tidak' }, { t: 'Tgl' }, { t: 'Nomor' }]],
    row: (a, i) => [i, a.nama, a.klas_kode, reg(a.nup), KS[a.kondisi], a.bertingkat ? `Bertingkat (${a.jumlah_lantai || ''})` : 'Tidak', a.beton ? 'Beton' : 'Tidak', Number(a.luas_lantai_m2), a.bg_alamat, tgl(a.dokumen_tanggal), a.dokumen_nomor, a.luas_tanah_m2 === null ? '' : Number(a.luas_tanah_m2), a.status_tanah, a.tanah_nomor || '', asalTxt(a), Number(a.harga_perolehan), a.nomor_aset], sum: { 15: 'harga_perolehan' } },
  3: { judul: 'PERALATAN DAN MESIN (3)', ttl: 'Peralatan dan Mesin', head: [[{ t: 'No Urut', rs: 2 }, { t: 'Kode Aset', rs: 2 }, { t: 'Nama Aset / Jenis Aset', rs: 2 }, { t: 'Nomor Register', rs: 2 }, { t: 'Merk / Type', rs: 2 }, { t: 'Ukuran / CC', rs: 2 }, { t: 'Bahan', rs: 2 }, { t: 'Tahun Pembelian', rs: 2 }, { t: 'Nomor', cs: 5 }, { t: 'Asal Usul', rs: 2 }, { t: 'Jumlah', rs: 2 }, { t: 'Nilai (Rp)', rs: 2 }, { t: 'Ket', rs: 2 }],
    [{ t: 'Pabrik' }, { t: 'Rangka' }, { t: 'Mesin' }, { t: 'Polisi' }, { t: 'BPKB' }]],
    row: (a, i) => [i, a.klas_kode, a.nama, reg(a.nup), a.merk_tipe || '-', a.ukuran_cc || '-', a.bahan || '-', String(a.tahun_perolehan), a.nomor_pabrik || '-', a.nomor_rangka || '-', a.nomor_mesin || '-', a.nomor_polisi || '-', a.nomor_bpkb || '-', asalTxt(a), `${num(a.jumlah)} ${a.satuan}`, Number(a.harga_perolehan), `${a.nomor_aset}${a.kode_ruangan ? '; ' + a.kode_ruangan : ''}; ${KS[a.kondisi]}`], sum: { 15: 'harga_perolehan' } },
  4: { judul: 'BANGUNAN DALAM PENGERJAAN (4)', ttl: 'Bangunan Dalam Pengerjaan', head: [[{ t: 'No Urut', rs: 2 }, { t: 'Nama Aset / Jenis Aset', rs: 2 }, { t: 'Bangunan (P, SP, D)', rs: 2 }, { t: 'Konstruksi Bangunan', cs: 2 }, { t: 'Luas Lantai (M2)', rs: 2 }, { t: 'Letak / Lokasi Alamat', rs: 2 }, { t: 'Dokumen', cs: 2 }, { t: 'Tgl, Bln, Thn Mulai', rs: 2 }, { t: 'Status Tanah', rs: 2 }, { t: 'Nomor Kode Tanah', rs: 2 }, { t: 'Asal Usul Pembiayaan', rs: 2 }, { t: 'Nilai Kontrak (Rp)', rs: 2 }, { t: 'Ket', rs: 2 }],
    [{ t: 'Bertingkat / Tidak' }, { t: 'Beton / Tidak' }, { t: 'Tanggal' }, { t: 'Nomor' }]],
    row: (a, i) => [i, a.nama, a.bdp_jenis, a.bdp_bertingkat ? 'Bertingkat' : 'Tidak', a.bdp_beton ? 'Beton' : 'Tidak', a.bdp_luas === null ? '' : Number(a.bdp_luas), a.bdp_alamat, tgl(a.kontrak_tanggal), a.kontrak_nomor, tgl(a.tanggal_mulai), a.bdp_status_tanah, a.bdp_tanah_nomor || '', a.dana || asalTxt(a), Number(a.nilai_kontrak), `${a.nomor_aset}; register ${reg(a.nup)}; realisasi Rp${rp(a.harga_perolehan)}; fisik ${num(a.persen_fisik)}%`], sum: { 13: 'nilai_kontrak' } },
  5: { judul: 'ASET TETAP LAINNYA (5)', ttl: 'Aset Tetap Lainnya', head: [[{ t: 'No Urut', rs: 2 }, { t: 'Nama Aset / Jenis Aset', rs: 2 }, { t: 'Nomor', cs: 2 }, { t: 'Buku / Perpustakaan', cs: 2 }, { t: 'Aset Kesenian / Kebudayaan', cs: 3 }, { t: 'Hewan / Ternak dan Tumbuhan', cs: 2 }, { t: 'Jumlah', rs: 2 }, { t: 'Tahun', rs: 2 }, { t: 'Asal Usul', rs: 2 }, { t: 'Nilai (Rp)', rs: 2 }, { t: 'Ket', rs: 2 }],
    [{ t: 'Kode Aset' }, { t: 'Register' }, { t: 'Judul / Penulis' }, { t: 'Spesifikasi' }, { t: 'Asal' }, { t: 'Pencipta' }, { t: 'Spesifikasi' }, { t: 'Jenis' }, { t: 'Ukuran' }]],
    row: (a, i) => [i, a.nama, a.klas_kode, reg(a.nup), a.judul_penulis || '-', a.spesifikasi_buku || '-', a.asal_daerah || '-', a.pencipta || '-', a.spesifikasi_bahan || '-', a.jenis_hewan_tumbuhan || '-', a.ukuran || '-', `${num(a.jumlah)} ${a.satuan}`, String(a.tahun_cetak || a.tahun_perolehan), asalTxt(a), Number(a.harga_perolehan), a.nomor_aset], sum: { 14: 'harga_perolehan' } },
  7: { judul: 'ASET TAK BERWUJUD (6) - usulan, tidak ada di draft', ttl: 'Aset Tak Berwujud', head: [[{ t: 'No Urut', rs: 2 }, { t: 'Nama / Jenis', rs: 2 }, { t: 'Nomor', cs: 2 }, { t: 'Jenis', rs: 2 }, { t: 'Penerbit / Pengembang', rs: 2 }, { t: 'Versi', rs: 2 }, { t: 'Cara Perolehan', rs: 2 }, { t: 'Nomor Lisensi / Perjanjian', rs: 2 }, { t: 'Jumlah Pengguna', rs: 2 }, { t: 'Masa Berlaku', cs: 2 }, { t: 'Masa Manfaat (bulan)', rs: 2 }, { t: 'Nilai (Rp)', rs: 2 }, { t: 'Akumulasi Amortisasi (Rp)', rs: 2 }, { t: 'Aset Induk / Terpasang pada', rs: 2 }, { t: 'Lokasi Pemasangan', rs: 2 }, { t: 'Ket', rs: 2 }],
    [{ t: 'Kode Aset' }, { t: 'Register' }, { t: 'Mulai' }, { t: 'Sampai' }]],
    row: (a, i) => [i, a.nama, a.klas_kode, reg(a.nup), (a.atb_jenis || '').replace('_', ' '), a.penerbit || '-', a.versi || '-', (a.cara_perolehan || '').replace('_', ' '), a.nomor_lisensi || '-', a.jumlah_pengguna || '-', tgl(a.berlaku_mulai) || '-', a.berlaku_sampai ? tgl(a.berlaku_sampai) : 'tetap', a.masa_manfaat_bulan || '-', Number(a.harga_perolehan), Number(a.akumulasi_penyusutan), a.atb_induk || '-', a.lokasi_pasang || '-', a.nomor_aset], sum: { 13: 'harga_perolehan', 14: 'akumulasi_penyusutan' } },
};
function kiatTabel(g, rows) {
  const K = KIAT[g]; const ncol = K.head[0].reduce((s, c) => s + (c.cs || 1), 0);
  const data = rows.map((a, i) => K.row(a, i + 1));
  const foot = Array(ncol).fill(null); foot[1] = 'Jumlah';
  for (const [i, k] of Object.entries(K.sum)) foot[i] = rows.reduce((s, a) => s + Number(a[k] || 0), 0);
  return { head: K.head, nomor: true, rows: data, foot: [foot], cls: 'kecil', nama: 'KIAT ' + (g === 7 ? 6 : g) };
}

/* ---------------------------------------------------------------- Laporan Aset Tetap Semester / Tahunan */
async function blokLaporanAset(jenis, unitKode, tahun, opts = {}) {
  const d = await LP.laporanAset(jenis, unitKode, Number(tahun));
  const tahunan = jenis === 'tahunan'; const per = d.per;
  const ub = await unitBaris(unitKode);
  const unitKerja = ub[0][1]; const subUnit = ub[1][1];
  const smtTxt = tahunan ? `TAHUN : ${tahun}` : `SEMESTER : ${per.smt} TAHUN ${tahun}`;
  const B = [];
  if (!opts.tanpaSampul) {
    B.push({ sampul: [tahunan ? 'LAPORAN ASET TETAP TAHUNAN' : 'LAPORAN ASET TETAP SEMESTER', 'YAYASAN PENDIDIKAN ISLAM IBN KHALDUN BOGOR', tahunan ? `TAHUN ${tahun}` : `SEMESTER : ${per.smt} TAHUN ${tahun}`, `UNIT KERJA : ${unitKerja.toUpperCase()}`, `SUB UNIT : ${subUnit.toUpperCase()}`],
      bawah: [unitKode && !unitKode.startsWith('1') ? 'YAYASAN PENDIDIKAN ISLAM IBN KHALDUN BOGOR' : 'UNIVERSITAS IBN KHALDUN BOGOR', config.univAddress.toUpperCase()] });
    B.push({ putus: true });
  }
  const awalTxt = tglPanjang(per.awal); const akhirTxt = tglPanjang(per.akhir);
  B.push({ judul: [`${tahunan ? 'LAPORAN TAHUNAN' : 'LAPORAN SEMESTER'} ASET TETAP YAYASAN PENDIDIKAN ISLAM IBN KHALDUN BOGOR`, smtTxt] });
  B.push({ kv: [['Unit Kerja', unitKerja], ['Sub Unit', subUnit]] });
  const head = [[{ t: 'No.', rs: 3 }, { t: 'Kode Barang', rs: 3 }, { t: 'Nama Barang', rs: 3 }, { t: 'Satuan', rs: 3 }, { t: `Saldo Awal Per ${awalTxt}`, cs: 2, rs: 2 }, { t: `Mutasi ${tahunan ? 'Tahun ' + tahun : 'Semester ' + per.smt}`, cs: 4 }, { t: `Saldo Akhir Per ${akhirTxt}`, cs: 2, rs: 2 }].concat(tahunan ? [{ t: 'Akumulasi Penyusutan', rs: 3 }, { t: `Nilai Buku Per ${akhirTxt}`, rs: 3 }] : []),
    [{ t: 'Tambah', cs: 2 }, { t: 'Kurang', cs: 2 }], [{ t: 'Jumlah' }, { t: 'Nilai' }, { t: 'Jumlah' }, { t: 'Nilai' }, { t: 'Jumlah' }, { t: 'Nilai' }, { t: 'Jumlah' }, { t: 'Nilai' }]];
  const rows = []; let no = 0; let atbHead = false;
  for (const r of d.rows) {
    if (r.k.golongan === 7 && !atbHead) { atbHead = true; rows.push({ cls: 'grp', cells: [{ v: 'Aset tak berwujud (usulan; di luar format draft)', cs: tahunan ? 14 : 12, b: true }] }); }
    no++;
    rows.push([no, r.k.kode, r.k.nama, r.satuan, r.awal.jumlah, r.awal.nilai, r.tambah.jumlah, r.tambah.nilai, r.kurang.jumlah, r.kurang.nilai, r.akhir.jumlah, r.akhir.nilai].concat(tahunan ? [r.akhir.akum, r.nilai_buku] : []));
  }
  const t = d.tot;
  B.push({ tabel: { head, rows, foot: [[{ v: 'Jumlah', cs: 4 }, null, t.awal, null, t.tambah, null, t.kurang, null, t.akhir].concat(tahunan ? [t.akumAkhir, t.nilaiBuku] : [])], cls: 'kecil', nama: tahunan ? 'Laporan Tahunan' : 'Laporan Semester ' + per.smt } });
  if (!d.cek.mutasi) B.push({ teks: 'PERINGATAN: saldo akhir tidak sama dengan saldo awal ditambah penambahan dikurangi pengurangan.' });
  B.push({ putus: true });
  // Catatan
  B.push({ judul: ['CATATAN ASET TETAP YAYASAN PENDIDIKAN ISLAM IBN KHALDUN BOGOR', tahunan ? `TAHUN ${tahun}` : `SEMESTER : ${per.smt} TAHUN ${tahun}`] });
  B.push({ kv: [['Unit Kerja', unitKerja], ['Sub Unit Kerja', subUnit]] });
  B.push({ teks: `Berikut kami sampaikan catatan atas mutasi aset tetap selama ${tahunan ? 'tahun ' + tahun : 'semester ' + per.smt + ' tahun ' + tahun} yang meliputi: saldo awal, jumlah dan nilai penambahan, jumlah dan nilai pengurangan, serta saldo akhir${tahunan ? ', akumulasi penyusutan, dan nilai buku akhir tahun' : ''} sebagai berikut:` });
  const saldoTabel = (sel, nama) => {
    let n = 0; const rr = d.rows.map(r => { n++; const s = sel(r); return [n, r.k.kode, r.k.nama, r.satuan, s.jumlah, s.nilai]; });
    return { head: [[{ t: 'No.' }, { t: 'Kode' }, { t: 'Sub Kelompok Aset' }, { t: 'Satuan' }, { t: 'Jumlah' }, { t: 'Nilai (Rp)' }]], rows: rr, foot: [[{ v: 'Total Nilai', cs: 5 }, d.rows.reduce((s, r) => s + sel(r).nilai, 0)]], cls: 'kecil', nama };
  };
  B.push({ sub: 'A. Saldo Awal' }); B.push({ teks: `Saldo aset tetap per ${awalTxt} adalah seperti pada tabel berikut:` }); B.push({ tabel: saldoTabel(r => r.awal, 'A Saldo awal') });
  const itemTabel = (b, nama) => {
    const items = d.catatan[b] || []; let n = 0;
    return { head: [[{ t: 'No.' }, { t: 'Kode' }, { t: 'Sub Kelompok Aset' }, { t: 'Unit' }, { t: 'Jumlah' }, { t: 'Nilai (Rp)' }]], rows: items.map(i => [++n, i.k.kode, i.k.nama, i.k.satuan, i.jumlah, i.nilai]), foot: [[{ v: 'TOTAL NILAI', cs: 5 }, items.reduce((s, i) => s + i.nilai, 0)]], cls: 'kecil', nama, kosong: 'Nihil' };
  };
  B.push({ sub: 'B. Penambahan Aset Tetap' });
  B.push({ teks: `Jumlah dan nilai penambahan aset tetap dalam ${tahunan ? 'tahun ' + tahun : 'semester ' + per.smt + ' tahun ' + tahun} disebabkan oleh:` });
  ['B.1', 'B.2', 'B.3', 'B.4', 'B.5', 'B.6'].forEach((b, i) => { B.push({ teks: `${i + 1}. ${d.BAGIAN[b]} adalah sebagai berikut:` }); B.push({ tabel: itemTabel(b, b) }); });
  B.push({ teks: `Total nilai penambahan selama ${tahunan ? 'tahun ' + tahun : 'semester ' + per.smt + ' tahun ' + tahun} adalah Rp${rp(t.tambah)}.` });
  B.push({ sub: 'C. Pengurangan Aset Tetap' });
  B.push({ teks: 'Pengurangan nilai aset tetap adalah kelompok transaksi yang mengakibatkan nilai aset berkurang, terdiri dari:' });
  ['C.a', 'C.b', 'C.c', 'C.d', 'C.e', 'C.f'].forEach(b => { B.push({ teks: `${b.slice(2)}. ${d.BAGIAN[b]} adalah sebagai berikut:` }); B.push({ tabel: itemTabel(b, b) }); });
  B.push({ teks: `Total nilai pengurangan aset tetap selama ${tahunan ? 'tahun ' + tahun : 'semester ' + per.smt + ' tahun ' + tahun} adalah Rp${rp(t.kurang)}.` });
  B.push({ sub: tahunan ? 'D. Saldo Akhir Nilai Perolehan Aset Tetap' : 'D. Saldo Akhir' });
  B.push({ teks: `Dari pengungkapan saldo awal, jumlah dan nilai penambahan, serta jumlah dan nilai pengurangan, didapat saldo akhir ${tahunan ? 'tahun ' + tahun : 'semester ' + per.smt} per ${akhirTxt} sebagai berikut:` });
  B.push({ tabel: saldoTabel(r => r.akhir, 'D Saldo akhir') });
  if (tahunan) {
    B.push({ sub: 'E. Akumulasi Penyusutan Aset Tetap' });
    B.push({ teks: `Total akumulasi penyusutan sampai dengan akhir tahun ${tahun} merupakan penjumlahan akumulasi penyusutan per 1 Januari ${tahun} dan penyusutan tahun ${tahun}. Kolom penyesuaian (usulan, di luar format draft) memuat akumulasi yang keluar atau masuk karena penghapusan, mutasi, dan reklasifikasi agar angka dapat direkonsiliasi.` });
    const dep = d.rows.filter(r => r.k.golongan !== 1 && (r.k.disusutkan || r.k.golongan === 4 || r.awal.akum || r.akhir.akum)); let n = 0;
    B.push({ tabel: { head: [[{ t: 'No.' }, { t: 'Kode' }, { t: 'Sub Kelompok Aset' }, { t: `Akumulasi Penyusutan Per 1 Jan ${tahun}` }, { t: `Penyusutan Tahun ${tahun}` }, { t: 'Penyesuaian (penghapusan, mutasi, reklasifikasi)' }, { t: `Akumulasi Penyusutan Per 31 Des ${tahun}` }]],
      rows: dep.map(r => [++n, r.k.kode, r.k.nama, r.awal.akum, r.beban, r.penyesuaian, r.akhir.akum]), foot: [[{ v: 'Total Nilai', cs: 3 }, t.akumAwal, t.beban, t.penyesuaian, t.akumAkhir]], cls: 'kecil', nama: 'E Akumulasi penyusutan' } });
    B.push({ sub: 'F. Nilai Buku Aset Tetap' }); B.push({ teks: `Nilai buku aset tetap per 31 Desember ${tahun} adalah sebagai berikut:` });
    n = 0;
    B.push({ tabel: { head: [[{ t: 'No.', rs: 2 }, { t: 'Kode', rs: 2 }, { t: 'Sub Kelompok Aset', rs: 2 }, { t: `Nilai Aset Tetap Per 31 Desember ${tahun}`, cs: 3 }], [{ t: 'Nilai Perolehan' }, { t: 'Akumulasi Penyusutan' }, { t: 'Nilai Buku' }]],
      rows: d.rows.map(r => [++n, r.k.kode, r.k.nama, r.akhir.nilai, r.k.golongan === 1 ? 0 : r.akhir.akum, r.nilai_buku]), foot: [[{ v: 'Total Nilai', cs: 3 }, t.akhir, t.akumAkhir, t.nilaiBuku]], cls: 'kecil', nama: 'F Nilai buku' } });
  }
  B.push({ teks: `Demikian ringkasan mutasi dan saldo aset tetap ${tahunan ? 'pada tahun ' + tahun : 'untuk semester ' + per.smt + ' tahun ' + tahun}.` });
  B.push({ ttd: await penandaTangan(unitKode, opts.tanggalTtd || per.akhir) });
  if (opts.rincian !== false) {
    const tx = await LP.mutasiRinci(unitKode, per.awal, per.akhir);
    B.push({ putus: true }); B.push({ judul: ['LAMPIRAN: RINCIAN MUTASI PER ASET', `${tahunan ? 'Tahun' : 'Semester ' + per.smt + ' tahun'} ${tahun}`] });
    B.push({ tabel: { head: [[{ t: 'Bagian' }, { t: 'Tanggal' }, { t: 'Nomor aset' }, { t: 'Nama aset' }, { t: 'Sub kelompok' }, { t: 'Sub unit' }, { t: 'Arah' }, { t: 'Jumlah' }, { t: 'Nilai (Rp)' }, { t: 'Keterangan' }]], rows: tx.map(x => [x.bagian_laporan, tgl(x.tanggal), x.nomor_aset, x.aset_nama, x.klas_kode, x.unit_kode, x.arah, Number(x.jumlah), Number(x.nilai), x.keterangan || '']), cls: 'kecil', nama: 'Rincian mutasi', kosong: 'Tidak ada mutasi' } });
  }
  return { blocks: B, data: d };
}

module.exports = (r) => {
  r.get('/laporan', async ctx => {
    const units = await U.unitFilterOptions(ctx); const th = Number(today().slice(0, 4));
    const tahunOpt = [th, th - 1, th - 2].map(y => [y, y]);
    const sub = (await U.subUnitOptions(ctx, U.ALL)); const c = await ref.load();
    const subKode = sub.map(([id, l]) => [c.unitById[id].kode, l]);
    const row = (judul, dasar, action, ctl) => h`<tr><td><b>${judul}</b><br><small class="muted">${dasar}</small></td><td><form method="get" action="${action}" target="_blank" class="inline">${ctl}<button class="btn sm">Tampilkan</button></form></td></tr>`;
    const uSel = (opts = units) => select('unit', opts, (opts[1] || opts[0] || [])[0]);
    ctx.page('Laporan aset', h`<p class="muted">Seluruh laporan dapat dicetak atau disimpan sebagai PDF dari peramban dan diunduh sebagai Excel. Laporan untuk unit kerja (misalnya 1 UIKA) atau seluruh Yayasan adalah kompilasi sub unit dengan eliminasi mutasi antar sub unit.</p>
      <table class="data lapidx">
      <tr class="grp"><td colspan="2">Pencatatan dan inventarisasi (Bab II E-F; Appendix 2-9)</td></tr>
      ${row('Kartu Inventaris Aset Tetap (KIAT)', 'KIAT 1 Tanah, 2 Gedung dan Bangunan, 3 Peralatan dan Mesin, 4 Bangunan Dalam Pengerjaan, 5 Aset Tetap Lainnya; KIAT 6 Aset Tak Berwujud (usulan)', '/laporan/kiat', h`${select('g', [[1, 'KIAT 1 Tanah'], [2, 'KIAT 2 Gedung dan Bangunan'], [3, 'KIAT 3 Peralatan dan Mesin'], [4, 'KIAT 4 Bangunan Dalam Pengerjaan'], [5, 'KIAT 5 Aset Tetap Lainnya'], [7, 'KIAT 6 Aset Tak Berwujud']], 3)}${uSel()}`)}
      ${row('Buku Inventaris Aset Tetap (BIAT)', 'Appendix 7: himpunan KIAT 1-5 per sub unit', '/laporan/biat', uSel())}
      ${row('Rekapitulasi Buku Inventaris', 'Appendix 8: jumlah dan nilai per golongan, kelompok, sub kelompok pada tanggal tertentu', '/laporan/rekap', h`${uSel()}${input('tanggal', today(), 'type="date"')}`)}
      ${row('Buku Induk Inventaris (BII)', 'Pengertian butir 31: kompilasi Buku Inventaris seluruh sub unit', '/laporan/bii', uSel())}
      ${row('Rekapitulasi Aset Tetap Universitas / Yayasan', 'Bab II F.13: gabungan rekapitulasi sub unit, per golongan dan per sub unit', '/laporan/rekap-gabungan', h`${uSel()}${input('tanggal', today(), 'type="date"')}`)}
      ${row('Daftar Inventaris Ruangan (DIR)', 'Appendix 9; pilih ruangan di menu Daftar Inventaris Ruangan', '/dir', '')}
      <tr class="grp"><td colspan="2">Pelaporan periodik (Bab II I; Appendix 10-11)</td></tr>
      ${row('Laporan Aset Tetap Semester I', 'Saldo awal 1 Januari, mutasi, saldo akhir 30 Juni; dengan Catatan Aset Tetap A-D', '/laporan/aset', h`<input type="hidden" name="jenis" value="semester_1">${uSel()}${select('tahun', tahunOpt, th)}`)}
      ${row('Laporan Aset Tetap Semester II', 'Saldo awal 1 Juli, mutasi, saldo akhir 31 Desember; dengan Catatan A-D', '/laporan/aset', h`<input type="hidden" name="jenis" value="semester_2">${uSel()}${select('tahun', tahunOpt, th - 1)}`)}
      ${row('Laporan Aset Tetap Tahunan', 'Saldo awal, mutasi, saldo akhir, akumulasi penyusutan, nilai buku; dengan Catatan A-F', '/laporan/aset', h`<input type="hidden" name="jenis" value="tahunan">${uSel()}${select('tahun', tahunOpt, th - 1)}`)}
      ${row('Status pengiriman laporan ke Pengurus Yayasan', 'Bab II I.4: kompilasi tingkat Universitas, paling lambat tanggal 10 bulan berikutnya', '/laporan/status', '')}
      ${row('Hasil rekonsiliasi semester', 'Bab II H: pencocokan nilai aset dengan akuntansi', '/rekonsiliasi', '')}
      <tr class="grp"><td colspan="2">Inventarisasi, penghapusan, dan penyusutan</td></tr>
      ${row('Berita acara dan laporan hasil inventarisasi', 'Bab II F.14; pilih kegiatan di menu Inventarisasi', '/inventarisasi', '')}
      ${row('Dokumen penghapusan', 'Surat usulan, rekomendasi/keputusan, taksiran harga, Berita Acara Hasil Pelaksanaan Penghapusan; dari menu Penghapusan', '/penghapusan', '')}
      ${row('Rincian penyusutan dan amortisasi per tahun', 'Bab II J: beban per aset per bulan, akumulasi, nilai buku', '/laporan/penyusutan-tahunan', h`${uSel()}${select('tahun', tahunOpt, th)}`)}
      <tr class="grp"><td colspan="2">Laporan pendukung rancangan</td></tr>
      ${row('Laporan aset tak berwujud (ATB)', 'FR-82: daftar ATB, menurut aset induk, lisensi akan berakhir, nilai buku dan amortisasi', '/laporan/atb', uSel())}
      ${row('Status label aset', 'FR-72: label belum dicetak/terpasang, aset tanpa label aktif', '/laporan/label', uSel())}
      ${row('Rekapitulasi kondisi aset', 'Jumlah dan nilai per sub kelompok menurut kondisi B, RR, RB', '/laporan/kondisi', uSel())}
      ${row('Buku transaksi (mutasi) aset', 'Seluruh transaksi T-01 s.d. T-11 dalam rentang tanggal', '/laporan/transaksi', h`${uSel()}${input('dari', today().slice(0, 4) + '-01-01', 'type="date"')}${input('sampai', today(), 'type="date"')}`)}
      ${row('Pemanfaatan aset', 'Sewa, pinjam pakai, KSO beserta penerimaan', '/laporan/pemanfaatan', uSel())}
      </table>`);
  });

  r.get('/laporan/kiat', async ctx => {
    const g = Number(ctx.query.g || 3); if (!KIAT[g]) throw new HttpError(400, 'KIAT tidak dikenal');
    const u = await unitParam(ctx); if (!u) throw U.uerr('Pilih unit kerja atau sub unit.');
    const subs = (await ref.subUnits(u)).filter(s => ctx.user.canUnit(s.kode, ...U.ALL));
    const B = [];
    for (const s of subs) {
      const rows = await LP.daftarAset({ unitKode: s.kode, golongan: g });
      if (!rows.length && subs.length > 1) continue;
      if (B.length) B.push({ putus: true });
      B.push({ judul: ['KARTU INVENTARIS ASET TETAP (KIAT)', KIAT[g].judul] });
      B.push({ kv: await unitBaris(s.kode) });
      B.push({ tabel: kiatTabel(g, rows) });
      B.push({ ttd: await penandaTangan(s.kode) });
    }
    if (!B.length) B.push({ teks: 'Tidak ada aset golongan ini dalam lingkup yang dipilih.' });
    R.send(ctx, `KIAT ${g === 7 ? 6 : g} ${KIAT[g].ttl} ${u}`, B, { landscape: true, filters: await filterUnit(ctx, u, `<input type="hidden" name="g" value="${g}">`) });
  });

  const biatTabel = (rows, denganLokasi) => {
    const head = [[{ t: 'No Urut', rs: 2 }].concat(denganLokasi ? [{ t: 'Kode Lokasi', rs: 2 }] : []).concat([{ t: 'Nomor', cs: 2 }, { t: 'Spesifikasi Barang', cs: 3 }, { t: 'Bahan', rs: 2 }, { t: 'Asal / Cara Perolehan Aset', rs: 2 }, { t: 'Tahun Perolehan', rs: 2 }, { t: 'Ukuran / Konstruksi (P, SP, D)', rs: 2 }, { t: 'Satuan', rs: 2 }, { t: 'Keadaan Aset (B / RR / RB)', rs: 2 }, { t: 'Jumlah', cs: 2 }, { t: 'Keterangan', rs: 2 }]),
      [{ t: 'Kode Aset' }, { t: 'Register' }, { t: 'Nama / Jenis Aset' }, { t: 'Merk / Type' }, { t: 'No. Sertifikat / No. Pabrik / No. Rangka / No. Mesin' }, { t: 'Aset' }, { t: 'Nilai (Rp)' }]];
    const data = rows.map((a, i) => {
      const nomorDok = a.sertifikat_nomor || [a.nomor_pabrik, a.nomor_rangka, a.nomor_mesin].filter(Boolean).join(' / ') || a.dokumen_nomor || a.kontrak_nomor || a.nomor_lisensi || '-';
      const ukuran = a.golongan === 1 ? `${num(a.luas_m2)} m2` : a.golongan === 2 ? `${a.jenis_bangunan === 'permanen' ? 'P' : a.jenis_bangunan === 'semi_permanen' ? 'SP' : 'D'}, ${a.bertingkat ? a.jumlah_lantai + ' lantai' : 'tidak bertingkat'}` : a.golongan === 4 ? `${a.bdp_jenis}, ${a.bdp_bertingkat ? 'bertingkat' : 'tidak bertingkat'}` : a.ukuran_cc || a.ukuran || '-';
      return [i + 1].concat(denganLokasi ? [a.kode_lokasi] : []).concat([a.klas_kode, reg(a.nup), a.nama, a.merk_tipe || a.penerbit || '-', nomorDok, a.bahan || a.spesifikasi_bahan || a.spesifikasi_buku || '-', asalTxt(a), String(a.tahun_perolehan), ukuran, a.satuan, KS[a.kondisi], Number(a.jumlah), Number(a.harga_perolehan), a.nomor_aset + (a.jumlah > 1 ? `; harga satuan Rp${rp(a.harga_perolehan / a.jumlah)}` : '')]);
    });
    const ncol = denganLokasi ? 16 : 15; const foot = Array(ncol).fill(null); foot[denganLokasi ? 4 : 3] = 'Jumlah'; foot[ncol - 2] = rows.reduce((s, a) => s + Number(a.harga_perolehan), 0);
    return { head, nomor: true, rows: data, foot: [foot], cls: 'kecil', nama: denganLokasi ? 'BII' : 'BIAT' };
  };
  r.get('/laporan/biat', async ctx => {
    const u = await unitParam(ctx); if (!u) throw U.uerr('Pilih unit.');
    const subs = (await ref.subUnits(u)).filter(s => ctx.user.canUnit(s.kode, ...U.ALL)); const B = [];
    for (const s of subs) {
      const rows = (await LP.daftarAset({ unitKode: s.kode })).filter(a => a.golongan <= 5);
      if (!rows.length && subs.length > 1) continue;
      if (B.length) B.push({ putus: true });
      B.push({ judul: ['BUKU INVENTARIS ASET TETAP'] }); B.push({ kv: await unitBaris(s.kode) }); B.push({ tabel: biatTabel(rows) }); B.push({ ttd: await penandaTangan(s.kode) });
    }
    R.send(ctx, 'Buku Inventaris Aset Tetap ' + u, B, { landscape: true, filters: await filterUnit(ctx, u) });
  });
  r.get('/laporan/bii', async ctx => {
    const u = await unitParam(ctx);
    const rows = (await LP.daftarAset({ unitKode: u })).filter(a => a.golongan <= 5);
    const B = [{ judul: ['BUKU INDUK INVENTARIS (BII)', 'Kompilasi Buku Inventaris Aset Tetap seluruh sub unit'] }, { kv: (await unitBaris(u)).slice(0, 2).concat([['Keadaan per', tglPanjang(today())]]) }, { tabel: biatTabel(rows, true) }, { ttd: await penandaTangan(u) }];
    R.send(ctx, 'Buku Induk Inventaris ' + (u || 'Yayasan'), B, { landscape: true, filters: await filterUnit(ctx, u) });
  });

  async function rekapTabel(u, tanggal) {
    const pos = await LP.posisi(u, tanggal); const c = await ref.load();
    const rows = []; let no = 0; const tot = { j: 0, n: 0 };
    for (const g of c.klas.filter(k => k.tingkat === 1 && ![6, 8].includes(k.golongan))) {
      const kel = c.klas.filter(k => k.tingkat === 2 && k.induk_id === g.id);
      const subs = c.klas.filter(k => k.tingkat === 3 && k.golongan === g.golongan);
      const gn = subs.reduce((s, k) => s + ((pos[k.id] || {}).nilai || 0), 0);
      rows.push({ cls: 'g', cells: [{ v: ++no, b: true }, { v: g.kode, b: true }, { v: g.nama.toUpperCase(), b: true }, '', '', { v: gn, b: true }, g.golongan === 7 ? 'usulan' : ''] });
      for (const k of kel) {
        const ks = subs.filter(s => s.induk_id === k.id);
        rows.push({ cls: 'k', cells: ['', k.kode, k.nama, '', '', ks.reduce((s, x) => s + ((pos[x.id] || {}).nilai || 0), 0), ''] });
        for (const s of ks) { const p = pos[s.id] || { jumlah: 0, nilai: 0 }; rows.push(['', s.kode, '  ' + s.nama, s.satuan, p.jumlah, p.nilai, '']); }
      }
      tot.n += gn;
    }
    return { head: [[{ t: 'No Urut' }, { t: 'Kode Bidang Barang' }, { t: 'Nama Golongan / Kelompok / Sub Kelompok Aset Tetap' }, { t: 'Satuan' }, { t: 'Jumlah Aset' }, { t: 'Nilai (Rp)' }, { t: 'Keterangan' }]], nomor: true, rows, foot: [[{ v: 'Jumlah', cs: 5 }, tot.n, '']], nama: 'Rekapitulasi' };
  }
  r.get('/laporan/rekap', async ctx => {
    const u = await unitParam(ctx); const tanggal = U.tanggal(ctx.query.tanggal); if (!u) throw U.uerr('Pilih unit.');
    const subs = (await ref.subUnits(u)).filter(s => ctx.user.canUnit(s.kode, ...U.ALL)); const B = [];
    for (const s of subs) {
      if (B.length) B.push({ putus: true });
      B.push({ judul: ['REKAPITULASI BUKU INVENTARIS', '(HASIL INVENTARISASI ASET TETAP)'] }); B.push({ kv: (await unitBaris(s.kode)).concat([['Keadaan per', tglPanjang(tanggal)]]) });
      B.push({ tabel: await rekapTabel(s.kode, tanggal) }); B.push({ ttd: await penandaTangan(s.kode, tanggal) });
    }
    R.send(ctx, 'Rekapitulasi Buku Inventaris ' + u, B, { filters: await filterUnit(ctx, u, `<input type="date" name="tanggal" value="${esc(tanggal)}">`) });
  });
  r.get('/laporan/rekap-gabungan', async ctx => {
    const u = await unitParam(ctx); const tanggal = U.tanggal(ctx.query.tanggal);
    const B = [{ judul: [`REKAPITULASI ASET TETAP ${!u ? 'YAYASAN' : u === '1' ? 'UNIVERSITAS' : ''}`.trim(), 'Gabungan Rekapitulasi Aset Tetap sub unit'] }, { kv: (await unitBaris(u)).slice(0, 2).concat([['Keadaan per', tglPanjang(tanggal)]]) }, { tabel: await rekapTabel(u, tanggal) }];
    const subs = (await ref.subUnits(u)); const c = await ref.load(); const gol = c.klas.filter(k => k.tingkat === 1 && ![6, 8].includes(k.golongan));
    const mat = [];
    for (const s of subs) {
      const pos = await LP.posisi(s.kode, tanggal); const v = gol.map(g => Object.entries(pos).filter(([id]) => c.klasById[id].golongan === g.golongan).reduce((t, [, p]) => t + p.nilai, 0));
      const ak = Object.values(pos).reduce((t, p) => t + p.akum, 0);
      mat.push([s.kode, s.nama].concat(v).concat([v.reduce((a, b) => a + b, 0), ak, v.reduce((a, b) => a + b, 0) - ak]));
    }
    const sumCol = i => mat.reduce((t, r) => t + r[i], 0);
    B.push({ putus: true }); B.push({ judul: ['REKAPITULASI NILAI ASET TETAP PER SUB UNIT', 'Sebelum eliminasi mutasi antar sub unit'] });
    B.push({ tabel: { head: [[{ t: 'Kode' }, { t: 'Sub Unit' }].concat(gol.map(g => ({ t: `${g.golongan} ${g.nama}` }))).concat([{ t: 'Jumlah Nilai Perolehan' }, { t: 'Akumulasi Penyusutan' }, { t: 'Nilai Buku' }])], rows: mat, foot: [[{ v: 'Jumlah', cs: 2 }].concat(gol.map((g, i) => sumCol(i + 2))).concat([sumCol(gol.length + 2), sumCol(gol.length + 3), sumCol(gol.length + 4)])], cls: 'kecil', nama: 'Per sub unit' } });
    B.push({ ttd: await penandaTangan(u, tanggal) });
    R.send(ctx, 'Rekapitulasi Aset Tetap ' + (u || 'Yayasan'), B, { landscape: true, filters: await filterUnit(ctx, u, `<input type="date" name="tanggal" value="${esc(tanggal)}">`) });
  });

  r.get('/laporan/dir', async ctx => {
    let ruang, items, dirRow = null;
    if (ctx.query.dir) {
      dirRow = await db.one('SELECT d.*, p1.nama_lengkap pj, p2.nama_lengkap atasan, p2.jabatan atasan_jab FROM dir_ruangan d LEFT JOIN pengguna p1 ON p1.id=d.penanggung_jawab_id LEFT JOIN pengguna p2 ON p2.id=d.atasan_id WHERE d.id=$1', [ctx.query.dir]);
      if (!dirRow) throw new HttpError(404, 'DIR tidak ditemukan');
      ruang = await db.one('SELECT r.*, u.kode unit_kode FROM ruangan r JOIN unit_kerja u ON u.id=r.unit_id WHERE r.id=$1', [dirRow.ruangan_id]);
      items = await db.all('SELECT di.*, a.nama, a.satuan, a.tahun_perolehan, a.kondisi, k.kode klas_kode, pr.merk_tipe FROM dir_item di JOIN aset a ON a.id=di.aset_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id LEFT JOIN aset_peralatan pr ON pr.aset_id=a.id WHERE di.dir_id=$1 ORDER BY di.nomor_aset', [dirRow.id]);
    } else {
      ruang = await db.one('SELECT r.*, u.kode unit_kode FROM ruangan r JOIN unit_kerja u ON u.id=r.unit_id WHERE r.id=$1', [ctx.query.ruangan]);
      if (!ruang) throw new HttpError(404, 'Ruangan tidak ditemukan');
      items = await db.all("SELECT a.nomor_aset, a.nama, a.satuan, a.jumlah, a.tahun_perolehan, a.kondisi, k.kode klas_kode, pr.merk_tipe, a.keterangan FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id LEFT JOIN aset_peralatan pr ON pr.aset_id=a.id WHERE a.ruangan_id=$1 AND a.status IN ('aktif','dimanfaatkan','usulan_hapus') ORDER BY a.nomor_aset", [ruang.id]);
    }
    cekLingkup(ctx, ruang.unit_kode);
    const u = await ref.unitKode(ruang.unit_kode); const p = await ref.unit(u.induk_id);
    const pj = dirRow ? { nama: dirRow.pj } : await db.one('SELECT nama_lengkap nama FROM pengguna WHERE id=$1', [ruang.penanggung_jawab_id]) || {};
    const at = dirRow ? { nama: dirRow.atasan, jabatan: dirRow.atasan_jab } : await db.one('SELECT nama_lengkap nama, jabatan FROM pengguna WHERE id=$1', [ruang.atasan_id]) || {};
    const kota = await ref.param('kota_tanda_tangan', 'Bogor');
    const B = [{ judul: ['DAFTAR INVENTARIS RUANGAN (DIR)'].concat(dirRow ? [`Versi ${dirRow.versi} tanggal ${tglPanjang(dirRow.tanggal)} (${dirRow.status === 'ditandatangani' ? 'ditandatangani' : 'draf'})`] : ['Isi terkini (belum menjadi versi DIR)']) },
      { kv: [['Kode Ruangan', ruang.kode_ruangan], ['Nama Ruangan', ruang.nama], ['Kode Lokasi', u.kode_lokasi], ['Unit Kerja', p.nama], ['Sub Unit Kerja', u.nama]] },
      { tabel: { head: [[{ t: 'No Urut' }, { t: 'Kode Aset' }, { t: 'Nama Barang' }, { t: 'Merk / Type' }, { t: 'Tahun' }, { t: 'Satuan' }, { t: 'Jumlah' }, { t: 'Keterangan' }]], nomor: true,
        rows: items.map((a, i) => [i + 1, a.nomor_aset, a.nama, a.merk_tipe || '-', String(a.tahun_perolehan), a.satuan, Number(a.jumlah), `${a.klas_kode}; ${KS[a.kondisi]}${a.keterangan ? '; ' + a.keterangan : ''}`]), nama: 'DIR' } },
      { ttd: { kiri: { atas: h`${raw('&nbsp;')}`, jabatan: 'Atasan Langsung', nama: at.nama }, kanan: { atas: `${kota}, ${tglPanjang(dirRow ? dirRow.tanggal : today())}`, jabatan: 'Penanggung Jawab Ruangan', nama: pj.nama } } }];
    R.send(ctx, 'DIR ' + ruang.kode_ruangan, B, { back: '/dir' });
  });

  r.get('/laporan/aset', async ctx => {
    const jenis = ['semester_1', 'semester_2', 'tahunan'].includes(ctx.query.jenis) ? ctx.query.jenis : 'semester_1';
    const tahun = Number(ctx.query.tahun || today().slice(0, 4)); const u = await unitParam(ctx);
    const { blocks } = await blokLaporanAset(jenis, u, tahun);
    const jen = select('jenis', [['semester_1', 'Semester I'], ['semester_2', 'Semester II'], ['tahunan', 'Tahunan']], jenis);
    R.send(ctx, `Laporan Aset Tetap ${jenis.replace('_', ' ')} ${tahun} ${u || 'Yayasan'}`, blocks, { landscape: true, filters: await filterUnit(ctx, u, `${jen}<input type="number" name="tahun" value="${tahun}" style="width:5em">`) });
  });

  /* ---- status dan alur pengiriman laporan */
  r.get('/laporan/status', async ctx => {
    const tahun = Number(ctx.query.tahun || today().slice(0, 4));
    const subs = (await ref.subUnits(null)).filter(s => ctx.user.canUnit(s.kode, ...U.ALL));
    const rows = await db.all('SELECT l.*, u.kode FROM laporan_aset l JOIN unit_kerja u ON u.id=l.unit_id WHERE l.tahun=$1', [tahun]);
    const by = {}; for (const x of rows) by[x.kode + x.jenis] = x;
    const cell = (s, jenis) => {
      const l = by[s.kode + jenis]; const out = [];
      if (l) out.push(h`${badge(l.terlambat ? 'terlambat' : l.status)} ${l.dikirim_pada ? h`<small>kirim ${tgl(l.dikirim_pada)}</small>` : ''}`);
      else out.push(h`<span class="muted">belum disusun</span>`);
      const sel = h`<input type="hidden" name="jenis" value="${jenis}"><input type="hidden" name="tahun" value="${tahun}"><input type="hidden" name="unit_id" value="${s.id}">`;
      if ((!l || l.status === 'draf') && U.can(ctx, s.kode, 'A7')) out.push(button(ctx, '/laporan/status/susun', l ? 'Susun ulang' : 'Susun', { cls: 'btn xs', fields: sel }));
      if (l && l.status === 'draf' && (U.can(ctx, s.kode, 'A5') || (s.kode.startsWith('1.') && ctx.user.has('A4')))) out.push(button(ctx, `/laporan/status/${l.id}/sahkan`, 'Sahkan', { cls: 'btn xs primary' }));
      if (l && l.status === 'disahkan' && ((s.kode.startsWith('1.') && ctx.user.has('A6')) || (!s.kode.startsWith('1.') && U.can(ctx, s.kode, 'A7')))) out.push(button(ctx, `/laporan/status/${l.id}/kirim`, 'Kirim', { cls: 'btn xs primary' }));
      if (l && l.status === 'dikirim' && ctx.user.has('A1')) out.push(button(ctx, `/laporan/status/${l.id}/terima`, 'Terima', { cls: 'btn xs' }));
      out.push(h` <a class="xs" target="_blank" href="/laporan/aset?jenis=${jenis}&tahun=${tahun}&unit=${s.kode}">lihat</a>`);
      return out;
    };
    const teks = (s, jenis) => { const l = by[s.kode + jenis]; return l ? `${l.terlambat ? 'terlambat' : l.status}${l.dikirim_pada ? ' (kirim ' + tgl(l.dikirim_pada) + ')' : ''}` : 'belum disusun'; };
    const tabel = await daftar(ctx, {
      judul: 'Status Pengiriman Laporan Aset Tetap ' + tahun, data: subs, nomor: true, per: 50,
      kolom: [{ t: 'Sub unit', k: 'kode', f: s => `${s.kode} ${s.nama}`, x: s => `${s.kode} ${s.nama}` }, { t: `Semester I ${tahun}`, f: s => cell(s, 'semester_1'), x: s => teks(s, 'semester_1') },
        { t: `Semester II ${tahun}`, f: s => cell(s, 'semester_2'), x: s => teks(s, 'semester_2') }, { t: `Tahunan ${tahun}`, f: s => cell(s, 'tahunan'), x: s => teks(s, 'tahunan') }],
    });
    if (!tabel) return;
    ctx.page('Pengiriman laporan aset', h`<form class="filters">${input('tahun', tahun, 'type="number" style="width:6em"')}<button class="btn">Tampilkan</button></form>
      <p class="muted">Alur: Pengelola Aset Tetap menyusun; pimpinan unit (atau Wakil Rektor Bidang Sumber Daya untuk biro, lembaga, dan kantor) mengesahkan sehingga angka terkunci; Biro Administrasi Sumber Daya dan Kerjasama mengompilasi dan mengirim laporan unit di UIKA ke Pengurus Yayasan paling lambat tanggal 10 bulan berikutnya (Semester I: 10 Juli; Semester II dan Tahunan: 10 Januari).
      Kompilasi: <a target="_blank" href="/laporan/aset?jenis=semester_1&tahun=${tahun}&unit=1">Semester I UIKA</a>, <a target="_blank" href="/laporan/aset?jenis=semester_2&tahun=${tahun}&unit=1">Semester II UIKA</a>, <a target="_blank" href="/laporan/aset?jenis=tahunan&tahun=${tahun}&unit=1">Tahunan UIKA</a>${ctx.user.readScope() === null ? h`, <a target="_blank" href="/laporan/aset?jenis=tahunan&tahun=${tahun}&unit=">Tahunan Yayasan</a>` : ''}.</p>
      ${tabel}`);
  });
  r.post('/laporan/status/susun', async ctx => {
    const u = await ref.unit(ctx.body.unit_id); if (!U.can(ctx, u.kode, 'A7')) throw new HttpError(403, 'Hanya Pengelola Aset Tetap unit.');
    await db.tx(t => L.susunLaporan(t, ctx.who(), ctx.body.jenis, u.id, Number(ctx.body.tahun))); ctx.flash('ok', 'Laporan disusun (draf); mintakan pengesahan.'); ctx.back('/laporan/status');
  });
  const lapAksi = (nama, fn, cek) => r.post('/laporan/status/:id/' + nama, async ctx => {
    const l = await db.one('SELECT l.*, u.kode FROM laporan_aset l JOIN unit_kerja u ON u.id=l.unit_id WHERE l.id=$1', [ctx.params.id]);
    if (!cek(ctx, l)) throw new HttpError(403, 'Anda tidak berwenang untuk tahap ini.');
    await db.tx(t => fn(t, ctx, l)); ctx.flash('ok', 'Status laporan diperbarui.'); ctx.back('/laporan/status');
  });
  lapAksi('sahkan', (t, ctx, l) => L.sahkanLaporan(t, ctx.who(), l.id), (ctx, l) => U.can(ctx, l.kode, 'A5') || (l.kode.startsWith('1.') && ctx.user.has('A4')));
  lapAksi('kirim', (t, ctx, l) => L.kirimLaporan(t, ctx.who(), l.id, today()), (ctx, l) => (l.kode.startsWith('1.') ? ctx.user.has('A6') : U.can(ctx, l.kode, 'A7')));
  lapAksi('terima', (t, ctx, l) => L.terimaLaporan(t, ctx.who(), l.id), ctx => ctx.user.has('A1'));

  /* ---- inventarisasi */
  r.get('/laporan/inventarisasi', async ctx => {
    const i = await db.one('SELECT i.*, u.kode unit_kode, p.nama_lengkap pengesah, p.jabatan pengesah_jab FROM inventarisasi i JOIN unit_kerja u ON u.id=i.lingkup_unit_id LEFT JOIN pengguna p ON p.id=i.pengesah_id WHERE i.id=$1', [ctx.query.id]);
    if (!i) throw new HttpError(404, 'Inventarisasi tidak ditemukan');
    const tim = await db.all('SELECT a.*, p.nama_lengkap, p.jabatan FROM inventarisasi_anggota a JOIN pengguna p ON p.id=a.pengguna_id WHERE a.inventarisasi_id=$1 ORDER BY a.peran_tim DESC', [i.id]);
    if (!tim.some(t => t.pengguna_id === ctx.user.id)) cekLingkup(ctx, i.unit_kode);
    const hs = await db.all(`SELECT h.*, a.nama, k.kode klas_kode, k.nama klas_nama, k.satuan, a.jumlah, a.harga_perolehan, rt.kode_ruangan rt, rf.kode_ruangan rf FROM inventarisasi_hasil h LEFT JOIN aset a ON a.id=h.aset_id LEFT JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id LEFT JOIN ruangan rt ON rt.id=h.ruangan_tercatat_id LEFT JOIN ruangan rf ON rf.id=h.ruangan_temuan_id WHERE h.inventarisasi_id=$1 ORDER BY h.nomor_aset`, [i.id]);
    const cnt = k => hs.filter(x => x.hasil === k).length;
    const u = await ref.unitKode(i.unit_kode);
    const ba = i.nomor_berita_acara || '(belum disahkan)';
    const rek = {}; for (const x of hs.filter(x => x.aset_id)) { const r0 = rek[x.klas_kode] = rek[x.klas_kode] || { k: x.klas_kode, n: x.klas_nama, s: x.satuan, B: 0, RR: 0, RB: 0, H: 0, nilai: 0 }; if (x.hasil === 'hilang') r0.H += Number(x.jumlah); else r0[KS[x.kondisi_temuan || x.kondisi_tercatat]] += Number(x.jumlah); r0.nilai += Number(x.harga_perolehan); }
    const B = [{ kop: 'Universitas Ibn Khaldun Bogor' }, { judul: ['BERITA ACARA HASIL INVENTARISASI ASET TETAP', `Nomor: ${ba}`] },
      { teks: `Berdasarkan ${i.penetap === 'pengurus' ? 'Keputusan Pengurus Yayasan' : 'Keputusan Rektor'} Nomor ${i.nomor_sk} tanggal ${tglPanjang(i.tanggal_sk)}, Tim Inventarisasi telah melaksanakan inventarisasi aset tetap pada ${u.nama} (${u.kode}) mulai ${tglPanjang(i.tanggal_mulai)}${i.tanggal_selesai ? ' sampai ' + tglPanjang(i.tanggal_selesai) : ''}, dengan hasil sebagai berikut:` },
      { tabel: { head: [[{ t: 'Uraian' }, { t: 'Jumlah catatan' }]], rows: [['Aset tercatat yang diperiksa', hs.filter(x => x.aset_id).length], ['Sesuai catatan', cnt('sesuai')], ['Ditemukan di lokasi berbeda', cnt('lokasi_berbeda')], ['Tidak ditemukan (hilang)', cnt('hilang')], ['Barang belum tercatat (temuan)', cnt('belum_tercatat')], ['Belum diperiksa', hs.filter(x => !x.hasil).length], ['Kondisi berubah', hs.filter(x => x.kondisi_temuan && x.kondisi_tercatat && x.kondisi_temuan !== x.kondisi_tercatat).length]], nama: 'Ringkasan' } },
      { teks: 'Aset yang tidak ditemukan diusulkan penghapusan sesuai Bab III; barang belum tercatat didaftarkan setelah diverifikasi; perbedaan lokasi dan kondisi telah dimutakhirkan saat pengesahan. Berita acara ini ditandatangani oleh seluruh anggota Tim Inventarisasi.' },
      { ttd: { kiri: null, kanan: { atas: `${await ref.param('kota_tanda_tangan', 'Bogor')}, ${tglPanjang(i.tanggal_berita_acara || today())}`, jabatan: 'Tim Inventarisasi', nama: '' }, lain: tim.map(t => ({ atas: t.peran_tim + (t.tanda_tangan ? ' (sudah menandatangani)' : ''), jabatan: t.jabatan, nama: t.nama_lengkap })) } },
      { teks: i.pengesah ? `Disahkan oleh ${i.pengesah} (${i.pengesah_jab}) sebagai penanggung jawab laporan hasil inventarisasi.` : 'Belum disahkan penanggung jawab.' },
      { putus: true }, { judul: ['LAPORAN HASIL INVENTARISASI: REKAPITULASI KONDISI PER SUB KELOMPOK'] }, { kv: await unitBaris(i.unit_kode.includes('.') ? i.unit_kode : (await ref.subUnits(i.unit_kode))[0].kode) },
      { tabel: { head: [[{ t: 'Kode' }, { t: 'Sub kelompok' }, { t: 'Satuan' }, { t: 'Baik (B)' }, { t: 'Rusak Ringan (RR)' }, { t: 'Rusak Berat (RB)' }, { t: 'Hilang' }, { t: 'Nilai perolehan (Rp)' }]], rows: Object.values(rek).sort((a, b) => a.k.localeCompare(b.k)).map(x => [x.k, x.n, x.s, x.B, x.RR, x.RB, x.H, x.nilai]), nama: 'Rekap kondisi' } },
      { putus: true }, { judul: ['DAFTAR TEMUAN DAN PERBEDAAN'] },
      { tabel: { head: [[{ t: 'Nomor aset / uraian' }, { t: 'Nama' }, { t: 'Hasil' }, { t: 'Ruangan tercatat' }, { t: 'Ruangan temuan' }, { t: 'Kondisi tercatat' }, { t: 'Kondisi temuan' }, { t: 'Tindak lanjut' }, { t: 'Catatan' }]],
        rows: hs.filter(x => x.hasil !== 'sesuai' || (x.kondisi_temuan && x.kondisi_temuan !== x.kondisi_tercatat)).map(x => [x.nomor_aset || '-', x.nama || x.uraian_temuan, (x.hasil || 'belum diperiksa').replace('_', ' '), x.rt || '', x.rf || '', KS[x.kondisi_tercatat] || '', KS[x.kondisi_temuan] || '', (x.tindak_lanjut || '').replace(/_/g, ' '), x.catatan || '']), nama: 'Temuan', kosong: 'Tidak ada perbedaan' } }];
    R.send(ctx, 'Berita Acara Inventarisasi ' + ba, B, { back: '/inventarisasi/' + i.id });
  });

  /* ---- rekonsiliasi */
  r.get('/rekonsiliasi', async ctx => {
    const p = []; const sc = U.scopeCond(ctx, 'u.kode', p);
    const rows = await db.all(`SELECT r.*, u.kode, u.nama, a.nama_lengkap ttd_aset, b.nama_lengkap ttd_akun FROM rekonsiliasi r JOIN unit_kerja u ON u.id=r.unit_id LEFT JOIN pengguna a ON a.id=r.ttd_aset_id LEFT JOIN pengguna b ON b.id=r.ttd_akuntansi_id WHERE ${sc} ORDER BY r.tahun DESC, r.semester DESC, u.kode`, p);
    const th = Number(today().slice(0, 4));
    const tabel = await daftar(ctx, {
      judul: 'Daftar Rekonsiliasi Nilai Aset dengan Akuntansi', data: rows, nomor: true, jumlah: ['selisih'],
      kolom: [{ t: 'Periode', k: 'tahun', f: x => `${x.tahun} S${x.semester}`, x: x => `${x.tahun} Semester ${x.semester}` }, { t: 'Sub unit', k: 'kode', f: x => `${x.kode} ${x.nama}`, x: x => `${x.kode} ${x.nama}` },
        { t: 'Selisih (Rp)', k: 'selisih', uang: true }, { t: 'Pengelola aset', k: 'ttd_aset' }, { t: 'Akuntansi', k: 'ttd_akun' }, { t: 'Status', k: 'status', f: x => badge(x.status), x: x => x.status },
        { t: '', ekspor: false, f: x => h`<a class="btn xs" target="_blank" href="/laporan/rekonsiliasi?id=${x.id}">cetak</a> ${x.status === 'berjalan' && !x.ttd_aset_id && U.can(ctx, x.kode, 'A7') ? button(ctx, `/rekonsiliasi/${x.id}/ttd`, 'Tanda tangan (aset)', { cls: 'btn xs primary', fields: raw('<input type="hidden" name="sebagai" value="aset"><input name="catatan" placeholder="catatan selisih">') }) : ''}
        ${x.status === 'berjalan' && !x.ttd_akuntansi_id && ctx.user.has('A10', 'A16') ? button(ctx, `/rekonsiliasi/${x.id}/ttd`, 'Tanda tangan (akuntansi)', { cls: 'btn xs primary', fields: raw('<input type="hidden" name="sebagai" value="akuntansi">') }) : ''}` }],
    });
    if (!tabel) return;
    ctx.page('Rekonsiliasi semester', h`<p class="muted">Rekonsiliasi pencatatan aset (register) dengan akuntansi keuangan (buku besar) setiap semester, ditandatangani pimpinan unit fungsi aset dan unit akuntansi keuangan (Bab II H). Selisih harus ditelusuri sebelum ditandatangani.</p>
      ${ctx.user.has('A10') ? h`<div class="card narrow">${form(ctx, '/rekonsiliasi', h`${field('Sub unit', select('unit_id', [['semua', 'Seluruh sub unit']].concat(await U.subUnitOptions(ctx)), 'semua'))}${field('Tahun', input('tahun', th, 'type="number"'))}${field('Semester', select('semester', [[1, 'I (per 30 Juni)'], [2, 'II (per 31 Desember)']], 1))}<button class="btn primary">Susun rekonsiliasi</button>`)}</div>` : ''}
      ${tabel}`);
  });
  r.post('/rekonsiliasi', async ctx => {
    const subs = ctx.body.unit_id === 'semua' ? (await ref.subUnits(null)) : [await ref.unit(ctx.body.unit_id)];
    await db.tx(async t => { for (const s of subs) { const ada = await t.one("SELECT status FROM rekonsiliasi WHERE tahun=$1 AND semester=$2 AND unit_id=$3", [Number(ctx.body.tahun), Number(ctx.body.semester), s.id]); if (!ada || ada.status === 'berjalan') await L.buatRekonsiliasi(t, ctx.who(), s.id, Number(ctx.body.tahun), Number(ctx.body.semester)); } });
    ctx.flash('ok', 'Rekonsiliasi disusun.'); ctx.redirect('/rekonsiliasi');
  }, { roles: ['A10'] });
  r.post('/rekonsiliasi/:id/ttd', async ctx => {
    const x = await db.one('SELECT r.*, u.kode FROM rekonsiliasi r JOIN unit_kerja u ON u.id=r.unit_id WHERE r.id=$1', [ctx.params.id]);
    if (ctx.body.sebagai === 'aset' ? !U.can(ctx, x.kode, 'A7') : !ctx.user.has('A10', 'A16')) throw new HttpError(403, 'Tidak berwenang.');
    await db.tx(t => L.tandatanganRekonsiliasi(t, ctx.who(), x.id, ctx.body.sebagai, ctx.body.catatan)); ctx.flash('ok', 'Tanda tangan tercatat.'); ctx.redirect('/rekonsiliasi');
  });
  r.get('/laporan/rekonsiliasi', async ctx => {
    const x = await db.one('SELECT r.*, u.kode, a.nama_lengkap ttd_aset, b.nama_lengkap ttd_akun, b.jabatan akun_jab FROM rekonsiliasi r JOIN unit_kerja u ON u.id=r.unit_id LEFT JOIN pengguna a ON a.id=r.ttd_aset_id LEFT JOIN pengguna b ON b.id=r.ttd_akuntansi_id WHERE r.id=$1', [ctx.query.id]);
    if (!x) throw new HttpError(404, 'Tidak ditemukan'); cekLingkup(ctx, x.kode);
    const isi = x.isi; const tgl0 = x.semester === 1 ? `${x.tahun}-06-30` : `${x.tahun}-12-31`;
    const B = [{ kop: 'Universitas Ibn Khaldun Bogor' }, { judul: ['HASIL REKONSILIASI NILAI ASET TETAP', `Semester ${x.semester === 1 ? 'I' : 'II'} Tahun ${x.tahun} (per ${tglPanjang(tgl0)})`] }, { kv: await unitBaris(x.kode) },
      { tabel: { head: [[{ t: 'Kode akun' }, { t: 'Nama akun' }, { t: 'Menurut register aset (Rp)' }, { t: 'Menurut buku besar (Rp)' }, { t: 'Selisih (Rp)' }]], rows: isi.rows.map(r0 => [r0.akun, r0.nama, { v: r0.register, acc: true }, { v: r0.gl, acc: true }, { v: r0.selisih, acc: true }]), foot: [[{ v: 'Jumlah selisih mutlak', cs: 4 }, x.selisih]], nama: 'Rekonsiliasi' } },
      { teks: `Jurnal aset yang belum diposting pada tanggal rekonsiliasi: ${isi.menunggu}. ${x.catatan ? 'Catatan penelusuran selisih: ' + x.catatan : Number(x.selisih) ? '' : 'Tidak terdapat selisih.'}` },
      { ttd: { kiri: { atas: 'Pimpinan unit yang membidangi fungsi aset,', jabatan: 'Pengelola Aset Tetap', nama: x.ttd_aset }, kanan: { atas: 'Pimpinan unit yang membidangi fungsi akuntansi keuangan,', jabatan: x.akun_jab || 'Unit Akuntansi Keuangan', nama: x.ttd_akun } } }];
    R.send(ctx, `Rekonsiliasi ${x.kode} S${x.semester} ${x.tahun}`, B, { back: '/rekonsiliasi' });
  });

  /* ---- dokumen penghapusan */
  r.get('/laporan/penghapusan', async ctx => {
    const { getUsulan } = require('./penghapusan');
    const u = await getUsulan(ctx, ctx.query.id); const dok = ctx.query.dok || 'usulan';
    const unit = await ref.unitKode(u.unit_kode); const kota = await ref.param('kota_tanda_tangan', 'Bogor');
    const asetTabel = (extra) => ({ head: [[{ t: 'No' }, { t: 'Nomor aset' }, { t: 'Nama / jenis' }, { t: 'Spesifikasi (sub kelompok)' }, { t: 'Tahun perolehan' }, { t: 'Jumlah' }, { t: 'Kondisi' }, { t: 'Nilai perolehan (Rp)' }, { t: 'Nilai buku (Rp)' }].concat(extra ? extra.head : [])],
      rows: u.aset.map((a, i) => [i + 1, a.nomor_aset, a.nama, `${a.klas_kode} ${a.klas_nama}`, String(a.tahun_perolehan), `${num(a.jumlah)} ${a.satuan}`, KS[a.kondisi_saat_usul], Number(a.harga_perolehan), Number(a.nilai_buku_saat_usul)].concat(extra ? extra.row(a) : [])),
      foot: [[{ v: 'Jumlah', cs: 7 }, u.aset.reduce((s, a) => s + Number(a.harga_perolehan), 0), u.aset.reduce((s, a) => s + Number(a.nilai_buku_saat_usul), 0)].concat(extra ? extra.foot : [])], cls: 'kecil', nama: 'Aset' });
    let B;
    if (dok === 'usulan') {
      B = [{ kop: unit.nama }, { judul: ['SURAT PERMOHONAN REKOMENDASI PENGHAPUSAN ASET TETAP', `Nomor: ${u.nomor_usulan}`] }, { teks: `Kepada Yth. ${u.unit_kode.startsWith('1.') ? 'Rektor Universitas Ibn Khaldun Bogor' : 'Ketua Pengurus Yayasan Pendidikan Islam Ibn Khaldun Bogor'} di ${kota}.` },
        { teks: `Dengan ini kami mengajukan permohonan ${u.unit_kode.startsWith('1.') ? 'rekomendasi ' : ''}penghapusan aset tetap ${unit.nama} dengan cara ${H.CARA_LABEL[u.cara].toLowerCase()} (${u.sebab === 'pemindahtanganan' ? 'pemindahtanganan' : 'penghapusan karena kondisi tertentu'}) atas aset berikut:` },
        { tabel: asetTabel() }, { kv: [['Alasan penghapusan', u.alasan], ['Kajian legalitas', u.kajian_legalitas || '-'], ['Kajian ekonomis', u.kajian_ekonomis || '-'], ['Rencana pembangunan kembali', u.rencana_pembangunan || '-'], ['Cara yang diusulkan', H.CARA_LABEL[u.cara]]] },
        { teks: 'Bersama ini kami lampirkan dokumen pendukung dan foto kondisi terakhir aset.' }, { ttd: { kiri: null, kanan: { atas: `${kota}, ${tglPanjang(u.tanggal)}`, jabatan: u.pengusul_jab, nama: u.pengusul } } }];
    } else if (dok === 'keputusan') {
      B = [{ kop: true }, { judul: ['REKOMENDASI, PERTIMBANGAN, DAN KEPUTUSAN PENGHAPUSAN ASET TETAP', `Usulan ${u.nomor_usulan}`] }, { kv: [['Unit', `${unit.nama} (${unit.kode})`], ['Cara', H.CARA_LABEL[u.cara]], ['Aset tidak bergerak', u.ada_tidak_bergerak ? 'Ya' : 'Tidak'], ['Nomor SK persetujuan', u.nomor_sk_persetujuan || '-']] },
        { tabel: { head: [[{ t: 'Tanggal' }, { t: 'Tahap' }, { t: 'Pejabat' }, { t: 'Keputusan' }, { t: 'Nomor surat' }, { t: 'Catatan' }]], rows: u.keputusan.map(k => [tgl(k.tanggal), k.tahap.replace(/_/g, ' '), `${k.nama_lengkap} (${k.jabatan})`, k.keputusan, k.nomor_surat || '-', k.catatan || '']), nama: 'Keputusan' } }, { tabel: asetTabel() }];
    } else if (dok === 'taksiran') {
      const RUM = { kondisi_fisik: 'Harga perolehan x % kondisi fisik', besi_tua: 'Berat x harga/kg', bangunan: 'Harga perolehan x % kondisi fisik', tanah: 'Tertinggi antara harga pasar dan NJOP', kendaraan: 'Harga pasar x % kondisi x 90%', kendaraan_besi_tua: 'Berat x harga/kg' };
      const tim = await db.all("SELECT DISTINCT p.nama_lengkap, p.jabatan FROM penaksiran_harga t JOIN pengguna p ON p.id=t.penaksir_id WHERE t.usulan_id=$1", [u.id]);
      const tglTaksir = ((await db.one('SELECT max(tanggal) t FROM penaksiran_harga WHERE usulan_id=$1', [u.id])) || {}).t;
      B = [{ kop: true }, { judul: ['BERITA ACARA PENAKSIRAN HARGA MINIMUM ASET TETAP', `Usulan ${u.nomor_usulan}`] }, { teks: 'Tim Penaksir Harga yang dibentuk Rektor telah menaksir harga jual / nilai tukar minimum aset berikut sesuai Bab III G:' },
        { tabel: asetTabel({ head: [{ t: 'Rumus' }, { t: 'Dasar' }, { t: 'Taksiran minimum (Rp)' }], row: a => [RUM[a.rumus] || '-', a.rumus === 'tanah' ? `Pasar ${rp(a.harga_pasar)}; NJOP ${rp(a.njop)}; penilai ${a.penilai_independen}` : a.rumus === 'kendaraan' ? `Pasar ${rp(a.harga_pasar)}; kondisi ${num(a.persen_kondisi)}%` : a.berat_kg ? `${num(a.berat_kg)} kg x Rp${rp(a.harga_per_kg)}` : `kondisi ${num(a.persen_kondisi)}%`, a.taksiran === null ? '-' : Number(a.taksiran)], foot: [null, null, u.aset.reduce((s, a) => s + Number(a.taksiran || 0), 0)] }) },
        { ttd: { kiri: null, kanan: { atas: `${kota}, ${tglPanjang(tglTaksir || today())}`, jabatan: 'Tim Penaksir Harga', nama: '' }, lain: tim.map(t => ({ atas: '', jabatan: t.jabatan, nama: t.nama_lengkap })) } }];
    } else {
      if (!u.nomor_berita_acara) throw U.uerr('Berita acara terbit setelah penghapusan selesai.');
      const tim = await db.all("SELECT DISTINCT p.nama_lengkap, p.jabatan FROM pelaksanaan_pemindahtanganan t JOIN pengguna p ON p.id=t.pelaksana_id WHERE t.usulan_id=$1", [u.id]);
      B = [{ kop: true }, { judul: ['BERITA ACARA HASIL PELAKSANAAN PENGHAPUSAN ASET TETAP', `Nomor: ${u.nomor_berita_acara}`] },
        { teks: `Pada tanggal ${tglPanjang(u.tanggal_berita_acara)}, berdasarkan Surat Keputusan Ketua Pengurus Yayasan Nomor ${u.nomor_sk_persetujuan || '-'}, Tim Penghapusan Aset Tetap telah melaksanakan penghapusan aset tetap ${unit.nama} dengan cara ${H.CARA_LABEL[u.cara].toLowerCase()} dengan rincian:` },
        { tabel: asetTabel({ head: [{ t: 'Nilai realisasi (Rp)' }, { t: 'Pihak lain' }, { t: 'Tanggal' }], row: a => [Number(a.nilai_realisasi || 0), a.pihak_lain || '-', tgl(a.tgl_laksana)], foot: [u.aset.reduce((s, a) => s + Number(a.nilai_realisasi || 0), 0), null, null] }) },
        { teks: 'Dengan berita acara ini aset tersebut dikeluarkan dari daftar aset tetap dan pembukuan, label dinonaktifkan, dan jurnal penghapusan telah dibentuk.' },
        { ttd: { kiri: { atas: 'Mengetahui,', jabatan: u.unit_kode.startsWith('1.') ? 'Rektor' : 'Ketua Pengurus Yayasan', nama: (u.keputusan.filter(k => ['persetujuan_bukti_rektor', 'keputusan_pengurus'].includes(k.tahap)).pop() || {}).nama_lengkap }, kanan: { atas: `${kota}, ${tglPanjang(u.tanggal_berita_acara)}`, jabatan: 'Tim Penghapusan Aset Tetap', nama: (tim[0] || {}).nama_lengkap } } }];
    }
    R.send(ctx, 'Penghapusan ' + u.nomor_usulan + ' ' + dok, B, { back: '/penghapusan/' + u.id });
  });

  /* ---- penyusutan */
  r.get('/laporan/penyusutan', async ctx => {
    const per = String(ctx.query.periode || ''); const u = await unitParam(ctx); const p = [per]; const cond = LP.lingkup(u, 'un', p);
    const rows = await db.all(`SELECT d.*, a.nomor_aset, a.nama, a.harga_perolehan, a.nilai_sisa, a.masa_manfaat_bulan, k.kode klas_kode, un.kode unit_kode, pp.status FROM penyusutan_detail d JOIN penyusutan_periode pp ON pp.id=d.periode_id JOIN aset a ON a.id=d.aset_id JOIN klasifikasi_aset k ON k.id=d.klasifikasi_id JOIN unit_kerja un ON un.id=d.unit_id WHERE pp.periode=$1 AND ${cond} ORDER BY un.kode, k.kode, a.nomor_aset`, p);
    const B = [{ judul: ['RINCIAN PENYUSUTAN DAN AMORTISASI ASET TETAP', `Periode ${per}${rows[0] && rows[0].status === 'pratinjau' ? ' (pratinjau, belum disetujui)' : rows[0] && rows[0].status === 'saldo_awal' ? ' (saldo awal akumulasi saat sistem mulai)' : ''}`, 'Metode garis lurus'] }, { kv: (await unitBaris(u)).slice(0, 2) },
      { tabel: { head: [[{ t: 'Sub unit' }, { t: 'Nomor aset' }, { t: 'Nama' }, { t: 'Klasifikasi' }, { t: 'Harga perolehan' }, { t: 'Nilai sisa' }, { t: 'Masa manfaat (bln)' }, { t: 'Bulan ke' }, { t: 'Beban' }, { t: 'Akumulasi' }, { t: 'Nilai buku' }]], rows: rows.map(d => [d.unit_kode, d.nomor_aset, d.nama, d.klas_kode, Number(d.harga_perolehan), Number(d.nilai_sisa), d.masa_manfaat_bulan, d.bulan_ke, Number(d.beban), Number(d.akumulasi_akhir), Number(d.nilai_buku_akhir)]), foot: [[{ v: 'Jumlah', cs: 8 }, rows.reduce((s, d) => s + Number(d.beban), 0), null, null]], cls: 'kecil', nama: 'Penyusutan ' + per } }];
    R.send(ctx, 'Rincian penyusutan ' + per, B, { landscape: true, back: '/penyusutan', filters: await filterUnit(ctx, u, `<input type="hidden" name="periode" value="${esc(per)}">`) });
  });
  r.get('/laporan/penyusutan-tahunan', async ctx => {
    const tahun = Number(ctx.query.tahun || today().slice(0, 4)); const u = await unitParam(ctx); const p = [String(tahun) + '-%']; const cond = LP.lingkup(u, 'un', p);
    const rows = await db.all(`SELECT a.nomor_aset, a.nama, a.harga_perolehan, a.masa_manfaat_bulan, k.kode klas_kode, un.kode unit_kode, d.aset_id, json_object_agg(substr(pp.periode,6,2), d.beban) bulan, sum(d.beban) total, max(d.akumulasi_akhir) akum
      FROM penyusutan_detail d JOIN penyusutan_periode pp ON pp.id=d.periode_id JOIN aset a ON a.id=d.aset_id JOIN klasifikasi_aset k ON k.id=d.klasifikasi_id JOIN unit_kerja un ON un.id=d.unit_id
      WHERE pp.periode LIKE $1 AND pp.status='disetujui' AND ${cond} GROUP BY 1,2,3,4,5,6,7 ORDER BY un.kode, k.kode, a.nomor_aset`, p);
    const bln = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
    const B = [{ judul: ['RINCIAN PENYUSUTAN DAN AMORTISASI TAHUNAN PER ASET', `Tahun ${tahun}`] }, { kv: (await unitBaris(u)).slice(0, 2) },
      { tabel: { head: [[{ t: 'Sub unit' }, { t: 'Nomor aset' }, { t: 'Nama' }, { t: 'Harga perolehan' }, { t: 'Masa (bln)' }].concat(bln.map(b => ({ t: b }))).concat([{ t: 'Jumlah tahun ini' }, { t: 'Akumulasi akhir' }])],
        rows: rows.map(x => [x.unit_kode, x.nomor_aset, x.nama, Number(x.harga_perolehan), x.masa_manfaat_bulan].concat(bln.map(b => (x.bulan[b] === undefined ? null : Number(x.bulan[b])))).concat([Number(x.total), Number(x.akum)])),
        foot: [[{ v: 'Jumlah', cs: 5 }].concat(bln.map(b => rows.reduce((s, x) => s + Number(x.bulan[b] || 0), 0))).concat([rows.reduce((s, x) => s + Number(x.total), 0), null])], cls: 'kecil', nama: 'Penyusutan ' + tahun } }];
    R.send(ctx, 'Penyusutan tahunan ' + tahun, B, { landscape: true, filters: await filterUnit(ctx, u, `<input type="number" name="tahun" value="${tahun}" style="width:5em">`) });
  });

  /* ---- ATB, label, kondisi, transaksi, pemanfaatan */
  r.get('/laporan/atb', async ctx => {
    const u = await unitParam(ctx); const rows = await LP.daftarAset({ unitKode: u, golongan: 7 });
    const p = []; const cond = LP.lingkup(u, 'un', p);
    const induk = await db.all(`SELECT ab.nomor_aset b_nomor, ab.nama b_nama, at.nomor_aset t_nomor, at.nama t_nama, ka.jenis_kaitan, ka.berlaku_dari, r.kode_ruangan FROM keterkaitan_aset ka JOIN aset at ON at.id=ka.atb_id LEFT JOIN aset ab ON ab.id=ka.aset_berwujud_id LEFT JOIN ruangan r ON r.id=ka.ruangan_id JOIN unit_kerja un ON un.id=at.lokasi_id WHERE ka.berlaku_sampai IS NULL AND ${cond} ORDER BY 1, 3`, p);
    const lis = rows.filter(a => a.berlaku_sampai).map(a => ({ ...a, sisa: Math.round((new Date(a.berlaku_sampai) - new Date(today())) / 86400000) })).sort((a, b) => a.sisa - b.sisa);
    const B = [{ judul: ['LAPORAN ASET TAK BERWUJUD (ATB)', 'Usulan rancangan; tidak diatur dalam draft Pedoman'] }, { kv: (await unitBaris(u)).slice(0, 2).concat([['Keadaan per', tglPanjang(today())]]) },
      { sub: '1. Daftar ATB per unit dan jenis' }, { tabel: { head: [[{ t: 'Sub unit' }, { t: 'Nomor aset' }, { t: 'Nama' }, { t: 'Jenis' }, { t: 'Cara perolehan' }, { t: 'Nilai perolehan' }, { t: 'Akumulasi amortisasi' }, { t: 'Nilai buku' }, { t: 'Status' }]], rows: rows.map(a => [a.kode_lokasi, a.nomor_aset, a.nama, (a.atb_jenis || '').replace('_', ' '), (a.cara_perolehan || '').replace('_', ' '), Number(a.harga_perolehan), Number(a.akumulasi_penyusutan), Number(a.nilai_buku), a.klas_kode === '7.04.01' ? 'dalam pengerjaan' : a.status]), foot: [[{ v: 'Jumlah', cs: 5 }, rows.reduce((s, a) => s + Number(a.harga_perolehan), 0), rows.reduce((s, a) => s + Number(a.akumulasi_penyusutan), 0), rows.reduce((s, a) => s + Number(a.nilai_buku), 0), null]], nama: 'Daftar ATB' } },
      { sub: '2. ATB menurut aset induk dan ruangan' }, { tabel: { head: [[{ t: 'Aset induk / ruangan' }, { t: 'ATB' }, { t: 'Jenis kaitan' }, { t: 'Sejak' }]], rows: induk.map(x => [x.b_nomor ? `${x.b_nomor} ${x.b_nama}` : `Ruangan ${x.kode_ruangan || '-'}`, `${x.t_nomor} ${x.t_nama}`, x.jenis_kaitan.replace(/_/g, ' '), tgl(x.berlaku_dari)]), nama: 'Aset induk', kosong: 'Tidak ada keterkaitan aktif' } },
      { sub: '3. Lisensi berjangka dan masa berlaku' }, { tabel: { head: [[{ t: 'Nomor aset' }, { t: 'Nama' }, { t: 'Nomor lisensi' }, { t: 'Berlaku sampai' }, { t: 'Sisa hari' }, { t: 'Keterangan' }]], rows: lis.map(a => [a.nomor_aset, a.nama, a.nomor_lisensi || '-', tgl(a.berlaku_sampai), a.sisa, a.sisa < 0 ? 'Sudah berakhir: perpanjang atau usulkan hapus' : a.sisa <= 90 ? 'Akan berakhir: pengingat 90/60/30 hari' : 'Berlaku']), nama: 'Lisensi', kosong: 'Tidak ada lisensi berjangka' } }];
    R.send(ctx, 'Laporan ATB ' + (u || 'Yayasan'), B, { landscape: true, filters: await filterUnit(ctx, u) });
  });
  r.get('/laporan/label', async ctx => {
    const u = await unitParam(ctx); const p = []; const cond = LP.lingkup(u, 'un', p);
    const rek = await db.all(`SELECT un.kode, un.nama, count(*) FILTER (WHERE l.status='terpasang') pasang, count(*) FILTER (WHERE l.status='tercetak') cetak, count(*) FILTER (WHERE l.status='belum_cetak') belum FROM label_aset l JOIN aset a ON a.id=l.aset_id JOIN unit_kerja un ON un.id=a.lokasi_id WHERE l.status IN ('belum_cetak','tercetak','terpasang') AND ${cond} GROUP BY 1,2 ORDER BY 1`, p);
    const p2 = []; const c2 = LP.lingkup(u, 'un', p2);
    const belum = await db.all(`SELECT a.nomor_aset, a.nama, un.kode, l.status, a.tanggal_perolehan, current_date - a.tanggal_perolehan umur FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id JOIN unit_kerja un ON un.id=a.lokasi_id LEFT JOIN label_aset l ON l.aset_id=a.id AND l.status IN ('belum_cetak','tercetak','terpasang')
      WHERE k.label_fisik AND a.status IN ('aktif','dimanfaatkan','usulan_hapus') AND (l.id IS NULL OR l.status <> 'terpasang') AND ${c2} ORDER BY umur DESC`, p2);
    const B = [{ judul: ['LAPORAN STATUS LABEL ASET', 'Per ' + tglPanjang(today())] }, { kv: (await unitBaris(u)).slice(0, 2) },
      { tabel: { head: [[{ t: 'Kode' }, { t: 'Sub unit' }, { t: 'Terpasang' }, { t: 'Tercetak belum terpasang' }, { t: 'Belum dicetak' }]], rows: rek.map(x => [x.kode, x.nama, x.pasang, x.cetak, x.belum]), nama: 'Rekap label' } },
      { sub: 'Aset wajib label yang labelnya belum terpasang' }, { tabel: { head: [[{ t: 'Nomor aset' }, { t: 'Nama' }, { t: 'Sub unit' }, { t: 'Status label' }, { t: 'Tanggal perolehan' }, { t: 'Hari sejak perolehan' }]], rows: belum.map(x => [x.nomor_aset, x.nama, x.kode, (x.status || 'tidak ada label aktif').replace('_', ' '), tgl(x.tanggal_perolehan), x.umur]), nama: 'Belum terpasang', kosong: 'Semua label terpasang' } }];
    R.send(ctx, 'Status label ' + (u || 'Yayasan'), B, { filters: await filterUnit(ctx, u) });
  });
  r.get('/laporan/kondisi', async ctx => {
    const u = await unitParam(ctx); const p = []; const cond = LP.lingkup(u, 'un', p);
    const rows = await db.all(`SELECT k.kode, k.nama, k.satuan, sum(a.jumlah) FILTER (WHERE a.kondisi='baik') b, sum(a.jumlah) FILTER (WHERE a.kondisi='rusak_ringan') rr, sum(a.jumlah) FILTER (WHERE a.kondisi='rusak_berat') rb, sum(a.harga_perolehan) h, sum(a.harga_perolehan - a.akumulasi_penyusutan) nb
      FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id JOIN unit_kerja un ON un.id=a.lokasi_id WHERE a.status IN ('aktif','dimanfaatkan','usulan_hapus') AND ${cond} GROUP BY 1,2,3 ORDER BY 1`, p);
    const B = [{ judul: ['REKAPITULASI KONDISI ASET TETAP', 'Per ' + tglPanjang(today())] }, { kv: (await unitBaris(u)).slice(0, 2) },
      { tabel: { head: [[{ t: 'Kode' }, { t: 'Sub kelompok' }, { t: 'Satuan' }, { t: 'Baik (B)' }, { t: 'Rusak Ringan (RR)' }, { t: 'Rusak Berat (RB)' }, { t: 'Nilai perolehan' }, { t: 'Nilai buku' }]], rows: rows.map(x => [x.kode, x.nama, x.satuan, Number(x.b || 0), Number(x.rr || 0), Number(x.rb || 0), Number(x.h), Number(x.nb)]), foot: [[{ v: 'Jumlah', cs: 6 }, rows.reduce((s, x) => s + Number(x.h), 0), rows.reduce((s, x) => s + Number(x.nb), 0)]], nama: 'Kondisi' } },
      { teks: 'Kriteria (lampiran draft): Baik = utuh dan berfungsi baik; Rusak Ringan = utuh tetapi kurang berfungsi, perlu perbaikan ringan tanpa mengganti komponen pokok; Rusak Berat = tidak utuh/tidak berfungsi atau perlu perbaikan besar sehingga tidak ekonomis.' }];
    R.send(ctx, 'Kondisi aset ' + (u || 'Yayasan'), B, { filters: await filterUnit(ctx, u) });
  });
  r.get('/laporan/transaksi', async ctx => {
    const u = await unitParam(ctx); const dari = U.tanggal(ctx.query.dari || today().slice(0, 4) + '-01-01'); const sampai = U.tanggal(ctx.query.sampai);
    const tx = await LP.mutasiRinci(u, dari, sampai);
    const B = [{ judul: ['BUKU TRANSAKSI ASET TETAP', `${tglPanjang(dari)} s.d. ${tglPanjang(sampai)}`] }, { kv: (await unitBaris(u)).slice(0, 2) },
      { tabel: { head: [[{ t: 'Tanggal' }, { t: 'Jenis' }, { t: 'Bagian' }, { t: 'Nomor aset' }, { t: 'Nama' }, { t: 'Klasifikasi' }, { t: 'Sub unit' }, { t: 'Arah' }, { t: 'Jumlah' }, { t: 'Nilai' }, { t: 'Akumulasi' }, { t: 'Keterangan' }]], rows: tx.map(x => [tgl(x.tanggal), x.jenis_transaksi, x.bagian_laporan, x.nomor_aset, x.aset_nama, x.klas_kode, x.unit_kode, x.arah, Number(x.jumlah), Number(x.nilai), Number(x.akumulasi), x.keterangan || '']), cls: 'kecil', nama: 'Transaksi' } }];
    R.send(ctx, 'Buku transaksi aset', B, { landscape: true, filters: await filterUnit(ctx, u, `<input type="date" name="dari" value="${esc(dari)}"><input type="date" name="sampai" value="${esc(sampai)}">`) });
  });
  r.get('/laporan/pemanfaatan', async ctx => {
    const u = await unitParam(ctx); const p = []; const cond = LP.lingkup(u, 'un', p);
    const rows = await db.all(`SELECT pm.*, a.nomor_aset, a.nama, un.kode, (SELECT coalesce(sum(jumlah),0) FROM pemanfaatan_penerimaan WHERE pemanfaatan_id=pm.id) diterima FROM pemanfaatan_aset pm JOIN aset a ON a.id=pm.aset_id JOIN unit_kerja un ON un.id=a.lokasi_id WHERE ${cond} ORDER BY pm.mulai`, p);
    const B = [{ judul: ['LAPORAN PEMANFAATAN ASET TETAP'] }, { kv: (await unitBaris(u)).slice(0, 2) },
      { tabel: { head: [[{ t: 'Nomor' }, { t: 'Aset' }, { t: 'Jenis' }, { t: 'Mitra' }, { t: 'Mulai' }, { t: 'Berakhir' }, { t: 'Nilai perjanjian' }, { t: 'Diterima' }, { t: 'Status' }]], rows: rows.map(x => [x.nomor, `${x.nomor_aset} ${x.nama}`, x.jenis, x.mitra, tgl(x.mulai), tgl(x.berakhir), Number(x.nilai), Number(x.diterima), x.status]), nama: 'Pemanfaatan' } }];
    R.send(ctx, 'Pemanfaatan aset', B, { landscape: true, filters: await filterUnit(ctx, u) });
  });
};
module.exports.blokLaporanAset = blokLaporanAset;
module.exports.penandaTangan = penandaTangan;
module.exports.unitBaris = unitBaris;
