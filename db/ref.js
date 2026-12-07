'use strict';
/* Data acuan: peran, kelompok harta, klasifikasi aset, bagan akun, pemetaan akun, aturan jurnal, parameter. */

const PERAN = [
  ['A1', 'Ketua Pengurus Yayasan', 'Menyetujui penghapusan dan pemindahtanganan; menetapkan tim inventarisasi dan tim penghapusan aset tidak bergerak; menerima laporan semester; menyimpan sertifikat tanah dan BPKB.', 'semua'],
  ['A2', 'Pengawas dan Pembina Yayasan', 'Memberi pertimbangan atas penghapusan aset tidak bergerak.', 'semua'],
  ['A3', 'Rektor', 'Merekomendasikan penghapusan; menetapkan tim inventarisasi dan tim penghapusan aset bergerak; menyetujui bukti pemindahtanganan.', 'unit'],
  ['A4', 'Wakil Rektor Bidang Sumber Daya', 'Penanggung jawab aset tingkat Universitas; mengesahkan laporan dan hasil inventarisasi.', 'unit'],
  ['A5', 'Dekan / Direktur Sekolah Pascasarjana (pimpinan unit)', 'Pimpinan unit; mengusulkan penghapusan; menyetujui mutasi dan mengesahkan laporan unit.', 'unit'],
  ['A6', 'Biro Administrasi Sumber Daya dan Kerjasama', 'Mengompilasi laporan aset tingkat Universitas dan mengirim ke Pengurus Yayasan.', 'unit'],
  ['A7', 'Pengelola Aset Tetap (Kepala TU fakultas/unit)', 'Mendaftarkan dan mencatat aset, menerbitkan kode dan label, mencatat mutasi, mencetak KIAT, BIAT, DIR, menyusun laporan semester.', 'unit'],
  ['A8', 'Penanggung Jawab Ruangan (Kepala TU fakultas/unit)', 'Memeriksa dan menandatangani DIR; melaporkan perubahan kondisi aset.', 'unit'],
  ['A9', 'Unit Pemakai (Program studi dan Wakil Dekan II di setiap unit)', 'Mengajukan permintaan mutasi dan kebutuhan aset; menerima dan memakai aset.', 'unit'],
  ['A10', 'Unit Akuntansi Keuangan', 'Menghitung penyusutan, membuat jurnal, dan melakukan rekonsiliasi nilai aset dengan akuntansi.', 'semua'],
  ['A11', 'Tim Inventarisasi', 'Melakukan sensus fisik dan menandatangani berita acara inventarisasi.', 'semua'],
  ['A12', 'Tim Penaksir Harga', 'Menaksir harga jual minimum aset yang akan dihapus.', 'semua'],
  ['A13', 'Tim Penghapusan / Pemindahtanganan', 'Melaksanakan penjualan, tukar menukar, hibah, atau pemusnahan; menyusun berita acara.', 'semua'],
  ['A14', 'Auditor / Pemeriksa Internal', 'Membaca seluruh data dan log audit (hak baca saja).', 'semua'],
  ['A15', 'Administrator Sistem', 'Mengelola pengguna dan peran; Masuk sebagai pengguna lain; menelusuri log audit; mengelola data induk.', 'semua'],
  ['A16', 'Kepala Unit Akuntansi Keuangan', 'Menyetujui dan memposting jurnal, menyetujui penyusutan, mengunci periode, menelaah laporan keuangan.', 'semua'],
];

const KELOMPOK_HARTA = [
  [1, 'Bukan bangunan: Kelompok 1', 'berwujud', 4, 25, 'Mebel dan peralatan kayu atau rotan; mesin kantor (komputer, printer, pemindai, mesin fotokopi); amplifier, televisi; sepeda motor; alat komunikasi'],
  [2, 'Bukan bangunan: Kelompok 2', 'berwujud', 8, 12.5, 'Mebel dan peralatan logam; pendingin ruangan, kipas angin; mobil, bus, truk; container'],
  [3, 'Bukan bangunan: Kelompok 3', 'berwujud', 16, 6.25, 'Mesin dan alat pengolah di bidang industri'],
  [4, 'Bukan bangunan: Kelompok 4', 'berwujud', 20, 5, 'Mesin dan peralatan besar untuk industri'],
  [5, 'Bangunan permanen', 'berwujud', 20, 5, 'Gedung dan bangunan permanen'],
  [6, 'Bangunan tidak permanen', 'berwujud', 10, 10, 'Bangunan semi permanen atau darurat'],
  [7, 'Aset tak berwujud: perangkat lunak dan aset digital (usulan)', 'tak_berwujud', 4, 25, 'Perangkat lunak, lisensi berjangka, domain, basis data'],
  [8, 'Aset tak berwujud: hak dan lisensi lain (usulan)', 'tak_berwujud', 10, 10, 'Hak cipta, paten, merek, waralaba'],
];

// [kode, nama, satuan, kelompok_harta, label_fisik, disusutkan, bergerak]
const GOLONGAN = {
  1: ['Tanah', 'm2', null, false, false, false],
  2: ['Bangunan', 'unit', 5, false, true, false],
  3: ['Peralatan dan Mesin', 'unit', 1, true, true, true],
  4: ['Bangunan Dalam Pengerjaan', 'unit', null, false, false, false],
  5: ['Aset Tetap Lainnya', 'buah', 1, true, true, true],
  6: ['Akumulasi Penyusutan', 'unit', null, false, false, true],
  7: ['Aset Tak Berwujud (usulan)', 'unit', 7, false, true, true],
  8: ['Akumulasi Amortisasi (usulan)', 'unit', null, false, false, true],
};
const KELOMPOK = [
  ['1.01', 'Tanah Darat', [['1.01.01', 'Tanah untuk Bangunan'], ['1.01.02', 'Tanah Sarana Olah Raga'], ['1.01.03', 'Tanah untuk Sarana Ibadah']]],
  ['1.02', 'Tanah Sawah dan Kebun', [['1.02.01', 'Tanah Sawah'], ['1.02.02', 'Tanah Perkebunan']]],
  ['1.03', 'Tanah Lainnya', [['1.03.01', 'Lapangan, Taman, dan Parkir']]],
  ['2.01', 'Gedung Kantor', [['2.01.01', 'Gedung Kantor']]],
  ['2.02', 'Gedung Pendidikan', [['2.02.01', 'Gedung Perkuliahan'], ['2.02.02', 'Gedung Pelatihan']]],
  ['2.03', 'Gedung Laboratorium', [['2.03.01', 'Gedung Laboratorium']]],
  ['2.04', 'Gedung Perpustakaan', [['2.04.01', 'Gedung Perpustakaan']]],
  ['2.05', 'Gedung Serba Guna', [['2.05.01', 'Ruangan Aula'], ['2.05.02', 'Gedung Serbaguna']]],
  ['2.06', 'Bangunan Masjid', [['2.06.01', 'Gedung Masjid Al Hijri 1'], ['2.06.02', 'Gedung Masjid Al Hijri 2']]],
  ['2.07', 'Bangunan Pesantren', [['2.07.01', 'Rumah Kiyai'], ['2.07.02', 'Gedung Pesantren']]],
  ['2.08', 'Bangunan Lainnya', [['2.08.01', 'Rumah Jaga'], ['2.08.02', 'Gudang dan Sejenisnya']]],
  ['3.01', 'Peralatan Kantor', [['3.01.01', 'Meja Kerja', 'buah'], ['3.01.02', 'Kursi Kerja', 'buah'], ['3.01.03', 'Meja dan Kursi Tamu', 'set'], ['3.01.04', 'Komputer'], ['3.01.05', 'Alat Komunikasi'], ['3.01.06', 'Alat Kantor Lainnya']]],
  ['3.02', 'Alat Rumah Tangga', [['3.02.01', 'Alat Kebersihan'], ['3.02.02', 'Alat-Alat Keamanan'], ['3.02.03', 'Alat Rumah Tangga Lainnya', 'unit', 2]]],
  ['3.03', 'Peralatan Pengajaran', [['3.03.01', 'Slide Proyektor'], ['3.03.02', 'Kursi dan Meja Kuliah', 'buah'], ['3.03.03', 'Alat Peraga']]],
  ['3.04', 'Peralatan Penelitian dan Pengembangan', [['3.04.01', 'Alat-Alat Penelitian', 'unit', 2]]],
  ['3.05', 'Peralatan Laboratorium', [['3.05.01', 'Permesinan', 'unit', 3], ['3.05.02', 'Komputer Laboratorium']]],
  ['3.06', 'Kendaraan Bermotor', [['3.06.01', 'Kendaraan Operasional', 'unit', 2], ['3.06.02', 'Kendaraan Dinas Pejabat', 'unit', 2], ['3.06.03', 'Kendaraan Lainnya', 'unit', 1]]],
  ['3.07', 'Peralatan dan Mesin Lainnya', [['3.07.01', 'Jaringan']]],
  ['4.01', 'Bangunan Dalam Pengerjaan', [['4.01.01', 'Bangunan Dalam Pengerjaan']]],
  ['5.01', 'Buku Perpustakaan', [['5.01.01', 'Buku Perpustakaan', 'eksemplar']]],
  ['5.02', 'Barang Seni', [['5.02.01', 'Barang Seni', 'buah', null]]],
  ['5.03', 'Barang Bersejarah', [['5.03.01', 'Barang Bersejarah', 'buah', null]]],
  ['6.01', 'Akumulasi Penyusutan', [['6.01.01', 'Akumulasi Penyusutan']]],
  ['7.01', 'Perangkat Lunak', [['7.01.01', 'Perangkat Lunak Dibeli (lisensi tetap)', 'lisensi'], ['7.01.02', 'Perangkat Lunak Dikembangkan Sendiri atau Dipesan', 'unit'], ['7.01.03', 'Lisensi Perangkat Lunak Berjangka (lebih dari satu tahun)', 'lisensi']]],
  ['7.02', 'Hak dan Lisensi Lain', [['7.02.01', 'Hak Cipta', 'unit', 8], ['7.02.02', 'Paten, Merek, dan Hak Kekayaan Intelektual Lain', 'unit', 8], ['7.02.03', 'Lisensi dan Waralaba', 'unit', 8]]],
  ['7.03', 'Aset Digital', [['7.03.01', 'Nama Domain'], ['7.03.02', 'Basis Data dan Konten Digital']]],
  ['7.04', 'ATB Dalam Pengerjaan', [['7.04.01', 'Pengembangan Perangkat Lunak Dalam Pengerjaan', 'unit', null]]],
  ['7.05', 'ATB Lainnya', [['7.05.01', 'Aset Tak Berwujud Lainnya']]],
  ['8.01', 'Akumulasi Amortisasi', [['8.01.01', 'Akumulasi Amortisasi ATB']]],
];

const AKUN = [
  ['1', 'ASET', 'aset', 'debit', null, false], ['1-11-001', 'Kas', 'aset', 'debit', '1', true, true], ['1-11-002', 'Bank', 'aset', 'debit', '1', true, true],
  ['1-12-001', 'Piutang usaha dan piutang mahasiswa', 'aset', 'debit', '1'], ['1-13-001', 'Persediaan', 'aset', 'debit', '1'], ['1-14-001', 'Biaya dibayar di muka', 'aset', 'debit', '1'],
  ['1-21-001', 'Tanah', 'aset', 'debit', '1'], ['1-22-001', 'Bangunan', 'aset', 'debit', '1'], ['1-23-001', 'Peralatan dan mesin', 'aset', 'debit', '1'],
  ['1-24-001', 'Bangunan dalam pengerjaan', 'aset', 'debit', '1'], ['1-25-001', 'Aset tetap lainnya', 'aset', 'debit', '1'],
  ['1-27-001', 'Perangkat lunak (ATB)', 'aset', 'debit', '1'], ['1-27-002', 'Hak dan lisensi lain (ATB)', 'aset', 'debit', '1'], ['1-27-003', 'Aset digital: domain, basis data, konten (ATB)', 'aset', 'debit', '1'], ['1-27-004', 'ATB dalam pengerjaan', 'aset', 'debit', '1'],
  ['1-29-002', 'Akumulasi penyusutan bangunan', 'aset', 'kredit', '1'], ['1-29-003', 'Akumulasi penyusutan peralatan dan mesin', 'aset', 'kredit', '1'], ['1-29-005', 'Akumulasi penyusutan aset tetap lainnya', 'aset', 'kredit', '1'], ['1-29-007', 'Akumulasi amortisasi ATB', 'aset', 'kredit', '1'],
  ['2', 'LIABILITAS', 'liabilitas', 'kredit', null, false], ['2-11-001', 'Utang usaha', 'liabilitas', 'kredit', '2'], ['2-11-002', 'Utang gaji dan beban akrual', 'liabilitas', 'kredit', '2'], ['2-11-003', 'Utang retensi pekerjaan', 'liabilitas', 'kredit', '2'],
  ['2-12-001', 'Pendapatan diterima di muka', 'liabilitas', 'kredit', '2'], ['2-21-001', 'Utang jangka panjang', 'liabilitas', 'kredit', '2'],
  ['3', 'ASET NETO', 'aset_neto', 'kredit', null, false], ['3-11-001', 'Aset neto tanpa pembatasan', 'aset_neto', 'kredit', '3'], ['3-12-001', 'Aset neto dengan pembatasan', 'aset_neto', 'kredit', '3'],
  ['4', 'PENDAPATAN', 'pendapatan', 'kredit', null, false], ['4-11-001', 'Pendapatan uang kuliah dan pendidikan', 'pendapatan', 'kredit', '4'], ['4-12-001', 'Sumbangan dan hibah tanpa pembatasan', 'pendapatan', 'kredit', '4'],
  ['4-12-002', 'Sumbangan dan hibah dengan pembatasan', 'pendapatan', 'kredit', '4'], ['4-13-001', 'Pendapatan pemanfaatan aset (sewa, pinjam pakai, KSO)', 'pendapatan', 'kredit', '4'], ['4-14-001', 'Pendapatan lain-lain', 'pendapatan', 'kredit', '4'],
  ['5', 'BEBAN', 'beban', 'debit', null, false], ['5-11-001', 'Beban gaji dan tunjangan', 'beban', 'debit', '5'], ['5-12-001', 'Beban pemeliharaan aset', 'beban', 'debit', '5'], ['5-12-002', 'Beban langganan dan lisensi (sampai satu tahun)', 'beban', 'debit', '5'],
  ['5-21-002', 'Beban penyusutan bangunan', 'beban', 'debit', '5'], ['5-21-003', 'Beban penyusutan peralatan dan mesin', 'beban', 'debit', '5'], ['5-21-005', 'Beban penyusutan aset tetap lainnya', 'beban', 'debit', '5'], ['5-21-007', 'Beban amortisasi ATB', 'beban', 'debit', '5'],
  ['5-31-001', 'Beban umum dan administrasi', 'beban', 'debit', '5'],
  ['6', 'PENDAPATAN DAN BEBAN NONOPERASI', 'nonoperasi', 'kredit', null, false], ['6-11-001', 'Laba (rugi) pelepasan aset', 'nonoperasi', 'kredit', '6'], ['6-12-001', 'Rugi aset hilang atau rusak berat', 'nonoperasi', 'debit', '6'], ['6-13-001', 'Rugi penurunan nilai aset', 'nonoperasi', 'debit', '6'],
];

const PEMETAAN = [
  ['1', '1-21-001', null, null], ['2', '1-22-001', '1-29-002', '5-21-002'], ['3', '1-23-001', '1-29-003', '5-21-003'], ['4', '1-24-001', null, null], ['5', '1-25-001', '1-29-005', '5-21-005'],
  ['7.01', '1-27-001', '1-29-007', '5-21-007'], ['7.02', '1-27-002', '1-29-007', '5-21-007'], ['7.03', '1-27-003', '1-29-007', '5-21-007'], ['7.04', '1-27-004', null, null], ['7.05', '1-27-003', '1-29-007', '5-21-007'],
];

const ATURAN_JURNAL = [
  ['J-01', 'Registrasi pengadaan tunai (F-01)', 'Aset sesuai golongan (1-21 sampai 1-25)', 'Kas atau Bank', 'Registrasi disimpan'],
  ['J-02', 'Registrasi pengadaan kredit', 'Aset sesuai golongan', 'Utang usaha', 'Registrasi disimpan'],
  ['J-03', 'Pembayaran kontrak BDP (F-02)', 'BDP (1-24-001)', 'Kas, Bank, atau Utang retensi', 'Pencatatan BDP'],
  ['J-04', 'BDP selesai 100% dan serah terima', 'Bangunan (1-22-001)', 'BDP (1-24-001)', 'Pengalihan BDP'],
  ['J-05', 'Kapitalisasi pengeluaran lanjutan', 'Aset induk', 'Kas, Bank, atau Utang usaha', 'Kapitalisasi (FR-15)'],
  ['J-06', 'Belanja pendapatan atau pemeliharaan', 'Beban pemeliharaan aset (5-12-001)', 'Kas, Bank, atau Utang usaha', 'Pencatatan pemeliharaan (FR-47)'],
  ['J-07', 'Hibah atau sumbangan aset tanpa pembatasan', 'Aset sesuai golongan (nilai wajar)', 'Sumbangan dan hibah tanpa pembatasan', 'Registrasi hibah'],
  ['J-08', 'Hibah atau sumbangan aset dengan pembatasan', 'Aset sesuai golongan (nilai wajar)', 'Sumbangan dan hibah dengan pembatasan', 'Registrasi hibah terikat'],
  ['J-09', 'Penyusutan periodik (F-07)', 'Beban penyusutan golongan', 'Akumulasi penyusutan golongan', 'Penyusutan disetujui'],
  ['J-10', 'Pelepasan pembatasan setelah syarat terpenuhi', 'Aset neto dengan pembatasan', 'Aset neto tanpa pembatasan', 'Syarat terpenuhi'],
  ['J-11', 'Reklasifikasi ke golongan lain (F-05)', 'Akun golongan baru', 'Akun golongan lama (beserta akumulasi)', 'Reklasifikasi'],
  ['J-12', 'Mutasi antar unit (F-04)', 'Aset di unit tujuan (dimensi unit)', 'Aset di unit asal (dimensi unit)', 'Serah terima; nol pada tingkat Yayasan'],
  ['J-13', 'Penjualan aset (F-11)', 'Kas atau Bank; akumulasi penyusutan', 'Aset; laba pelepasan (atau debit rugi)', 'Berita acara penghapusan'],
  ['J-14', 'Hibah keluar atau tukar menukar', 'Akumulasi penyusutan; rugi pelepasan', 'Aset yang dilepas', 'Berita acara penghapusan'],
  ['J-15', 'Penghapusan aset hilang atau rusak berat', 'Akumulasi penyusutan; rugi aset hilang', 'Aset', 'Berita acara penghapusan'],
  ['J-16', 'Penurunan nilai', 'Rugi penurunan nilai', 'Akumulasi penyusutan', 'Hasil penilaian'],
  ['J-17', 'Penerimaan pemanfaatan aset (F-16)', 'Kas atau Bank', 'Pendapatan pemanfaatan aset', 'Perjanjian dan jadwal tagihan'],
  ['J-18', 'Koreksi jurnal terposting', 'Kebalikan jurnal asal', 'Kebalikan jurnal asal', 'Jurnal pembalik'],
  ['J-19', 'Perolehan ATB (F-22)', 'ATB sesuai kelompok', 'Kas atau Bank, utang usaha, atau sumbangan', 'Registrasi ATB'],
  ['J-20', 'Pengembangan perangkat lunak dalam pengerjaan (F-22)', 'ATB dalam pengerjaan (1-27-004)', 'Kas atau Bank, utang usaha', 'Tahap pengembangan'],
  ['J-21', 'Pengalihan ATB dalam pengerjaan ke ATB jadi', 'ATB sesuai kelompok', 'ATB dalam pengerjaan', 'Perangkat lunak selesai'],
  ['J-22', 'Amortisasi dan penghapusan ATB (F-07, F-23)', 'Beban amortisasi; akumulasi amortisasi', 'Akumulasi amortisasi; ATB', 'Perhitungan periode'],
  ['J-23', 'Koreksi nilai aset (UC-48)', 'Aset (menambah) atau rugi penurunan nilai (mengurangi)', 'Aset neto tanpa pembatasan (menambah) atau aset (mengurangi)', 'Koreksi nilai disetujui'],
];

const PARAMETER = [
  ['batas_kapitalisasi_peralatan', '500000', 'uang', 'Batas minimal kapitalisasi peralatan dan mesin (draft Bab II B.3.a)'],
  ['batas_kapitalisasi_bangunan', '10000000', 'uang', 'Batas minimal kapitalisasi gedung dan bangunan (draft Bab II B.3.b)'],
  ['batas_kapitalisasi_lainnya', '100000', 'uang', 'Batas minimal kapitalisasi aset tetap lainnya (draft Bab II B.3.c)'],
  ['batas_kapitalisasi_atb', '5000000', 'uang', 'Batas kapitalisasi aset tak berwujud (usulan)'],
  ['nup_peringatan', '900', 'angka', 'Peringatan bila NUP mendekati batas 999'],
  ['tanggal_mulai_sistem', '2025-01-01', 'tanggal', 'Tanggal mulai pencatatan di aplikasi (saldo awal)'],
  ['hari_batas_laporan', '10', 'angka', 'Laporan dikirim paling lambat tanggal ini pada bulan berikutnya'],
  ['pengingat_lisensi', '90,60,30', 'teks', 'Hari sebelum lisensi berakhir untuk pengingat'],
  ['kota_tanda_tangan', 'Bogor', 'teks', 'Kota pada blok tanda tangan laporan'],
];

const TEMPLAT_LABEL = [[1, 'Besar', 8, 4, 'Mesin, peralatan laboratorium, perabot besar, lemari'], [2, 'Standar', 6, 3, 'Komputer, meja, kursi, peralatan kantor'], [3, 'Kecil', 4, 2, 'Perangkat kecil, alat peraga, proyektor']];

module.exports = { PERAN, KELOMPOK_HARTA, GOLONGAN, KELOMPOK, AKUN, PEMETAAN, ATURAN_JURNAL, PARAMETER, TEMPLAT_LABEL };
