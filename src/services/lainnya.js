'use strict';
/* Pemanfaatan (F-16), perencanaan (F-17), DIR (F-13), inventarisasi (F-06), laporan aset (F-09), rekonsiliasi (F-08) */
const ref = require('./ref');
const jurnal = require('./jurnal');
const audit = require('../core/audit');
const asetSvc = require('./aset');
const lap = require('./laporan');
const { UserError } = asetSvc;
const r2 = jurnal.r2;

/* ------------------------------------------------------------------ pemanfaatan */
async function ajukanPemanfaatan(t, who, d) {
  const a = await t.one('SELECT * FROM aset WHERE id = $1', [d.aset_id]);
  if (!a || a.status !== 'aktif') throw new UserError('Aset harus berstatus aktif.');
  if (!d.mitra || !d.mulai || !d.berakhir) throw new UserError('Mitra dan masa pemanfaatan wajib diisi.');
  const th = String(d.tanggal).slice(0, 4); const no = await jurnal.nextNo(t, 'PMF', th);
  const r = await t.one(`INSERT INTO pemanfaatan_aset (nomor, aset_id, jenis, mitra, nilai, mulai, berakhir, keterangan, pengaju_id, tanggal_ajuan) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [`PMF/${th}/${String(no).padStart(3, '0')}`, a.id, d.jenis, d.mitra, r2(d.nilai || 0), d.mulai, d.berakhir, d.keterangan || null, who.user_id, d.tanggal]);
  await audit.log(t, who, 'ajukan', 'pemanfaatan_aset', r.id, `Ajukan pemanfaatan ${a.nomor_aset} (${d.jenis}) oleh ${d.mitra}`, null, r);
  return r;
}
async function putuskanPemanfaatan(t, who, id, tahap, setuju, d = {}) {
  const r = await t.one('SELECT p.*, u.kode AS unit_kode FROM pemanfaatan_aset p JOIN aset a ON a.id = p.aset_id JOIN unit_kerja u ON u.id = a.lokasi_id WHERE p.id = $1 FOR UPDATE OF p', [id]);
  const uika = r.unit_kode.startsWith('1.');
  if (tahap === 'rekomendasi') {
    if (r.status !== 'diajukan' || !uika) throw new UserError('Pemanfaatan tidak menunggu rekomendasi Rektor.');
    await t.query('UPDATE pemanfaatan_aset SET status=$2, perekomendasi_id=$3 WHERE id=$1', [id, setuju ? 'direkomendasi' : 'ditolak', who.user_id]);
  } else {
    if (!(r.status === 'direkomendasi' || (r.status === 'diajukan' && !uika))) throw new UserError('Pemanfaatan tidak menunggu persetujuan Pengurus.');
    await t.query('UPDATE pemanfaatan_aset SET status=$2, penyetuju_id=$3, nomor_perjanjian=$4 WHERE id=$1', [id, setuju ? 'disetujui' : 'ditolak', who.user_id, d.nomor_perjanjian || null]);
    if (setuju) await t.query("UPDATE aset SET status='dimanfaatkan' WHERE id=$1 AND status='aktif'", [r.aset_id]);
  }
  await audit.log(t, who, setuju ? 'setuju' : 'tolak', 'pemanfaatan_aset', id, `${tahap} pemanfaatan ${r.nomor}`, { status: r.status }, { setuju });
}
async function akhiriPemanfaatan(t, who, id) {
  const r = await t.one("UPDATE pemanfaatan_aset SET status='berakhir' WHERE id=$1 AND status='disetujui' RETURNING *", [id]);
  if (!r) throw new UserError('Pemanfaatan tidak aktif.');
  await t.query("UPDATE aset SET status='aktif' WHERE id=$1 AND status='dimanfaatkan'", [r.aset_id]);
  await audit.log(t, who, 'akhiri', 'pemanfaatan_aset', id, `Akhiri pemanfaatan ${r.nomor}`, null, null);
}
async function terimaPemanfaatan(t, who, id, d) {
  const r = await t.one('SELECT p.*, a.lokasi_id, a.nomor_aset FROM pemanfaatan_aset p JOIN aset a ON a.id = p.aset_id WHERE p.id = $1', [id]);
  if (!['disetujui', 'berakhir'].includes(r.status)) throw new UserError('Pemanfaatan belum disetujui.');
  const jumlah = r2(d.jumlah); if (!(jumlah > 0)) throw new UserError('Jumlah penerimaan harus lebih dari nol.');
  const pr = await t.one('INSERT INTO pemanfaatan_penerimaan (pemanfaatan_id, tanggal, jumlah, keterangan, dibuat_oleh) VALUES ($1,$2,$3,$4,$5) RETURNING *', [id, d.tanggal, jumlah, d.keterangan || null, who.user_id]);
  const jr = await jurnal.create(t, who, { tanggal: d.tanggal, aturan: 'J-17', kategori_arus: 'operasi', uraian: `Penerimaan ${r.jenis} ${r.nomor} (${r.nomor_aset}) dari ${r.mitra}`, rujukan_tabel: 'pemanfaatan_penerimaan', rujukan_id: pr.id,
    baris: [{ akun: '1-11-002', unit_id: r.lokasi_id, debit: jumlah }, { akun: '4-13-001', unit_id: r.lokasi_id, kredit: jumlah }], post: d.postJurnal, penyetuju_id: d.penyetuju_id });
  await t.query('UPDATE pemanfaatan_penerimaan SET jurnal_id=$2 WHERE id=$1', [pr.id, jr.id]);
  await audit.log(t, who, 'terima', 'pemanfaatan_penerimaan', pr.id, `Penerimaan pemanfaatan ${r.nomor} Rp${jumlah.toLocaleString('id-ID')}`, null, pr);
}

/* ------------------------------------------------------------------ perencanaan kebutuhan */
async function ajukanKebutuhan(t, who, d) {
  const k = await ref.klas(d.klasifikasi_id); if (!k || k.tingkat !== 3) throw new UserError('Pilih sub kelompok.');
  const tersedia = await t.one("SELECT count(*) n, sum(CASE WHEN kondisi='baik' THEN 1 ELSE 0 END) baik FROM aset WHERE lokasi_id=$1 AND klasifikasi_id=$2 AND status IN ('aktif','dimanfaatkan')", [d.unit_id, k.id]);
  const r = await t.one(`INSERT INTO perencanaan_kebutuhan (unit_id, unit_pemakai_id, tahun_anggaran, klasifikasi_id, uraian, spesifikasi, jumlah, harga_satuan, alasan, ketersediaan, pengaju_id, tanggal_ajuan)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`, [d.unit_id, d.unit_pemakai_id || null, Number(d.tahun_anggaran), k.id, d.uraian, d.spesifikasi || null, Number(d.jumlah), r2(d.harga_satuan), d.alasan || null,
    `Tercatat ${tersedia.n} ${k.nama} di sub unit ini, ${tersedia.baik || 0} kondisi baik`, who.user_id, d.tanggal]);
  await audit.log(t, who, 'ajukan', 'perencanaan_kebutuhan', r.id, `Ajukan kebutuhan ${d.uraian} x${d.jumlah}`, null, r);
  return r;
}
async function putuskanKebutuhan(t, who, id, status, catatan) {
  const r = await t.one('SELECT * FROM perencanaan_kebutuhan WHERE id=$1 FOR UPDATE', [id]);
  if (!['disetujui', 'ditolak', 'diadakan'].includes(status)) throw new UserError('Status tidak valid');
  await t.query('UPDATE perencanaan_kebutuhan SET status=$2, penyetuju_id=$3, catatan_penyetuju=$4 WHERE id=$1', [id, status, who.user_id, catatan || null]);
  await audit.log(t, who, status, 'perencanaan_kebutuhan', id, `Kebutuhan ${r.uraian}: ${status}`, { status: r.status }, { status });
}

/* ------------------------------------------------------------------ Daftar Inventaris Ruangan */
async function buatDir(t, who, ruanganId, tanggal) {
  const r = await t.one('SELECT * FROM ruangan WHERE id = $1', [ruanganId]);
  const v = await t.one('SELECT coalesce(max(versi),0)+1 v FROM dir_ruangan WHERE ruangan_id=$1', [ruanganId]);
  const d = await t.one('INSERT INTO dir_ruangan (ruangan_id, versi, tanggal, penanggung_jawab_id, atasan_id, dibuat_oleh) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [ruanganId, v.v, tanggal, r.penanggung_jawab_id, r.atasan_id, who.user_id]);
  await t.query(`INSERT INTO dir_item (dir_id, aset_id, nomor_aset, jumlah) SELECT $1, id, nomor_aset, jumlah FROM aset WHERE ruangan_id = $2 AND status IN ('aktif','dimanfaatkan','usulan_hapus') ORDER BY nomor_aset`, [d.id, ruanganId]);
  await audit.log(t, who, 'tambah', 'dir_ruangan', d.id, `DIR ${r.kode_ruangan} versi ${v.v}`, null, null);
  return d;
}
async function tandatanganiDir(t, who, id) {
  const d = await t.one("UPDATE dir_ruangan SET status='ditandatangani', ditandatangani_pada=now() WHERE id=$1 AND status='draf' RETURNING *", [id]);
  if (!d) throw new UserError('DIR sudah ditandatangani.');
  await audit.log(t, who, 'tandatangan', 'dir_ruangan', id, 'Tanda tangan DIR', null, null);
}

/* ------------------------------------------------------------------ inventarisasi (F-06) */
async function buatInventarisasi(t, who, d) {
  const u = await ref.unit(d.lingkup_unit_id); if (!u) throw new UserError('Lingkup unit wajib dipilih.');
  const r = await t.one(`INSERT INTO inventarisasi (nama, lingkup_unit_id, nomor_sk, tanggal_sk, penetap, tanggal_mulai, dibuat_oleh) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [d.nama, u.id, d.nomor_sk, d.tanggal_sk, d.penetap, d.tanggal_mulai, who.user_id]);
  for (const [i, pid] of [].concat(d.anggota || []).entries()) await t.query('INSERT INTO inventarisasi_anggota (inventarisasi_id, pengguna_id, peran_tim) VALUES ($1,$2,$3)', [r.id, pid, i === 0 ? 'Ketua' : 'Anggota']);
  await audit.log(t, who, 'tambah', 'inventarisasi', r.id, `Tetapkan inventarisasi ${d.nama} (${d.nomor_sk})`, null, r);
  return r;
}
async function mulaiInventarisasi(t, who, id) {
  const inv = await t.one('SELECT i.*, u.kode FROM inventarisasi i JOIN unit_kerja u ON u.id = i.lingkup_unit_id WHERE i.id = $1 FOR UPDATE OF i', [id]);
  if (inv.status !== 'direncanakan') throw new UserError('Inventarisasi sudah dimulai.');
  const p = []; const cond = lap.lingkup(inv.kode, 'u', p);
  p.push(id);
  await t.query(`INSERT INTO inventarisasi_hasil (inventarisasi_id, aset_id, nomor_aset, ruangan_tercatat_id, kondisi_tercatat)
     SELECT $${p.length}, a.id, a.nomor_aset, a.ruangan_id, a.kondisi FROM aset a JOIN unit_kerja u ON u.id = a.lokasi_id JOIN klasifikasi_aset k ON k.id = a.klasifikasi_id
     WHERE a.status IN ('aktif','dimanfaatkan','usulan_hapus') AND k.golongan <> 7 AND ${cond}`, p);
  await t.query("UPDATE inventarisasi SET status='berjalan' WHERE id=$1", [id]);
  await audit.log(t, who, 'mulai', 'inventarisasi', id, `Mulai inventarisasi ${inv.nama}`, null, null);
}
async function periksa(t, who, hasilId, d) {
  const h = await t.one('SELECT h.*, i.status FROM inventarisasi_hasil h JOIN inventarisasi i ON i.id = h.inventarisasi_id WHERE h.id = $1', [hasilId]);
  if (!h || h.status !== 'berjalan') throw new UserError('Inventarisasi tidak sedang berjalan.');
  let hasil = d.hasil;
  if (!hasil) hasil = d.ruangan_temuan_id && d.ruangan_temuan_id !== h.ruangan_tercatat_id ? 'lokasi_berbeda' : 'sesuai';
  const tl = hasil === 'hilang' ? 'usul_hapus' : hasil === 'lokasi_berbeda' ? 'mutasi_ruangan' : (d.kondisi_temuan && d.kondisi_temuan !== h.kondisi_tercatat ? 'ubah_kondisi' : 'tidak_ada');
  await t.query(`UPDATE inventarisasi_hasil SET hasil=$2, ruangan_temuan_id=$3, kondisi_temuan=$4, dipindai=$5, catatan=$6, tindak_lanjut=$7, diperiksa_oleh=$8, diperiksa_pada=now() WHERE id=$1`,
    [hasilId, hasil, d.ruangan_temuan_id || (hasil === 'sesuai' ? h.ruangan_tercatat_id : null), hasil === 'hilang' ? null : (d.kondisi_temuan || h.kondisi_tercatat), !!d.dipindai, d.catatan || null, tl, who.user_id]);
}
async function temuanBaru(t, who, invId, d) {
  await t.query(`INSERT INTO inventarisasi_hasil (inventarisasi_id, uraian_temuan, hasil, ruangan_temuan_id, kondisi_temuan, catatan, tindak_lanjut, diperiksa_oleh, diperiksa_pada)
     VALUES ($1,$2,'belum_tercatat',$3,$4,$5,'daftarkan',$6,now())`, [invId, d.uraian_temuan, d.ruangan_temuan_id || null, d.kondisi_temuan || 'baik', d.catatan || null, who.user_id]);
}
async function tandatanganTim(t, who, invId) {
  await t.query('UPDATE inventarisasi_anggota SET tanda_tangan = true, ditandatangani_pada = now() WHERE inventarisasi_id = $1 AND pengguna_id = $2', [invId, who.user_id]);
  await audit.log(t, who, 'tandatangan', 'inventarisasi', invId, 'Tanda tangan berita acara inventarisasi', null, null);
}
async function sahkanInventarisasi(t, who, id, tanggal) {
  const inv = await t.one('SELECT * FROM inventarisasi WHERE id = $1 FOR UPDATE', [id]);
  if (inv.status !== 'berjalan') throw new UserError('Inventarisasi tidak sedang berjalan.');
  const belum = await t.one('SELECT count(*) n FROM inventarisasi_hasil WHERE inventarisasi_id=$1 AND hasil IS NULL', [id]);
  if (Number(belum.n)) throw new UserError(`${belum.n} aset belum diperiksa.`);
  const ttd = await t.one('SELECT count(*) FILTER (WHERE NOT tanda_tangan) n FROM inventarisasi_anggota WHERE inventarisasi_id=$1', [id]);
  if (Number(ttd.n)) throw new UserError('Seluruh anggota tim harus menandatangani berita acara terlebih dahulu (Bab II F.14.a).');
  // tindak lanjut otomatis: kondisi dan ruangan
  const rows = await t.all("SELECT * FROM inventarisasi_hasil WHERE inventarisasi_id=$1 AND aset_id IS NOT NULL AND tindak_lanjut IN ('ubah_kondisi','mutasi_ruangan')", [id]);
  for (const h of rows) {
    if (h.kondisi_temuan && h.kondisi_temuan !== h.kondisi_tercatat) await asetSvc.ubahKondisi(t, who, h.aset_id, h.kondisi_temuan, 'Hasil inventarisasi ' + inv.nama, tanggal);
    if (h.tindak_lanjut === 'mutasi_ruangan' && h.ruangan_temuan_id) {
      const ok = await t.one('SELECT 1 FROM ruangan r JOIN aset a ON a.lokasi_id = r.unit_id WHERE r.id=$1 AND a.id=$2', [h.ruangan_temuan_id, h.aset_id]);
      if (ok) await t.query('UPDATE aset SET ruangan_id=$2 WHERE id=$1', [h.aset_id, h.ruangan_temuan_id]);
    }
  }
  const th = String(tanggal).slice(0, 4); const no = await jurnal.nextNo(t, 'BAINV', th);
  await t.query("UPDATE inventarisasi SET status='disahkan', pengesah_id=$2, disahkan_pada=now(), tanggal_selesai=$3, nomor_berita_acara=$4, tanggal_berita_acara=$3 WHERE id=$1", [id, who.user_id, tanggal, `BA-INV/${th}/${String(no).padStart(3, '0')}`]);
  await audit.log(t, who, 'sahkan', 'inventarisasi', id, `Sahkan inventarisasi ${inv.nama}`, { status: 'berjalan' }, { status: 'disahkan' });
}

/* ------------------------------------------------------------------ laporan aset semester/tahunan (F-09) */
function batasKirim(jenis, tahun, hari) {
  const [y, m] = jenis === 'semester_1' ? [tahun, 7] : [tahun + 1, 1];
  return `${y}-${String(m).padStart(2, '0')}-${String(hari).padStart(2, '0')}`;
}
async function susunLaporan(t, who, jenis, unitId, tahun) {
  const hari = await ref.paramNum('hari_batas_laporan', 10);
  const r = await t.one(`INSERT INTO laporan_aset (jenis, unit_id, tahun, disusun_oleh, disusun_pada, batas_kirim) VALUES ($1,$2,$3,$4,now(),$5)
     ON CONFLICT (jenis, unit_id, tahun) DO UPDATE SET disusun_oleh = EXCLUDED.disusun_oleh, disusun_pada = now() WHERE laporan_aset.status = 'draf' RETURNING *`, [jenis, unitId, tahun, who.user_id, batasKirim(jenis, Number(tahun), hari)]);
  if (!r) throw new UserError('Laporan sudah disahkan dan terkunci; koreksi dilakukan pada periode berikutnya (FR-89).');
  await audit.log(t, who, 'susun', 'laporan_aset', r.id, `Susun laporan ${jenis} ${tahun}`, null, null);
  return r;
}
async function sahkanLaporan(t, who, id) {
  const l = await t.one('SELECT l.*, u.kode FROM laporan_aset l JOIN unit_kerja u ON u.id = l.unit_id WHERE l.id = $1 FOR UPDATE OF l', [id]);
  if (l.status !== 'draf') throw new UserError('Laporan sudah disahkan.');
  const data = await lap.laporanAset(l.jenis, l.kode, l.tahun);
  if (!data.cek.mutasi) throw new UserError('Pemeriksaan konsistensi gagal: saldo akhir tidak sama dengan saldo awal + penambahan - pengurangan.');
  if (l.jenis === 'semester_2') {
    const s1 = await t.one("SELECT id FROM laporan_aset WHERE jenis='semester_1' AND unit_id=$1 AND tahun=$2 AND status <> 'draf'", [l.unit_id, l.tahun]);
    if (s1) {
      const tot = await t.one('SELECT sum(saldo_akhir_nilai) v FROM laporan_aset_baris WHERE laporan_id=$1', [s1.id]);
      if (Math.abs(Number(tot.v) - data.tot.awal) > 0.5) throw new UserError('Saldo awal Semester II tidak sama dengan saldo akhir Semester I yang sudah disahkan.');
    }
  }
  for (const r of data.rows) {
    if (!r.awal.nilai && !r.tambah.nilai && !r.kurang.nilai && !r.akhir.nilai && !r.awal.jumlah && !r.akhir.jumlah) continue;
    await t.query(`INSERT INTO laporan_aset_baris (laporan_id, klasifikasi_id, satuan, saldo_awal_jumlah, saldo_awal_nilai, tambah_jumlah, tambah_nilai, kurang_jumlah, kurang_nilai, saldo_akhir_jumlah, saldo_akhir_nilai, akumulasi_penyusutan, nilai_buku)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [id, r.k.id, r.satuan, r.awal.jumlah, r.awal.nilai, r.tambah.jumlah, r.tambah.nilai, r.kurang.jumlah, r.kurang.nilai, r.akhir.jumlah, r.akhir.nilai, l.jenis === 'tahunan' ? r.akhir.akum : null, l.jenis === 'tahunan' ? r.nilai_buku : null]);
  }
  await t.query("UPDATE laporan_aset SET status='disahkan', disahkan_oleh=$2, disahkan_pada=now() WHERE id=$1", [id, who.user_id]);
  await audit.log(t, who, 'sahkan', 'laporan_aset', id, `Sahkan laporan ${l.jenis} ${l.tahun} ${l.kode}`, { status: 'draf' }, { status: 'disahkan', total_akhir: data.tot.akhir });
}
async function kirimLaporan(t, who, id, tanggal) {
  const l = await t.one('SELECT * FROM laporan_aset WHERE id = $1 FOR UPDATE', [id]);
  if (l.status !== 'disahkan') throw new UserError('Laporan harus disahkan sebelum dikirim.');
  const terlambat = String(tanggal) > String(l.batas_kirim);
  await t.query("UPDATE laporan_aset SET status='dikirim', dikirim_oleh=$2, dikirim_pada=$3::date, terlambat=$4 WHERE id=$1", [id, who.user_id, tanggal, terlambat]);
  await audit.log(t, who, 'kirim', 'laporan_aset', id, `Kirim laporan ke Pengurus Yayasan${terlambat ? ' (terlambat)' : ''}`, null, { terlambat });
}
async function terimaLaporan(t, who, id) {
  const l = await t.one("UPDATE laporan_aset SET status='diterima', diterima_oleh=$2, diterima_pada=now() WHERE id=$1 AND status='dikirim' RETURNING *", [id, who.user_id]);
  if (!l) throw new UserError('Laporan belum dikirim.');
  await audit.log(t, who, 'terima', 'laporan_aset', id, 'Terima laporan', null, null);
}

/* ------------------------------------------------------------------ rekonsiliasi semester (F-08) */
async function dataRekonsiliasi(unitKode, tanggal) {
  const db = require('../db');
  const pos = await lap.posisi(unitKode, tanggal);
  const c = await ref.load();
  const per = {};
  for (const [kid, v] of Object.entries(pos)) {
    const k = c.klasById[kid]; const m = await ref.akunAset(k);
    const a = per[m.akun_aset] = per[m.akun_aset] || { akun: m.akun_aset, register: 0, gl: 0 };
    a.register += v.nilai;
    if (m.akun_akumulasi) { const b = per[m.akun_akumulasi] = per[m.akun_akumulasi] || { akun: m.akun_akumulasi, register: 0, gl: 0 }; b.register -= v.akum; }
  }
  const p = [tanggal];
  const gl = await db.all(`SELECT b.akun_kode, sum(b.debit - b.kredit) s FROM jurnal_baris b JOIN jurnal j ON j.id = b.jurnal_id JOIN unit_kerja u ON u.id = b.unit_id
     WHERE j.status = 'diposting' AND j.tanggal <= $1 AND (b.akun_kode LIKE '1-2%') AND ${lap.lingkup(unitKode, 'u', p)} GROUP BY b.akun_kode`, p);
  for (const g of gl) { const a = per[g.akun_kode] = per[g.akun_kode] || { akun: g.akun_kode, register: 0, gl: 0 }; a.gl = Number(g.s); }
  const p3 = [tanggal];
  const menunggu = await db.one(`SELECT count(DISTINCT j.id) n FROM jurnal j JOIN jurnal_baris b ON b.jurnal_id = j.id JOIN unit_kerja u ON u.id = b.unit_id WHERE j.status = 'menunggu' AND j.tanggal <= $1 AND b.akun_kode LIKE '1-2%' AND ${lap.lingkup(unitKode, 'u', p3)}`, p3);
  const rows = Object.values(per).sort((a, b) => a.akun.localeCompare(b.akun)).map(r => ({ ...r, nama: (c.akunByKode[r.akun] || {}).nama, register: r2(r.register), gl: r2(r.gl), selisih: r2(r.register - r.gl) }));
  return { rows, selisih: r2(rows.reduce((s, r) => s + Math.abs(r.selisih), 0)), menunggu: Number(menunggu.n) };
}
async function buatRekonsiliasi(t, who, unitId, tahun, semester) {
  const u = await ref.unit(unitId);
  const tanggal = semester === 1 ? `${tahun}-06-30` : `${tahun}-12-31`;
  const d = await dataRekonsiliasi(u.kode, tanggal);
  const r = await t.one(`INSERT INTO rekonsiliasi (tahun, semester, unit_id, isi, selisih, dibuat_oleh) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (tahun, semester, unit_id) DO UPDATE SET isi = EXCLUDED.isi, selisih = EXCLUDED.selisih, ttd_aset_id = NULL, ttd_aset_pada = NULL, ttd_akuntansi_id = NULL, ttd_akuntansi_pada = NULL WHERE rekonsiliasi.status = 'berjalan' RETURNING *`,
  [tahun, semester, unitId, JSON.stringify(d), d.selisih, who.user_id]);
  if (!r) throw new UserError('Rekonsiliasi sudah ditandatangani.');
  await audit.log(t, who, 'susun', 'rekonsiliasi', r.id, `Rekonsiliasi ${u.kode} S${semester} ${tahun}: selisih Rp${d.selisih.toLocaleString('id-ID')}`, null, null);
  return r;
}
async function tandatanganRekonsiliasi(t, who, id, sebagai, catatan) {
  const r = await t.one('SELECT * FROM rekonsiliasi WHERE id=$1 FOR UPDATE', [id]);
  if (r.status !== 'berjalan') throw new UserError('Rekonsiliasi sudah selesai.');
  if (Number(r.selisih) > 0.5 && !catatan && !r.catatan) throw new UserError('Selisih harus ditelusuri dan dijelaskan pada catatan sebelum ditandatangani (FR-29).');
  if (sebagai === 'aset') await t.query('UPDATE rekonsiliasi SET ttd_aset_id=$2, ttd_aset_pada=now(), catatan=coalesce($3, catatan) WHERE id=$1', [id, who.user_id, catatan || null]);
  else await t.query('UPDATE rekonsiliasi SET ttd_akuntansi_id=$2, ttd_akuntansi_pada=now(), catatan=coalesce($3, catatan) WHERE id=$1', [id, who.user_id, catatan || null]);
  await t.query("UPDATE rekonsiliasi SET status='ditandatangani' WHERE id=$1 AND ttd_aset_id IS NOT NULL AND ttd_akuntansi_id IS NOT NULL", [id]);
  await audit.log(t, who, 'tandatangan', 'rekonsiliasi', id, `Tanda tangan rekonsiliasi (${sebagai})`, null, null);
}

module.exports = { ajukanPemanfaatan, putuskanPemanfaatan, akhiriPemanfaatan, terimaPemanfaatan, ajukanKebutuhan, putuskanKebutuhan, buatDir, tandatanganiDir, buatInventarisasi, mulaiInventarisasi, periksa, temuanBaru, tandatanganTim, sahkanInventarisasi, susunLaporan, sahkanLaporan, kirimLaporan, terimaLaporan, dataRekonsiliasi, buatRekonsiliasi, tandatanganRekonsiliasi, batasKirim };
