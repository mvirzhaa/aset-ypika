-- =====================================================================
-- Aplikasi Pengelolaan Aset Tetap YPIKA / UIKA
-- Skema PostgreSQL (versi 14 ke atas). Mengikuti kamus data bagian 9
-- dengan penyesuaian implementasi yang dicatat di README.
-- =====================================================================
SET client_min_messages = warning;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------
-- 9.5 Data induk: unit kerja, ruangan, klasifikasi, parameter
-- ---------------------------------------------------------------------
CREATE TABLE unit_kerja (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kode varchar(12) NOT NULL UNIQUE,            -- 1, 1.08, 1.08.02
  kode_lokasi varchar(4) UNIQUE,               -- hanya tingkat 2 (sub unit): 1.08
  nama varchar(150) NOT NULL,
  singkatan varchar(60),
  jenis varchar(20) NOT NULL,                  -- yayasan, universitas, fakultas, pascasarjana, biro, lembaga, kantor, perpustakaan, rektorat, sekretariat, pesantren, masjid, panti, prodi, bagian
  induk_id uuid REFERENCES unit_kerja(id),
  tingkat smallint NOT NULL CHECK (tingkat BETWEEN 1 AND 3), -- 1 unit kerja, 2 sub unit (kode lokasi), 3 program studi / bagian (unit pemakai)
  alamat varchar(200),
  aktif boolean NOT NULL DEFAULT true,
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid, diubah_pada timestamptz, diubah_oleh uuid,
  CHECK ((tingkat = 2) = (kode_lokasi IS NOT NULL))
);

CREATE TABLE pengguna (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email varchar(150) NOT NULL UNIQUE,
  nama_lengkap varchar(150) NOT NULL,
  nip_pegawai varchar(30),
  jabatan varchar(150),
  unit_id uuid REFERENCES unit_kerja(id),
  kata_sandi_hash varchar(255) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','nonaktif','terkunci')),
  harus_ganti_sandi boolean NOT NULL DEFAULT false,
  gagal_masuk smallint NOT NULL DEFAULT 0,
  terkunci_sampai timestamptz,
  terakhir_masuk timestamptz,
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid, diubah_pada timestamptz, diubah_oleh uuid
);
CREATE UNIQUE INDEX pengguna_email_lower ON pengguna (lower(email));
ALTER TABLE unit_kerja ADD FOREIGN KEY (dibuat_oleh) REFERENCES pengguna(id), ADD FOREIGN KEY (diubah_oleh) REFERENCES pengguna(id);

CREATE TABLE peran (
  kode varchar(4) PRIMARY KEY,                 -- A1 sampai A16
  nama varchar(100) NOT NULL,
  deskripsi text,
  lingkup varchar(12) NOT NULL CHECK (lingkup IN ('semua','unit'))  -- unit: dibatasi unit pada pengguna_peran
);

CREATE TABLE pengguna_peran (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pengguna_id uuid NOT NULL REFERENCES pengguna(id) ON DELETE CASCADE,
  peran_kode varchar(4) NOT NULL REFERENCES peran(kode),
  unit_id uuid REFERENCES unit_kerja(id),      -- batas unit; kosong = seluruh Yayasan
  keterangan varchar(150),                      -- misalnya: Wakil Dekan II, Ketua Program Studi
  berlaku_dari date NOT NULL DEFAULT current_date,
  berlaku_sampai date,
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id)
);
CREATE UNIQUE INDEX pengguna_peran_u ON pengguna_peran (pengguna_id, peran_kode, coalesce(unit_id, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE TABLE sesi (
  id varchar(64) PRIMARY KEY,
  data jsonb NOT NULL DEFAULT '{}',
  kedaluwarsa timestamptz NOT NULL
);

CREATE TABLE sesi_masuk_sebagai (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES pengguna(id),
  pengguna_target_id uuid NOT NULL REFERENCES pengguna(id),
  alasan text NOT NULL,
  mulai timestamptz NOT NULL DEFAULT now(),
  selesai timestamptz,
  batas_waktu timestamptz NOT NULL,
  alamat_ip varchar(45),
  status varchar(12) NOT NULL DEFAULT 'berjalan' CHECK (status IN ('berjalan','selesai','habis_waktu'))
);

CREATE TABLE log_audit (
  id bigserial PRIMARY KEY,
  waktu timestamptz NOT NULL DEFAULT now(),
  pelaku_id uuid REFERENCES pengguna(id),
  atas_nama_id uuid REFERENCES pengguna(id),
  peran_kode varchar(40),
  aksi varchar(40) NOT NULL,
  objek_tabel varchar(60),
  objek_id varchar(80),
  ringkasan varchar(300),
  nilai_lama jsonb,
  nilai_baru jsonb,
  alamat_ip varchar(45),
  sesi_masuk_sebagai_id uuid REFERENCES sesi_masuk_sebagai(id),
  hash_sebelum varchar(64) NOT NULL,
  hash_rantai varchar(64) NOT NULL
);
CREATE INDEX log_audit_objek ON log_audit (objek_tabel, objek_id);
CREATE INDEX log_audit_pelaku ON log_audit (pelaku_id, waktu);
-- Log audit hanya dapat ditambah (FR log audit, NFR-03)
CREATE FUNCTION log_audit_tetap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'log_audit hanya dapat ditambah; ubah dan hapus ditolak'; END $$;
CREATE TRIGGER log_audit_tetap BEFORE UPDATE OR DELETE ON log_audit FOR EACH ROW EXECUTE FUNCTION log_audit_tetap();

CREATE TABLE ruangan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id uuid NOT NULL REFERENCES unit_kerja(id),
  kode_ruangan varchar(20) NOT NULL,
  nama varchar(100) NOT NULL,
  gedung varchar(100),
  lantai varchar(10),
  penanggung_jawab_id uuid REFERENCES pengguna(id),
  atasan_id uuid REFERENCES pengguna(id),
  aktif boolean NOT NULL DEFAULT true,
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id), diubah_pada timestamptz, diubah_oleh uuid REFERENCES pengguna(id),
  UNIQUE (unit_id, kode_ruangan)
);

CREATE TABLE kelompok_harta (
  id smallint PRIMARY KEY,
  nama varchar(60) NOT NULL,
  jenis_harta varchar(12) NOT NULL CHECK (jenis_harta IN ('berwujud','tak_berwujud')),
  masa_manfaat_tahun smallint NOT NULL,       -- nilai acuan awal; masa manfaat sebenarnya diisi per aset
  tarif_garis_lurus numeric(5,2) NOT NULL,
  contoh text
);

CREATE TABLE klasifikasi_aset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kode varchar(8) NOT NULL UNIQUE,             -- 3.01.04
  kode_lima_digit varchar(5) UNIQUE,           -- 30104 (hanya sub kelompok)
  nama varchar(150) NOT NULL,
  tingkat smallint NOT NULL CHECK (tingkat BETWEEN 1 AND 3),
  golongan smallint NOT NULL,
  induk_id uuid REFERENCES klasifikasi_aset(id),
  kelompok_harta_id smallint REFERENCES kelompok_harta(id),
  satuan varchar(12) NOT NULL DEFAULT 'unit',
  label_fisik boolean NOT NULL DEFAULT true,   -- salah untuk tanah, bangunan, kendaraan bermotor, ATB
  disusutkan boolean NOT NULL DEFAULT true,    -- salah untuk tanah, BDP, barang seni/bersejarah, ATB dalam pengerjaan
  bergerak boolean NOT NULL DEFAULT true,      -- salah untuk tanah dan bangunan (persetujuan penghapusan)
  dasar_peraturan varchar(100),
  aktif boolean NOT NULL DEFAULT true,
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id), diubah_pada timestamptz, diubah_oleh uuid REFERENCES pengguna(id)
);

CREATE TABLE parameter_sistem (
  kunci varchar(60) PRIMARY KEY,
  nilai varchar(255) NOT NULL,
  tipe varchar(20) NOT NULL DEFAULT 'teks',
  keterangan varchar(255),
  diubah_pada timestamptz, diubah_oleh uuid REFERENCES pengguna(id)
);

CREATE TABLE dokumen (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jenis varchar(20) NOT NULL,                  -- bast, bukti_bayar, kontrak, sertifikat, bpkb, foto, berita_acara, surat, sk, lainnya
  nama_berkas varchar(200) NOT NULL,
  tipe_mime varchar(100) NOT NULL,
  ukuran_byte bigint NOT NULL,
  lokasi_simpan varchar(255) NOT NULL,
  hash_isi varchar(64) NOT NULL,
  rujukan_tabel varchar(60),
  rujukan_id varchar(80),
  keterangan varchar(200),
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id)
);
CREATE INDEX dokumen_rujukan ON dokumen (rujukan_tabel, rujukan_id);

CREATE TABLE nomor_dokumen (                    -- penghitung nomor jurnal, usulan, berita acara
  jenis varchar(20) NOT NULL, periode varchar(10) NOT NULL, terakhir int NOT NULL DEFAULT 0,
  PRIMARY KEY (jenis, periode)
);

-- ---------------------------------------------------------------------
-- 9.6 Aset
-- ---------------------------------------------------------------------
CREATE TABLE nomor_urut_aset (                  -- NUP per lokasi, tahun, sub kelompok (atomik)
  lokasi_id uuid NOT NULL REFERENCES unit_kerja(id),
  tahun smallint NOT NULL,
  klasifikasi_id uuid NOT NULL REFERENCES klasifikasi_aset(id),
  terakhir int NOT NULL DEFAULT 0,
  PRIMARY KEY (lokasi_id, tahun, klasifikasi_id)
);

CREATE TABLE aset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor_aset varchar(25) NOT NULL UNIQUE,
  lokasi_id uuid NOT NULL REFERENCES unit_kerja(id),
  unit_pemakai_id uuid REFERENCES unit_kerja(id),
  ruangan_id uuid REFERENCES ruangan(id),
  tahun_perolehan smallint NOT NULL,
  tahun_perkiraan boolean NOT NULL DEFAULT false,
  klasifikasi_id uuid NOT NULL REFERENCES klasifikasi_aset(id),
  nup int NOT NULL,
  nama varchar(200) NOT NULL,
  jumlah numeric(14,2) NOT NULL DEFAULT 1,
  satuan varchar(12) NOT NULL DEFAULT 'unit',
  sumber_perolehan varchar(20) NOT NULL CHECK (sumber_perolehan IN ('pengadaan','hibah','kerja_sama','tukar_menukar','putusan_pengadilan','inventarisasi','lainnya')),
  cara_bayar varchar(12) CHECK (cara_bayar IN ('tunai','kredit','hibah','nonkas')),
  pembatasan varchar(6) NOT NULL DEFAULT 'tanpa' CHECK (pembatasan IN ('tanpa','dengan')),
  dana varchar(100),
  tanggal_perolehan date NOT NULL,
  harga_perolehan numeric(18,2) NOT NULL CHECK (harga_perolehan >= 0),
  nilai_wajar boolean NOT NULL DEFAULT false,
  nilai_sisa numeric(18,2) NOT NULL DEFAULT 0,
  kelompok_harta_id smallint REFERENCES kelompok_harta(id),
  masa_manfaat_bulan smallint NOT NULL DEFAULT 0,  -- diisi pengguna saat input; 0 = tidak disusutkan
  mulai_susut date,
  bulan_tersusut smallint NOT NULL DEFAULT 0,
  akumulasi_penyusutan numeric(18,2) NOT NULL DEFAULT 0,
  kondisi varchar(12) NOT NULL DEFAULT 'baik' CHECK (kondisi IN ('baik','rusak_ringan','rusak_berat')),
  status varchar(14) NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','dimanfaatkan','usulan_hapus','dihapus','dialihkan','dibatalkan')),
  dasar_dokumen varchar(100),
  asal_aset_id uuid REFERENCES aset(id),
  keterangan varchar(300),
  tanggal_hapus date,
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id), diubah_pada timestamptz, diubah_oleh uuid REFERENCES pengguna(id),
  UNIQUE (lokasi_id, tahun_perolehan, klasifikasi_id, nup)
);
CREATE INDEX aset_lokasi ON aset (lokasi_id, status);
CREATE INDEX aset_klas ON aset (klasifikasi_id);
CREATE INDEX aset_ruangan ON aset (ruangan_id);

CREATE TABLE aset_tanah (           -- KIAT 1
  aset_id uuid PRIMARY KEY REFERENCES aset(id) ON DELETE CASCADE,
  luas_m2 numeric(12,2) NOT NULL, letak_alamat text NOT NULL, status_hak varchar(40) NOT NULL,
  sertifikat_tanggal date, sertifikat_nomor varchar(60), penggunaan varchar(150) NOT NULL, koordinat varchar(60), njop numeric(18,2)
);
CREATE TABLE aset_bangunan (        -- KIAT 2
  aset_id uuid PRIMARY KEY REFERENCES aset(id) ON DELETE CASCADE,
  bertingkat boolean NOT NULL DEFAULT false, beton boolean NOT NULL DEFAULT false, jumlah_lantai smallint,
  luas_lantai_m2 numeric(12,2) NOT NULL, letak_alamat text NOT NULL, dokumen_tanggal date, dokumen_nomor varchar(60),
  luas_tanah_m2 numeric(12,2), status_tanah varchar(40), tanah_aset_id uuid REFERENCES aset(id),
  jenis_bangunan varchar(14) NOT NULL DEFAULT 'permanen' CHECK (jenis_bangunan IN ('permanen','semi_permanen','tidak_permanen'))
);
CREATE TABLE aset_peralatan (       -- KIAT 3
  aset_id uuid PRIMARY KEY REFERENCES aset(id) ON DELETE CASCADE,
  merk_tipe varchar(120), ukuran_cc varchar(40), bahan varchar(60), nomor_pabrik varchar(60), nomor_rangka varchar(60),
  nomor_mesin varchar(60), nomor_polisi varchar(20), nomor_bpkb varchar(40)
);
CREATE TABLE aset_bdp (             -- KIAT 4
  aset_id uuid PRIMARY KEY REFERENCES aset(id) ON DELETE CASCADE,
  jenis_bangunan char(2) NOT NULL DEFAULT 'P' CHECK (jenis_bangunan IN ('P','SP','D')), bertingkat boolean NOT NULL DEFAULT false, beton boolean NOT NULL DEFAULT false,
  luas_lantai_m2 numeric(12,2), letak_alamat text, kontrak_tanggal date, kontrak_nomor varchar(60), tanggal_mulai date NOT NULL,
  status_tanah varchar(40), tanah_aset_id uuid REFERENCES aset(id), nilai_kontrak numeric(18,2) NOT NULL, persen_fisik numeric(5,2) NOT NULL DEFAULT 0,
  aset_hasil_id uuid REFERENCES aset(id)
);
CREATE TABLE aset_lainnya (         -- KIAT 5
  aset_id uuid PRIMARY KEY REFERENCES aset(id) ON DELETE CASCADE,
  judul_penulis varchar(200), spesifikasi_buku varchar(100), asal_daerah varchar(100), pencipta varchar(100), spesifikasi_bahan varchar(100),
  jenis_hewan_tumbuhan varchar(60), ukuran varchar(60), tahun_cetak smallint
);
CREATE TABLE aset_atb (             -- KIAT 6 (usulan)
  aset_id uuid PRIMARY KEY REFERENCES aset(id) ON DELETE CASCADE,
  jenis varchar(16) NOT NULL CHECK (jenis IN ('perangkat_lunak','hak_cipta','paten_merek','lisensi','domain','basis_data','lainnya')),
  penerbit varchar(150), versi varchar(40),
  cara_perolehan varchar(20) NOT NULL CHECK (cara_perolehan IN ('beli','kembangkan_sendiri','pesan','hibah','berlangganan')),
  nomor_lisensi varchar(80), jumlah_pengguna int, berlaku_mulai date, berlaku_sampai date,
  lokasi_pasang varchar(200), pengingat_hari varchar(20) NOT NULL DEFAULT '90,60,30'
);
CREATE TABLE keterkaitan_aset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  atb_id uuid NOT NULL REFERENCES aset(id),
  jenis_kaitan varchar(22) NOT NULL CHECK (jenis_kaitan IN ('terpasang_pada','dipakai_ruangan_unit','hasil_pengalihan')),
  aset_berwujud_id uuid REFERENCES aset(id), ruangan_id uuid REFERENCES ruangan(id), unit_id uuid REFERENCES unit_kerja(id),
  berlaku_dari date NOT NULL, berlaku_sampai date, catatan varchar(200),
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id)
);

CREATE TABLE riwayat_nomor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aset_id uuid NOT NULL REFERENCES aset(id),
  nomor_lama varchar(25) NOT NULL UNIQUE, nomor_baru varchar(25) NOT NULL,
  alasan varchar(16) NOT NULL CHECK (alasan IN ('mutasi','reklasifikasi','pengalihan_bdp','koreksi')),
  tanggal date NOT NULL, dibuat_oleh uuid REFERENCES pengguna(id)
);
CREATE TABLE riwayat_kondisi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aset_id uuid NOT NULL REFERENCES aset(id),
  kondisi_lama varchar(12) NOT NULL, kondisi_baru varchar(12) NOT NULL, catatan text, tanggal date NOT NULL,
  dilaporkan_oleh uuid REFERENCES pengguna(id), dibuat_pada timestamptz NOT NULL DEFAULT now()
);

-- Buku transaksi aset: sumber Laporan Semester, Laporan Tahunan, dan Catatan Aset Tetap (FR-85, FR-86)
CREATE TABLE transaksi_aset (
  id bigserial PRIMARY KEY,
  aset_id uuid NOT NULL REFERENCES aset(id),
  jenis_transaksi varchar(5) NOT NULL CHECK (jenis_transaksi IN ('T-01','T-02','T-03','T-04','T-05','T-06','T-07','T-08','T-09','T-10','T-11')),
  efek varchar(6) NOT NULL CHECK (efek IN ('masuk','keluar','nilai')),   -- masuk/keluar mengubah posisi aset, nilai hanya mengubah nilai
  arah varchar(6) NOT NULL CHECK (arah IN ('tambah','kurang')),
  bagian_laporan varchar(4) NOT NULL,          -- B.1..B.6, C.a..C.f
  tanggal date NOT NULL,
  unit_id uuid NOT NULL REFERENCES unit_kerja(id),
  klasifikasi_id uuid NOT NULL REFERENCES klasifikasi_aset(id),
  nomor_aset varchar(25) NOT NULL,
  jumlah numeric(14,2) NOT NULL DEFAULT 0,      -- selalu positif; tanda dari arah
  nilai numeric(18,2) NOT NULL DEFAULT 0,
  akumulasi numeric(18,2) NOT NULL DEFAULT 0,   -- perubahan akumulasi penyusutan bertanda (+ masuk, - keluar)
  keterangan varchar(300),
  rujukan_tabel varchar(60), rujukan_id varchar(80),
  jurnal_id uuid,
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id)
);
CREATE INDEX transaksi_aset_lap ON transaksi_aset (unit_id, tanggal);
CREATE INDEX transaksi_aset_aset ON transaksi_aset (aset_id);

CREATE TABLE kapitalisasi_pengeluaran (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aset_id uuid NOT NULL REFERENCES aset(id),
  jenis varchar(14) NOT NULL CHECK (jenis IN ('kapitalisasi','pemeliharaan','termin_bdp')),
  uraian varchar(200) NOT NULL,
  kategori varchar(14) CHECK (kategori IN ('pengembangan','rehabilitasi','renovasi','restorasi','penambahan','pemeliharaan','termin')),
  jumlah numeric(18,2) NOT NULL CHECK (jumlah > 0),
  menambah_manfaat boolean NOT NULL DEFAULT false,
  tambah_masa_bulan smallint NOT NULL DEFAULT 0,
  cara_bayar varchar(8) NOT NULL DEFAULT 'tunai' CHECK (cara_bayar IN ('tunai','kredit')),
  tanggal date NOT NULL, jurnal_id uuid, transaksi_id bigint REFERENCES transaksi_aset(id),
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id)
);

CREATE TABLE koreksi_nilai (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aset_id uuid NOT NULL REFERENCES aset(id),
  arah varchar(6) NOT NULL CHECK (arah IN ('tambah','kurang')),
  nilai numeric(18,2) NOT NULL CHECK (nilai > 0),
  alasan text NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'diajukan' CHECK (status IN ('diajukan','disetujui','ditolak')),
  tanggal date NOT NULL,
  pengaju_id uuid REFERENCES pengguna(id), penyetuju_id uuid REFERENCES pengguna(id), disetujui_pada timestamptz,
  transaksi_id bigint REFERENCES transaksi_aset(id), jurnal_id uuid, catatan_penyetuju varchar(300),
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mutasi_aset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor varchar(30) NOT NULL UNIQUE,
  aset_id uuid NOT NULL REFERENCES aset(id),
  unit_asal_id uuid NOT NULL REFERENCES unit_kerja(id), unit_tujuan_id uuid NOT NULL REFERENCES unit_kerja(id),
  ruangan_asal_id uuid REFERENCES ruangan(id), ruangan_tujuan_id uuid REFERENCES ruangan(id),
  nomor_lama varchar(25) NOT NULL, nomor_baru varchar(25),
  alasan text NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'diajukan' CHECK (status IN ('diajukan','disetujui','ditolak','dikonfirmasi')),
  tanggal_ajuan date NOT NULL, pengaju_id uuid NOT NULL REFERENCES pengguna(id),
  penyetuju_id uuid REFERENCES pengguna(id), tanggal_setuju date, catatan_setuju varchar(300),
  penerima_id uuid REFERENCES pengguna(id), tanggal_serah date,
  CHECK (unit_asal_id <> unit_tujuan_id)
);

CREATE TABLE dokumen_kepemilikan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aset_id uuid NOT NULL REFERENCES aset(id),
  jenis varchar(16) NOT NULL CHECK (jenis IN ('sertifikat_tanah','bpkb','imb','akta','lainnya')),
  nomor varchar(60) NOT NULL,
  tempat_simpan varchar(16) NOT NULL CHECK (tempat_simpan IN ('pengelola_aset','pengurus_yayasan')),
  tanggal_serah date, status varchar(10) NOT NULL DEFAULT 'disimpan' CHECK (status IN ('disimpan','dipinjam','hilang')),
  dokumen_id uuid REFERENCES dokumen(id), keterangan varchar(200),
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id)
);

-- ---------------------------------------------------------------------
-- 9.7 Label, Daftar Inventaris Ruangan, inventarisasi
-- ---------------------------------------------------------------------
CREATE TABLE templat_label (
  id smallint PRIMARY KEY, nama varchar(20) NOT NULL, lebar_cm numeric(4,1) NOT NULL, tinggi_cm numeric(4,1) NOT NULL, kegunaan varchar(150)
);
CREATE TABLE label_aset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aset_id uuid NOT NULL REFERENCES aset(id),
  nomor_aset varchar(25) NOT NULL,
  versi smallint NOT NULL DEFAULT 1,
  templat_id smallint NOT NULL REFERENCES templat_label(id),
  isi_qr varchar(80) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'belum_cetak' CHECK (status IN ('belum_cetak','tercetak','terpasang','rusak','hilang','nonaktif')),
  dicetak_pada timestamptz, dipasang_pada date, dipasang_oleh uuid REFERENCES pengguna(id),
  alasan_nonaktif varchar(100),
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id),
  UNIQUE (aset_id, versi, nomor_aset)
);
CREATE UNIQUE INDEX label_aktif_tunggal ON label_aset (aset_id) WHERE status IN ('belum_cetak','tercetak','terpasang');

CREATE TABLE dir_ruangan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ruangan_id uuid NOT NULL REFERENCES ruangan(id),
  versi smallint NOT NULL, tanggal date NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'draf' CHECK (status IN ('draf','ditandatangani')),
  penanggung_jawab_id uuid REFERENCES pengguna(id), atasan_id uuid REFERENCES pengguna(id), ditandatangani_pada timestamptz,
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id),
  UNIQUE (ruangan_id, versi)
);
CREATE TABLE dir_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dir_id uuid NOT NULL REFERENCES dir_ruangan(id) ON DELETE CASCADE,
  aset_id uuid NOT NULL REFERENCES aset(id),
  nomor_aset varchar(25) NOT NULL, jumlah numeric(14,2) NOT NULL, keterangan varchar(200)
);

CREATE TABLE inventarisasi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama varchar(150) NOT NULL,
  lingkup_unit_id uuid NOT NULL REFERENCES unit_kerja(id),
  nomor_sk varchar(60) NOT NULL, tanggal_sk date NOT NULL,
  penetap varchar(10) NOT NULL CHECK (penetap IN ('pengurus','rektor')),
  tanggal_mulai date NOT NULL, tanggal_selesai date,
  status varchar(12) NOT NULL DEFAULT 'direncanakan' CHECK (status IN ('direncanakan','berjalan','disahkan')),
  nomor_berita_acara varchar(40), tanggal_berita_acara date,
  pengesah_id uuid REFERENCES pengguna(id), disahkan_pada timestamptz,
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id)
);
CREATE TABLE inventarisasi_anggota (
  inventarisasi_id uuid NOT NULL REFERENCES inventarisasi(id) ON DELETE CASCADE,
  pengguna_id uuid NOT NULL REFERENCES pengguna(id),
  peran_tim varchar(40) NOT NULL, tanda_tangan boolean NOT NULL DEFAULT false, ditandatangani_pada timestamptz,
  PRIMARY KEY (inventarisasi_id, pengguna_id)
);
CREATE TABLE inventarisasi_hasil (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventarisasi_id uuid NOT NULL REFERENCES inventarisasi(id) ON DELETE CASCADE,
  aset_id uuid REFERENCES aset(id),
  nomor_aset varchar(25),
  uraian_temuan varchar(200),                   -- untuk barang belum tercatat
  hasil varchar(16) CHECK (hasil IN ('sesuai','lokasi_berbeda','hilang','belum_tercatat')),
  ruangan_tercatat_id uuid REFERENCES ruangan(id), ruangan_temuan_id uuid REFERENCES ruangan(id),
  kondisi_tercatat varchar(12), kondisi_temuan varchar(12),
  dipindai boolean NOT NULL DEFAULT false, catatan text,
  tindak_lanjut varchar(14) CHECK (tindak_lanjut IN ('tidak_ada','mutasi_ruangan','ubah_kondisi','usul_hapus','daftarkan')),
  diperiksa_oleh uuid REFERENCES pengguna(id), diperiksa_pada timestamptz,
  UNIQUE (inventarisasi_id, aset_id)
);

-- ---------------------------------------------------------------------
-- 9.8 Penyusutan dan pelaporan aset
-- ---------------------------------------------------------------------
CREATE TABLE penyusutan_periode (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  periode char(7) NOT NULL UNIQUE,              -- 2026-06; 2024-12 dipakai untuk saldo awal
  tanggal_akhir date NOT NULL,
  metode varchar(12) NOT NULL DEFAULT 'garis_lurus' CHECK (metode = 'garis_lurus'),
  status varchar(12) NOT NULL DEFAULT 'pratinjau' CHECK (status IN ('saldo_awal','pratinjau','disetujui')),
  total_beban numeric(18,2) NOT NULL DEFAULT 0,
  dijalankan_oleh uuid REFERENCES pengguna(id), dijalankan_pada timestamptz,
  disetujui_oleh uuid REFERENCES pengguna(id), disetujui_pada timestamptz
);
CREATE TABLE penyusutan_detail (
  id bigserial PRIMARY KEY,
  periode_id uuid NOT NULL REFERENCES penyusutan_periode(id) ON DELETE CASCADE,
  aset_id uuid NOT NULL REFERENCES aset(id),
  unit_id uuid NOT NULL REFERENCES unit_kerja(id),
  klasifikasi_id uuid NOT NULL REFERENCES klasifikasi_aset(id),
  beban numeric(18,2) NOT NULL,
  bulan_ke smallint NOT NULL,
  akumulasi_akhir numeric(18,2) NOT NULL,
  nilai_buku_akhir numeric(18,2) NOT NULL,
  berhenti boolean NOT NULL DEFAULT false,
  UNIQUE (periode_id, aset_id)
);
CREATE INDEX penyusutan_detail_lap ON penyusutan_detail (unit_id, klasifikasi_id);

CREATE TABLE laporan_aset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jenis varchar(12) NOT NULL CHECK (jenis IN ('semester_1','semester_2','tahunan')),
  unit_id uuid NOT NULL REFERENCES unit_kerja(id),
  tahun smallint NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'draf' CHECK (status IN ('draf','disahkan','dikirim','diterima')),
  disusun_oleh uuid REFERENCES pengguna(id), disusun_pada timestamptz,
  disahkan_oleh uuid REFERENCES pengguna(id), disahkan_pada timestamptz,
  dikirim_oleh uuid REFERENCES pengguna(id), dikirim_pada timestamptz, batas_kirim date NOT NULL, terlambat boolean NOT NULL DEFAULT false,
  diterima_oleh uuid REFERENCES pengguna(id), diterima_pada timestamptz,
  catatan varchar(300),
  UNIQUE (jenis, unit_id, tahun)
);
CREATE TABLE laporan_aset_baris (               -- isi beku saat laporan disahkan
  id bigserial PRIMARY KEY,
  laporan_id uuid NOT NULL REFERENCES laporan_aset(id) ON DELETE CASCADE,
  klasifikasi_id uuid NOT NULL REFERENCES klasifikasi_aset(id),
  satuan varchar(12) NOT NULL,
  saldo_awal_jumlah numeric(14,2) NOT NULL, saldo_awal_nilai numeric(18,2) NOT NULL,
  tambah_jumlah numeric(14,2) NOT NULL, tambah_nilai numeric(18,2) NOT NULL,
  kurang_jumlah numeric(14,2) NOT NULL, kurang_nilai numeric(18,2) NOT NULL,
  saldo_akhir_jumlah numeric(14,2) NOT NULL, saldo_akhir_nilai numeric(18,2) NOT NULL,
  akumulasi_penyusutan numeric(18,2), nilai_buku numeric(18,2)
);

CREATE TABLE rekonsiliasi (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tahun smallint NOT NULL, semester smallint NOT NULL CHECK (semester IN (1,2)),
  unit_id uuid NOT NULL REFERENCES unit_kerja(id),
  isi jsonb NOT NULL,                           -- per golongan: register vs buku besar
  selisih numeric(18,2) NOT NULL,
  status varchar(14) NOT NULL DEFAULT 'berjalan' CHECK (status IN ('berjalan','ditandatangani')),
  catatan text,
  ttd_aset_id uuid REFERENCES pengguna(id), ttd_aset_pada timestamptz,
  ttd_akuntansi_id uuid REFERENCES pengguna(id), ttd_akuntansi_pada timestamptz,
  dibuat_pada timestamptz NOT NULL DEFAULT now(), dibuat_oleh uuid REFERENCES pengguna(id),
  UNIQUE (tahun, semester, unit_id)
);

-- ---------------------------------------------------------------------
-- 9.9 Penghapusan dan pemindahtanganan
-- ---------------------------------------------------------------------
CREATE TABLE usulan_penghapusan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor_usulan varchar(30) NOT NULL UNIQUE,
  unit_id uuid NOT NULL REFERENCES unit_kerja(id),
  pengusul_id uuid NOT NULL REFERENCES pengguna(id),
  tanggal date NOT NULL,
  sebab varchar(18) NOT NULL CHECK (sebab IN ('pemindahtanganan','kondisi_tertentu')),
  cara varchar(18) NOT NULL CHECK (cara IN ('penjualan','tukar_menukar','hibah','pemusnahan','hilang','musnah','rusak_berat','putusan_pengadilan','dibongkar')),
  alasan text NOT NULL, kajian_legalitas text, kajian_ekonomis text, rencana_pembangunan text,
  ada_tidak_bergerak boolean NOT NULL DEFAULT false,
  status varchar(14) NOT NULL DEFAULT 'diajukan' CHECK (status IN ('diajukan','direkomendasi','dipertimbangkan','disetujui','ditaksir','dilaksanakan','selesai','ditolak')),
  nomor_sk_persetujuan varchar(60), tanggal_sk_persetujuan date,
  nomor_berita_acara varchar(40), tanggal_berita_acara date
);
CREATE TABLE usulan_aset (
  usulan_id uuid NOT NULL REFERENCES usulan_penghapusan(id) ON DELETE CASCADE,
  aset_id uuid NOT NULL REFERENCES aset(id),
  nilai_buku_saat_usul numeric(18,2) NOT NULL, kondisi_saat_usul varchar(12) NOT NULL, catatan varchar(200),
  PRIMARY KEY (usulan_id, aset_id)
);
CREATE TABLE persetujuan_penghapusan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usulan_id uuid NOT NULL REFERENCES usulan_penghapusan(id) ON DELETE CASCADE,
  tahap varchar(24) NOT NULL CHECK (tahap IN ('rekomendasi_rektor','pertimbangan_pengawas','pertimbangan_pembina','keputusan_pengurus','persetujuan_bukti_rektor')),
  pengambil_id uuid NOT NULL REFERENCES pengguna(id),
  keputusan varchar(8) NOT NULL CHECK (keputusan IN ('setuju','tolak')),
  nomor_surat varchar(60), catatan text, tanggal date NOT NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE tim_penghapusan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usulan_id uuid REFERENCES usulan_penghapusan(id),
  jenis varchar(10) NOT NULL CHECK (jenis IN ('penaksir','pelaksana')),
  nomor_sk varchar(60) NOT NULL, penetap varchar(10) NOT NULL CHECK (penetap IN ('pengurus','rektor')),
  anggota jsonb NOT NULL DEFAULT '[]'
);
CREATE TABLE penaksiran_harga (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usulan_id uuid NOT NULL REFERENCES usulan_penghapusan(id) ON DELETE CASCADE,
  aset_id uuid NOT NULL REFERENCES aset(id),
  rumus varchar(20) NOT NULL CHECK (rumus IN ('kondisi_fisik','besi_tua','bangunan','tanah','kendaraan','kendaraan_besi_tua')),
  harga_dasar numeric(18,2), persen_kondisi numeric(5,2), berat_kg numeric(12,2), harga_per_kg numeric(18,2), njop numeric(18,2), harga_pasar numeric(18,2),
  taksiran numeric(18,2) NOT NULL, penilai_independen varchar(150),
  penaksir_id uuid NOT NULL REFERENCES pengguna(id), tanggal date NOT NULL,
  UNIQUE (usulan_id, aset_id)
);
CREATE TABLE pelaksanaan_pemindahtanganan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usulan_id uuid NOT NULL REFERENCES usulan_penghapusan(id) ON DELETE CASCADE,
  aset_id uuid NOT NULL REFERENCES aset(id),
  cara varchar(18) NOT NULL,
  nilai_realisasi numeric(18,2) NOT NULL DEFAULT 0,
  pihak_lain varchar(150), tanggal date NOT NULL, keterangan varchar(300),
  pelaksana_id uuid NOT NULL REFERENCES pengguna(id), jurnal_id uuid, transaksi_id bigint REFERENCES transaksi_aset(id),
  UNIQUE (usulan_id, aset_id)
);

-- ---------------------------------------------------------------------
-- 9.10 Pemanfaatan dan perencanaan
-- ---------------------------------------------------------------------
CREATE TABLE pemanfaatan_aset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor varchar(30) NOT NULL UNIQUE,
  aset_id uuid NOT NULL REFERENCES aset(id),
  jenis varchar(12) NOT NULL CHECK (jenis IN ('sewa','pinjam_pakai','kso','kerja_sama')),
  mitra varchar(150) NOT NULL, nilai numeric(18,2) NOT NULL DEFAULT 0, mulai date NOT NULL, berakhir date NOT NULL,
  status varchar(14) NOT NULL DEFAULT 'diajukan' CHECK (status IN ('diajukan','direkomendasi','disetujui','berakhir','ditolak')),
  keterangan text, pengaju_id uuid NOT NULL REFERENCES pengguna(id), tanggal_ajuan date NOT NULL,
  perekomendasi_id uuid REFERENCES pengguna(id), penyetuju_id uuid REFERENCES pengguna(id), nomor_perjanjian varchar(60),
  CHECK (berakhir >= mulai)
);
CREATE TABLE pemanfaatan_penerimaan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pemanfaatan_id uuid NOT NULL REFERENCES pemanfaatan_aset(id),
  tanggal date NOT NULL, jumlah numeric(18,2) NOT NULL CHECK (jumlah > 0), jurnal_id uuid, keterangan varchar(200),
  dibuat_oleh uuid REFERENCES pengguna(id)
);
CREATE TABLE perencanaan_kebutuhan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id uuid NOT NULL REFERENCES unit_kerja(id),
  unit_pemakai_id uuid REFERENCES unit_kerja(id),
  tahun_anggaran smallint NOT NULL,
  klasifikasi_id uuid NOT NULL REFERENCES klasifikasi_aset(id),
  uraian varchar(200) NOT NULL, spesifikasi text, jumlah int NOT NULL CHECK (jumlah > 0), harga_satuan numeric(18,2) NOT NULL,
  alasan text, ketersediaan text,
  status varchar(10) NOT NULL DEFAULT 'diajukan' CHECK (status IN ('diajukan','disetujui','ditolak','diadakan')),
  pengaju_id uuid NOT NULL REFERENCES pengguna(id), tanggal_ajuan date NOT NULL,
  penyetuju_id uuid REFERENCES pengguna(id), catatan_penyetuju varchar(300)
);

-- ---------------------------------------------------------------------
-- 9.11 Akuntansi
-- ---------------------------------------------------------------------
CREATE TABLE akun (
  kode varchar(12) PRIMARY KEY,
  nama varchar(150) NOT NULL,
  jenis varchar(12) NOT NULL CHECK (jenis IN ('aset','liabilitas','aset_neto','pendapatan','beban','nonoperasi')),
  saldo_normal varchar(6) NOT NULL CHECK (saldo_normal IN ('debit','kredit')),
  induk_kode varchar(12) REFERENCES akun(kode),
  bisa_diposting boolean NOT NULL DEFAULT true,
  kas boolean NOT NULL DEFAULT false,
  aktif boolean NOT NULL DEFAULT true,
  keterangan varchar(200)
);
CREATE TABLE pemetaan_akun_aset (
  kode_klasifikasi varchar(8) PRIMARY KEY,      -- golongan (3) atau kelompok (7.01)
  akun_aset varchar(12) NOT NULL REFERENCES akun(kode),
  akun_akumulasi varchar(12) REFERENCES akun(kode),
  akun_beban varchar(12) REFERENCES akun(kode)
);
CREATE TABLE aturan_jurnal (
  kode varchar(6) PRIMARY KEY, transaksi varchar(120) NOT NULL, sisi_debit varchar(200) NOT NULL, sisi_kredit varchar(200) NOT NULL, pemicu varchar(120) NOT NULL, aktif boolean NOT NULL DEFAULT true
);
CREATE TABLE periode_akuntansi (
  kode char(7) PRIMARY KEY,                     -- 2026-06
  mulai date NOT NULL, selesai date NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'terbuka' CHECK (status IN ('terbuka','terkunci')),
  dikunci_oleh uuid REFERENCES pengguna(id), dikunci_pada timestamptz, alasan_buka_kunci text
);
CREATE TABLE jurnal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor varchar(25) NOT NULL UNIQUE,
  tanggal date NOT NULL,
  periode_kode char(7) NOT NULL REFERENCES periode_akuntansi(kode),
  jenis varchar(12) NOT NULL CHECK (jenis IN ('otomatis','manual','penyesuaian','pembalik','saldo_awal','impor')),
  aturan_kode varchar(6) REFERENCES aturan_jurnal(kode),
  uraian varchar(300) NOT NULL,
  kategori_arus varchar(10) CHECK (kategori_arus IN ('operasi','investasi','pendanaan')),
  rujukan_tabel varchar(60), rujukan_id varchar(80),
  status varchar(10) NOT NULL DEFAULT 'menunggu' CHECK (status IN ('draf','menunggu','diposting','ditolak')),
  pembuat_id uuid REFERENCES pengguna(id), penyetuju_id uuid REFERENCES pengguna(id), diposting_pada timestamptz,
  membalik_id uuid REFERENCES jurnal(id), dibalik_oleh_id uuid REFERENCES jurnal(id),
  catatan_penolakan varchar(300),
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'diposting' OR jenis IN ('otomatis','saldo_awal','impor') OR penyetuju_id IS DISTINCT FROM pembuat_id)
);
CREATE INDEX jurnal_tanggal ON jurnal (tanggal, status);
CREATE INDEX jurnal_rujukan ON jurnal (rujukan_tabel, rujukan_id);
CREATE TABLE jurnal_baris (
  id bigserial PRIMARY KEY,
  jurnal_id uuid NOT NULL REFERENCES jurnal(id) ON DELETE CASCADE,
  urut smallint NOT NULL,
  akun_kode varchar(12) NOT NULL REFERENCES akun(kode),
  unit_id uuid NOT NULL REFERENCES unit_kerja(id),
  debit numeric(18,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  kredit numeric(18,2) NOT NULL DEFAULT 0 CHECK (kredit >= 0),
  aset_id uuid REFERENCES aset(id),
  uraian varchar(255),
  CHECK (debit = 0 OR kredit = 0)
);
CREATE INDEX jurnal_baris_akun ON jurnal_baris (akun_kode, unit_id);
CREATE INDEX jurnal_baris_jurnal ON jurnal_baris (jurnal_id);
-- Jurnal terposting tidak dapat diubah atau dihapus; koreksi lewat jurnal pembalik
CREATE FUNCTION jurnal_tetap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.status = 'diposting' THEN RAISE EXCEPTION 'Jurnal % sudah diposting dan tidak dapat dihapus', OLD.nomor; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'diposting' AND (NEW.status <> OLD.status OR NEW.tanggal <> OLD.tanggal OR NEW.uraian <> OLD.uraian) THEN
    RAISE EXCEPTION 'Jurnal % sudah diposting dan tidak dapat diubah', OLD.nomor; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER jurnal_tetap BEFORE UPDATE OR DELETE ON jurnal FOR EACH ROW EXECUTE FUNCTION jurnal_tetap();
CREATE FUNCTION jurnal_baris_tetap() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s varchar;
BEGIN
  SELECT status INTO s FROM jurnal WHERE id = coalesce(NEW.jurnal_id, OLD.jurnal_id);
  IF s = 'diposting' THEN RAISE EXCEPTION 'Baris jurnal terposting tidak dapat diubah'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER jurnal_baris_tetap BEFORE INSERT OR UPDATE OR DELETE ON jurnal_baris FOR EACH ROW EXECUTE FUNCTION jurnal_baris_tetap();
-- Periode terkunci tidak menerima jurnal baru atau posting
CREATE FUNCTION jurnal_periode_terbuka() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s varchar;
BEGIN
  SELECT status INTO s FROM periode_akuntansi WHERE kode = NEW.periode_kode;
  IF s = 'terkunci' AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'Periode % terkunci', NEW.periode_kode; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER jurnal_periode_terbuka BEFORE INSERT OR UPDATE ON jurnal FOR EACH ROW EXECUTE FUNCTION jurnal_periode_terbuka();

ALTER TABLE transaksi_aset ADD FOREIGN KEY (jurnal_id) REFERENCES jurnal(id);
ALTER TABLE kapitalisasi_pengeluaran ADD FOREIGN KEY (jurnal_id) REFERENCES jurnal(id);
ALTER TABLE koreksi_nilai ADD FOREIGN KEY (jurnal_id) REFERENCES jurnal(id);
ALTER TABLE pelaksanaan_pemindahtanganan ADD FOREIGN KEY (jurnal_id) REFERENCES jurnal(id);
ALTER TABLE pemanfaatan_penerimaan ADD FOREIGN KEY (jurnal_id) REFERENCES jurnal(id);

CREATE TABLE anggaran (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tahun smallint NOT NULL, unit_id uuid NOT NULL REFERENCES unit_kerja(id), akun_kode varchar(12) NOT NULL REFERENCES akun(kode),
  jumlah numeric(18,2) NOT NULL, dibuat_oleh uuid REFERENCES pengguna(id),
  UNIQUE (tahun, unit_id, akun_kode)
);
CREATE TABLE sumbangan_terikat (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pemberi varchar(150) NOT NULL, tanggal date NOT NULL, jumlah numeric(18,2) NOT NULL, syarat text NOT NULL,
  aset_id uuid REFERENCES aset(id), unit_id uuid NOT NULL REFERENCES unit_kerja(id),
  dilepas numeric(18,2) NOT NULL DEFAULT 0,
  status varchar(14) NOT NULL DEFAULT 'berjalan' CHECK (status IN ('berjalan','dilepas_penuh'))
);
CREATE TABLE impor_jurnal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sumber varchar(20) NOT NULL CHECK (sumber IN ('persediaan','penggajian','keuangan_akademik','lainnya')),
  nama_berkas varchar(200) NOT NULL, hash_berkas varchar(64) NOT NULL UNIQUE,
  jumlah_baris int NOT NULL, jumlah_jurnal int NOT NULL, ditolak int NOT NULL DEFAULT 0, catatan text,
  pengimpor_id uuid REFERENCES pengguna(id), dibuat_pada timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE laporan_keuangan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tingkat varchar(12) NOT NULL CHECK (tingkat IN ('unit','unit_kerja','yayasan')),
  unit_id uuid REFERENCES unit_kerja(id),
  tahun smallint NOT NULL, bulan_akhir smallint NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'ditelaah' CHECK (status IN ('ditelaah','disahkan')),
  penelaah_id uuid REFERENCES pengguna(id), ditelaah_pada timestamptz,
  disahkan_oleh uuid REFERENCES pengguna(id), disahkan_pada timestamptz,
  isi jsonb NOT NULL,
  UNIQUE (tingkat, unit_id, tahun, bulan_akhir)
);

-- ---------------------------------------------------------------------
-- Tampilan bantu
-- ---------------------------------------------------------------------
CREATE VIEW v_unit AS
SELECT u.*, p.nama AS induk_nama, p.kode AS induk_kode,
       CASE u.tingkat WHEN 1 THEN u.id WHEN 2 THEN u.induk_id ELSE p.induk_id END AS unit_kerja_id,
       CASE u.tingkat WHEN 2 THEN u.id WHEN 3 THEN u.induk_id END AS sub_unit_id
FROM unit_kerja u LEFT JOIN unit_kerja p ON p.id = u.induk_id;

CREATE VIEW v_aset AS
SELECT a.*, k.kode AS klas_kode, k.kode_lima_digit AS klas5, k.nama AS klas_nama, k.golongan, k.label_fisik, k.bergerak, k.disusutkan AS klas_disusutkan,
       u.kode_lokasi, u.nama AS lokasi_nama, u.induk_id AS unit_kerja_id,
       up.nama AS unit_pemakai_nama, r.kode_ruangan, r.nama AS ruangan_nama,
       a.harga_perolehan - a.akumulasi_penyusutan AS nilai_buku
FROM aset a
JOIN klasifikasi_aset k ON k.id = a.klasifikasi_id
JOIN unit_kerja u ON u.id = a.lokasi_id
LEFT JOIN unit_kerja up ON up.id = a.unit_pemakai_id
LEFT JOIN ruangan r ON r.id = a.ruangan_id;
