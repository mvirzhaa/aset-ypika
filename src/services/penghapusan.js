'use strict';
/*
 * Penghapusan dan pemindahtanganan (Bab III; F-10, F-11).
 * Alur: usulan (A5/A7) -> rekomendasi Rektor (A3, unit di bawah UIKA) -> pertimbangan Pengawas/Pembina (A2, bila ada aset tidak bergerak)
 *  -> keputusan Ketua Pengurus (A1) -> penaksiran harga (A12, penjualan/tukar menukar) -> pelaksanaan (A13)
 *  -> persetujuan bukti oleh Rektor (A3) atau Ketua Pengurus (A1) untuk unit non-UIKA -> aset dihapus, jurnal, berita acara.
 */
const ref = require('./ref');
const jurnal = require('./jurnal');
const audit = require('../core/audit');
const asetSvc = require('./aset');
const { UserError } = asetSvc;
const r2 = jurnal.r2;

const PEMINDAHTANGANAN = ['penjualan', 'tukar_menukar', 'hibah'];
const PERLU_TAKSIR = ['penjualan', 'tukar_menukar'];
const CARA_LABEL = { penjualan: 'Penjualan', tukar_menukar: 'Tukar menukar', hibah: 'Hibah', pemusnahan: 'Pemusnahan', hilang: 'Hilang', musnah: 'Musnah', rusak_berat: 'Rusak berat dan tidak dapat diperbaiki', putusan_pengadilan: 'Putusan pengadilan', dibongkar: 'Dibongkar' };

async function isUika(unitId) { const u = await ref.unit(unitId); return u && u.kode.startsWith('1.'); }

async function buatUsulan(t, who, d) {
  const ids = [].concat(d.aset_ids || []).filter(Boolean);
  if (!ids.length) throw new UserError('Pilih minimal satu aset.');
  if (!CARA_LABEL[d.cara]) throw new UserError('Cara penghapusan tidak valid.');
  const sebab = PEMINDAHTANGANAN.includes(d.cara) ? 'pemindahtanganan' : 'kondisi_tertentu';
  if (!d.alasan) throw new UserError('Alasan penghapusan wajib diisi.');
  if (sebab === 'pemindahtanganan' && (!d.kajian_legalitas || !d.kajian_ekonomis)) throw new UserError('Pemindahtanganan wajib dilengkapi kajian legalitas dan kajian ekonomis (Bab III C.1.a).');
  const asets = await t.all('SELECT a.*, k.bergerak FROM aset a JOIN klasifikasi_aset k ON k.id = a.klasifikasi_id WHERE a.id = ANY($1::uuid[])', ['{' + ids.join(',') + '}']);
  if (asets.length !== ids.length) throw new UserError('Sebagian aset tidak ditemukan.');
  for (const a of asets) {
    if (a.status !== 'aktif') throw new UserError(`Aset ${a.nomor_aset} tidak aktif atau sedang diproses.`);
    if (a.lokasi_id !== d.unit_id) throw new UserError(`Aset ${a.nomor_aset} bukan milik sub unit pengusul.`);
  }
  const th = String(d.tanggal).slice(0, 4); const no = await jurnal.nextNo(t, 'UPH', th);
  const u = await t.one(`INSERT INTO usulan_penghapusan (nomor_usulan, unit_id, pengusul_id, tanggal, sebab, cara, alasan, kajian_legalitas, kajian_ekonomis, rencana_pembangunan, ada_tidak_bergerak)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [`UPH/${th}/${String(no).padStart(3, '0')}`, d.unit_id, who.user_id, d.tanggal, sebab, d.cara, d.alasan, d.kajian_legalitas || null, d.kajian_ekonomis || null, d.rencana_pembangunan || null, asets.some(a => !a.bergerak)]);
  for (const a of asets) {
    await t.query('INSERT INTO usulan_aset (usulan_id, aset_id, nilai_buku_saat_usul, kondisi_saat_usul) VALUES ($1,$2,$3,$4)', [u.id, a.id, r2(a.harga_perolehan - a.akumulasi_penyusutan), a.kondisi]);
    await t.query("UPDATE aset SET status = 'usulan_hapus' WHERE id = $1", [a.id]);
  }
  await audit.log(t, who, 'ajukan', 'usulan_penghapusan', u.id, `Usulan penghapusan ${u.nomor_usulan} (${CARA_LABEL[d.cara]}, ${asets.length} aset)`, null, { nomor: u.nomor_usulan, cara: d.cara, aset: asets.map(a => a.nomor_aset) });
  return u;
}

/* Tahap berikutnya yang diharapkan dan peran yang berwenang */
async function tahapBerikut(u) {
  const uika = await isUika(u.unit_id);
  if (u.status === 'diajukan') {
    if (uika) return { tahap: 'rekomendasi_rektor', peran: 'A3', label: 'Rekomendasi Rektor' };
    if (u.ada_tidak_bergerak) return { tahap: 'pertimbangan', peran: 'A2', label: 'Pertimbangan Pengawas dan Pembina' };
    return { tahap: 'keputusan_pengurus', peran: 'A1', label: 'Keputusan Ketua Pengurus' };
  }
  if (u.status === 'direkomendasi') {
    if (u.ada_tidak_bergerak) return { tahap: 'pertimbangan', peran: 'A2', label: 'Pertimbangan Pengawas dan Pembina' };
    return { tahap: 'keputusan_pengurus', peran: 'A1', label: 'Keputusan Ketua Pengurus' };
  }
  if (u.status === 'dipertimbangkan') return { tahap: 'keputusan_pengurus', peran: 'A1', label: 'Keputusan Ketua Pengurus' };
  if (u.status === 'disetujui') {
    if (PERLU_TAKSIR.includes(u.cara)) return { tahap: 'penaksiran', peran: 'A12', label: 'Penaksiran harga oleh Tim Penaksir' };
    return { tahap: 'pelaksanaan', peran: 'A13', label: 'Pelaksanaan oleh Tim Penghapusan' };
  }
  if (u.status === 'ditaksir') return { tahap: 'pelaksanaan', peran: 'A13', label: 'Pelaksanaan oleh Tim Penghapusan' };
  if (u.status === 'dilaksanakan') {
    if (u.sebab === 'pemindahtanganan') return uika ? { tahap: 'persetujuan_bukti_rektor', peran: 'A3', label: 'Persetujuan bukti pemindahtanganan oleh Rektor' } : { tahap: 'persetujuan_bukti_rektor', peran: 'A1', label: 'Persetujuan bukti oleh Ketua Pengurus' };
    return { tahap: 'penyelesaian', peran: 'A13', label: 'Penyelesaian dan berita acara' };
  }
  return null;
}

async function putuskan(t, who, usulanId, d) {
  const u = await t.one('SELECT * FROM usulan_penghapusan WHERE id = $1 FOR UPDATE', [usulanId]);
  const nx = await tahapBerikut(u);
  if (!nx || !['rekomendasi_rektor', 'pertimbangan', 'keputusan_pengurus'].includes(nx.tahap)) throw new UserError('Usulan tidak sedang menunggu keputusan.');
  const setuju = d.keputusan === 'setuju';
  let tahap = nx.tahap;
  if (tahap === 'pertimbangan') tahap = d.sebagai === 'pembina' ? 'pertimbangan_pembina' : 'pertimbangan_pengawas';
  if (tahap === 'keputusan_pengurus' && setuju && !d.nomor_surat) throw new UserError('Nomor Surat Keputusan Ketua Pengurus wajib diisi.');
  await t.query('INSERT INTO persetujuan_penghapusan (usulan_id, tahap, pengambil_id, keputusan, nomor_surat, catatan, tanggal) VALUES ($1,$2,$3,$4,$5,$6,$7)', [usulanId, tahap, who.user_id, setuju ? 'setuju' : 'tolak', d.nomor_surat || null, d.catatan || null, d.tanggal]);
  let status;
  if (!setuju && tahap !== 'pertimbangan_pengawas' && tahap !== 'pertimbangan_pembina') status = 'ditolak';
  else if (tahap === 'rekomendasi_rektor') status = 'direkomendasi';
  else if (tahap.startsWith('pertimbangan')) status = 'dipertimbangkan';
  else status = 'disetujui';
  if (status === 'ditolak') await t.query("UPDATE aset SET status = 'aktif' WHERE id IN (SELECT aset_id FROM usulan_aset WHERE usulan_id = $1) AND status = 'usulan_hapus'", [usulanId]);
  await t.query('UPDATE usulan_penghapusan SET status = $2, nomor_sk_persetujuan = CASE WHEN $3 THEN $4 ELSE nomor_sk_persetujuan END, tanggal_sk_persetujuan = CASE WHEN $3 THEN $5::date ELSE tanggal_sk_persetujuan END WHERE id = $1',
    [usulanId, status, tahap === 'keputusan_pengurus' && setuju, d.nomor_surat || null, d.tanggal]);
  await audit.log(t, who, setuju ? 'setuju' : 'tolak', 'usulan_penghapusan', usulanId, `${tahap.replace(/_/g, ' ')} ${u.nomor_usulan}: ${setuju ? 'setuju' : 'tolak'}`, { status: u.status }, { status, catatan: d.catatan });
  return status;
}

function hitungTaksiran(rumus, x, a) {
  const n = v => Number(v || 0);
  switch (rumus) {
    case 'kondisi_fisik': return r2(n(a.harga_perolehan) * n(x.persen_kondisi) / 100);
    case 'bangunan': return r2(n(a.harga_perolehan) * n(x.persen_kondisi) / 100);
    case 'besi_tua': case 'kendaraan_besi_tua': return r2(n(x.berat_kg) * n(x.harga_per_kg));
    case 'tanah': return r2(Math.max(n(x.harga_pasar), n(x.njop)));
    case 'kendaraan': return r2(n(x.harga_pasar) * n(x.persen_kondisi) / 100 * 0.9);
    default: throw new UserError('Rumus taksiran tidak dikenal');
  }
}
async function taksir(t, who, usulanId, asetId, x) {
  const u = await t.one('SELECT * FROM usulan_penghapusan WHERE id = $1 FOR UPDATE', [usulanId]);
  if (u.status !== 'disetujui' || !PERLU_TAKSIR.includes(u.cara)) throw new UserError('Usulan tidak memerlukan atau belum siap ditaksir.');
  const a = await t.one('SELECT a.* FROM aset a JOIN usulan_aset ua ON ua.aset_id = a.id AND ua.usulan_id = $1 WHERE a.id = $2', [usulanId, asetId]);
  if (!a) throw new UserError('Aset bukan bagian dari usulan.');
  if (x.rumus === 'tanah' && !x.penilai_independen) throw new UserError('Taksiran tanah wajib memakai jasa penilai independen (Bab III G.3.c).');
  const taksiran = hitungTaksiran(x.rumus, x, a);
  await t.query(`INSERT INTO penaksiran_harga (usulan_id, aset_id, rumus, harga_dasar, persen_kondisi, berat_kg, harga_per_kg, njop, harga_pasar, taksiran, penilai_independen, penaksir_id, tanggal)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (usulan_id, aset_id) DO UPDATE SET rumus=EXCLUDED.rumus, harga_dasar=EXCLUDED.harga_dasar, persen_kondisi=EXCLUDED.persen_kondisi,
      berat_kg=EXCLUDED.berat_kg, harga_per_kg=EXCLUDED.harga_per_kg, njop=EXCLUDED.njop, harga_pasar=EXCLUDED.harga_pasar, taksiran=EXCLUDED.taksiran, penilai_independen=EXCLUDED.penilai_independen, penaksir_id=EXCLUDED.penaksir_id, tanggal=EXCLUDED.tanggal`,
  [usulanId, asetId, x.rumus, a.harga_perolehan, x.persen_kondisi || null, x.berat_kg || null, x.harga_per_kg || null, x.njop || null, x.harga_pasar || null, taksiran, x.penilai_independen || null, who.user_id, x.tanggal]);
  const sisa = await t.one('SELECT count(*) n FROM usulan_aset ua WHERE ua.usulan_id = $1 AND NOT EXISTS (SELECT 1 FROM penaksiran_harga p WHERE p.usulan_id = ua.usulan_id AND p.aset_id = ua.aset_id)', [usulanId]);
  if (Number(sisa.n) === 0) await t.query("UPDATE usulan_penghapusan SET status = 'ditaksir' WHERE id = $1", [usulanId]);
  await audit.log(t, who, 'taksir', 'penaksiran_harga', `${usulanId}/${asetId}`, `Taksiran ${a.nomor_aset}: Rp${taksiran.toLocaleString('id-ID')}`, null, { rumus: x.rumus, taksiran });
  return taksiran;
}

async function laksanakan(t, who, usulanId, asetId, x) {
  const u = await t.one('SELECT * FROM usulan_penghapusan WHERE id = $1 FOR UPDATE', [usulanId]);
  const siap = PERLU_TAKSIR.includes(u.cara) ? u.status === 'ditaksir' : u.status === 'disetujui';
  if (!siap) throw new UserError('Usulan belum siap dilaksanakan.');
  const ua = await t.one('SELECT * FROM usulan_aset WHERE usulan_id = $1 AND aset_id = $2', [usulanId, asetId]);
  if (!ua) throw new UserError('Aset bukan bagian dari usulan.');
  const nilai = r2(x.nilai_realisasi || 0);
  if (PERLU_TAKSIR.includes(u.cara)) {
    const p = await t.one('SELECT taksiran FROM penaksiran_harga WHERE usulan_id = $1 AND aset_id = $2', [usulanId, asetId]);
    if (nilai < Number(p.taksiran)) throw new UserError(`Nilai realisasi Rp${nilai.toLocaleString('id-ID')} di bawah taksiran harga minimum Rp${Number(p.taksiran).toLocaleString('id-ID')}.`);
  }
  await t.query(`INSERT INTO pelaksanaan_pemindahtanganan (usulan_id, aset_id, cara, nilai_realisasi, pihak_lain, tanggal, keterangan, pelaksana_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (usulan_id, aset_id) DO UPDATE SET nilai_realisasi=EXCLUDED.nilai_realisasi, pihak_lain=EXCLUDED.pihak_lain, tanggal=EXCLUDED.tanggal, keterangan=EXCLUDED.keterangan, pelaksana_id=EXCLUDED.pelaksana_id`,
  [usulanId, asetId, u.cara, nilai, x.pihak_lain || null, x.tanggal, x.keterangan || null, who.user_id]);
  const sisa = await t.one('SELECT count(*) n FROM usulan_aset ua WHERE ua.usulan_id = $1 AND NOT EXISTS (SELECT 1 FROM pelaksanaan_pemindahtanganan p WHERE p.usulan_id = ua.usulan_id AND p.aset_id = ua.aset_id)', [usulanId]);
  if (Number(sisa.n) === 0) await t.query("UPDATE usulan_penghapusan SET status = 'dilaksanakan' WHERE id = $1", [usulanId]);
  await audit.log(t, who, 'laksanakan', 'pelaksanaan_pemindahtanganan', `${usulanId}/${asetId}`, `Pelaksanaan ${u.cara} Rp${nilai.toLocaleString('id-ID')}`, null, { cara: u.cara, nilai, pihak_lain: x.pihak_lain });
}

/* Persetujuan bukti (pemindahtanganan) atau penyelesaian (kondisi tertentu): aset dihapus, transaksi, jurnal, berita acara */
async function selesaikan(t, who, usulanId, d) {
  const u = await t.one('SELECT * FROM usulan_penghapusan WHERE id = $1 FOR UPDATE', [usulanId]);
  if (u.status !== 'dilaksanakan') throw new UserError('Pelaksanaan belum lengkap.');
  if (u.sebab === 'pemindahtanganan') await t.query('INSERT INTO persetujuan_penghapusan (usulan_id, tahap, pengambil_id, keputusan, nomor_surat, catatan, tanggal) VALUES ($1,$2,$3,$4,$5,$6,$7)', [usulanId, 'persetujuan_bukti_rektor', who.user_id, 'setuju', d.nomor_surat || null, d.catatan || null, d.tanggal]);
  const th = String(d.tanggal).slice(0, 4); const no = await jurnal.nextNo(t, 'BAPH', th);
  const nomorBA = `BA-PH/${th}/${String(no).padStart(3, '0')}`;
  const rows = await t.all('SELECT p.*, a.* , p.id AS pel_id FROM pelaksanaan_pemindahtanganan p JOIN aset a ON a.id = p.aset_id WHERE p.usulan_id = $1', [usulanId]);
  for (const a of rows) {
    const k = await ref.klas(a.klasifikasi_id); const m = await ref.akunAset(k);
    const H = r2(a.harga_perolehan); const A = r2(a.akumulasi_penyusutan); const NB = r2(H - A); const R = r2(a.nilai_realisasi);
    let jenis, bagian, aturan; const baris = [];
    if (['penjualan', 'tukar_menukar'].includes(u.cara)) { jenis = 'T-06'; bagian = 'C.a'; aturan = 'J-13'; }
    else if (u.cara === 'hibah') { jenis = 'T-07'; bagian = 'C.b'; aturan = 'J-14'; }
    else { jenis = 'T-10'; bagian = 'C.e'; aturan = 'J-15'; }
    if (k.golongan === 7) aturan = 'J-22';
    if (u.cara === 'penjualan' && R) baris.push({ akun: '1-11-002', unit_id: a.lokasi_id, debit: R, uraian: 'Hasil penjualan ' + a.nomor_aset });
    if (A && m.akun_akumulasi) baris.push({ akun: m.akun_akumulasi, unit_id: a.lokasi_id, debit: A });
    baris.push({ akun: m.akun_aset, unit_id: a.lokasi_id, kredit: H, aset_id: a.id });
    const selisih = r2((u.cara === 'penjualan' ? R : 0) - NB); // positif = laba
    if (jenis === 'T-10') { if (R) baris.push({ akun: '1-11-002', unit_id: a.lokasi_id, debit: R, uraian: 'Ganti rugi/penerimaan ' + a.nomor_aset }); const rugi = r2(NB - R); if (rugi > 0) baris.push({ akun: '6-12-001', unit_id: a.lokasi_id, debit: rugi }); else if (rugi < 0) baris.push({ akun: '6-11-001', unit_id: a.lokasi_id, kredit: -rugi }); }
    else if (selisih > 0) baris.push({ akun: '6-11-001', unit_id: a.lokasi_id, kredit: selisih });
    else if (selisih < 0) baris.push({ akun: '6-11-001', unit_id: a.lokasi_id, debit: -selisih });
    const jr = await jurnal.create(t, who, { tanggal: a.tanggal, aturan, kategori_arus: R ? 'investasi' : null, uraian: `Penghapusan ${a.nomor_aset} (${CARA_LABEL[u.cara]}, ${u.nomor_usulan})`, rujukan_tabel: 'usulan_penghapusan', rujukan_id: usulanId, baris, post: d.postJurnal, penyetuju_id: d.penyetuju_id });
    const tx = await asetSvc.insertTx(t, who, { aset_id: a.aset_id, jenis, efek: 'keluar', arah: 'kurang', bagian, tanggal: a.tanggal, unit_id: a.lokasi_id, klasifikasi_id: a.klasifikasi_id, nomor_aset: a.nomor_aset, jumlah: a.jumlah, nilai: H, akumulasi: -A, keterangan: `${CARA_LABEL[u.cara]} (${u.nomor_usulan}; ${nomorBA})`, rujukan_tabel: 'usulan_penghapusan', rujukan_id: usulanId, jurnal_id: jr && jr.id });
    await t.query('UPDATE pelaksanaan_pemindahtanganan SET jurnal_id = $2, transaksi_id = $3 WHERE id = $1', [a.pel_id, jr && jr.id, tx.id]);
    await t.query("UPDATE aset SET status = 'dihapus', tanggal_hapus = $2, diubah_pada = now(), diubah_oleh = $3 WHERE id = $1", [a.aset_id, a.tanggal, who.user_id]);
    await t.query("UPDATE label_aset SET status = 'nonaktif', alasan_nonaktif = 'Aset dihapus' WHERE aset_id = $1 AND status IN ('belum_cetak','tercetak','terpasang')", [a.aset_id]);
    await t.query("UPDATE keterkaitan_aset SET berlaku_sampai = $2, catatan = coalesce(catatan,'') || ' (aset dihapus)' WHERE (aset_berwujud_id = $1 OR atb_id = $1) AND berlaku_sampai IS NULL", [a.aset_id, a.tanggal]);
  }
  await t.query("UPDATE usulan_penghapusan SET status = 'selesai', nomor_berita_acara = $2, tanggal_berita_acara = $3 WHERE id = $1", [usulanId, nomorBA, d.tanggal]);
  await audit.log(t, who, 'selesai', 'usulan_penghapusan', usulanId, `Penghapusan ${u.nomor_usulan} selesai; ${nomorBA}`, { status: 'dilaksanakan' }, { status: 'selesai', berita_acara: nomorBA });
  return nomorBA;
}

module.exports = { buatUsulan, tahapBerikut, putuskan, taksir, laksanakan, selesaikan, hitungTaksiran, CARA_LABEL, PERLU_TAKSIR };
