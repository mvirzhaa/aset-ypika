'use strict';
/*
 * Uji alur lewat HTTP (mengubah data; jalankan pada basis data uji, lalu ulangi setup + seed):
 * registrasi, batas kapitalisasi, kondisi, pemeliharaan, koreksi, mutasi tiga pihak, label, penghapusan,
 * jurnal manual dan pemisahan tugas, Masuk sebagai, inventarisasi, penyusutan, periode terkunci, pengguna baru, log audit.
 */
const http = require('http');
const db = require('../src/db');
const BASE = process.env.BASE || 'http://localhost:3000';
const PW = 'Aset2026!';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  GAGAL:', m); } else console.log('  ok:', m); };

function req(method, path, cookie, body) {
  return new Promise((resolve, reject) => {
    let data = null;
    if (body) { const u = new URLSearchParams(); for (const [k, v] of Object.entries(body)) for (const x of [].concat(v)) u.append(k, x == null ? '' : x); data = u.toString(); }
    const r = http.request(new URL(path, BASE), { method, headers: { cookie: cookie || '', ...(data ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(data) } : {}) } }, res => {
      const c = []; res.on('data', x => c.push(x)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c).toString() }));
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}
class Agent {
  constructor() { this.cookie = ''; }
  take(r) { const sc = r.headers['set-cookie']; if (sc) this.cookie = sc.map(c => c.split(';')[0]).join('; '); const m = r.body.match(/name="_csrf" value="([^"]+)"/); if (m) this.csrf = m[1]; return r; }
  async get(p) { return this.take(await req('GET', p, this.cookie)); }
  async post(p, b) { const r = this.take(await req('POST', p, this.cookie, { _csrf: this.csrf, ...b })); this.last = r; if (r.status === 303) { const g = await this.get(r.headers.location); r.next = g; r.flash = (g.body.match(/class="flash (\w+)">([^<]*)/) || []).slice(1).join(': '); } return r; }
  async login(email, pw = PW) { await this.get('/masuk'); const r = this.take(await req('POST', '/masuk', this.cookie, { _csrf: this.csrf, email, password: pw })); await this.get(r.headers.location || '/'); return r; }
}
const one = (s, p) => db.one(s, p);

(async () => {
  const tu = new Agent(); await tu.login('tu.feb@uika-bogor.ac.id');
  const klas = await one("SELECT id FROM klasifikasi_aset WHERE kode='3.01.04'"); const feb = await one("SELECT id FROM unit_kerja WHERE kode='1.08'");
  console.log('1. Registrasi aset');
  await tu.get(`/aset/baru?klas=${klas.id}&lokasi=${feb.id}`);
  let r = await tu.post('/aset', { lokasi_id: feb.id, klasifikasi_id: klas.id, nama: 'Laptop uji alur', jumlah: '1', satuan: 'unit', tanggal_perolehan: '2026-12-01', sumber_perolehan: 'pengadaan', cara_bayar: 'tunai', pembatasan: 'tanpa', harga_perolehan: '15000000', kelompok_harta_id: '1', masa_manfaat_bulan: '48', nilai_sisa: '0', kondisi: 'baik', dasar_dokumen: 'BAST/UJI/1', 'detail[merk_tipe]': 'Merk Uji', 'detail[nomor_pabrik]': 'SN-UJI-1' });
  const asetId = (r.headers.location || '').split('/').pop();
  const a = await one('SELECT * FROM aset WHERE id=$1', [asetId]);
  ok(a && /^1\.08\.2026\.30104\.\d{3}$/.test(a.nomor_aset), 'nomor aset terbit ' + (a && a.nomor_aset));
  ok(await one("SELECT 1 FROM jurnal WHERE rujukan_id=$1 AND aturan_kode='J-01' AND status='menunggu'", [asetId]), 'jurnal J-01 menunggu posting');
  ok(await one("SELECT 1 FROM label_aset WHERE aset_id=$1 AND status='belum_cetak'", [asetId]), 'label belum cetak dibuat');
  r = await tu.post('/aset', { lokasi_id: feb.id, klasifikasi_id: klas.id, nama: 'Mouse', tanggal_perolehan: '2026-12-01', harga_perolehan: '150000', masa_manfaat_bulan: '48', dasar_dokumen: 'x' });
  ok(/batas kapitalisasi/.test(r.flash || ''), 'di bawah batas kapitalisasi ditolak');
  console.log('2. Kondisi, pemeliharaan, koreksi');
  r = await tu.post(`/aset/${asetId}/kondisi`, { kondisi: 'rusak_ringan', tanggal: '2026-12-03', catatan: 'uji' }); ok((await one('SELECT kondisi FROM aset WHERE id=$1', [asetId])).kondisi === 'rusak_ringan', 'kondisi berubah');
  r = await tu.post(`/aset/${asetId}/pengeluaran`, { uraian: 'Ganti baterai', jumlah: '450000', tanggal: '2026-12-03', menambah_manfaat: 'false', kategori: 'pemeliharaan' });
  ok(/beban pemeliharaan/.test(r.flash), 'pemeliharaan dibebankan');
  r = await tu.post(`/aset/${asetId}/koreksi`, { arah: 'tambah', nilai: '500000', tanggal: '2026-12-04', alasan: 'Biaya instalasi belum termasuk' });
  const kor = await one("SELECT id FROM koreksi_nilai WHERE aset_id=$1 AND status='diajukan'", [asetId]); ok(kor, 'koreksi diajukan');
  const ak = new Agent(); await ak.login('akuntansi@ypika.or.id');
  r = await ak.post(`/koreksi/${kor.id}`, { keputusan: 'setuju' }); ok(Number((await one('SELECT harga_perolehan FROM aset WHERE id=$1', [asetId])).harga_perolehan) === 15500000, 'koreksi disetujui menambah nilai');
  console.log('3. Mutasi tiga pihak');
  await tu.get('/aset/' + asetId);
  r = await tu.post(`/aset/${asetId}/mutasi`, { unit_tujuan_id: (await one("SELECT id FROM unit_kerja WHERE kode='1.09'")).id, tanggal: '2026-12-04', alasan: 'Uji mutasi' });
  const mut = await one("SELECT id FROM mutasi_aset WHERE aset_id=$1 AND status='diajukan'", [asetId]); ok(mut, 'mutasi diajukan');
  const tufh = new Agent(); await tufh.login('tu.fh@uika-bogor.ac.id');
  r = await tufh.post(`/mutasi/${mut.id}/konfirmasi`, { tanggal: '2026-12-05' }); ok(r.status === 303 && /belum disetujui/.test(r.flash), 'unit tujuan tidak bisa konfirmasi sebelum disetujui');
  const dek = new Agent(); await dek.login('dekan.feb@uika-bogor.ac.id');
  r = await dek.post(`/mutasi/${mut.id}/putuskan`, { keputusan: 'setuju' });
  r = await tufh.post(`/mutasi/${mut.id}/konfirmasi`, { tanggal: '2026-12-05' });
  const a2 = await one('SELECT * FROM aset WHERE id=$1', [asetId]); ok(a2.nomor_aset.startsWith('1.09.2026.30104.'), 'nomor baru di lokasi tujuan ' + a2.nomor_aset);
  ok(await one('SELECT 1 FROM riwayat_nomor WHERE aset_id=$1 AND nomor_lama=$2', [asetId, a.nomor_aset]), 'nomor lama menjadi alias');
  r = await tu.get('/aset/' + asetId); ok(r.status === 403, 'pengelola unit asal tidak lagi mengakses aset');
  const lab = await one("SELECT id FROM label_aset WHERE aset_id=$1 AND status='belum_cetak'", [asetId]);
  r = await tufh.get(`/label/cetak?aset=${asetId}`); ok(r.status === 200 && r.body.includes('class="lbl"'), 'cetak label');
  r = await tufh.post(`/label/${lab.id}/status`, { status: 'terpasang' }); ok((await one('SELECT status FROM label_aset WHERE id=$1', [lab.id])).status === 'terpasang', 'label terpasang');
  console.log('4. Penghapusan (lanjutan usulan yang menunggu Pengurus)');
  const uph = await one("SELECT id FROM usulan_penghapusan WHERE status='direkomendasi'");
  const ket = new Agent(); await ket.login('ketua.pengurus@ypika.or.id');
  r = await ket.post(`/penghapusan/${uph.id}/putuskan`, { keputusan: 'setuju', nomor_surat: 'SK/UJI/1', tanggal: '2026-12-05' });
  ok((await one('SELECT status FROM usulan_penghapusan WHERE id=$1', [uph.id])).status === 'disetujui', 'keputusan pengurus');
  const ph = new Agent(); await ph.login('penghapusan1@uika-bogor.ac.id');
  const ua = await one('SELECT aset_id FROM usulan_aset WHERE usulan_id=$1', [uph.id]);
  r = await ph.post(`/penghapusan/${uph.id}/laksanakan/${ua.aset_id}`, { nilai_realisasi: '0', tanggal: '2026-12-06', keterangan: 'Dimusnahkan' });
  r = await ph.post(`/penghapusan/${uph.id}/selesaikan`, { tanggal: '2026-12-06' });
  ok((await one('SELECT status FROM aset WHERE id=$1', [ua.aset_id])).status === 'dihapus', 'aset dihapus, berita acara: ' + (await one('SELECT nomor_berita_acara FROM usulan_penghapusan WHERE id=$1', [uph.id])).nomor_berita_acara);
  console.log('5. Jurnal manual dan pemisahan tugas');
  const u102 = await one("SELECT id FROM unit_kerja WHERE kode='1.02'");
  r = await ak.post('/akuntansi/jurnal', { tanggal: '2026-12-05', jenis: 'manual', uraian: 'Uji jurnal manual', kategori_arus: 'operasi', akun: ['5-31-001', '1-11-002'], unit_id: [u102.id, u102.id], debit: ['1000000', ''], kredit: ['', '1000000'], ket: ['', ''] });
  const jm = await one("SELECT id FROM jurnal WHERE uraian='Uji jurnal manual'"); ok(jm, 'jurnal manual tersimpan');
  r = await ak.post(`/akuntansi/jurnal/${jm.id}/posting`, {}); ok(r.status === 403 || /memerlukan|tidak/.test(r.flash || '') || (await one('SELECT status FROM jurnal WHERE id=$1', [jm.id])).status === 'menunggu', 'A10 tidak dapat memposting');
  const ka = new Agent(); await ka.login('kepala.akuntansi@ypika.or.id');
  r = await ka.post(`/akuntansi/jurnal/${jm.id}/posting`, {}); ok((await one('SELECT status FROM jurnal WHERE id=$1', [jm.id])).status === 'diposting', 'A16 memposting');
  r = await ka.post('/akuntansi/jurnal', { tanggal: '2026-12-05', jenis: 'manual', uraian: 'x', akun: ['5-31-001'], unit_id: [u102.id], debit: ['1'], kredit: [''] });
  ok(r.status === 303 && /tidak memiliki hak|peran A10/.test(r.flash), 'A16 tidak membuat jurnal manual (peran A10)');
  r = await ak.post('/akuntansi/jurnal', { tanggal: '2026-05-10', jenis: 'manual', uraian: 'Uji periode terkunci', akun: ['5-31-001', '1-11-002'], unit_id: [u102.id, u102.id], debit: ['10', ''], kredit: ['', '10'] });
  ok(/terkunci/.test(r.flash || ''), 'periode terkunci menolak jurnal');
  r = await ak.post('/akuntansi/jurnal', { tanggal: '2026-12-05', jenis: 'manual', uraian: 'Tidak seimbang', akun: ['5-31-001', '1-11-002'], unit_id: [u102.id, u102.id], debit: ['10', ''], kredit: ['', '9'] });
  ok(/tidak seimbang/.test(r.flash || ''), 'jurnal tidak seimbang ditolak');
  r = await ka.post(`/akuntansi/jurnal/${jm.id}/balik`, { tanggal: '2026-12-06', alasan: 'uji pembalik' }); ok(await one("SELECT 1 FROM jurnal WHERE membalik_id=$1", [jm.id]), 'jurnal pembalik dibuat');
  console.log('6. Penyusutan bulan berjalan ditolak');
  r = await ak.post('/penyusutan/hitung', { periode: '2026-12' }); ok(/belum berakhir/.test(r.flash || ''), 'periode belum berakhir ditolak');
  console.log('7. Masuk sebagai (A15) dan log audit');
  const adm = new Agent(); await adm.login('admin@uika-bogor.ac.id');
  const tufts = await one("SELECT id FROM pengguna WHERE email='tu.fts@uika-bogor.ac.id'");
  r = await adm.post('/masuk-sebagai', { pengguna_id: tufts.id, alasan: 'singkat' }); ok(/minimal 10/.test(r.flash || ''), 'alasan wajib');
  r = await adm.post('/masuk-sebagai', { pengguna_id: tufts.id, alasan: 'Membantu memperbaiki kondisi aset FTS' }); ok(r.next.body.includes('Masuk sebagai'), 'banner Masuk sebagai tampil');
  const asetFts = await one("SELECT a.id FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id WHERE u.kode='1.11' AND a.status='aktif' LIMIT 1");
  await adm.get('/aset/' + asetFts.id);
  r = await adm.post(`/aset/${asetFts.id}/kondisi`, { kondisi: 'rusak_ringan', tanggal: '2026-12-06', catatan: 'oleh admin' });
  const lg = await one("SELECT l.* FROM log_audit l WHERE l.objek_id=$1 AND l.aksi='ubah_kondisi' ORDER BY id DESC LIMIT 1", [asetFts.id]);
  const admId = (await one("SELECT id FROM pengguna WHERE email='admin@uika-bogor.ac.id'")).id;
  ok(lg && lg.pelaku_id === admId && lg.atas_nama_id === tufts.id && lg.sesi_masuk_sebagai_id, 'log mencatat pelaku asli dan atas nama');
  r = await adm.get('/admin/pengguna'); ok(r.status === 403, 'saat Masuk sebagai, hak admin tidak berlaku');
  r = await adm.post('/masuk-sebagai/akhiri', {}); r = await adm.get('/admin/pengguna'); ok(r.status === 200, 'akhiri Masuk sebagai');
  console.log('8. Pengguna baru wajib ganti sandi');
  r = await adm.post('/admin/pengguna', { nama_lengkap: 'Pengguna Uji', email: 'uji.baru@uika-bogor.ac.id', jabatan: 'Staf', unit_id: feb.id, password: 'Sementara123' });
  const nu = await one("SELECT id FROM pengguna WHERE email='uji.baru@uika-bogor.ac.id'"); ok(nu, 'pengguna dibuat');
  await adm.post(`/admin/pengguna/${nu.id}/peran`, { peran_kode: 'A9', unit_id: feb.id, keterangan: 'uji' });
  const nb = new Agent(); await nb.login('uji.baru@uika-bogor.ac.id', 'Sementara123'); r = await nb.get('/aset'); ok(r.status === 303 && r.headers.location === '/sandi', 'dialihkan ganti sandi');
  await nb.get('/sandi'); r = await nb.post('/sandi', { lama: 'Sementara123', baru: 'BaruSekali9', ulang: 'BaruSekali9' }); r = await nb.get('/aset'); ok(r.status === 200, 'setelah ganti sandi dapat membuka aset');
  const bad = new Agent(); for (let i = 0; i < 5; i++) await bad.login('uji.baru@uika-bogor.ac.id', 'salah' + i);
  r = await bad.login('uji.baru@uika-bogor.ac.id', 'BaruSekali9'); console.log('    status', r.status); ok(r.status === 429, 'akun terkunci setelah 5 kali gagal');
  console.log('9. Inventarisasi berjalan: pindai');
  const inv = await one("SELECT id FROM inventarisasi WHERE status='berjalan'"); const it = new Agent(); await it.login('inventarisasi2@uika-bogor.ac.id');
  const hs = await one('SELECT nomor_aset FROM inventarisasi_hasil WHERE inventarisasi_id=$1 AND hasil IS NULL LIMIT 1', [inv.id]);
  await it.get('/inventarisasi/' + inv.id); r = await it.post(`/inventarisasi/${inv.id}/pindai`, { kode: 'YPIKA-ASET:' + hs.nomor_aset });
  ok((await one('SELECT hasil, dipindai FROM inventarisasi_hasil WHERE inventarisasi_id=$1 AND nomor_aset=$2', [inv.id, hs.nomor_aset])).dipindai, 'hasil pindai tercatat');
  console.log('10. Keutuhan log audit');
  const v = await require('../src/core/audit').verify(); ok(v.ok, `rantai hash utuh (${v.jumlah} catatan)`);
  try { await db.query('UPDATE log_audit SET ringkasan = $1 WHERE id = 1', ['ubah']); ok(false, 'log dapat diubah'); } catch (e) { ok(/hanya dapat ditambah/.test(e.message), 'log audit tidak dapat diubah'); }
  try { await db.query("UPDATE jurnal SET uraian='x' WHERE status='diposting' AND id=(SELECT id FROM jurnal WHERE status='diposting' LIMIT 1)"); ok(false, 'jurnal terposting dapat diubah'); } catch (e) { ok(/tidak dapat diubah/.test(e.message), 'jurnal terposting tidak dapat diubah'); }
  console.log(fails ? `SELESAI DENGAN ${fails} KEGAGALAN` : 'SEMUA UJI ALUR LULUS');
  await db.pool.end(); process.exit(fails ? 1 : 0);
})().catch(async e => { console.error(e); process.exit(1); });
