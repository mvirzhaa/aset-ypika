# Aplikasi Pengelolaan Aset Tetap YPIKA

Realisasi rancangan **"Rancangan Aplikasi Pengelolaan Aset Tetap UIKA"** untuk Yayasan Pendidikan Islam Ibn Khaldun Bogor (YPIKA) beserta Universitas Ibn Khaldun Bogor (UIKA), Pesantren Ulil Albab, Masjid Al Hijri 1 dan 2, dan Panti Asuhan Jauharoh.

- Bahasa pemrograman: **Node.js** (tanpa kerangka kerja dan tanpa paket wajib).
- Basis data: **PostgreSQL**.
- Login setiap pengguna memakai **surel (email) dan kata sandi**.
- Setiap unit kerja dan sub unit terhubung dengan aktor pengelola asetnya sendiri (A5 pimpinan unit, A7 Pengelola Aset Tetap, A8 Penanggung Jawab Ruangan, A9 Unit Pemakai) dan hanya dapat melihat serta mengubah aset di unitnya.

## 1. Kebutuhan

| Perangkat | Versi |
|---|---|
| Node.js | 18 atau lebih baru (diuji pada 22) |
| PostgreSQL | 14 atau lebih baru (diuji pada 16) |
| Peramban | Chrome, Edge, atau Firefox terbaru (untuk cetak/simpan PDF dan pindai kode QR memakai kamera) |

Aplikasi tidak memerlukan `npm install`. Bila paket `pg` terpasang (`npm install pg`), aplikasi otomatis memakainya; bila tidak, dipakai klien PostgreSQL bawaan aplikasi (`src/db/pgwire.js`).

## 2. Instalasi

1. Buat pengguna dan basis data PostgreSQL (contoh di Linux; di Windows jalankan perintah SQL yang sama melalui pgAdmin atau `psql`):

   ```bash
   sudo -u postgres psql -c "CREATE ROLE aset LOGIN PASSWORD 'ganti-kata-sandi';"
   sudo -u postgres psql -c "CREATE DATABASE aset_ypika OWNER aset;"
   sudo -u postgres psql -d aset_ypika -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;"
   ```

2. Salin `.env.example` menjadi `.env`, lalu isi `PGPASSWORD`, `SESSION_SECRET` (teks acak panjang), dan bila perlu `PORT`.

3. Buat skema dan data referensi (golongan/kelompok/sub kelompok aset, kelompok harta, unit kerja, bagan akun, aturan jurnal J-01 s.d. J-23, parameter, templat label) serta akun administrator:

   ```bash
   npm run setup          # sama dengan: node scripts/setup.js
   ```

4. (Pilihan) Isi **data contoh** seluruh unit agar alur sampai laporan dapat dilihat:

   ```bash
   npm run demo           # menghapus seluruh isi basis data lalu membuat ulang skema dan data contoh
   ```

5. Jalankan aplikasi lalu buka `http://localhost:3000`:

   ```bash
   npm start              # sama dengan: node server.js
   ```

Perintah `npm run reset` dan `npm run demo` **menghapus seluruh data**; jangan dijalankan pada basis data produksi.

Untuk produksi: jalankan di belakang reverse proxy HTTPS (Nginx/Apache) dan set `COOKIE_SECURE=true`, jalankan sebagai layanan (systemd, PM2, atau NSSM di Windows), cadangkan basis data secara berkala (`pg_dump -Fc aset_ypika > aset.dump`) beserta folder `storage/` (berkas lampiran yang diunggah).

## 3. Akun contoh

Seluruh akun contoh memakai kata sandi **`Aset2026!`** (dapat diubah lewat `SEED_PASSWORD` sebelum `npm run demo`). Akun administrator dari `npm run setup` tanpa data contoh memakai `ADMIN_PASSWORD` (bawaan `Admin2026!`) dan wajib mengganti kata sandi saat pertama masuk.

Akun yang disarankan untuk mencoba:

| Ingin melihat | Masuk sebagai |
|---|---|
| Pengelola Aset Tetap fakultas (mendaftar aset, label, mutasi, KIAT, BIAT, DIR, laporan semester) | `tu.feb@uika-bogor.ac.id` |
| Pimpinan unit (menyetujui mutasi, mengesahkan laporan, mengusulkan penghapusan) | `dekan.feb@uika-bogor.ac.id` |
| Unit Pemakai (Wakil Dekan II dan Ketua Program Studi) | `wd2.feb@uika-bogor.ac.id`, `kaprodi.manajemen@uika-bogor.ac.id` |
| Kompilasi laporan Universitas dan pengiriman ke Yayasan | `pelaporan.bask@uika-bogor.ac.id`, `warek.sd@uika-bogor.ac.id` |
| Rektor | `rektor@uika-bogor.ac.id` |
| Ketua Pengurus Yayasan (seluruh unit, keputusan penghapusan) | `ketua.pengurus@ypika.or.id` |
| Akuntansi (penyusutan, jurnal, rekonsiliasi) | `akuntansi@ypika.or.id` (A10), `kepala.akuntansi@ypika.or.id` (A16) |
| Tim inventarisasi, penaksir, penghapusan | `inventarisasi2@uika-bogor.ac.id` (inventarisasi FTS sedang berjalan), `penaksir1@...`, `penghapusan1@...` |
| Auditor (baca saja + log audit) | `auditor@uika-bogor.ac.id` |
| Administrator Sistem (pengguna, peran, Masuk sebagai, log audit) | `admin@uika-bogor.ac.id` |

Daftar lengkap akun contoh per unit:

| Kode unit | Unit | Surel (email) | Peran | Jabatan |
|---|---|---|---|---|
| - | (seluruh Yayasan) | admin@uika-bogor.ac.id | A15 |  |
| - | (seluruh Yayasan) | akuntansi@ypika.or.id | A10 | Staf Akuntansi Keuangan |
| - | (seluruh Yayasan) | auditor@uika-bogor.ac.id | A14 | Auditor Internal |
| - | (seluruh Yayasan) | inventarisasi1@uika-bogor.ac.id | A11 | Ketua Tim Inventarisasi |
| - | (seluruh Yayasan) | inventarisasi2@uika-bogor.ac.id | A11 | Anggota Tim Inventarisasi |
| - | (seluruh Yayasan) | inventarisasi3@uika-bogor.ac.id | A11 | Anggota Tim Inventarisasi |
| - | (seluruh Yayasan) | kepala.akuntansi@ypika.or.id | A16 | Kepala Unit Akuntansi Keuangan |
| - | (seluruh Yayasan) | ketua.pengurus@ypika.or.id | A1 | Ketua Pengurus Yayasan |
| - | (seluruh Yayasan) | pembina@ypika.or.id | A2 | Ketua Pembina Yayasan |
| - | (seluruh Yayasan) | penaksir1@uika-bogor.ac.id | A12 | Ketua Tim Penaksir Harga |
| - | (seluruh Yayasan) | penaksir2@uika-bogor.ac.id | A12 | Anggota Tim Penaksir Harga |
| - | (seluruh Yayasan) | pengawas@ypika.or.id | A2 | Ketua Pengawas Yayasan |
| - | (seluruh Yayasan) | penghapusan1@uika-bogor.ac.id | A13 | Ketua Tim Penghapusan Aset |
| - | (seluruh Yayasan) | penghapusan2@uika-bogor.ac.id | A13 | Anggota Tim Penghapusan Aset |
| 0.00 | Sekretariat YPIKA | sekretaris.yayasan@ypika.or.id | A5 | Sekretaris Pengurus Yayasan |
| 0.00 | Sekretariat YPIKA | staf.yayasan@ypika.or.id | A9 | Unit pemakai |
| 0.00 | Sekretariat YPIKA | tu.yayasan@ypika.or.id | A7, A8 | Kepala Kantor Sekretariat Yayasan |
| 1 | Universitas Ibn Khaldun Bogor | pelaporan.bask@uika-bogor.ac.id | A6 | Staf Pelaporan Aset Biro Administrasi Sumber Daya dan Kerjasama |
| 1 | Universitas Ibn Khaldun Bogor | rektor@uika-bogor.ac.id | A3 | Rektor Universitas Ibn Khaldun Bogor |
| 1 | Universitas Ibn Khaldun Bogor | warek.sd@uika-bogor.ac.id | A4 | Wakil Rektor Bidang Sumber Daya |
| 1.01 | Rektorat | kabiro.rektorat@uika-bogor.ac.id | A5 | Kepala Biro Rektorat |
| 1.01 | Rektorat | staf.rektorat@uika-bogor.ac.id | A9 | Unit pemakai |
| 1.01 | Rektorat | tu.rektorat@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha Rektorat |
| 1.02 | Biro Administrasi Sumber Daya dan Kerjasama | kabiro.bask@uika-bogor.ac.id | A5 | Kepala Biro Administrasi Sumber Daya dan Kerjasama |
| 1.02 | Biro Administrasi Sumber Daya dan Kerjasama | staf.bask@uika-bogor.ac.id | A9 | Unit pemakai |
| 1.02 | Biro Administrasi Sumber Daya dan Kerjasama | tu.bask@uika-bogor.ac.id | A7, A8 | Kepala Bagian Rumah Tangga BASK |
| 1.03 | Biro Administrasi Akademik dan Keuangan | kabiro.baak@uika-bogor.ac.id | A5 | Kepala Biro Administrasi Akademik dan Keuangan |
| 1.03 | Biro Administrasi Akademik dan Keuangan | staf.baak@uika-bogor.ac.id | A9 | Unit pemakai |
| 1.03 | Biro Administrasi Akademik dan Keuangan | tu.baak@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha BAAK |
| 1.04 | Biro Administrasi Perencanaan, Pelaporan dan Sistem Informasi | kabiro.bappsi@uika-bogor.ac.id | A5 | Kepala Biro Administrasi Perencanaan, Pelaporan dan Sistem Informasi |
| 1.04 | Biro Administrasi Perencanaan, Pelaporan dan Sistem Informasi | staf.bappsi@uika-bogor.ac.id | A9 | Unit pemakai |
| 1.04 | Biro Administrasi Perencanaan, Pelaporan dan Sistem Informasi | tu.bappsi@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha BAPPSI |
| 1.05 | Lembaga Penelitian dan Pengabdian pada Masyarakat | ketua.lppm@uika-bogor.ac.id | A5 | Ketua Lembaga Penelitian dan Pengabdian pada Masyarakat |
| 1.05 | Lembaga Penelitian dan Pengabdian pada Masyarakat | staf.lppm@uika-bogor.ac.id | A9 | Unit pemakai |
| 1.05 | Lembaga Penelitian dan Pengabdian pada Masyarakat | tu.lppm@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha LPPM |
| 1.06 | Kantor Penjaminan Mutu dan Audit Internal | kepala.kpma@uika-bogor.ac.id | A5 | Kepala Kantor Penjaminan Mutu dan Audit Internal |
| 1.06 | Kantor Penjaminan Mutu dan Audit Internal | staf.kpma@uika-bogor.ac.id | A9 | Unit pemakai |
| 1.06 | Kantor Penjaminan Mutu dan Audit Internal | tu.kpma@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha KPMA |
| 1.07 | Perpustakaan | kepala.perpustakaan@uika-bogor.ac.id | A5 | Kepala Perpustakaan |
| 1.07 | Perpustakaan | staf.perpustakaan@uika-bogor.ac.id | A9 | Unit pemakai |
| 1.07 | Perpustakaan | tu.perpustakaan@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha Perpustakaan |
| 1.08 | Fakultas Ekonomi dan Bisnis | dekan.feb@uika-bogor.ac.id | A5 | Dekan Fakultas Ekonomi dan Bisnis |
| 1.08 | Fakultas Ekonomi dan Bisnis | tu.feb@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha FEB |
| 1.08 | Fakultas Ekonomi dan Bisnis | wd2.feb@uika-bogor.ac.id | A9 | Wakil Dekan II FEB |
| 1.08.01 | Program Studi Manajemen | kaprodi.manajemen@uika-bogor.ac.id | A9 | Ketua Program Studi Manajemen |
| 1.08.02 | Program Studi Akuntansi | kaprodi.akuntansi@uika-bogor.ac.id | A9 | Ketua Program Studi Akuntansi |
| 1.09 | Fakultas Hukum | dekan.fh@uika-bogor.ac.id | A5 | Dekan Fakultas Hukum |
| 1.09 | Fakultas Hukum | tu.fh@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha FH |
| 1.09 | Fakultas Hukum | wd2.fh@uika-bogor.ac.id | A9 | Wakil Dekan II FH |
| 1.09.01 | Program Studi Ilmu Hukum | kaprodi.hukum@uika-bogor.ac.id | A9 | Ketua Program Studi Ilmu Hukum |
| 1.10 | Fakultas Keguruan dan Ilmu Pendidikan | dekan.fkip@uika-bogor.ac.id | A5 | Dekan Fakultas Keguruan dan Ilmu Pendidikan |
| 1.10 | Fakultas Keguruan dan Ilmu Pendidikan | tu.fkip@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha FKIP |
| 1.10 | Fakultas Keguruan dan Ilmu Pendidikan | wd2.fkip@uika-bogor.ac.id | A9 | Wakil Dekan II FKIP |
| 1.10.01 | Program Studi Pendidikan Bahasa Inggris | kaprodi.pbi@uika-bogor.ac.id | A9 | Ketua Program Studi Pendidikan Bahasa Inggris |
| 1.10.02 | Program Studi Pendidikan Matematika | kaprodi.pmat@uika-bogor.ac.id | A9 | Ketua Program Studi Pendidikan Matematika |
| 1.10.03 | Program Studi Pendidikan Guru Sekolah Dasar | kaprodi.pgsd@uika-bogor.ac.id | A9 | Ketua Program Studi Pendidikan Guru Sekolah Dasar |
| 1.11 | Fakultas Teknik dan Sains | dekan.fts@uika-bogor.ac.id | A5 | Dekan Fakultas Teknik dan Sains |
| 1.11 | Fakultas Teknik dan Sains | tu.fts@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha FTS |
| 1.11 | Fakultas Teknik dan Sains | wd2.fts@uika-bogor.ac.id | A9 | Wakil Dekan II FTS |
| 1.11.01 | Program Studi Teknik Informatika | kaprodi.informatika@uika-bogor.ac.id | A9 | Ketua Program Studi Teknik Informatika |
| 1.11.02 | Program Studi Teknik Sipil | kaprodi.sipil@uika-bogor.ac.id | A9 | Ketua Program Studi Teknik Sipil |
| 1.11.03 | Program Studi Teknik Mesin | kaprodi.mesin@uika-bogor.ac.id | A9 | Ketua Program Studi Teknik Mesin |
| 1.11.04 | Program Studi Teknik Elektro | kaprodi.elektro@uika-bogor.ac.id | A9 | Ketua Program Studi Teknik Elektro |
| 1.12 | Fakultas Agama Islam | dekan.fai@uika-bogor.ac.id | A5 | Dekan Fakultas Agama Islam |
| 1.12 | Fakultas Agama Islam | tu.fai@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha FAI |
| 1.12 | Fakultas Agama Islam | wd2.fai@uika-bogor.ac.id | A9 | Wakil Dekan II FAI |
| 1.12.01 | Program Studi Pendidikan Agama Islam | kaprodi.pai@uika-bogor.ac.id | A9 | Ketua Program Studi Pendidikan Agama Islam |
| 1.12.02 | Program Studi Ekonomi Syariah | kaprodi.esy@uika-bogor.ac.id | A9 | Ketua Program Studi Ekonomi Syariah |
| 1.12.03 | Program Studi Komunikasi dan Penyiaran Islam | kaprodi.kpi@uika-bogor.ac.id | A9 | Ketua Program Studi Komunikasi dan Penyiaran Islam |
| 1.13 | Fakultas Ilmu Kesehatan | dekan.fikes@uika-bogor.ac.id | A5 | Dekan Fakultas Ilmu Kesehatan |
| 1.13 | Fakultas Ilmu Kesehatan | tu.fikes@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha FIKES |
| 1.13 | Fakultas Ilmu Kesehatan | wd2.fikes@uika-bogor.ac.id | A9 | Wakil Dekan II FIKES |
| 1.13.01 | Program Studi Ilmu Gizi | kaprodi.gizi@uika-bogor.ac.id | A9 | Ketua Program Studi Ilmu Gizi |
| 1.13.02 | Program Studi Kesehatan Masyarakat | kaprodi.kesmas@uika-bogor.ac.id | A9 | Ketua Program Studi Kesehatan Masyarakat |
| 1.14 | Sekolah Pascasarjana | direktur.sps@uika-bogor.ac.id | A5 | Direktur Sekolah Pascasarjana |
| 1.14 | Sekolah Pascasarjana | tu.sps@uika-bogor.ac.id | A7, A8 | Kepala Tata Usaha Sekolah Pascasarjana |
| 1.14 | Sekolah Pascasarjana | wd2.sps@uika-bogor.ac.id | A9 | Wakil Direktur II SPs |
| 1.14.01 | Program Studi Magister Manajemen | kaprodi.mm@uika-bogor.ac.id | A9 | Ketua Program Studi Magister Manajemen |
| 1.14.02 | Program Studi Magister Pendidikan Islam | kaprodi.mpi@uika-bogor.ac.id | A9 | Ketua Program Studi Magister Pendidikan Islam |
| 1.14.03 | Program Studi Doktor Pendidikan Islam | kaprodi.dpi@uika-bogor.ac.id | A9 | Ketua Program Studi Doktor Pendidikan Islam |
| 2.01 | Pesantren Ulil Albab | pimpinan.ulilalbab@ypika.or.id | A5 | Pimpinan Pesantren Ulil Albab |
| 2.01 | Pesantren Ulil Albab | staf.ulilalbab@ypika.or.id | A9 | Unit pemakai |
| 2.01 | Pesantren Ulil Albab | tu.ulilalbab@ypika.or.id | A7, A8 | Kepala Tata Usaha Pesantren |
| 3.01 | Masjid Al Hijri 1 | dkm.alhijri1@ypika.or.id | A5 | Ketua DKM Masjid Al Hijri 1 |
| 3.01 | Masjid Al Hijri 1 | sekr.alhijri1@ypika.or.id | A7, A8 | Sekretaris DKM Al Hijri 1 |
| 3.01 | Masjid Al Hijri 1 | staf.alhijri1@ypika.or.id | A9 | Unit pemakai |
| 3.02 | Masjid Al Hijri 2 | dkm.alhijri2@ypika.or.id | A5 | Ketua DKM Masjid Al Hijri 2 |
| 3.02 | Masjid Al Hijri 2 | sekr.alhijri2@ypika.or.id | A7, A8 | Sekretaris DKM Al Hijri 2 |
| 3.02 | Masjid Al Hijri 2 | staf.alhijri2@ypika.or.id | A9 | Unit pemakai |
| 4.01 | Panti Asuhan Jauharoh | ketua.jauharoh@ypika.or.id | A5 | Ketua Panti Asuhan Jauharoh |
| 4.01 | Panti Asuhan Jauharoh | staf.jauharoh@ypika.or.id | A9 | Unit pemakai |
| 4.01 | Panti Asuhan Jauharoh | tu.jauharoh@ypika.or.id | A7, A8 | Kepala Tata Usaha Panti Asuhan |

Kode `x.yy.zz` (misalnya `1.08.01`) adalah program studi; Ketua Program Studi berperan Unit Pemakai (A9) dengan lingkup sub unit induknya.

## 4. Data contoh

`npm run demo` membuat 19 sub unit (draf kode lokasi: 0.00, 1.01-1.14, 2.01, 3.01, 3.02, 4.01) beserta program studinya, sekitar 590 aset (tahun perolehan 1998-2026) di seluruh unit, dan kegiatan bulanan Januari 2025 s.d. November 2026 sehingga semua laporan berisi angka:

- saldo awal 31 Desember 2024 beserta akumulasi penyusutannya; pengadaan rutin, hibah (termasuk hibah terikat), kerja sama, CSR;
- bangunan dalam pengerjaan Gedung Laboratorium Terpadu FTS (termin 2025, selesai dan direklasifikasi Februari 2026) dan Asrama Santri Putri Pesantren Ulil Albab (masih berjalan);
- kapitalisasi renovasi, pemeliharaan, koreksi nilai tambah/kurang, reklasifikasi, mutasi antar unit tiga pihak, penjualan, kehilangan, hibah keluar, pemusnahan yang masih menunggu keputusan Pengurus;
- aset tak berwujud (perangkat lunak dibeli, sistem dikembangkan sendiri, lisensi berjangka, hak cipta, aplikasi dalam pengerjaan) yang dikaitkan dengan aset tetap;
- sewa auditorium beserta penerimaannya; penyusutan dan amortisasi bulanan yang disetujui; jurnal otomatis dan jurnal operasional; anggaran;
- Laporan Semester I/II dan Tahunan 2025 serta Semester I 2026 yang sudah disahkan dan dikirim (FIKES 1.13 dan Pesantren 2.01 terlambat), rekonsiliasi yang ditandatangani, label, DIR, inventarisasi selesai dan inventarisasi yang sedang berjalan, periode akuntansi sampai Juni 2026 terkunci.

## 5. Laporan yang tersedia

Menu **Laporan aset** (semua dapat dicetak/disimpan PDF A4 dari peramban dan diunduh sebagai Excel):

| Laporan | Dasar |
|---|---|
| KIAT 1 Tanah, KIAT 2 Gedung dan Bangunan, KIAT 3 Peralatan dan Mesin, KIAT 4 Bangunan Dalam Pengerjaan, KIAT 5 Aset Tetap Lainnya | Appendix 2-6 |
| KIAT 6 Aset Tak Berwujud | usulan rancangan |
| Buku Inventaris Aset Tetap (BIAT) | Appendix 7 |
| Rekapitulasi Buku Inventaris | Appendix 8 |
| Buku Induk Inventaris (BII) | Pengertian butir 31 |
| Rekapitulasi Aset Tetap Universitas/Yayasan (gabungan, eliminasi mutasi antar sub unit) | Bab II F.13 |
| Daftar Inventaris Ruangan (DIR) | Appendix 9 |
| Laporan Aset Tetap Semester I, Semester II (sampul, tabel, Catatan A-D, lampiran rincian) | Appendix 10 |
| Laporan Aset Tetap Tahunan (Catatan A-F: penyusutan dan nilai buku) | Appendix 11 |
| Status pengiriman laporan ke Pengurus Yayasan | Bab II I.4 |
| Berita acara dan laporan hasil inventarisasi | Bab II F.14 |
| Hasil rekonsiliasi semester | Bab II H |
| Surat usulan penghapusan, rekomendasi/keputusan, taksiran harga, Berita Acara Hasil Pelaksanaan Penghapusan | Bab III |
| Berita acara serah terima mutasi | Bab II G |
| Rincian penyusutan bulanan dan tahunan | Bab II J |
| Laporan ATB, status label, rekapitulasi kondisi, buku transaksi aset (T-01 s.d. T-11), pemanfaatan aset | rancangan |
| Cetak label aset (beberapa ukuran, logo YPIKA, kode QR) | rancangan label |

Menu **Akuntansi**: Laporan Posisi Keuangan, Laporan Penghasilan Komprehensif, Laporan Perubahan Aset Neto, Laporan Arus Kas (metode langsung dengan rekonsiliasi metode tidak langsung), Catatan atas Laporan Keuangan, neraca saldo, buku besar, anggaran dan realisasi.

Contoh PDF seluruh laporan dari data contoh disertakan terpisah (folder `contoh-laporan`).

## 6. Daftar, paging, dan ekspor

- Setiap kartu dan bagian di **Beranda** dapat diklik untuk membuka halaman rinciannya: aset tercatat (Daftar aset), nilai perolehan, nilai buku, sub unit dalam lingkup, nilai per golongan dan per sub kelompok, tugas menunggu, pemberitahuan (termasuk masa berlaku lisensi), dan aktivitas.
- Setiap tabel daftar di aplikasi memakai komponen yang sama (`src/core/daftar.js`):
  - pilihan **10, 20, 50, atau 100** data per halaman dan navigasi halaman (pertama, sebelumnya, nomor halaman, berikutnya, terakhir);
  - tombol **Excel** dan **PDF** yang mengunduh **seluruh data hasil saringan** (bukan hanya halaman yang tampil), dengan kop dan **logo Yayasan**, judul, keterangan saringan, jumlah data, baris jumlah, serta keterangan waktu cetak dan pengguna;
  - PDF dibuat langsung oleh server (A4, otomatis mendatar bila kolom banyak, kepala tabel diulang dan logo pada setiap halaman, nomor halaman), tanpa paket tambahan.
- Di layar ponsel, menu dibuka dengan tombol &#9776; di kiri atas, dan tabel dapat digeser ke samping.

## 7. Struktur proyek

```
server.js                 titik masuk server HTTP
src/config.js             konfigurasi (.env)
src/app.js                tata letak, menu per peran, keamanan permintaan
src/core/                 http, sesi & otorisasi, log audit berantai hash, HTML, laporan (HTML/Excel), QR, XLSX, PDF, komponen daftar
src/db/                   koneksi PostgreSQL (klien bawaan atau paket pg)
src/services/             logika bisnis: aset, penyusutan, penghapusan, laporan, jurnal, akuntansi, lainnya
src/routes/               halaman dan aksi per modul
db/schema.sql             skema basis data (tabel, pemicu, view)
db/ref.js, db/units.js    data referensi dan unit kerja
scripts/setup.js          membuat skema, referensi, administrator
scripts/seed.js           data contoh
test/smoke.js             uji asap: membuka seluruh halaman dan laporan untuk 11 aktor (tidak mengubah data)
test/daftar.js            uji daftar: pilihan per halaman, paging, dan setiap tombol ekspor Excel/PDF (berkas sah, berlogo)
test/alur.js              uji alur: registrasi s.d. penghapusan, jurnal, Masuk sebagai, log audit (MENGUBAH data; jalankan pada data contoh)
public/                   CSS, JavaScript peramban, logo
```

Pengujian (server harus berjalan, data contoh sudah dibuat): `npm test`, `npm run test:daftar`, lalu `npm run test:alur`. Setelah `test:alur`, jalankan ulang `npm run demo` bila ingin kembali ke data contoh awal.

## 8. Catatan penerapan dan asumsi

- Peran A7, A8, A9 mengikuti perubahan terakhir: A7 Pengelola Aset Tetap = Kepala TU fakultas/unit, A8 Penanggung Jawab Ruangan = Kepala TU fakultas/unit, A9 Unit Pemakai = program studi dan Wakil Dekan II di setiap unit. Pada unit selain fakultas, A9 diisi staf unit.
- Kode lokasi memakai draf pedoman (0.00, 1.01-1.14, 2.01, 3.01, 3.02, 4.01). Bila kode resmi berbeda, sesuaikan `db/units.js` sebelum `npm run setup` (nomor aset memuat kode lokasi sehingga kode sebaiknya final sebelum aset didaftarkan). Unit dan ruangan baru dapat ditambah di menu Admin > Unit dan ruangan.
- Nama orang, program studi, merek, nomor sertifikat, dan nilai rupiah pada data contoh adalah fiktif.
- Laporan keuangan disusun dengan asumsi entitas nirlaba (ISAK 35); format dan bagan akun perlu dikonfirmasi akuntan/auditor Yayasan.
- Penyusutan dan amortisasi garis lurus per bulan dengan masa manfaat yang diisi per aset, dimulai bulan berikutnya setelah perolehan, dibulatkan ke rupiah penuh (bulan terakhir menyerap sisa pembulatan). Penghitungan oleh A10 dan persetujuan oleh A16 harus orang yang berbeda.
- Beberapa entitas kamus data dihitung langsung dan tidak disimpan sebagai tabel (notifikasi pada Beranda, saldo akun dari jurnal terposting); ditambahkan tabel `koreksi_nilai` untuk alur persetujuan koreksi nilai.
- Log audit hanya dapat ditambah (pemicu basis data menolak UPDATE/DELETE) dan setiap catatan dirantai hash; keutuhannya dapat diperiksa di menu Admin > Log audit. Jurnal yang sudah diposting dan periode yang terkunci tidak dapat diubah.
- Kode QR pada label berisi `YPIKA-ASET:<nomor aset>`; halaman Pindai memakai kamera peramban (Chrome/Edge di HTTPS atau localhost).
- Aplikasi sudah diuji di lingkungan pengembang (Linux, Node.js 22, PostgreSQL 16, Chromium). Uji coba di server UIKA tetap diperlukan sebelum dipakai untuk data sebenarnya.
