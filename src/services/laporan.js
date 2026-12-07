'use strict';
/*
 * Data laporan aset: posisi (saldo) per sub kelompok pada tanggal tertentu, mutasi per bagian laporan,
 * penyusutan per periode, dan susunan Laporan Aset Tetap Semester/Tahunan beserta Catatan (Appendix 10 dan 11).
 * Sumber: buku transaksi aset (transaksi_aset) dan rincian penyusutan (penyusutan_detail).
 */
const db = require('../db');
const ref = require('./ref');

/* Kondisi lingkup unit; kode null = seluruh Yayasan. alias = alias tabel unit_kerja */
function lingkup(kode, alias, params) {
  if (!kode) return 'TRUE';
  params.push(kode); const a = params.length; params.push(kode + '.%'); const b = params.length;
  return `(${alias}.kode = $${a} OR ${alias}.kode LIKE $${b})`;
}
function eliminasi(kode, params) {
  // mutasi antar sub unit di dalam lingkup yang sama dieliminasi (FR-87); untuk satu sub unit tidak ada yang dieliminasi
  const u = kode ? kode.split('.') : [];
  if (u.length >= 2) return 'TRUE';
  const ca = lingkup(kode, 'ua', params); const ct = lingkup(kode, 'ut', params);
  return `NOT (t.jenis_transaksi = 'T-11' AND EXISTS (SELECT 1 FROM mutasi_aset m JOIN unit_kerja ua ON ua.id = m.unit_asal_id JOIN unit_kerja ut ON ut.id = m.unit_tujuan_id WHERE m.id::text = t.rujukan_id AND ${ca} AND ${ct}))`;
}

/* Posisi per klasifikasi pada akhir tanggal (inklusif) */
async function posisi(kode, tanggal) {
  const p = [tanggal];
  const sql = `SELECT t.klasifikasi_id, sum(CASE WHEN t.arah='tambah' THEN t.jumlah ELSE -t.jumlah END) AS jumlah,
                      sum(CASE WHEN t.arah='tambah' THEN t.nilai ELSE -t.nilai END) AS nilai, sum(t.akumulasi) AS akum_tx
               FROM transaksi_aset t JOIN unit_kerja u ON u.id = t.unit_id
               WHERE t.tanggal <= $1 AND ${lingkup(kode, 'u', p)} AND ${eliminasi(kode, p)} GROUP BY t.klasifikasi_id`;
  const rows = await db.all(sql, p);
  const p2 = [tanggal];
  const dep = await db.all(`SELECT d.klasifikasi_id, sum(d.beban) AS beban FROM penyusutan_detail d JOIN penyusutan_periode pp ON pp.id = d.periode_id JOIN unit_kerja u ON u.id = d.unit_id
                            WHERE pp.status IN ('saldo_awal','disetujui') AND pp.tanggal_akhir <= $1 AND ${lingkup(kode, 'u', p2)} GROUP BY d.klasifikasi_id`, p2);
  const out = {};
  for (const r of rows) out[r.klasifikasi_id] = { jumlah: Number(r.jumlah), nilai: Number(r.nilai), akum: Number(r.akum_tx) };
  for (const d of dep) { out[d.klasifikasi_id] = out[d.klasifikasi_id] || { jumlah: 0, nilai: 0, akum: 0 }; out[d.klasifikasi_id].akum += Number(d.beban); }
  for (const v of Object.values(out)) v.akum = Math.round(v.akum * 100) / 100;
  return out;
}

/* Mutasi per bagian (B.1..B.6, C.a..C.f) dan klasifikasi dalam rentang tanggal */
async function mutasi(kode, d1, d2) {
  const p = [d1, d2];
  return db.all(`SELECT t.bagian_laporan AS bagian, t.arah, t.klasifikasi_id, sum(t.jumlah) AS jumlah, sum(t.nilai) AS nilai, sum(t.akumulasi) AS akum
                 FROM transaksi_aset t JOIN unit_kerja u ON u.id = t.unit_id
                 WHERE t.tanggal BETWEEN $1 AND $2 AND ${lingkup(kode, 'u', p)} AND ${eliminasi(kode, p)}
                 GROUP BY t.bagian_laporan, t.arah, t.klasifikasi_id`, p);
}
async function mutasiRinci(kode, d1, d2) {
  const p = [d1, d2];
  return db.all(`SELECT t.*, k.kode AS klas_kode, k.nama AS klas_nama, u.kode AS unit_kode, a.nama AS aset_nama
                 FROM transaksi_aset t JOIN unit_kerja u ON u.id = t.unit_id JOIN klasifikasi_aset k ON k.id = t.klasifikasi_id JOIN aset a ON a.id = t.aset_id
                 WHERE t.tanggal BETWEEN $1 AND $2 AND ${lingkup(kode, 'u', p)} AND ${eliminasi(kode, p)} ORDER BY t.bagian_laporan, t.tanggal, t.id`, p);
}
async function bebanPenyusutan(kode, d1, d2) {
  const p = [d1, d2];
  const rows = await db.all(`SELECT d.klasifikasi_id, sum(d.beban) AS beban FROM penyusutan_detail d JOIN penyusutan_periode pp ON pp.id = d.periode_id JOIN unit_kerja u ON u.id = d.unit_id
      WHERE pp.status = 'disetujui' AND pp.tanggal_akhir BETWEEN $1 AND $2 AND ${lingkup(kode, 'u', p)} GROUP BY d.klasifikasi_id`, p);
  return Object.fromEntries(rows.map(r => [r.klasifikasi_id, Number(r.beban)]));
}

const BAGIAN = {
  'B.1': 'Penambahan aset tetap disebabkan oleh pengadaan/pembelian belanja modal',
  'B.2': 'Penambahan aset tetap disebabkan oleh pengembangan, rehabilitasi, renovasi, reklasifikasi, dan restorasi aset tetap',
  'B.3': 'Penambahan aset tetap disebabkan oleh koreksi nilai yang menambah nilai aset tetap',
  'B.4': 'Penambahan aset tetap disebabkan oleh penerimaan hibah',
  'B.5': 'Penambahan aset tetap disebabkan oleh penerimaan dari hasil kerja sama dengan pihak ketiga (termasuk tukar menukar masuk)',
  'B.6': 'Penambahan aset tetap disebabkan oleh mutasi masuk dari sub unit lain (tambahan usulan)',
  'C.a': 'Pengurangan aset tetap disebabkan oleh pemindahtanganan aset yang mengurangi nilai aset tetap',
  'C.b': 'Pengurangan aset tetap disebabkan oleh hibah keluar yang mengurangi nilai aset tetap',
  'C.c': 'Pengurangan aset tetap disebabkan oleh koreksi nilai yang mengurangi nilai aset tetap',
  'C.d': 'Pengurangan aset tetap disebabkan oleh reklasifikasi aset tetap yang mengurangi nilai aset tetap',
  'C.e': 'Pengurangan aset tetap disebabkan oleh penghapusan karena kondisi tertentu: hilang, musnah, rusak berat (tambahan usulan)',
  'C.f': 'Pengurangan aset tetap disebabkan oleh mutasi keluar ke sub unit lain (tambahan usulan)',
};

/* Susunan baris sub kelompok: golongan 1-5 sesuai format draft, golongan 7 sebagai bagian terpisah (FR-91) */
async function subKelompok() {
  const c = await ref.load();
  return c.klas.filter(k => k.tingkat === 3 && ![6, 8].includes(k.golongan));
}

function periodeLaporan(jenis, tahun) {
  if (jenis === 'semester_1') return { awal: `${tahun}-01-01`, akhir: `${tahun}-06-30`, label: `Semester I Tahun ${tahun}`, smt: 'I' };
  if (jenis === 'semester_2') return { awal: `${tahun}-07-01`, akhir: `${tahun}-12-31`, label: `Semester II Tahun ${tahun}`, smt: 'II' };
  return { awal: `${tahun}-01-01`, akhir: `${tahun}-12-31`, label: `Tahun ${tahun}`, smt: null };
}
const kemarin = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };

/* Laporan Aset Tetap (semester/tahunan) lengkap */
async function laporanAset(jenis, unitKode, tahun) {
  const per = periodeLaporan(jenis, tahun);
  const subs = await subKelompok();
  const [awal, akhir, mut, beban] = await Promise.all([posisi(unitKode, kemarin(per.awal)), posisi(unitKode, per.akhir), mutasi(unitKode, per.awal, per.akhir), bebanPenyusutan(unitKode, per.awal, per.akhir)]);
  const z = () => ({ jumlah: 0, nilai: 0, akum: 0 });
  const tambah = {}; const kurang = {}; const bagian = {};
  for (const m of mut) {
    const tgt = m.arah === 'tambah' ? tambah : kurang;
    tgt[m.klasifikasi_id] = tgt[m.klasifikasi_id] || z();
    tgt[m.klasifikasi_id].jumlah += Number(m.jumlah); tgt[m.klasifikasi_id].nilai += Number(m.nilai); tgt[m.klasifikasi_id].akum += Number(m.akum);
    (bagian[m.bagian] = bagian[m.bagian] || []).push({ klasifikasi_id: m.klasifikasi_id, jumlah: Number(m.jumlah), nilai: Number(m.nilai) });
  }
  const rows = subs.map(k => {
    const a = awal[k.id] || z(), e = akhir[k.id] || z(), tb = tambah[k.id] || z(), kr = kurang[k.id] || z();
    return {
      k, satuan: k.satuan, awal: a, tambah: tb, kurang: kr, akhir: e,
      beban: beban[k.id] || 0, penyesuaian: Math.round(((tb.akum || 0) + (kr.akum || 0)) * 100) / 100,
      nilai_buku: Math.round((e.nilai - e.akum) * 100) / 100,
    };
  });
  const klasById = Object.fromEntries(subs.map(k => [k.id, k]));
  const catatan = {};
  for (const [b, items] of Object.entries(bagian)) {
    catatan[b] = items.map(i => ({ ...i, k: klasById[i.klasifikasi_id] })).filter(i => i.k).sort((x, y) => x.k.kode.localeCompare(y.k.kode));
  }
  const sum = (sel) => rows.reduce((s, r) => s + sel(r), 0);
  const tot = {
    awal: sum(r => r.awal.nilai), tambah: sum(r => r.tambah.nilai), kurang: sum(r => r.kurang.nilai), akhir: sum(r => r.akhir.nilai),
    akumAwal: sum(r => r.awal.akum), beban: sum(r => r.beban), penyesuaian: sum(r => r.penyesuaian), akumAkhir: sum(r => r.akhir.akum), nilaiBuku: sum(r => r.nilai_buku),
  };
  const cek = {
    mutasi: Math.abs(tot.awal + tot.tambah - tot.kurang - tot.akhir) < 0.5,
    akumulasi: Math.abs(tot.akumAwal + tot.beban + tot.penyesuaian - tot.akumAkhir) < 0.5,
  };
  return { jenis, tahun, per, rows, catatan, tot, cek, BAGIAN };
}

/* Daftar aset (KIAT/BIAT/DIR) untuk satu atau beberapa sub unit; hanya aset tercatat (belum dihapus) */
async function daftarAset(opts) {
  const p = []; const w = ["a.status NOT IN ('dihapus','dibatalkan')"];
  if (opts.unitKode) w.push(lingkup(opts.unitKode, 'u', p));
  if (opts.golongan) { p.push(opts.golongan); w.push(`k.golongan = $${p.length}`); }
  if (opts.ruangan_id) { p.push(opts.ruangan_id); w.push(`a.ruangan_id = $${p.length}`); }
  if (opts.klasPrefix) { p.push(opts.klasPrefix + '%'); w.push(`k.kode LIKE $${p.length}`); }
  return db.all(`SELECT a.*, a.harga_perolehan - a.akumulasi_penyusutan AS nilai_buku, k.kode AS klas_kode, k.kode_lima_digit AS klas5, k.nama AS klas_nama, k.golongan,
      u.kode_lokasi, u.nama AS lokasi_nama, r.kode_ruangan, r.nama AS ruangan_nama, up.nama AS unit_pemakai_nama,
      tn.luas_m2, tn.letak_alamat AS tn_alamat, tn.status_hak, tn.sertifikat_tanggal, tn.sertifikat_nomor, tn.penggunaan,
      bg.bertingkat, bg.beton, bg.jumlah_lantai, bg.luas_lantai_m2, bg.letak_alamat AS bg_alamat, bg.dokumen_tanggal, bg.dokumen_nomor, bg.luas_tanah_m2, bg.status_tanah, bg.jenis_bangunan, tb.nomor_aset AS tanah_nomor,
      pr.merk_tipe, pr.ukuran_cc, pr.bahan, pr.nomor_pabrik, pr.nomor_rangka, pr.nomor_mesin, pr.nomor_polisi, pr.nomor_bpkb,
      bd.jenis_bangunan AS bdp_jenis, bd.bertingkat AS bdp_bertingkat, bd.beton AS bdp_beton, bd.luas_lantai_m2 AS bdp_luas, bd.letak_alamat AS bdp_alamat, bd.kontrak_tanggal, bd.kontrak_nomor, bd.tanggal_mulai, bd.status_tanah AS bdp_status_tanah, bdt.nomor_aset AS bdp_tanah_nomor, bd.nilai_kontrak, bd.persen_fisik,
      ln.judul_penulis, ln.spesifikasi_buku, ln.asal_daerah, ln.pencipta, ln.spesifikasi_bahan, ln.jenis_hewan_tumbuhan, ln.ukuran, ln.tahun_cetak,
      atb.jenis AS atb_jenis, atb.penerbit, atb.versi, atb.cara_perolehan, atb.nomor_lisensi, atb.jumlah_pengguna, atb.berlaku_mulai, atb.berlaku_sampai, atb.lokasi_pasang,
      (SELECT string_agg(ab.nomor_aset, ', ') FROM keterkaitan_aset ka JOIN aset ab ON ab.id = ka.aset_berwujud_id WHERE ka.atb_id = a.id AND ka.berlaku_sampai IS NULL) AS atb_induk
    FROM aset a JOIN klasifikasi_aset k ON k.id = a.klasifikasi_id JOIN unit_kerja u ON u.id = a.lokasi_id
    LEFT JOIN ruangan r ON r.id = a.ruangan_id LEFT JOIN unit_kerja up ON up.id = a.unit_pemakai_id
    LEFT JOIN aset_tanah tn ON tn.aset_id = a.id LEFT JOIN aset_bangunan bg ON bg.aset_id = a.id LEFT JOIN aset tb ON tb.id = bg.tanah_aset_id
    LEFT JOIN aset_peralatan pr ON pr.aset_id = a.id LEFT JOIN aset_bdp bd ON bd.aset_id = a.id LEFT JOIN aset bdt ON bdt.id = bd.tanah_aset_id
    LEFT JOIN aset_lainnya ln ON ln.aset_id = a.id LEFT JOIN aset_atb atb ON atb.aset_id = a.id
    WHERE ${w.join(' AND ')} ORDER BY u.kode, k.kode, a.tahun_perolehan, a.nup`, p);
}

module.exports = { lingkup, posisi, mutasi, mutasiRinci, bebanPenyusutan, laporanAset, daftarAset, subKelompok, periodeLaporan, kemarin, BAGIAN };
