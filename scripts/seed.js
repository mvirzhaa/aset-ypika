'use strict';
/*
 * DATA CONTOH: program studi, pengguna setiap aktor per unit, ruangan, aset 2005-2026, transaksi 2025-2026,
 * penyusutan bulanan, jurnal, laporan semester/tahunan, rekonsiliasi, inventarisasi, penghapusan, pemanfaatan.
 * Jalankan setelah setup:  node scripts/setup.js --reset && node scripts/seed.js
 * Semua nama orang dan angka adalah fiktif.
 */
const db = require('../src/db');
const ref = require('../src/services/ref');
const { hashPassword } = require('../src/core/auth');
const A = require('../src/services/aset');
const P = require('../src/services/penyusutan');
const H = require('../src/services/penghapusan');
const L = require('../src/services/lainnya');
const J = require('../src/services/jurnal');

const PASSWORD = process.env.SEED_PASSWORD || 'Aset2026!';
let seed = 20260101;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const round = (v, s) => Math.round(v / s) * s;
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const DEPAN = ['Ahmad', 'Siti', 'Muhammad', 'Nur', 'Dewi', 'Rizki', 'Fitri', 'Hendra', 'Lina', 'Agus', 'Ratna', 'Yusuf', 'Rina', 'Fajar', 'Indah', 'Ridwan', 'Wulan', 'Arif', 'Eka', 'Hasan', 'Maya', 'Dedi', 'Nadia', 'Irfan', 'Sri', 'Bayu', 'Anisa', 'Rudi', 'Laila', 'Taufik', 'Yuni', 'Fauzan', 'Dian', 'Galih', 'Halimah', 'Ilham', 'Juwita', 'Kamal', 'Lestari', 'Mulyadi'];
const BELAKANG = ['Hidayat', 'Rahmawati', 'Saputra', 'Kurniawan', 'Pratama', 'Lestari', 'Nugraha', 'Maulana', 'Permana', 'Suryani', 'Hakim', 'Fadillah', 'Setiawan', 'Wibowo', 'Ramadhan', 'Syahputra', 'Aminah', 'Gunawan', 'Firmansyah', 'Handayani', 'Iskandar', 'Juliana', 'Kusuma', 'Mardiana', 'Nasution', 'Purnama', 'Rosyidi', 'Sulaiman', 'Utami', 'Zulkarnain'];
const usedNames = new Set();
function nama(gelar) {
  let n; do { n = pick(DEPAN) + ' ' + pick(BELAKANG); } while (usedNames.has(n)); usedNames.add(n);
  return gelar ? n + ', ' + gelar : n;
}

const PRODI = {
  '1.08': [['Manajemen', 'manajemen'], ['Akuntansi', 'akuntansi']],
  '1.09': [['Ilmu Hukum', 'hukum']],
  '1.10': [['Pendidikan Bahasa Inggris', 'pbi'], ['Pendidikan Matematika', 'pmat'], ['Pendidikan Guru Sekolah Dasar', 'pgsd']],
  '1.11': [['Teknik Informatika', 'informatika'], ['Teknik Sipil', 'sipil'], ['Teknik Mesin', 'mesin'], ['Teknik Elektro', 'elektro']],
  '1.12': [['Pendidikan Agama Islam', 'pai'], ['Ekonomi Syariah', 'esy'], ['Komunikasi dan Penyiaran Islam', 'kpi']],
  '1.13': [['Ilmu Gizi', 'gizi'], ['Kesehatan Masyarakat', 'kesmas']],
  '1.14': [['Magister Manajemen', 'mm'], ['Magister Pendidikan Islam', 'mpi'], ['Doktor Pendidikan Islam', 'dpi']],
};
// pimpinan unit (A5) dan Kepala TU (A7 + A8)
const PIMPINAN = {
  '0.00': ['Sekretaris Pengurus Yayasan', 'sekretaris.yayasan', 'ypika.or.id', 'Kepala Kantor Sekretariat Yayasan', 'tu.yayasan'],
  '1.01': ['Kepala Biro Rektorat', 'kabiro.rektorat', 'uika-bogor.ac.id', 'Kepala Tata Usaha Rektorat', 'tu.rektorat'],
  '1.02': ['Kepala Biro Administrasi Sumber Daya dan Kerjasama', 'kabiro.bask', 'uika-bogor.ac.id', 'Kepala Bagian Rumah Tangga BASK', 'tu.bask'],
  '1.03': ['Kepala Biro Administrasi Akademik dan Keuangan', 'kabiro.baak', 'uika-bogor.ac.id', 'Kepala Tata Usaha BAAK', 'tu.baak'],
  '1.04': ['Kepala Biro Administrasi Perencanaan, Pelaporan dan Sistem Informasi', 'kabiro.bappsi', 'uika-bogor.ac.id', 'Kepala Tata Usaha BAPPSI', 'tu.bappsi'],
  '1.05': ['Ketua Lembaga Penelitian dan Pengabdian pada Masyarakat', 'ketua.lppm', 'uika-bogor.ac.id', 'Kepala Tata Usaha LPPM', 'tu.lppm'],
  '1.06': ['Kepala Kantor Penjaminan Mutu dan Audit Internal', 'kepala.kpma', 'uika-bogor.ac.id', 'Kepala Tata Usaha KPMA', 'tu.kpma'],
  '1.07': ['Kepala Perpustakaan', 'kepala.perpustakaan', 'uika-bogor.ac.id', 'Kepala Tata Usaha Perpustakaan', 'tu.perpustakaan'],
  '1.08': ['Dekan Fakultas Ekonomi dan Bisnis', 'dekan.feb', 'uika-bogor.ac.id', 'Kepala Tata Usaha FEB', 'tu.feb'],
  '1.09': ['Dekan Fakultas Hukum', 'dekan.fh', 'uika-bogor.ac.id', 'Kepala Tata Usaha FH', 'tu.fh'],
  '1.10': ['Dekan Fakultas Keguruan dan Ilmu Pendidikan', 'dekan.fkip', 'uika-bogor.ac.id', 'Kepala Tata Usaha FKIP', 'tu.fkip'],
  '1.11': ['Dekan Fakultas Teknik dan Sains', 'dekan.fts', 'uika-bogor.ac.id', 'Kepala Tata Usaha FTS', 'tu.fts'],
  '1.12': ['Dekan Fakultas Agama Islam', 'dekan.fai', 'uika-bogor.ac.id', 'Kepala Tata Usaha FAI', 'tu.fai'],
  '1.13': ['Dekan Fakultas Ilmu Kesehatan', 'dekan.fikes', 'uika-bogor.ac.id', 'Kepala Tata Usaha FIKES', 'tu.fikes'],
  '1.14': ['Direktur Sekolah Pascasarjana', 'direktur.sps', 'uika-bogor.ac.id', 'Kepala Tata Usaha Sekolah Pascasarjana', 'tu.sps'],
  '2.01': ['Pimpinan Pesantren Ulil Albab', 'pimpinan.ulilalbab', 'ypika.or.id', 'Kepala Tata Usaha Pesantren', 'tu.ulilalbab'],
  '3.01': ['Ketua DKM Masjid Al Hijri 1', 'dkm.alhijri1', 'ypika.or.id', 'Sekretaris DKM Al Hijri 1', 'sekr.alhijri1'],
  '3.02': ['Ketua DKM Masjid Al Hijri 2', 'dkm.alhijri2', 'ypika.or.id', 'Sekretaris DKM Al Hijri 2', 'sekr.alhijri2'],
  '4.01': ['Ketua Panti Asuhan Jauharoh', 'ketua.jauharoh', 'ypika.or.id', 'Kepala Tata Usaha Panti Asuhan', 'tu.jauharoh'],
};
const GLOBAL = [
  ['A1', 'Ketua Pengurus Yayasan', 'ketua.pengurus@ypika.or.id', null, 'Dr. H.'],
  ['A2', 'Ketua Pengawas Yayasan', 'pengawas@ypika.or.id', null, 'Dr.'],
  ['A2', 'Ketua Pembina Yayasan', 'pembina@ypika.or.id', null, 'Prof. Dr. H.'],
  ['A3', 'Rektor Universitas Ibn Khaldun Bogor', 'rektor@uika-bogor.ac.id', '1', 'Prof. Dr. H.'],
  ['A4', 'Wakil Rektor Bidang Sumber Daya', 'warek.sd@uika-bogor.ac.id', '1', 'Dr.'],
  ['A6', 'Staf Pelaporan Aset Biro Administrasi Sumber Daya dan Kerjasama', 'pelaporan.bask@uika-bogor.ac.id', '1', null],
  ['A10', 'Staf Akuntansi Keuangan', 'akuntansi@ypika.or.id', null, 'S.Ak.'],
  ['A16', 'Kepala Unit Akuntansi Keuangan', 'kepala.akuntansi@ypika.or.id', null, 'S.E., M.Ak., Ak.'],
  ['A11', 'Ketua Tim Inventarisasi', 'inventarisasi1@uika-bogor.ac.id', null, 'S.E.'],
  ['A11', 'Anggota Tim Inventarisasi', 'inventarisasi2@uika-bogor.ac.id', null, null],
  ['A11', 'Anggota Tim Inventarisasi', 'inventarisasi3@uika-bogor.ac.id', null, null],
  ['A12', 'Ketua Tim Penaksir Harga', 'penaksir1@uika-bogor.ac.id', null, 'S.T.'],
  ['A12', 'Anggota Tim Penaksir Harga', 'penaksir2@uika-bogor.ac.id', null, null],
  ['A13', 'Ketua Tim Penghapusan Aset', 'penghapusan1@uika-bogor.ac.id', null, 'S.H.'],
  ['A13', 'Anggota Tim Penghapusan Aset', 'penghapusan2@uika-bogor.ac.id', null, null],
  ['A14', 'Auditor Internal', 'auditor@uika-bogor.ac.id', null, 'S.E., M.Ak.'],
];

const RUANG = {
  fakultas: [['R.DEK', 'Ruang Dekan', 2], ['R.TU', 'Ruang Tata Usaha', 1], ['R.DSN', 'Ruang Dosen', 2], ['R.101', 'Ruang Kuliah 101', 1], ['R.102', 'Ruang Kuliah 102', 1], ['R.RPT', 'Ruang Rapat', 2]],
  biro: [['R.KBR', 'Ruang Kepala', 1], ['R.STF', 'Ruang Staf', 1], ['R.ARS', 'Ruang Arsip', 1]],
  kecil: [['R.KTR', 'Ruang Kantor', 1], ['R.SERBA', 'Ruang Serbaguna', 1]],
};

async function main() {
  const c = await ref.load();
  if ((await db.one('SELECT count(*) n FROM aset')).n > 0) throw new Error('Data contoh sudah ada. Jalankan setup --reset terlebih dahulu.');
  const U = k => c.unitByKode[k]; const K = k => c.klasByKode[k];
  const hpw = hashPassword(PASSWORD);
  const users = {}; const byUnit = {};
  const addUser = async (email, jabatan, unitKode, gelar) => {
    const nm = nama(gelar && !/^(Dr|Prof)/.test(gelar) ? gelar : null);
    const full = gelar && /^(Dr|Prof)/.test(gelar) ? gelar + ' ' + nm + (gelar.includes('Prof') ? ', M.Pd.' : ', M.Si.') : nm;
    const u = await db.one('INSERT INTO pengguna (email, nama_lengkap, jabatan, unit_id, kata_sandi_hash, nip_pegawai) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [email, full, jabatan, unitKode ? U(unitKode).id : null, hpw, String(between(19700000, 19999999)) + String(between(100000, 999999))]);
    users[email] = u; return u;
  };
  const role = (u, kode, unitKode, ket) => db.query('INSERT INTO pengguna_peran (pengguna_id, peran_kode, unit_id, keterangan, berlaku_dari) VALUES ($1,$2,$3,$4,$5)', [u.id, kode, unitKode ? U(unitKode).id : null, ket || null, '2024-01-01']);

  console.log('1. Program studi dan pengguna');
  for (const [fak, list] of Object.entries(PRODI)) {
    let i = 0;
    for (const [nm] of list) { i++; await db.query('INSERT INTO unit_kerja (kode, nama, singkatan, jenis, tingkat, induk_id) VALUES ($1,$2,$3,$4,3,$5)', [`${fak}.${String(i).padStart(2, '0')}`, 'Program Studi ' + nm, nm, 'prodi', U(fak).id]); }
  }
  ref.clear(); Object.assign(c, await ref.load());
  for (const [kode, [jab5, e5, dom, jab7, e7]] of Object.entries(PIMPINAN)) {
    const isFak = ['1.08', '1.09', '1.10', '1.11', '1.12', '1.13', '1.14'].includes(kode);
    const p5 = await addUser(`${e5}@${dom}`, jab5, kode, isFak ? 'Dr.' : 'M.M.'); await role(p5, 'A5', kode, jab5);
    const p7 = await addUser(`${e7}@${dom}`, jab7, kode, 'S.E.'); await role(p7, 'A7', kode, jab7); await role(p7, 'A8', kode, jab7);
    byUnit[kode] = { a5: p5, a7: p7, a9: [] };
    if (isFak) {
      const sing = U(kode).singkatan.toLowerCase();
      const wd2 = await addUser(`wd2.${sing}@uika-bogor.ac.id`, `Wakil ${kode === '1.14' ? 'Direktur' : 'Dekan'} II ${U(kode).singkatan}`, kode, 'Dr.'); await role(wd2, 'A9', kode, wd2.jabatan);
      byUnit[kode].a9.push(wd2);
      let i = 0;
      for (const [nm, slug] of PRODI[kode]) {
        i++; const pk = `${kode}.${String(i).padStart(2, '0')}`;
        const kp = await addUser(`kaprodi.${slug}@uika-bogor.ac.id`, 'Ketua Program Studi ' + nm, pk, 'M.Si.'); await role(kp, 'A9', pk, 'Ketua Program Studi ' + nm);
        byUnit[kode].a9.push(kp);
      }
    } else {
      const st = await addUser(`staf.${e7.split('.')[1]}@${dom}`, 'Staf ' + U(kode).nama, kode, null); await role(st, 'A9', kode, 'Unit pemakai'); byUnit[kode].a9.push(st);
    }
  }
  const G = {};
  for (const [kode, jab, email, unitKode, gelar] of GLOBAL) {
    const u = await addUser(email, jab, unitKode || (email.includes('ypika') ? '0.00' : '1.01'), gelar); await role(u, kode, unitKode, jab);
    (G[kode] = G[kode] || []).push(u);
  }
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@uika-bogor.ac.id').toLowerCase();
  const admin = await db.one('SELECT * FROM pengguna WHERE email = $1', [adminEmail])
    || await db.one("SELECT p.* FROM pengguna p JOIN pengguna_peran pp ON pp.pengguna_id=p.id WHERE pp.peran_kode='A15' LIMIT 1");
  if (admin) await db.query('UPDATE pengguna SET kata_sandi_hash = $2, harus_ganti_sandi = false, unit_id = $3 WHERE id = $1', [admin.id, hpw, U('1.04').id]);
  const W = u => ({ pelaku_id: u.id, user_id: u.id, peran_kode: 'seed', ip: '127.0.0.1' });
  const a16 = G.A16[0], a10 = G.A10[0], a1 = G.A1[0], a3 = G.A3[0], a4 = G.A4[0], a6 = G.A6[0];
  const POST = { postJurnal: true, penyetuju_id: a16.id };

  console.log('2. Ruangan');
  const rooms = {};
  for (const kode of Object.keys(PIMPINAN)) {
    const u = U(kode); const tipe = ['fakultas', 'pascasarjana'].includes(u.jenis) ? 'fakultas' : kode.startsWith('1.') || kode === '0.00' ? 'biro' : 'kecil';
    rooms[kode] = [];
    for (const [rk, rn, lt] of RUANG[tipe]) {
      const r = await db.one('INSERT INTO ruangan (unit_id, kode_ruangan, nama, gedung, lantai, penanggung_jawab_id, atasan_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
        [u.id, `${kode}.${rk}`, rn, 'Gedung ' + u.singkatan, String(lt), byUnit[kode].a7.id, byUnit[kode].a5.id]);
      rooms[kode].push(r);
    }
  }

  console.log('3. Aset sebelum sistem mulai (saldo awal per 31-12-2024)');
  const reg = async (t, kode, d, opts = {}) => {
    const k = K(d.klas); const tgl = d.tanggal;
    const ruang = d.ruang === undefined ? (k.golongan === 3 || k.golongan === 5 ? pick(rooms[kode]) : null) : (d.ruang === null ? null : rooms[kode][d.ruang]);
    const prodis = c.units.filter(x => x.induk_id === U(kode).id && x.tingkat === 3);
    return A.registrasi(t, W(opts.oleh || byUnit[kode].a7), {
      lokasi_id: U(kode).id, unit_pemakai_id: d.pemakai === false || !prodis.length ? null : (d.pemakai || (rnd() < 0.5 ? pick(prodis).id : null)),
      ruangan_id: ruang && ruang.id, klasifikasi_id: k.id, nama: d.nama, jumlah: d.jumlah || 1, sumber_perolehan: d.sumber || 'pengadaan', cara_bayar: d.cara_bayar,
      pembatasan: d.pembatasan, pemberi: d.pemberi, dana: d.dana || (kode.startsWith('1.') ? 'Anggaran ' + U(kode).singkatan : 'Anggaran Yayasan'),
      tanggal_perolehan: tgl, harga_perolehan: d.harga, nilai_wajar: d.sumber === 'hibah', masa_manfaat_bulan: d.masa, kondisi: d.kondisi || 'baik', dasar_dokumen: d.dok || `BAST/${tgl.slice(0, 4)}/${between(100, 999)}`,
      keterangan: d.ket, detail: d.detail, kaitan: d.kaitan, saldoAwal: opts.saldoAwal, statusLabel: opts.label || (opts.saldoAwal ? 'terpasang' : undefined), lewatiBatas: d.lewatiBatas, ...(opts.saldoAwal ? {} : POST),
    });
  };
  const ASET = {}; // nama kunci -> aset untuk peristiwa
  const ALAMAT = 'Jl. KH. Sholeh Iskandar Km 2, Kedung Badak, Tanah Sareal, Kota Bogor';
  await db.tx(async t => {
    // tanah
    ASET.tanahKampus = await reg(t, '1.01', { klas: '1.01.01', nama: 'Tanah Kampus Universitas Ibn Khaldun Bogor', tanggal: '2005-03-14', harga: 22500000000, jumlah: 45000, pemakai: false,
      detail: { luas_m2: 45000, letak_alamat: ALAMAT, status_hak: 'Hak Milik', sertifikat_tanggal: '2005-08-20', sertifikat_nomor: 'SHM 02145/Kedung Badak', penggunaan: 'Kampus dan bangunan pendidikan', njop: 2850000 * 45000 } }, { saldoAwal: true });
    await reg(t, '1.02', { klas: '1.03.01', nama: 'Lapangan Parkir dan Taman Kampus', tanggal: '2006-06-10', harga: 1800000000, jumlah: 3600, pemakai: false,
      detail: { luas_m2: 3600, letak_alamat: ALAMAT, status_hak: 'Hak Milik', sertifikat_tanggal: '2006-11-02', sertifikat_nomor: 'SHM 02210/Kedung Badak', penggunaan: 'Lapangan, taman, dan parkir' } }, { saldoAwal: true });
    ASET.tanahPesantren = await reg(t, '2.01', { klas: '1.01.01', nama: 'Tanah Pesantren Ulil Albab', tanggal: '2009-02-11', harga: 4200000000, jumlah: 6000,
      detail: { luas_m2: 6000, letak_alamat: 'Kampus 2 UIKA, Bogor', status_hak: 'Wakaf', sertifikat_tanggal: '2009-07-01', sertifikat_nomor: 'AIW 0112/2009', penggunaan: 'Pesantren dan asrama' } }, { saldoAwal: true });
    await reg(t, '3.01', { klas: '1.01.03', nama: 'Tanah Masjid Al Hijri 1', tanggal: '1998-05-05', harga: 950000000, jumlah: 1500, lewatiBatas: true,
      detail: { luas_m2: 1500, letak_alamat: ALAMAT, status_hak: 'Wakaf', sertifikat_tanggal: '1999-01-12', sertifikat_nomor: 'AIW 0031/1999', penggunaan: 'Sarana ibadah' } }, { saldoAwal: true });
    await reg(t, '4.01', { klas: '1.01.01', nama: 'Tanah Panti Asuhan Jauharoh', tanggal: '2011-09-21', harga: 1250000000, jumlah: 1200,
      detail: { luas_m2: 1200, letak_alamat: 'Jl. Pemuda, Bogor', status_hak: 'Hak Milik', sertifikat_tanggal: '2012-02-17', sertifikat_nomor: 'SHM 03311/Tanah Sareal', penggunaan: 'Asrama dan kantor panti' } }, { saldoAwal: true });
    // bangunan
    const GED = [
      ['0.00', '2.01.01', 'Gedung Sekretariat Yayasan', '2012-04-10', 3200000000, 2, 980], ['1.01', '2.01.01', 'Gedung Rektorat', '2008-07-01', 14500000000, 4, 4200], ['1.02', '2.05.02', 'Gedung Serbaguna (Auditorium)', '2014-01-15', 9800000000, 2, 2600],
      ['1.02', '2.08.01', 'Pos Jaga Gerbang Utama', '2015-03-20', 185000000, 1, 24], ['1.02', '2.08.02', 'Gudang Logistik Kampus', '2016-05-02', 640000000, 1, 300], ['1.07', '2.04.01', 'Gedung Perpustakaan Pusat', '2013-08-12', 8700000000, 3, 2400],
      ['1.08', '2.02.01', 'Gedung Kuliah Fakultas Ekonomi dan Bisnis', '2010-02-01', 11200000000, 4, 3800], ['1.09', '2.02.01', 'Gedung Kuliah Fakultas Hukum', '2011-06-15', 7600000000, 3, 2500],
      ['1.10', '2.02.01', 'Gedung Kuliah Fakultas Keguruan dan Ilmu Pendidikan', '2012-01-09', 9900000000, 4, 3400], ['1.11', '2.02.01', 'Gedung Kuliah Fakultas Teknik dan Sains', '2013-03-04', 10400000000, 4, 3600],
      ['1.11', '2.03.01', 'Gedung Laboratorium Teknik', '2016-08-22', 6200000000, 2, 1800], ['1.12', '2.02.01', 'Gedung Kuliah Fakultas Agama Islam', '2014-09-01', 7100000000, 3, 2300],
      ['1.13', '2.02.01', 'Gedung Kuliah Fakultas Ilmu Kesehatan', '2018-02-12', 8300000000, 3, 2600], ['1.14', '2.02.01', 'Gedung Sekolah Pascasarjana', '2017-10-30', 6800000000, 3, 2000],
      ['1.05', '2.02.02', 'Gedung Pelatihan LPPM', '2019-04-08', 2400000000, 2, 700], ['2.01', '2.07.02', 'Gedung Asrama Pesantren Ulil Albab', '2010-07-17', 5600000000, 3, 2100], ['2.01', '2.07.01', 'Rumah Kiyai Pesantren Ulil Albab', '2010-07-17', 780000000, 1, 180],
      ['3.01', '2.06.01', 'Gedung Masjid Al Hijri 1', '1999-12-01', 4800000000, 2, 1600], ['3.02', '2.06.02', 'Gedung Masjid Al Hijri 2', '2015-11-20', 6100000000, 2, 1900], ['4.01', '2.05.02', 'Gedung Asrama Panti Asuhan Jauharoh', '2012-05-14', 1900000000, 2, 650],
    ];
    for (const [kode, kl, nm, tgl, harga, lantai, luas] of GED) {
      const a = await reg(t, kode, { klas: kl, nama: nm, tanggal: tgl, harga, pemakai: false, ruang: null, masa: 240,
        detail: { bertingkat: lantai > 1, beton: true, jumlah_lantai: lantai, luas_lantai_m2: luas, letak_alamat: kode.startsWith('4') ? 'Jl. Pemuda, Bogor' : ALAMAT, dokumen_tanggal: tgl, dokumen_nomor: `IMB/${tgl.slice(0, 4)}/${between(1000, 9999)}`, luas_tanah_m2: Math.round(luas / lantai * 1.4), status_tanah: 'Hak Milik Yayasan', tanah_aset_id: kode.startsWith('1.') ? ASET.tanahKampus.id : null, jenis_bangunan: 'permanen' } }, { saldoAwal: true });
      ASET['gedung' + kode + kl] = a;
    }
  });

  const OFFICE = [
    ['3.01.01', 'Meja kerja kayu jati', 1750000, [4, 12], 'Kayu', 'Lokal'], ['3.01.02', 'Kursi kerja putar', 950000, [6, 16], 'Besi dan busa', 'Chairman'], ['3.01.03', 'Meja dan kursi tamu', 7800000, [1, 1], 'Kayu', 'Lokal'],
    ['3.01.04', 'Komputer desktop', 9800000, [1, 1], 'Plastik', 'Lenovo ThinkCentre M70'], ['3.01.04', 'Laptop', 13500000, [1, 1], 'Logam', 'Asus ExpertBook B5'], ['3.01.06', 'Printer multifungsi', 4200000, [1, 1], 'Plastik', 'Epson L6290'],
    ['3.01.06', 'Lemari arsip besi', 3300000, [2, 4], 'Besi', 'Brother'], ['3.01.05', 'Telepon IP', 1350000, [2, 4], 'Plastik', 'Grandstream'], ['3.02.03', 'Pendingin ruangan 1,5 PK', 6400000, [1, 1], 'Logam', 'Daikin FTKC'],
    ['3.02.02', 'Kamera pengawas (CCTV)', 4600000, [1, 1], 'Logam', 'Hikvision'], ['3.02.01', 'Mesin penyedot debu', 2650000, [1, 1], 'Plastik', 'Krisbow'],
  ];
  const KELAS = [['3.03.01', 'Proyektor', 7200000, [1, 1], 'Plastik', 'Epson EB-X51'], ['3.03.02', 'Kursi kuliah lipat', 680000, [30, 45], 'Besi dan plastik', 'Chitose'], ['3.03.03', 'Papan tulis interaktif', 18500000, [1, 1], 'Logam', 'Hisense']];
  const genAset = async (t, kode, tahunDari, tahunSampai, faktor, opts) => {
    const list = OFFICE.slice(); if (rooms[kode].length >= 6) list.push(...KELAS);
    for (const [kl, nm, harga, [j1, j2], bahan, merk] of list) {
      const n = Math.max(1, Math.round(faktor * (kl === '3.01.04' ? between(3, 6) : kl === '3.03.01' ? 2 : 1)));
      for (let i = 0; i < n; i++) {
        if (rnd() > 0.85 && n > 1) continue;
        const th = between(tahunDari, tahunSampai); const tgl = ymd(th, between(1, 12), between(1, 28));
        const jumlah = between(j1, j2);
        const nmLengkap = jumlah > 1 ? `${nm} (${jumlah} ${K(kl).satuan})` : nm;
        const tua = th < 2019;
        await reg(t, kode, { klas: kl, nama: nmLengkap, tanggal: tgl, harga: round(harga * (0.85 + rnd() * 0.3), 50000) * jumlah, jumlah, kondisi: tua && rnd() < 0.3 ? 'rusak_ringan' : 'baik',
          detail: { merk_tipe: merk, bahan, nomor_pabrik: kl === '3.01.04' || kl === '3.01.06' ? 'SN' + between(100000, 999999) : null, ukuran_cc: kl === '3.02.03' ? '1,5 PK' : null } }, opts);
      }
    }
  };
  await db.tx(async t => {
    const F = { '0.00': 0.6, '1.01': 1.2, '1.02': 0.8, '1.03': 1, '1.04': 1, '1.05': 0.6, '1.06': 0.5, '1.07': 0.8, '1.08': 1.2, '1.09': 0.8, '1.10': 1.1, '1.11': 1.2, '1.12': 0.9, '1.13': 0.9, '1.14': 0.8, '2.01': 0.6, '3.01': 0.3, '3.02': 0.3, '4.01': 0.4 };
    for (const [kode, f] of Object.entries(F)) await genAset(t, kode, 2016, 2024, f, { saldoAwal: true });
    // aset khusus
    ASET.mobilRektor = await reg(t, '1.01', { klas: '3.06.02', nama: 'Mobil dinas Rektor', tanggal: '2019-03-18', harga: 398000000, masa: 96, pemakai: false, ruang: null,
      detail: { merk_tipe: 'Toyota Innova Reborn 2.4 V', ukuran_cc: '2393 cc', bahan: 'Logam', nomor_rangka: 'MHFJW8EM9K' + between(1000000, 9999999), nomor_mesin: '2GD' + between(1000000, 9999999), nomor_polisi: 'F 1' + between(100, 999) + ' UK', nomor_bpkb: 'P-0' + between(1000000, 9999999) } }, { saldoAwal: true });
    await reg(t, '1.02', { klas: '3.06.01', nama: 'Minibus operasional kampus', tanggal: '2018-09-03', harga: 520000000, masa: 96, pemakai: false, ruang: null,
      detail: { merk_tipe: 'Toyota HiAce Commuter', ukuran_cc: '2755 cc', bahan: 'Logam', nomor_rangka: 'JTFSS22P' + between(10000000, 99999999), nomor_mesin: '1GD' + between(1000000, 9999999), nomor_polisi: 'F 7' + between(100, 999) + ' UK', nomor_bpkb: 'O-0' + between(1000000, 9999999) } }, { saldoAwal: true });
    await reg(t, '1.02', { klas: '3.06.03', nama: 'Sepeda motor operasional', tanggal: '2021-02-15', harga: 24500000, masa: 48, pemakai: false, ruang: null,
      detail: { merk_tipe: 'Honda Vario 125', ukuran_cc: '125 cc', bahan: 'Logam', nomor_rangka: 'MH1JM31' + between(10000000, 99999999), nomor_mesin: 'JM31E' + between(1000000, 9999999), nomor_polisi: 'F 3' + between(1000, 9999) + ' UK', nomor_bpkb: 'Q-0' + between(1000000, 9999999) } }, { saldoAwal: true });
    await reg(t, '1.02', { klas: '3.07.01', nama: 'Jaringan serat optik antargedung', tanggal: '2020-07-20', harga: 685000000, masa: 96, pemakai: false, ruang: 1, detail: { merk_tipe: 'Cisco', bahan: 'Serat optik' } }, { saldoAwal: true });
    ASET.server = await reg(t, '1.04', { klas: '3.07.01', nama: 'Server pusat data (2 unit rak)', tanggal: '2022-01-17', harga: 742000000, jumlah: 2, ruang: 2, pemakai: false, detail: { merk_tipe: 'Dell PowerEdge R750', bahan: 'Logam', nomor_pabrik: 'SVC' + between(10000, 99999) } }, { saldoAwal: true });
    ASET.siakad = await reg(t, '1.04', { klas: '7.01.02', nama: 'Sistem Informasi Akademik (dikembangkan sendiri)', tanggal: '2022-08-31', harga: 465000000, masa: 48, pemakai: false, ruang: null,
      detail: { jenis: 'perangkat_lunak', penerbit: 'Tim pengembang BAPPSI', versi: '3.0', cara_perolehan: 'kembangkan_sendiri', lokasi_pasang: 'Pusat data BAPPSI' }, kaitan: [{ aset_berwujud_id: ASET.server.id, jenis_kaitan: 'terpasang_pada' }] }, { saldoAwal: true });
    ASET.antivirus = await reg(t, '1.04', { klas: '7.01.03', nama: 'Lisensi antivirus korporat 300 pengguna (3 tahun)', tanggal: '2024-02-01', harga: 96000000, masa: 36, pemakai: false, ruang: null, jumlah: 1,
      detail: { jenis: 'lisensi', penerbit: 'Vendor antivirus', versi: '2024', cara_perolehan: 'beli', nomor_lisensi: 'AV-CORP-' + between(100000, 999999), jumlah_pengguna: 300, berlaku_mulai: '2024-02-01', berlaku_sampai: '2027-01-31', lokasi_pasang: 'Seluruh komputer kantor' } }, { saldoAwal: true });
    ASET.lisensiKantor = await reg(t, '1.04', { klas: '7.01.03', nama: 'Lisensi perangkat lunak perkantoran 200 pengguna (3 tahun)', tanggal: '2024-08-01', harga: 186000000, masa: 36, pemakai: false, ruang: null,
      detail: { jenis: 'lisensi', penerbit: 'Vendor perangkat lunak perkantoran', versi: '2024', cara_perolehan: 'beli', nomor_lisensi: 'OFC-' + between(100000, 999999), jumlah_pengguna: 200, berlaku_mulai: '2024-08-01', berlaku_sampai: '2027-07-31', lokasi_pasang: 'Komputer staf' } }, { saldoAwal: true });
    // laboratorium dan perpustakaan
    for (let i = 0; i < 3; i++) await reg(t, '1.11', { klas: '3.05.01', nama: pick(['Mesin bubut CNC', 'Mesin frais', 'Mesin uji tarik', 'Mesin las inverter']), tanggal: ymd(between(2016, 2023), between(1, 12), 10), harga: round(between(85, 380) * 1000000, 1000000), masa: 192, ruang: 5, detail: { merk_tipe: pick(['Krisbow', 'Weldo', 'Proma']), bahan: 'Logam', nomor_pabrik: 'MC' + between(1000, 9999) } }, { saldoAwal: true });
    ASET.mesinRusak = await reg(t, '1.11', { klas: '3.05.01', nama: 'Mesin skrap lama', tanggal: '2016-02-11', harga: 64000000, masa: 192, ruang: 5, kondisi: 'rusak_berat', detail: { merk_tipe: 'Lokal', bahan: 'Logam' } }, { saldoAwal: true });
    for (let i = 0; i < 3; i++) await reg(t, '1.11', { klas: '3.05.02', nama: 'Komputer laboratorium (20 unit)', jumlah: 20, tanggal: ymd(2019 + i * 2, 8, 15), harga: 20 * round(between(8, 11) * 1000000, 50000), ruang: 4, detail: { merk_tipe: 'HP ProDesk 400', bahan: 'Plastik' } }, { saldoAwal: true });
    for (let i = 0; i < 3; i++) await reg(t, '1.13', { klas: '3.05.01', nama: pick(['Spektrofotometer UV-Vis', 'Timbangan analitik digital', 'Oven laboratorium', 'Lemari asam']), tanggal: ymd(between(2018, 2024), between(1, 12), 5), harga: round(between(35, 180) * 1000000, 500000), masa: 96, ruang: 5, detail: { merk_tipe: pick(['Shimadzu', 'Memmert', 'Ohaus']), bahan: 'Logam' } }, { saldoAwal: true });
    for (let i = 0; i < 2; i++) await reg(t, '1.05', { klas: '3.04.01', nama: pick(['Alat survei GPS geodetik', 'Kamera termal penelitian', 'Data logger lingkungan']), tanggal: ymd(between(2019, 2024), between(1, 12), 20), harga: round(between(45, 160) * 1000000, 500000), ruang: 1, detail: { merk_tipe: pick(['Trimble', 'FLIR', 'Hobo']), bahan: 'Logam' } }, { saldoAwal: true });
    const BUKU = [['Koleksi buku teks Ekonomi dan Bisnis', 420], ['Koleksi buku teks Hukum', 260], ['Koleksi buku teks Pendidikan', 380], ['Koleksi buku teks Teknik dan Sains', 340], ['Koleksi buku Agama Islam', 510], ['Koleksi buku Kesehatan', 220]];
    for (const [nm, n] of BUKU) {
      const th = between(2017, 2024);
      await reg(t, '1.07', { klas: '5.01.01', nama: `${nm} (pengadaan ${th})`, jumlah: n, tanggal: ymd(th, between(2, 11), 12), harga: n * round(between(95, 160) * 1000, 1000), masa: 48, ruang: 1, pemakai: false,
        detail: { judul_penulis: nm + ' (rincian judul di sistem perpustakaan)', spesifikasi_buku: 'Kertas', tahun_cetak: th } }, { saldoAwal: true });
    }
    await reg(t, '1.07', { klas: '5.03.01', nama: 'Naskah dan arsip pendirian Universitas', tanggal: '2005-01-10', harga: 150000000, ruang: 2, pemakai: false, detail: { asal_daerah: 'Bogor', pencipta: 'Pendiri Yayasan', spesifikasi_bahan: 'Kertas berbingkai' } }, { saldoAwal: true });
    await reg(t, '1.01', { klas: '5.02.01', nama: 'Kaligrafi ukir kayu ruang Rektor', tanggal: '2017-05-22', harga: 65000000, ruang: 0, pemakai: false, detail: { asal_daerah: 'Jepara', pencipta: 'Perajin Jepara', spesifikasi_bahan: 'Kayu jati' } }, { saldoAwal: true });
    ASET.soundMasjid = await reg(t, '3.01', { klas: '3.02.03', nama: 'Sistem tata suara masjid lama', tanggal: '2014-04-02', harga: 42000000, kondisi: 'rusak_ringan', ruang: 1, detail: { merk_tipe: 'TOA', bahan: 'Logam' } }, { saldoAwal: true });
  });

  console.log('4. Saldo awal penyusutan dan jurnal saldo awal');
  await db.tx(async t => {
    await P.saldoAwal(t, W(a10), '2024-12');
    // jurnal saldo awal per sub unit pada 31-12-2024
    const subs = c.units.filter(u => u.tingkat === 2);
    for (const u of subs) {
      const ag = await t.all(`SELECT k.kode, sum(a.harga_perolehan) h, sum(a.akumulasi_penyusutan) ak FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE a.lokasi_id=$1 GROUP BY k.kode`, [u.id]);
      const per = {};
      for (const r of ag) { const m = await ref.akunAset(K(r.kode)); per[m.akun_aset] = (per[m.akun_aset] || 0) + Number(r.h); if (m.akun_akumulasi) per[m.akun_akumulasi] = (per[m.akun_akumulasi] || 0) - Number(r.ak); }
      const bank = u.kode.startsWith('1.') ? between(800, 2400) * 1000000 : between(150, 600) * 1000000;
      const baris = [{ akun: '1-11-002', unit_id: u.id, debit: bank }, { akun: '1-11-001', unit_id: u.id, debit: between(5, 25) * 1000000 }];
      if (['fakultas', 'pascasarjana'].includes(u.jenis)) baris.push({ akun: '1-12-001', unit_id: u.id, debit: between(150, 600) * 1000000 });
      for (const [ak, v] of Object.entries(per)) baris.push(v >= 0 ? { akun: ak, unit_id: u.id, debit: v } : { akun: ak, unit_id: u.id, kredit: -v });
      if (u.kode === '1.02') baris.push({ akun: '2-21-001', unit_id: u.id, kredit: 1500000000 });
      const d = baris.reduce((s, b) => s + (b.debit || 0) - (b.kredit || 0), 0);
      baris.push({ akun: '3-11-001', unit_id: u.id, kredit: Math.round(d * 100) / 100 });
      await J.create(t, W(a10), { tanggal: '2024-12-31', jenis: 'saldo_awal', uraian: `Saldo awal ${u.kode} ${u.nama} per 31 Desember 2024`, baris, post: true, penyetuju_id: a16.id });
    }
  });

  console.log('5. Peristiwa 2025-2026 dan penyusutan bulanan');
  const FAK = ['1.08', '1.09', '1.10', '1.11', '1.12', '1.13', '1.14'];
  const operasional = async (t, y, m) => {
    const tgl = ymd(y, m, 25);
    for (const u of c.units.filter(x => x.tingkat === 2)) {
      const fak = FAK.includes(u.kode); const uika = u.kode.startsWith('1.');
      const pend = fak ? between(900, 1800) * 1000000 : uika ? 0 : between(20, 90) * 1000000;
      const gaji = fak ? Math.round(pend * 0.55 / 1e6) * 1e6 : uika ? between(250, 600) * 1000000 : between(15, 60) * 1000000;
      const umum = fak ? between(80, 220) * 1000000 : between(15, 80) * 1000000;
      const baris = [];
      if (pend) { baris.push({ akun: '1-11-002', unit_id: u.id, debit: pend }, { akun: fak ? '4-11-001' : '4-12-001', unit_id: u.id, kredit: pend }); }
      if (uika && !fak) { const dropping = gaji + umum; baris.push({ akun: '1-11-002', unit_id: u.id, debit: dropping }, { akun: '4-11-001', unit_id: u.id, kredit: dropping, uraian: 'Alokasi pendapatan universitas' }); }
      baris.push({ akun: '5-11-001', unit_id: u.id, debit: gaji }, { akun: '1-11-002', unit_id: u.id, kredit: gaji });
      baris.push({ akun: '5-31-001', unit_id: u.id, debit: umum }, { akun: '1-11-002', unit_id: u.id, kredit: umum });
      await J.create(t, W(a10), { tanggal: tgl, jenis: 'impor', kategori_arus: 'operasi', uraian: `Rekap pendapatan dan beban operasional ${u.kode} ${y}-${String(m).padStart(2, '0')}`, baris, post: true, penyetuju_id: a16.id });
    }
  };
  const penyusutanBulan = async (y, m) => {
    const per = `${y}-${String(m).padStart(2, '0')}`;
    await db.tx(async t => { await P.hitung(t, W(a10), per); await P.setujui(t, W(a16), per); });
  };
  const EV = {}; // 'YYYY-MM' -> [fn]
  const on = (per, fn) => (EV[per] = EV[per] || []).push(fn);

  // --- 2025 ---
  on('2025-01', async t => { for (const kode of ['1.08', '1.10', '1.13']) await genAset(t, kode, 2025, 2025, 0.25, {}); });
  on('2025-02', async t => {
    ASET.bdp = await reg(t, '1.11', { klas: '4.01.01', nama: 'Pembangunan Gedung Laboratorium Terpadu', tanggal: '2025-02-17', harga: 2500000000, pemakai: false, ruang: null,
      detail: { jenis_bangunan: 'P', bertingkat: true, beton: true, luas_lantai_m2: 1500, letak_alamat: ALAMAT, kontrak_tanggal: '2025-02-10', kontrak_nomor: 'SPK/FTS/2025/014', tanggal_mulai: '2025-02-17', status_tanah: 'Hak Milik Yayasan', tanah_aset_id: ASET.tanahKampus.id, nilai_kontrak: 8500000000, persen_fisik: 25 } });
  });
  on('2025-03', async t => {
    ASET.hibahLab = await reg(t, '1.13', { klas: '3.05.01', nama: 'Mikroskop binokuler riset (10 unit)', jumlah: 10, tanggal: '2025-03-12', harga: 285000000, sumber: 'hibah', pembatasan: 'dengan', pemberi: 'Program hibah peralatan laboratorium Kementerian', masa: 96, ruang: 5, dok: 'BAST-HIBAH/2025/031',
      detail: { merk_tipe: 'Olympus CX43', bahan: 'Logam' } });
    await reg(t, '1.08', { klas: '3.01.04', nama: 'Komputer desktop bantuan CSR (15 unit)', jumlah: 15, tanggal: '2025-03-20', harga: 142500000, sumber: 'hibah', pemberi: 'Bank mitra (CSR)', ruang: 2, dok: 'BAST-CSR/2025/007', detail: { merk_tipe: 'Acer Veriton', bahan: 'Plastik' } });
  });
  on('2025-04', async t => {
    await A.pengeluaran(t, W(byUnit['1.11'].a7), ASET.bdp.id, { uraian: 'Pembayaran termin II (persentase fisik 45%)', jumlah: 1700000000, tanggal: '2025-04-28', persen_fisik: 45, ...POST });
    await reg(t, '1.05', { klas: '3.04.01', nama: 'Peralatan riset energi terbarukan (kerja sama industri)', tanggal: '2025-04-15', harga: 168000000, sumber: 'kerja_sama', ruang: 1, dok: 'PKS/LPPM/2025/022', detail: { merk_tipe: 'Lucas-Nülle', bahan: 'Logam' } });
  });
  on('2025-05', async t => {
    const pro = await t.one("SELECT a.id FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE u.kode='1.08' AND k.kode='3.03.01' AND a.status='aktif' ORDER BY a.nomor_aset LIMIT 1");
    const m = await A.ajukanMutasi(t, W(byUnit['1.08'].a9[0]), pro.id, { unit_tujuan_id: U('1.09').id, ruangan_tujuan_id: rooms['1.09'][3].id, alasan: 'Fakultas Hukum kekurangan proyektor ruang kuliah; FEB memiliki cadangan', tanggal: '2025-05-06' });
    await A.setujuiMutasi(t, W(byUnit['1.08'].a5), m.id, true, 'Disetujui', '2025-05-08');
    await A.konfirmasiMutasi(t, W(byUnit['1.09'].a7), m.id, '2025-05-12', { ...POST, statusLabel: 'terpasang' });
    const kn = await A.ajukanKoreksi(t, W(byUnit['1.09'].a7), (await t.one("SELECT a.id FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE u.kode='1.09' AND k.kode='2.02.01'")).id,
      { arah: 'tambah', nilai: 145000000, alasan: 'Biaya perencanaan dan pengawasan gedung yang belum dikapitalisasi saat pencatatan awal', tanggal: '2025-05-20' });
    await A.putuskanKoreksi(t, W(a10), kn.id, true, 'Sesuai dokumen kontrak', POST);
  });
  on('2025-06', async t => {
    ASET.aula = await t.one("SELECT a.* FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE u.kode='1.02' AND k.kode='2.05.02'");
    const p = await L.ajukanPemanfaatan(t, W(byUnit['1.02'].a7), { aset_id: ASET.aula.id, jenis: 'sewa', mitra: 'PT Contoh Kreasi Acara', nilai: 240000000, mulai: '2025-07-01', berakhir: '2026-06-30', keterangan: 'Sewa auditorium untuk kegiatan akhir pekan', tanggal: '2025-06-02' });
    await L.putuskanPemanfaatan(t, W(a3), p.id, 'rekomendasi', true);
    await L.putuskanPemanfaatan(t, W(a1), p.id, 'persetujuan', true, { nomor_perjanjian: 'PKS/YPIKA/2025/041' });
    ASET.sewa = p;
    await A.pengeluaran(t, W(byUnit['1.08'].a7), ASET['gedung1.082.02.01'].id, { uraian: 'Pengecatan ulang dan perbaikan talang', jumlah: 38500000, tanggal: '2025-06-16', ...POST });
  });
  on('2025-07', async t => {
    await L.terimaPemanfaatan(t, W(a10), ASET.sewa.id, { jumlah: 60000000, tanggal: '2025-07-03', keterangan: 'Triwulan III 2025', ...POST });
    await A.pengeluaran(t, W(byUnit['1.11'].a7), ASET.bdp.id, { uraian: 'Pembayaran termin III (persentase fisik 70%)', jumlah: 2125000000, tanggal: '2025-07-21', persen_fisik: 70, ...POST });
    for (const kode of ['1.09', '1.12', '1.14']) await genAset(t, kode, 2025, 2025, 0.2, {});
  });
  on('2025-08', async t => {
    await A.pengeluaran(t, W(byUnit['1.08'].a7), ASET['gedung1.082.02.01'].id, { uraian: 'Renovasi dan penambahan lantai ruang kuliah', kategori: 'renovasi', jumlah: 1250000000, menambah_manfaat: true, tambah_masa_bulan: 60, tanggal: '2025-08-29', ...POST });
    ASET.statistik = await reg(t, '1.08', { klas: '7.01.01', nama: 'Perangkat lunak statistik lisensi tetap 25 pengguna', tanggal: '2025-08-11', harga: 87500000, masa: 48, pemakai: false, ruang: null,
      detail: { jenis: 'perangkat_lunak', penerbit: 'Vendor perangkat lunak statistik', versi: '30', cara_perolehan: 'beli', nomor_lisensi: 'STAT-' + between(100000, 999999), jumlah_pengguna: 25, lokasi_pasang: 'Laboratorium komputer FEB' },
      kaitan: [{ ruangan_id: rooms['1.08'][2].id, jenis_kaitan: 'dipakai_ruangan_unit' }] });
  });
  on('2025-09', async t => {
    const rusak = await t.all("SELECT a.id FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE u.kode='1.08' AND k.kode IN ('3.01.04','3.01.02') AND a.status='aktif' AND a.tahun_perolehan < 2019 ORDER BY a.tanggal_perolehan LIMIT 2");
    for (const r of rusak) await A.ubahKondisi(t, W(byUnit['1.08'].a7), r.id, 'rusak_berat', 'Tidak berfungsi, biaya perbaikan tidak ekonomis', '2025-09-02');
    ASET.uphFeb = await H.buatUsulan(t, W(byUnit['1.08'].a5), { unit_id: U('1.08').id, cara: 'penjualan', tanggal: '2025-09-10', aset_ids: rusak.map(r => r.id), alasan: 'Aset rusak berat dan tidak ekonomis diperbaiki (aset tetap tidak produktif)',
      kajian_legalitas: 'Aset milik Yayasan, tidak dalam sengketa, dokumen perolehan lengkap', kajian_ekonomis: 'Biaya perbaikan melebihi 60% harga baru; penjualan lebih menguntungkan' });
    await H.putuskan(t, W(a3), ASET.uphFeb.id, { keputusan: 'setuju', nomor_surat: 'REK/UIKA/IX/2025/118', catatan: 'Direkomendasikan', tanggal: '2025-09-18' });
    const kn = await A.ajukanKoreksi(t, W(byUnit['1.10'].a7), (await t.one("SELECT a.id FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE u.kode='1.10' AND k.kode='3.01.01' ORDER BY a.harga_perolehan DESC LIMIT 1")).id,
      { arah: 'kurang', nilai: 1200000, alasan: 'Salah input harga satuan pada pencatatan awal (faktur menunjukkan harga lebih rendah)', tanggal: '2025-09-24' });
    await A.putuskanKoreksi(t, W(a10), kn.id, true, 'Sesuai faktur', POST);
  });
  on('2025-10', async t => {
    await H.putuskan(t, W(a1), ASET.uphFeb.id, { keputusan: 'setuju', nomor_surat: 'SK/PENG-YPIKA/X/2025/031', catatan: 'Disetujui untuk dijual', tanggal: '2025-10-06' });
    for (const ua of await t.all('SELECT * FROM usulan_aset WHERE usulan_id=$1', [ASET.uphFeb.id])) await H.taksir(t, W(G.A12[0]), ASET.uphFeb.id, ua.aset_id, { rumus: 'kondisi_fisik', persen_kondisi: 10, tanggal: '2025-10-14' });
    await L.terimaPemanfaatan(t, W(a10), ASET.sewa.id, { jumlah: 60000000, tanggal: '2025-10-02', keterangan: 'Triwulan IV 2025', ...POST });
    const kom = await t.one("SELECT a.id FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE u.kode='1.11' AND k.kode='3.01.04' AND a.status='aktif' ORDER BY a.nomor_aset LIMIT 1");
    await A.reklasifikasi(t, W(byUnit['1.11'].a7), kom.id, K('3.05.02').id, { tanggal: '2025-10-20', alasan: 'Komputer dipindah fungsi menjadi komputer laboratorium', ...POST });
  });
  on('2025-11', async t => {
    for (const ua of await t.all('SELECT ua.*, p.taksiran FROM usulan_aset ua JOIN penaksiran_harga p ON p.usulan_id=ua.usulan_id AND p.aset_id=ua.aset_id WHERE ua.usulan_id=$1', [ASET.uphFeb.id]))
      await H.laksanakan(t, W(G.A13[0]), ASET.uphFeb.id, ua.aset_id, { nilai_realisasi: Math.ceil(Number(ua.taksiran) * 1.1 / 1000) * 1000, pihak_lain: 'CV Contoh Elektronik Bekas', tanggal: '2025-11-05' });
    await H.selesaikan(t, W(a3), ASET.uphFeb.id, { tanggal: '2025-11-10', nomor_surat: 'REK/UIKA/XI/2025/131', ...POST });
    // inventarisasi FEB
    const inv = await L.buatInventarisasi(t, W(a3), { nama: 'Inventarisasi Aset Tetap Fakultas Ekonomi dan Bisnis 2025', lingkup_unit_id: U('1.08').id, nomor_sk: 'SK/REK/UIKA/2025/207', tanggal_sk: '2025-10-28', penetap: 'rektor', tanggal_mulai: '2025-11-12', anggota: G.A11.map(u => u.id) });
    await L.mulaiInventarisasi(t, W(G.A11[0]), inv.id);
    const hs = await t.all('SELECT * FROM inventarisasi_hasil WHERE inventarisasi_id=$1 ORDER BY nomor_aset', [inv.id]);
    for (const [i, h] of hs.entries()) {
      const d = { dipindai: rnd() < 0.85 };
      if (i === 3) d.ruangan_temuan_id = rooms['1.08'].find(r => r.id !== h.ruangan_tercatat_id).id;
      if (i === 7) d.kondisi_temuan = 'rusak_ringan';
      await L.periksa(t, W(pick(G.A11)), h.id, d);
    }
    await L.temuanBaru(t, W(G.A11[1]), inv.id, { uraian_temuan: 'Dispenser air panas-dingin tanpa label (belum tercatat)', ruangan_temuan_id: rooms['1.08'][2].id, kondisi_temuan: 'baik', catatan: 'Diduga pembelian 2023 di bawah batas kapitalisasi; perlu diperiksa' });
    for (const g of G.A11) await L.tandatanganTim(t, W(g), inv.id);
    await L.sahkanInventarisasi(t, W(byUnit['1.08'].a5), inv.id, '2025-11-28');
  });
  on('2025-12', async t => {
    await A.pengeluaran(t, W(byUnit['1.11'].a7), ASET.bdp.id, { uraian: 'Pembayaran termin IV (persentase fisik 90%)', jumlah: 1530000000, tanggal: '2025-12-15', persen_fisik: 90, ...POST });
    // pelepasan pembatasan hibah terikat sebesar penyusutan 2025
    const s = await t.one("SELECT sum(d.beban) b FROM penyusutan_detail d JOIN penyusutan_periode p ON p.id=d.periode_id WHERE d.aset_id=$1 AND p.periode LIKE '2025-%'", [ASET.hibahLab.id]);
    const v = Math.round(Number(s.b || 0));
    await J.create(t, W(a10), { tanggal: '2025-12-31', aturan: 'J-10', uraian: 'Pelepasan pembatasan hibah mikroskop sebesar penyusutan 2025', rujukan_tabel: 'sumbangan_terikat', baris: [{ akun: '3-12-001', unit_id: U('1.13').id, debit: v }, { akun: '3-11-001', unit_id: U('1.13').id, kredit: v }], post: true, penyetuju_id: a16.id });
    await t.query('UPDATE sumbangan_terikat SET dilepas = dilepas + $2 WHERE aset_id = $1', [ASET.hibahLab.id, v]);
  });
  // --- 2026 ---
  on('2026-01', async t => {
    await L.terimaPemanfaatan(t, W(a10), ASET.sewa.id, { jumlah: 60000000, tanggal: '2026-01-05', keterangan: 'Triwulan I 2026', ...POST });
    for (const kode of ['1.01', '1.03', '1.04', '1.06', '2.01']) await genAset(t, kode, 2026, 2026, 0.2, {});
  });
  on('2026-02', async t => {
    await A.pengeluaran(t, W(byUnit['1.11'].a7), ASET.bdp.id, { uraian: 'Pembayaran termin akhir (persentase fisik 100%)', jumlah: 645000000, tanggal: '2026-02-09', persen_fisik: 100, ...POST });
    await A.reklasifikasi(t, W(byUnit['1.11'].a7), ASET.bdp.id, K('2.03.01').id, { tanggal: '2026-02-20', alasan: 'Pekerjaan selesai 100% dan serah terima (BAST/FTS/2026/005)', masa_manfaat_bulan: 240,
      detail: { bertingkat: true, beton: true, jumlah_lantai: 3, luas_lantai_m2: 1500, letak_alamat: ALAMAT, dokumen_tanggal: '2026-02-20', dokumen_nomor: 'PBG/2025/7711', status_tanah: 'Hak Milik Yayasan', tanah_aset_id: ASET.tanahKampus.id, jenis_bangunan: 'permanen' }, ...POST });
    const lap = await t.one("SELECT a.id, a.nama FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE u.kode='1.10' AND k.kode='3.01.04' AND a.nama='Laptop' AND a.status='aktif' LIMIT 1");
    if (lap) {
      const up = await H.buatUsulan(t, W(byUnit['1.10'].a7), { unit_id: U('1.10').id, cara: 'hilang', tanggal: '2026-02-03', aset_ids: [lap.id], alasan: 'Laptop hilang saat kegiatan di luar kampus; surat keterangan hilang dari Kepolisian No. SKH/112/I/2026 dan surat pernyataan penanggung jawab terlampir' });
      await H.putuskan(t, W(a3), up.id, { keputusan: 'setuju', tanggal: '2026-02-10', catatan: 'Direkomendasikan' });
      await H.putuskan(t, W(a1), up.id, { keputusan: 'setuju', nomor_surat: 'SK/PENG-YPIKA/II/2026/006', tanggal: '2026-02-16' });
      await H.laksanakan(t, W(G.A13[0]), up.id, lap.id, { nilai_realisasi: 0, tanggal: '2026-02-23', keterangan: 'Dihapus atas dasar keputusan Pengurus' });
      await H.selesaikan(t, W(G.A13[0]), up.id, { tanggal: '2026-02-23', ...POST });
    }
  });
  on('2026-03', async t => {
    const kom = await t.one("SELECT a.id FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE u.kode='1.04' AND k.kode='3.01.04' AND a.status='aktif' ORDER BY a.nomor_aset DESC LIMIT 1");
    const m = await A.ajukanMutasi(t, W(byUnit['1.04'].a7), kom.id, { unit_tujuan_id: U('1.07').id, ruangan_tujuan_id: rooms['1.07'][1].id, alasan: 'Komputer untuk layanan katalog daring perpustakaan', tanggal: '2026-03-02' });
    await A.setujuiMutasi(t, W(byUnit['1.04'].a5), m.id, true, null, '2026-03-04');
    await A.konfirmasiMutasi(t, W(byUnit['1.07'].a7), m.id, '2026-03-09', { ...POST, statusLabel: 'terpasang' });
    ASET.appAset = await reg(t, '1.04', { klas: '7.04.01', nama: 'Pengembangan Aplikasi Pengelolaan Aset Tetap YPIKA (dalam pengerjaan)', tanggal: '2026-03-16', harga: 120000000, pemakai: false, ruang: null,
      detail: { jenis: 'perangkat_lunak', penerbit: 'Tim pengembang BAPPSI', versi: '1.0-beta', cara_perolehan: 'kembangkan_sendiri', lokasi_pasang: 'Pusat data BAPPSI' }, kaitan: [{ aset_berwujud_id: ASET.server.id }] });
  });
  on('2026-04', async t => {
    await L.terimaPemanfaatan(t, W(a10), ASET.sewa.id, { jumlah: 60000000, tanggal: '2026-04-02', keterangan: 'Triwulan II 2026', ...POST });
    const up = await H.buatUsulan(t, W(byUnit['1.01'].a5), { unit_id: U('1.01').id, cara: 'penjualan', tanggal: '2026-04-06', aset_ids: [ASET.mobilRektor.id], alasan: 'Kendaraan dinas berusia tujuh tahun; biaya pemeliharaan tinggi dan akan diganti',
      kajian_legalitas: 'BPKB tersimpan di Pengurus Yayasan; pajak kendaraan lunas', kajian_ekonomis: 'Nilai jual masih tinggi; menjual sekarang lebih menguntungkan dibanding pemeliharaan' });
    await H.putuskan(t, W(a3), up.id, { keputusan: 'setuju', tanggal: '2026-04-09' });
    await H.putuskan(t, W(a1), up.id, { keputusan: 'setuju', nomor_surat: 'SK/PENG-YPIKA/IV/2026/014', tanggal: '2026-04-15' });
    await H.taksir(t, W(G.A12[0]), up.id, ASET.mobilRektor.id, { rumus: 'kendaraan', harga_pasar: 255000000, persen_kondisi: 80, tanggal: '2026-04-20' });
    await H.laksanakan(t, W(G.A13[0]), up.id, ASET.mobilRektor.id, { nilai_realisasi: 192000000, pihak_lain: 'Pembeli lelang (perorangan)', tanggal: '2026-04-28', keterangan: 'Lelang terbuka' });
    await H.selesaikan(t, W(a3), up.id, { tanggal: '2026-04-30', nomor_surat: 'REK/UIKA/IV/2026/052', ...POST });
  });
  on('2026-05', async t => {
    await reg(t, '1.01', { klas: '3.06.02', nama: 'Mobil dinas Rektor (pengganti)', tanggal: '2026-05-11', harga: 465000000, masa: 96, pemakai: false, ruang: null,
      detail: { merk_tipe: 'Toyota Innova Zenix 2.0 Q HV', ukuran_cc: '1987 cc', bahan: 'Logam', nomor_rangka: 'MHFAB8GS' + between(1000000, 9999999), nomor_mesin: 'M20A' + between(100000, 999999), nomor_polisi: 'F 1' + between(100, 999) + ' UK', nomor_bpkb: 'S-0' + between(1000000, 9999999) } });
    const up = await H.buatUsulan(t, W(byUnit['3.01'].a5), { unit_id: U('3.01').id, cara: 'hibah', tanggal: '2026-05-04', aset_ids: [ASET.soundMasjid.id], alasan: 'Tata suara lama diganti; dihibahkan ke musala warga sekitar yang lebih membutuhkan',
      kajian_legalitas: 'Aset milik Yayasan; tidak ada keberatan', kajian_ekonomis: 'Nilai buku kecil; manfaat sosial lebih besar' });
    await H.putuskan(t, W(a1), up.id, { keputusan: 'setuju', nomor_surat: 'SK/PENG-YPIKA/V/2026/019', tanggal: '2026-05-12' });
    await H.laksanakan(t, W(G.A13[1]), up.id, ASET.soundMasjid.id, { nilai_realisasi: 0, pihak_lain: 'Musala Al Ikhlas, Kedung Badak', tanggal: '2026-05-20' });
    await H.selesaikan(t, W(a1), up.id, { tanggal: '2026-05-22', ...POST });
    await reg(t, '3.01', { klas: '3.02.03', nama: 'Sistem tata suara masjid baru', tanggal: '2026-05-18', harga: 68500000, ruang: 1, detail: { merk_tipe: 'TOA ZA-2240', bahan: 'Logam' } });
  });
  on('2026-06', async t => {
    await A.pengeluaran(t, W(byUnit['1.04'].a7), ASET.appAset.id, { uraian: 'Pembayaran tahap pengembangan modul laporan', jumlah: 95000000, tanggal: '2026-06-15', ...POST });
    await L.akhiriPemanfaatan(t, W(byUnit['1.02'].a7), ASET.sewa.id);
  });
  on('2026-07', async t => { for (const kode of ['1.11', '1.12', '1.13']) await genAset(t, kode, 2026, 2026, 0.2, {}); });
  on('2026-08', async t => {
    const up = await H.buatUsulan(t, W(byUnit['1.11'].a5), { unit_id: U('1.11').id, cara: 'pemusnahan', tanggal: '2026-08-12', aset_ids: [ASET.mesinRusak.id], alasan: 'Mesin skrap rusak berat, suku cadang tidak tersedia; akan dijual sebagai besi tua setelah persetujuan' });
    await H.putuskan(t, W(a3), up.id, { keputusan: 'setuju', tanggal: '2026-08-19', catatan: 'Direkomendasikan; menunggu keputusan Pengurus' });
  });
  on('2026-09', async t => {
    ASET.bdpAsrama = await reg(t, '2.01', { klas: '4.01.01', nama: 'Pembangunan Asrama Santri Putri', tanggal: '2026-09-07', harga: 960000000, pemakai: false, ruang: null, dok: 'BAP-TERMIN/ULA/2026/01',
      detail: { jenis_bangunan: 'P', bertingkat: true, beton: true, luas_lantai_m2: 640, letak_alamat: 'Kompleks Pesantren Ulil Albab, Bogor', kontrak_tanggal: '2026-09-01', kontrak_nomor: 'SPK/ULA/2026/003', tanggal_mulai: '2026-09-07', status_tanah: 'Hak Milik Yayasan', tanah_aset_id: ASET.tanahPesantren.id, nilai_kontrak: 3200000000, persen_fisik: 30 } });
  });
  on('2026-11', async t => {
    await A.pengeluaran(t, W(byUnit['2.01'].a7), ASET.bdpAsrama.id, { uraian: 'Pembayaran termin II (persentase fisik 55%)', jumlah: 800000000, tanggal: '2026-11-16', persen_fisik: 55, ...POST });
  });
  on('2026-10', async t => {
    ASET.hakCipta = await reg(t, '1.05', { klas: '7.02.01', nama: 'Hak cipta modul pelatihan kewirausahaan digital', tanggal: '2026-10-07', harga: 7500000, masa: 60, pemakai: false, ruang: null,
      detail: { jenis: 'hak_cipta', penerbit: 'LPPM UIKA', versi: '1', cara_perolehan: 'kembangkan_sendiri', nomor_lisensi: 'EC00202' + between(100000, 999999), lokasi_pasang: 'Repositori LPPM' } });
  });
  on('2026-11', async t => { for (const kode of ['1.08', '1.14']) await genAset(t, kode, 2026, 2026, 0.15, { label: 'belum_cetak' }); });

  for (let y = 2025; y <= 2026; y++) {
    for (let m = 1; m <= 12; m++) {
      const per = `${y}-${String(m).padStart(2, '0')}`;
      if (per > '2026-11') break;
      await db.tx(async t => {
        for (const fn of EV[per] || []) await fn(t);
        await operasional(t, y, m);
      });
      await penyusutanBulan(y, m);
      process.stdout.write(per + ' ');
    }
  }
  console.log();

  console.log('6. Laporan semester/tahunan, rekonsiliasi, anggaran, label, DIR');
  const subs = c.units.filter(u => u.tingkat === 2);
  const late = new Set(['1.13', '2.01']);
  for (const [jenis, tahun, kirim, terima] of [['semester_1', 2025, '2025-07-08', true], ['semester_2', 2025, '2026-01-09', true], ['tahunan', 2025, '2026-01-09', true], ['semester_1', 2026, '2026-07-09', false]]) {
    await db.tx(async t => {
      for (const u of subs) {
        const b = byUnit[u.kode];
        const l = await L.susunLaporan(t, W(b.a7), jenis, u.id, tahun);
        await L.sahkanLaporan(t, W(u.kode.startsWith('1.') && !FAK.includes(u.kode) ? a4 : b.a5), l.id);
        const tglKirim = late.has(u.kode) && jenis !== 'semester_1' ? kirim.slice(0, 8) + '14' : kirim;
        await L.kirimLaporan(t, W(u.kode.startsWith('1.') ? a6 : b.a7), l.id, tglKirim);
        if (terima) await L.terimaLaporan(t, W(a1), l.id);
      }
    });
  }
  await db.tx(async t => {
    for (const [tahun, smt] of [[2025, 1], [2025, 2], [2026, 1]]) {
      for (const u of subs) {
        const r = await L.buatRekonsiliasi(t, W(a10), u.id, tahun, smt);
        await L.tandatanganRekonsiliasi(t, W(byUnit[u.kode].a7), r.id, 'aset', Number(r.selisih) > 0.5 ? 'Selisih ditelusuri' : null);
        await L.tandatanganRekonsiliasi(t, W(a16), r.id, 'akuntansi');
      }
    }
    for (const tahun of [2025, 2026]) {
      for (const u of subs.filter(x => x.kode.startsWith('1.'))) {
        const fak = FAK.includes(u.kode);
        const ang = [['4-11-001', fak ? 15000 : 4000], ['5-11-001', fak ? 8200 : 3600], ['5-31-001', fak ? 1800 : 600], ['5-12-001', 150], ['1-23-001', fak ? 450 : 250]];
        for (const [ak, v] of ang) await t.query('INSERT INTO anggaran (tahun, unit_id, akun_kode, jumlah, dibuat_oleh) VALUES ($1,$2,$3,$4,$5)', [tahun, u.id, ak, v * 1000000 * (tahun === 2026 ? 1.06 : 1), a10.id]);
      }
    }
    // label: sebagian aset 2026 tercetak tetapi belum terpasang
    await t.query("UPDATE label_aset SET status='terpasang', dipasang_pada=dibuat_pada::date, dicetak_pada=dibuat_pada WHERE status='belum_cetak' AND dibuat_pada < '2026-07-01'");
    await t.query("UPDATE label_aset l SET status='terpasang', dipasang_pada=a.tanggal_perolehan + 7, dicetak_pada=a.tanggal_perolehan + 3 FROM aset a WHERE a.id=l.aset_id AND l.status='belum_cetak' AND a.tanggal_perolehan < '2026-07-01'");
    await t.query("UPDATE label_aset l SET status='tercetak', dicetak_pada=a.tanggal_perolehan + 5 FROM aset a WHERE a.id=l.aset_id AND l.status='belum_cetak' AND a.tanggal_perolehan BETWEEN '2026-07-01' AND '2026-10-31'");
    for (const kode of ['1.08', '1.09', '1.11', '1.07', '3.01']) {
      for (const r of rooms[kode].slice(0, 3)) {
        const d = await L.buatDir(t, W(byUnit[kode].a7), r.id, '2026-07-15');
        await L.tandatanganiDir(t, W(byUnit[kode].a7), d.id);
      }
    }
    await t.query("UPDATE periode_akuntansi SET status='terkunci', dikunci_oleh=$1, dikunci_pada=now() WHERE kode <= '2026-06'", [a16.id]);
  });

  console.log('7. Contoh pekerjaan yang masih berjalan');
  await db.tx(async t => {
    // inventarisasi FTS berjalan
    const inv = await L.buatInventarisasi(t, W(a3), { nama: 'Inventarisasi Aset Tetap Fakultas Teknik dan Sains 2026', lingkup_unit_id: U('1.11').id, nomor_sk: 'SK/REK/UIKA/2026/188', tanggal_sk: '2026-11-02', penetap: 'rektor', tanggal_mulai: '2026-11-16', anggota: G.A11.map(u => u.id) });
    await L.mulaiInventarisasi(t, W(G.A11[0]), inv.id);
    const hs = await t.all('SELECT * FROM inventarisasi_hasil WHERE inventarisasi_id=$1 ORDER BY nomor_aset LIMIT 12', [inv.id]);
    for (const h of hs) await L.periksa(t, W(G.A11[0]), h.id, { dipindai: true });
    // aset baru Desember dengan jurnal menunggu posting, mutasi menunggu persetujuan, koreksi menunggu
    await reg(t, '1.12', { klas: '3.03.01', nama: 'Proyektor ruang kuliah', tanggal: '2026-12-02', harga: 7650000, ruang: 3, detail: { merk_tipe: 'Epson EB-E01', bahan: 'Plastik' } }, { oleh: byUnit['1.12'].a7 });
    const k2 = await t.one("SELECT a.id FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE u.kode='1.10' AND k.kode='3.01.06' AND a.status='aktif' LIMIT 1");
    const m = await A.ajukanMutasi(t, W(byUnit['1.10'].a9[1]), k2.id, { unit_tujuan_id: U('1.12').id, alasan: 'Dipinjamkan permanen untuk ruang dosen FAI', tanggal: '2026-12-01' });
    const kr = await t.one("SELECT a.id FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id WHERE u.kode='1.13' AND k.kode='3.02.03' AND a.status='aktif' LIMIT 1");
    if (kr) await A.ajukanKoreksi(t, W(byUnit['1.13'].a7), kr.id, { arah: 'tambah', nilai: 850000, alasan: 'Biaya instalasi pendingin ruangan belum dikapitalisasi', tanggal: '2026-12-03' });
    await L.ajukanKebutuhan(t, W(byUnit['1.11'].a9[1]), { unit_id: U('1.11').id, unit_pemakai_id: byUnit['1.11'].a9[1].unit_id, tahun_anggaran: 2027, klasifikasi_id: K('3.05.02').id, uraian: 'Komputer laboratorium pemrograman', spesifikasi: 'Prosesor 8 inti, RAM 16 GB, SSD 512 GB', jumlah: 30, harga_satuan: 11500000, alasan: 'Penambahan kelas praktikum', tanggal: '2026-11-20' });
    const kb = await L.ajukanKebutuhan(t, W(byUnit['1.08'].a9[0]), { unit_id: U('1.08').id, tahun_anggaran: 2027, klasifikasi_id: K('3.03.01').id, uraian: 'Proyektor ruang kuliah', jumlah: 6, harga_satuan: 7500000, alasan: 'Mengganti proyektor yang dimutasi dan rusak', tanggal: '2026-10-14' });
    await L.putuskanKebutuhan(t, W(a4), kb.id, 'disetujui', 'Masuk usulan anggaran 2027');
    await J.create(t, W(a10), { tanggal: '2026-11-30', jenis: 'manual', uraian: 'Penyesuaian beban listrik November 2026 yang belum ditagihkan', kategori_arus: 'operasi', baris: [{ akun: '5-31-001', unit_id: U('1.02').id, debit: 48500000 }, { akun: '2-11-002', unit_id: U('1.02').id, kredit: 48500000 }] });
    // sesi Masuk sebagai contoh
    const s = await t.one("INSERT INTO sesi_masuk_sebagai (admin_id, pengguna_target_id, alasan, mulai, selesai, batas_waktu, alamat_ip, status) VALUES ($1,$2,'Membantu Kepala TU FH memperbaiki data ruangan aset', '2026-11-18 09:10+07', '2026-11-18 09:25+07', '2026-11-18 10:10+07', '127.0.0.1', 'selesai') RETURNING id", [admin.id, byUnit['1.09'].a7.id]);
    await require('../src/core/audit').log(t, { pelaku_id: admin.id, atas_nama_id: byUnit['1.09'].a7.id, peran_kode: 'A7, A8', ip: '127.0.0.1', sesi_masuk_sebagai_id: s.id }, 'masuk_sebagai', 'pengguna', byUnit['1.09'].a7.id, 'Contoh: Administrator masuk sebagai Kepala TU FH', null, null);
  });

  const n = await db.one("SELECT (SELECT count(*) FROM aset) aset, (SELECT count(*) FROM pengguna) pengguna, (SELECT count(*) FROM jurnal) jurnal, (SELECT count(*) FROM log_audit) audit, (SELECT count(*) FROM transaksi_aset) tx");
  console.log('Selesai:', n);
  console.log('Kata sandi semua akun contoh:', PASSWORD);
}

main().then(() => db.pool.end()).catch(e => { console.error('GAGAL:', e.stack || e.message, e.detail || ''); db.pool.end(); process.exit(1); });
