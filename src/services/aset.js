'use strict';
/*
 * Layanan aset: registrasi (F-01), BDP dan kapitalisasi (F-02), penomoran dan label (F-03, F-21),
 * mutasi antar unit (F-04), kondisi dan reklasifikasi (F-05), koreksi nilai (UC-48), ATB (F-22, F-23).
 * Semua fungsi menerima t (transaksi), who (pelaku dari audit.actorOf) dan menulis log audit.
 */
const ref = require('./ref');
const jurnal = require('./jurnal');
const audit = require('../core/audit');

const r2 = jurnal.r2;
const pad = n => (n > 999 ? String(n).padStart(4, '0') : String(n).padStart(3, '0'));
function formatNomor(kodeLokasi, tahun, kode5, nup) { return `${kodeLokasi}.${tahun}.${kode5}.${pad(nup)}`; }
function addMonths(dateStr, n) { const [y, m] = String(dateStr).slice(0, 7).split('-').map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}-01`; }
const BANK = '1-11-002';

class UserError extends Error { constructor(m) { super(m); this.user = true; } }

async function nextNup(t, lokasiId, tahun, klasId) {
  // menyesuaikan dengan NUP terbesar yang sudah ada (misalnya data hasil impor), lalu menaikkan satu secara atomik
  const r = await t.one(`INSERT INTO nomor_urut_aset (lokasi_id, tahun, klasifikasi_id, terakhir)
     VALUES ($1,$2,$3, 1 + coalesce((SELECT max(nup) FROM aset WHERE lokasi_id=$1 AND tahun_perolehan=$2 AND klasifikasi_id=$3), 0))
     ON CONFLICT (lokasi_id, tahun, klasifikasi_id) DO UPDATE SET terakhir = nomor_urut_aset.terakhir + 1 RETURNING terakhir`, [lokasiId, tahun, klasId]);
  return r.terakhir;
}

function templatFor(k) {
  if (['3.04', '3.05'].includes(k.kode.slice(0, 4)) || ['3.02.03', '3.01.03'].includes(k.kode)) return 1;
  if (['3.03.01', '3.03.03', '3.01.05'].includes(k.kode)) return 3;
  return 2;
}

async function buatLabel(t, who, aset, k, status) {
  if (!k.label_fisik) return null;
  const v = await t.one('SELECT coalesce(max(versi),0)+1 AS v FROM label_aset WHERE aset_id = $1', [aset.id]);
  return t.one(`INSERT INTO label_aset (aset_id, nomor_aset, versi, templat_id, isi_qr, status, dibuat_oleh, dicetak_pada, dipasang_pada)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [aset.id, aset.nomor_aset, v.v, templatFor(k), 'YPIKA-ASET:' + aset.nomor_aset, status || 'belum_cetak', who.user_id,
    status && status !== 'belum_cetak' ? aset.tanggal_perolehan : null, status === 'terpasang' ? aset.tanggal_perolehan : null]);
}

const SUMBER_TX = { pengadaan: ['T-01', 'B.1'], hibah: ['T-04', 'B.4'], kerja_sama: ['T-05', 'B.5'], tukar_menukar: ['T-05', 'B.5'], inventarisasi: ['T-03', 'B.3'], putusan_pengadilan: ['T-03', 'B.3'], lainnya: ['T-03', 'B.3'] };

async function insertTx(t, who, x) {
  return t.one(`INSERT INTO transaksi_aset (aset_id, jenis_transaksi, efek, arah, bagian_laporan, tanggal, unit_id, klasifikasi_id, nomor_aset, jumlah, nilai, akumulasi, keterangan, rujukan_tabel, rujukan_id, jurnal_id, dibuat_oleh)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
  [x.aset_id, x.jenis, x.efek, x.arah, x.bagian, x.tanggal, x.unit_id, x.klasifikasi_id, x.nomor_aset, x.jumlah || 0, r2(x.nilai), r2(x.akumulasi || 0), x.keterangan || null, x.rujukan_tabel || null, x.rujukan_id == null ? null : String(x.rujukan_id), x.jurnal_id || null, who.user_id || null]);
}

const DETAIL = {
  1: ['aset_tanah', ['luas_m2', 'letak_alamat', 'status_hak', 'sertifikat_tanggal', 'sertifikat_nomor', 'penggunaan', 'koordinat', 'njop']],
  2: ['aset_bangunan', ['bertingkat', 'beton', 'jumlah_lantai', 'luas_lantai_m2', 'letak_alamat', 'dokumen_tanggal', 'dokumen_nomor', 'luas_tanah_m2', 'status_tanah', 'tanah_aset_id', 'jenis_bangunan']],
  3: ['aset_peralatan', ['merk_tipe', 'ukuran_cc', 'bahan', 'nomor_pabrik', 'nomor_rangka', 'nomor_mesin', 'nomor_polisi', 'nomor_bpkb']],
  4: ['aset_bdp', ['jenis_bangunan', 'bertingkat', 'beton', 'luas_lantai_m2', 'letak_alamat', 'kontrak_tanggal', 'kontrak_nomor', 'tanggal_mulai', 'status_tanah', 'tanah_aset_id', 'nilai_kontrak', 'persen_fisik']],
  5: ['aset_lainnya', ['judul_penulis', 'spesifikasi_buku', 'asal_daerah', 'pencipta', 'spesifikasi_bahan', 'jenis_hewan_tumbuhan', 'ukuran', 'tahun_cetak']],
  7: ['aset_atb', ['jenis', 'penerbit', 'versi', 'cara_perolehan', 'nomor_lisensi', 'jumlah_pengguna', 'berlaku_mulai', 'berlaku_sampai', 'lokasi_pasang', 'pengingat_hari']],
};
const BOOL = new Set(['bertingkat', 'beton']);
function cleanVal(k, v) {
  if (BOOL.has(k)) return v === true || v === 'true' || v === '1' || v === 'ya' || v === 'on';
  if (v === undefined || v === '') return null;
  return v;
}
async function simpanDetail(t, golongan, asetId, d) {
  const spec = DETAIL[golongan]; if (!spec) return;
  const [tbl, cols] = spec;
  const DEF = { pengingat_hari: '90,60,30', jenis_bangunan: golongan === 4 ? 'P' : 'permanen', persen_fisik: 0 };
  const vals = cols.map(c => { const v = cleanVal(c, (d || {})[c]); return v === null && DEF[c] !== undefined ? DEF[c] : v; });
  const set = cols.map((c, i) => `${c} = $${i + 2}`).join(', ');
  await t.query(`INSERT INTO ${tbl} (aset_id, ${cols.join(', ')}) VALUES ($1, ${cols.map((c, i) => '$' + (i + 2)).join(', ')})
                 ON CONFLICT (aset_id) DO UPDATE SET ${set}`, [asetId, ...vals]);
}

/* ------------------------------------------------------------------ registrasi */
async function registrasi(t, who, d) {
  const k = await ref.klas(d.klasifikasi_id);
  if (!k || k.tingkat !== 3 || !k.aktif) throw new UserError('Pilih sub kelompok klasifikasi aset yang aktif.');
  const lok = await ref.unit(d.lokasi_id);
  if (!lok || lok.tingkat !== 2) throw new UserError('Lokasi harus sub unit yang memiliki kode lokasi.');
  if (!d.nama || !String(d.nama).trim()) throw new UserError('Nama aset wajib diisi.');
  const tanggal = d.tanggal_perolehan;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(tanggal || ''))) throw new UserError('Tanggal perolehan wajib diisi.');
  const harga = r2(d.harga_perolehan);
  if (!(harga >= 0)) throw new UserError('Harga perolehan tidak valid.');
  const jumlah = Number(d.jumlah || (k.golongan === 1 ? (d.detail && d.detail.luas_m2) : 1) || 1);
  if (!(jumlah > 0)) throw new UserError('Jumlah harus lebih dari nol.');
  const batas = await ref.batasKapitalisasi(k);
  if (batas && !d.lewatiBatas && harga / jumlah < batas) throw new UserError(`Nilai satuan Rp${Math.round(harga / jumlah).toLocaleString('id-ID')} di bawah batas kapitalisasi Rp${batas.toLocaleString('id-ID')} untuk golongan ini; catat sebagai belanja pendapatan (beban), bukan aset tetap.`);
  if (d.ruangan_id) {
    const r = await t.one('SELECT unit_id FROM ruangan WHERE id = $1', [d.ruangan_id]);
    if (!r || r.unit_id !== d.lokasi_id) throw new UserError('Ruangan tidak berada di sub unit lokasi aset.');
  }
  const tahun = Number(d.tahun_perolehan || String(tanggal).slice(0, 4));
  let masa = k.disusutkan ? Number(d.masa_manfaat_bulan || 0) : 0;
  const khId = d.kelompok_harta_id ? Number(d.kelompok_harta_id) : k.kelompok_harta_id;
  if (k.disusutkan && !masa) {
    const c = await ref.load(); const kh = c.khById[khId];
    masa = kh ? kh.masa_manfaat_tahun * 12 : 0;
  }
  if (k.disusutkan && !(masa > 0)) throw new UserError('Masa manfaat wajib diisi untuk aset yang disusutkan.');
  const nup = await nextNup(t, lok.id, tahun, k.id);
  const warnNup = await ref.paramNum('nup_peringatan', 900);
  const nomor = formatNomor(lok.kode_lokasi, tahun, k.kode_lima_digit, nup);
  const a = await t.one(`INSERT INTO aset (nomor_aset, lokasi_id, unit_pemakai_id, ruangan_id, tahun_perolehan, tahun_perkiraan, klasifikasi_id, nup, nama, jumlah, satuan,
      sumber_perolehan, cara_bayar, pembatasan, dana, tanggal_perolehan, harga_perolehan, nilai_wajar, nilai_sisa, kelompok_harta_id, masa_manfaat_bulan, mulai_susut,
      kondisi, status, dasar_dokumen, keterangan, dibuat_oleh)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,'aktif',$24,$25,$26) RETURNING *`,
  [nomor, lok.id, d.unit_pemakai_id || null, d.ruangan_id || null, tahun, !!d.tahun_perkiraan, k.id, nup, String(d.nama).trim(), jumlah, d.satuan || k.satuan,
    d.sumber_perolehan || 'pengadaan', d.cara_bayar || (d.sumber_perolehan === 'hibah' ? 'hibah' : d.sumber_perolehan && d.sumber_perolehan !== 'pengadaan' ? 'nonkas' : 'tunai'),
    d.pembatasan === 'dengan' ? 'dengan' : 'tanpa', d.dana || null, tanggal, harga, !!d.nilai_wajar, r2(d.nilai_sisa || 0), khId || null, masa,
    masa ? addMonths(tanggal, 1) : null, d.kondisi || 'baik', d.dasar_dokumen || null, d.keterangan || null, who.user_id || null]);
  await simpanDetail(t, k.golongan, a.id, d.detail);
  const [jt, bag] = SUMBER_TX[a.sumber_perolehan] || SUMBER_TX.lainnya;
  // jurnal perolehan
  let jr = null;
  if (!d.saldoAwal && harga > 0) {
    const m = await ref.akunAset(k);
    let kredit, aturan, kategori = null;
    if (a.sumber_perolehan === 'pengadaan') {
      if (a.cara_bayar === 'kredit') { kredit = '2-11-001'; aturan = 'J-02'; } else { kredit = BANK; aturan = 'J-01'; kategori = 'investasi'; }
    } else if (a.sumber_perolehan === 'hibah') { kredit = a.pembatasan === 'dengan' ? '4-12-002' : '4-12-001'; aturan = a.pembatasan === 'dengan' ? 'J-08' : 'J-07'; }
    else if (a.sumber_perolehan === 'tukar_menukar') { kredit = '6-11-001'; aturan = 'J-14'; }
    else if (a.sumber_perolehan === 'inventarisasi' || a.sumber_perolehan === 'putusan_pengadilan') { kredit = '3-11-001'; aturan = 'J-23'; }
    else { kredit = '4-14-001'; aturan = 'J-07'; }
    if (k.golongan === 4) aturan = 'J-03';
    if (k.golongan === 7) aturan = k.kode === '7.04.01' ? 'J-20' : 'J-19';
    jr = await jurnal.create(t, who, {
      tanggal: d.tanggal_catat || tanggal, jenis: 'otomatis', aturan, kategori_arus: kategori, uraian: `Perolehan ${a.nama} (${nomor})`, rujukan_tabel: 'aset', rujukan_id: a.id,
      baris: [{ akun: m.akun_aset, unit_id: lok.id, debit: harga, aset_id: a.id, uraian: a.nama }, { akun: kredit, unit_id: lok.id, kredit: harga, uraian: a.nama }],
      post: d.postJurnal, penyetuju_id: d.penyetuju_id,
    });
    if (a.sumber_perolehan === 'hibah' && a.pembatasan === 'dengan') {
      await t.query('INSERT INTO sumbangan_terikat (pemberi, tanggal, jumlah, syarat, aset_id, unit_id) VALUES ($1,$2,$3,$4,$5,$6)',
        [d.pemberi || 'Pemberi hibah', tanggal, harga, d.syarat || 'Aset dipakai untuk tujuan yang ditetapkan pemberi selama masa manfaat', a.id, lok.id]);
    }
  }
  await insertTx(t, who, { aset_id: a.id, jenis: jt, efek: 'masuk', arah: 'tambah', bagian: bag, tanggal, unit_id: lok.id, klasifikasi_id: k.id, nomor_aset: nomor, jumlah, nilai: harga, keterangan: `Registrasi ${a.sumber_perolehan}`, rujukan_tabel: 'aset', rujukan_id: a.id, jurnal_id: jr && jr.id });
  await buatLabel(t, who, a, k, d.statusLabel);
  if (k.golongan === 7 && Array.isArray(d.kaitan)) for (const kt of d.kaitan) await kaitkan(t, who, a, kt, true);
  await audit.log(t, who, 'tambah', 'aset', a.id, `Registrasi aset ${nomor} ${a.nama} Rp${harga.toLocaleString('id-ID')}`, null, { nomor_aset: nomor, nama: a.nama, harga_perolehan: harga, sumber: a.sumber_perolehan, masa_manfaat_bulan: masa });
  a.peringatan_nup = nup >= warnNup ? `NUP ${nup} mendekati batas 999 untuk sub kelompok ini.` : null;
  return a;
}

/* ------------------------------------------------------------------ ubah data umum */
const EDITABLE = ['nama', 'unit_pemakai_id', 'ruangan_id', 'dana', 'dasar_dokumen', 'keterangan', 'nilai_sisa', 'masa_manfaat_bulan'];
async function ubah(t, who, asetId, d) {
  const a = await t.one('SELECT * FROM aset WHERE id = $1 FOR UPDATE', [asetId]);
  if (!a) throw new UserError('Aset tidak ditemukan');
  if (['dihapus', 'dibatalkan'].includes(a.status)) throw new UserError('Aset sudah dihapus dan tidak dapat diubah.');
  const k = await ref.klas(a.klasifikasi_id);
  const lama = {}; const baru = {};
  for (const f of EDITABLE) {
    if (d[f] === undefined) continue;
    let v = d[f] === '' ? null : d[f];
    if (f === 'masa_manfaat_bulan' || f === 'nilai_sisa') v = Number(v || 0);
    if (f === 'masa_manfaat_bulan' && k.disusutkan && v < a.bulan_tersusut + 1 && v !== a.masa_manfaat_bulan) throw new UserError('Masa manfaat baru tidak boleh lebih kecil dari bulan yang sudah disusutkan (' + a.bulan_tersusut + ').');
    if (f === 'ruangan_id' && v) {
      const r = await t.one('SELECT unit_id FROM ruangan WHERE id = $1', [v]);
      if (!r || r.unit_id !== a.lokasi_id) throw new UserError('Ruangan harus berada di sub unit aset. Untuk pindah unit gunakan Mutasi.');
    }
    if (String(a[f] ?? '') !== String(v ?? '')) { lama[f] = a[f]; baru[f] = v; }
  }
  if (!Object.keys(baru).length) return a;
  const sets = Object.keys(baru).map((f, i) => `${f} = $${i + 2}`).join(', ');
  await t.query(`UPDATE aset SET ${sets}, diubah_pada = now(), diubah_oleh = $${Object.keys(baru).length + 2} WHERE id = $1`, [asetId, ...Object.values(baru), who.user_id]);
  if (d.detail) await simpanDetail(t, k.golongan, asetId, d.detail);
  await audit.log(t, who, 'ubah', 'aset', asetId, `Ubah data aset ${a.nomor_aset}`, lama, baru);
  return t.one('SELECT * FROM aset WHERE id = $1', [asetId]);
}
async function ubahDetail(t, who, asetId, detail) {
  const a = await t.one('SELECT * FROM aset WHERE id = $1', [asetId]); const k = await ref.klas(a.klasifikasi_id);
  const [tbl] = DETAIL[k.golongan] || []; if (!tbl) return;
  const lama = await t.one(`SELECT * FROM ${tbl} WHERE aset_id = $1`, [asetId]);
  await simpanDetail(t, k.golongan, asetId, Object.assign({}, lama, detail));
  await audit.log(t, who, 'ubah', tbl, asetId, `Ubah detail KIAT ${a.nomor_aset}`, lama, detail);
}

/* ------------------------------------------------------------------ kondisi (F-05) */
async function ubahKondisi(t, who, asetId, kondisi, catatan, tanggal) {
  const a = await t.one('SELECT * FROM aset WHERE id = $1 FOR UPDATE', [asetId]);
  if (!['baik', 'rusak_ringan', 'rusak_berat'].includes(kondisi)) throw new UserError('Kondisi tidak valid');
  if (a.kondisi === kondisi) return;
  await t.query('INSERT INTO riwayat_kondisi (aset_id, kondisi_lama, kondisi_baru, catatan, tanggal, dilaporkan_oleh) VALUES ($1,$2,$3,$4,$5,$6)', [asetId, a.kondisi, kondisi, catatan || null, tanggal, who.user_id]);
  await t.query('UPDATE aset SET kondisi = $2, diubah_pada = now(), diubah_oleh = $3 WHERE id = $1', [asetId, kondisi, who.user_id]);
  await audit.log(t, who, 'ubah_kondisi', 'aset', asetId, `Kondisi ${a.nomor_aset}: ${a.kondisi} menjadi ${kondisi}`, { kondisi: a.kondisi }, { kondisi, catatan });
}

/* ------------------------------------------------------------------ kapitalisasi lanjutan, pemeliharaan, termin BDP (F-02) */
async function pengeluaran(t, who, asetId, d) {
  const a = await t.one('SELECT * FROM aset WHERE id = $1 FOR UPDATE', [asetId]);
  if (!a || !['aktif', 'dimanfaatkan'].includes(a.status)) throw new UserError('Aset tidak aktif.');
  const k = await ref.klas(a.klasifikasi_id); const m = await ref.akunAset(k);
  const jumlah = r2(d.jumlah); if (!(jumlah > 0)) throw new UserError('Jumlah pengeluaran harus lebih dari nol.');
  const tanggal = d.tanggal; const kredit = d.cara_bayar === 'kredit' ? '2-11-001' : BANK;
  let jenis, aturan, txId = null, debit = m.akun_aset, kategori = d.cara_bayar === 'kredit' ? null : 'investasi', bagian = null;
  if (k.golongan === 4 || k.kode === '7.04.01') { jenis = 'termin_bdp'; aturan = k.golongan === 4 ? 'J-03' : 'J-20'; bagian = 'B.1'; }
  else {
    const batas = await ref.batasKapitalisasi(k);
    const kap = (d.menambah_manfaat === true || d.menambah_manfaat === 'true' || d.menambah_manfaat === 'on') && jumlah >= batas;
    if (kap) { jenis = 'kapitalisasi'; aturan = 'J-05'; bagian = 'B.2'; }
    else { jenis = 'pemeliharaan'; aturan = 'J-06'; debit = k.golongan === 7 ? '5-12-002' : '5-12-001'; kategori = d.cara_bayar === 'kredit' ? null : 'operasi'; }
  }
  const row = await t.one(`INSERT INTO kapitalisasi_pengeluaran (aset_id, jenis, uraian, kategori, jumlah, menambah_manfaat, tambah_masa_bulan, cara_bayar, tanggal, dibuat_oleh)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, [asetId, jenis, d.uraian, jenis === 'termin_bdp' ? 'termin' : (d.kategori || (jenis === 'pemeliharaan' ? 'pemeliharaan' : 'renovasi')), jumlah, jenis === 'kapitalisasi', jenis === 'kapitalisasi' ? Number(d.tambah_masa_bulan || 0) : 0, d.cara_bayar === 'kredit' ? 'kredit' : 'tunai', tanggal, who.user_id]);
  const jr = await jurnal.create(t, who, {
    tanggal, aturan, kategori_arus: kategori, uraian: `${jenis === 'pemeliharaan' ? 'Pemeliharaan' : jenis === 'termin_bdp' ? 'Pembayaran termin' : 'Kapitalisasi'} ${a.nomor_aset}: ${d.uraian}`,
    rujukan_tabel: 'kapitalisasi_pengeluaran', rujukan_id: row.id,
    baris: [{ akun: debit, unit_id: a.lokasi_id, debit: jumlah, aset_id: jenis === 'pemeliharaan' ? null : a.id, uraian: d.uraian }, { akun: kredit, unit_id: a.lokasi_id, kredit: jumlah, uraian: d.uraian }],
    post: d.postJurnal, penyetuju_id: d.penyetuju_id,
  });
  if (jenis !== 'pemeliharaan') {
    const tambahMasa = jenis === 'kapitalisasi' ? Number(d.tambah_masa_bulan || 0) : 0;
    await t.query('UPDATE aset SET harga_perolehan = harga_perolehan + $2, masa_manfaat_bulan = masa_manfaat_bulan + $3, diubah_pada = now(), diubah_oleh = $4 WHERE id = $1', [asetId, jumlah, tambahMasa, who.user_id]);
    if (k.golongan === 4 && d.persen_fisik !== undefined) await t.query('UPDATE aset_bdp SET persen_fisik = $2 WHERE aset_id = $1', [asetId, Number(d.persen_fisik)]);
    const tx = await insertTx(t, who, { aset_id: a.id, jenis: jenis === 'termin_bdp' ? 'T-01' : 'T-02', efek: 'nilai', arah: 'tambah', bagian, tanggal, unit_id: a.lokasi_id, klasifikasi_id: a.klasifikasi_id, nomor_aset: a.nomor_aset, nilai: jumlah, keterangan: d.uraian, rujukan_tabel: 'kapitalisasi_pengeluaran', rujukan_id: row.id, jurnal_id: jr && jr.id });
    txId = tx.id;
  }
  await t.query('UPDATE kapitalisasi_pengeluaran SET jurnal_id = $2, transaksi_id = $3 WHERE id = $1', [row.id, jr && jr.id, txId]);
  await audit.log(t, who, 'tambah', 'kapitalisasi_pengeluaran', row.id, `${jenis} ${a.nomor_aset} Rp${jumlah.toLocaleString('id-ID')}`, null, { jenis, jumlah, uraian: d.uraian });
  return { ...row, jenis };
}

/* ------------------------------------------------------------------ koreksi nilai (UC-48) */
async function ajukanKoreksi(t, who, asetId, d) {
  const a = await t.one('SELECT * FROM aset WHERE id = $1', [asetId]);
  if (!['aktif', 'dimanfaatkan'].includes(a.status)) throw new UserError('Aset tidak aktif.');
  const nilai = r2(d.nilai); if (!(nilai > 0)) throw new UserError('Nilai koreksi harus lebih dari nol.');
  if (!d.alasan || String(d.alasan).trim().length < 10) throw new UserError('Alasan koreksi wajib dijelaskan (minimal 10 karakter).');
  if (d.arah === 'kurang' && nilai > Number(a.harga_perolehan) - Number(a.akumulasi_penyusutan)) throw new UserError('Koreksi kurang tidak boleh melebihi nilai buku.');
  const r = await t.one('INSERT INTO koreksi_nilai (aset_id, arah, nilai, alasan, tanggal, pengaju_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [asetId, d.arah === 'kurang' ? 'kurang' : 'tambah', nilai, d.alasan, d.tanggal, who.user_id]);
  await audit.log(t, who, 'ajukan', 'koreksi_nilai', r.id, `Usul koreksi ${r.arah} ${a.nomor_aset} Rp${nilai.toLocaleString('id-ID')}`, null, r);
  return r;
}
async function putuskanKoreksi(t, who, id, setuju, catatan, opts = {}) {
  const r = await t.one('SELECT * FROM koreksi_nilai WHERE id = $1 FOR UPDATE', [id]);
  if (!r || r.status !== 'diajukan') throw new UserError('Koreksi tidak dalam status diajukan.');
  if (r.pengaju_id === who.user_id) throw new UserError('Pemisahan tugas: pengaju tidak dapat menyetujui koreksinya sendiri.');
  if (!setuju) {
    await t.query("UPDATE koreksi_nilai SET status='ditolak', penyetuju_id=$2, disetujui_pada=now(), catatan_penyetuju=$3 WHERE id=$1", [id, who.user_id, catatan || null]);
    await audit.log(t, who, 'tolak', 'koreksi_nilai', id, 'Tolak koreksi nilai', { status: 'diajukan' }, { status: 'ditolak' });
    return;
  }
  const a = await t.one('SELECT * FROM aset WHERE id = $1 FOR UPDATE', [r.aset_id]); const k = await ref.klas(a.klasifikasi_id); const m = await ref.akunAset(k);
  if (r.arah === 'kurang' && Number(r.nilai) > Number(a.harga_perolehan) - Number(a.akumulasi_penyusutan)) throw new UserError('Koreksi kurang melebihi nilai buku saat ini.');
  const tambah = r.arah === 'tambah';
  const jr = await jurnal.create(t, who, {
    tanggal: r.tanggal, aturan: 'J-23', uraian: `Koreksi nilai ${tambah ? 'menambah' : 'mengurangi'} ${a.nomor_aset}: ${r.alasan}`, rujukan_tabel: 'koreksi_nilai', rujukan_id: id,
    baris: tambah ? [{ akun: m.akun_aset, unit_id: a.lokasi_id, debit: r.nilai, aset_id: a.id }, { akun: '3-11-001', unit_id: a.lokasi_id, kredit: r.nilai }]
      : [{ akun: '3-11-001', unit_id: a.lokasi_id, debit: r.nilai }, { akun: m.akun_aset, unit_id: a.lokasi_id, kredit: r.nilai, aset_id: a.id }],
    post: opts.postJurnal, penyetuju_id: opts.penyetuju_id,
  });
  const tx = await insertTx(t, who, { aset_id: a.id, jenis: tambah ? 'T-03' : 'T-08', efek: 'nilai', arah: r.arah, bagian: tambah ? 'B.3' : 'C.c', tanggal: r.tanggal, unit_id: a.lokasi_id, klasifikasi_id: a.klasifikasi_id, nomor_aset: a.nomor_aset, nilai: r.nilai, keterangan: r.alasan, rujukan_tabel: 'koreksi_nilai', rujukan_id: id, jurnal_id: jr && jr.id });
  await t.query(`UPDATE aset SET harga_perolehan = harga_perolehan ${tambah ? '+' : '-'} $2, diubah_pada = now(), diubah_oleh = $3 WHERE id = $1`, [a.id, r.nilai, who.user_id]);
  await t.query("UPDATE koreksi_nilai SET status='disetujui', penyetuju_id=$2, disetujui_pada=now(), catatan_penyetuju=$3, transaksi_id=$4, jurnal_id=$5 WHERE id=$1", [id, who.user_id, catatan || null, tx.id, jr && jr.id]);
  await audit.log(t, who, 'setuju', 'koreksi_nilai', id, `Setujui koreksi ${r.arah} ${a.nomor_aset} Rp${Number(r.nilai).toLocaleString('id-ID')}`, { status: 'diajukan', harga_perolehan: a.harga_perolehan }, { status: 'disetujui' });
}

/* ------------------------------------------------------------------ reklasifikasi, BDP selesai, ATB dalam pengerjaan selesai (F-05, F-02, F-22) */
async function reklasifikasi(t, who, asetId, klasBaruId, d) {
  const a = await t.one('SELECT * FROM aset WHERE id = $1 FOR UPDATE', [asetId]);
  if (!['aktif', 'dimanfaatkan'].includes(a.status)) throw new UserError('Aset tidak aktif.');
  const kl = await ref.klas(a.klasifikasi_id); const kb = await ref.klas(klasBaruId);
  if (!kb || kb.tingkat !== 3 || !kb.aktif) throw new UserError('Pilih sub kelompok tujuan yang aktif.');
  if (kb.id === kl.id) throw new UserError('Klasifikasi tujuan sama dengan klasifikasi sekarang.');
  if ((kl.golongan === 7) !== (kb.golongan === 7)) throw new UserError('Aset tak berwujud tidak dapat direklasifikasi menjadi aset berwujud, dan sebaliknya.');
  const lok = await ref.unit(a.lokasi_id);
  const tanggal = d.tanggal;
  const A = r2(a.akumulasi_penyusutan); const H = r2(a.harga_perolehan);
  const nup = await nextNup(t, a.lokasi_id, a.tahun_perolehan, kb.id);
  const nomorBaru = formatNomor(lok.kode_lokasi, a.tahun_perolehan, kb.kode_lima_digit, nup);
  const ml = await ref.akunAset(kl); const mb = await ref.akunAset(kb);
  let aturan = 'J-11'; let alasan = 'reklasifikasi';
  if (kl.golongan === 4) { aturan = 'J-04'; alasan = 'pengalihan_bdp'; }
  if (kl.kode === '7.04.01') { aturan = 'J-21'; alasan = 'pengalihan_bdp'; }
  const baris = [];
  if (ml.akun_aset !== mb.akun_aset && H) baris.push({ akun: mb.akun_aset, unit_id: a.lokasi_id, debit: H, aset_id: a.id }, { akun: ml.akun_aset, unit_id: a.lokasi_id, kredit: H, aset_id: a.id });
  if (A && ml.akun_akumulasi !== mb.akun_akumulasi && ml.akun_akumulasi && mb.akun_akumulasi) baris.push({ akun: ml.akun_akumulasi, unit_id: a.lokasi_id, debit: A }, { akun: mb.akun_akumulasi, unit_id: a.lokasi_id, kredit: A });
  const jr = baris.length ? await jurnal.create(t, who, { tanggal, aturan, uraian: `${aturan === 'J-11' ? 'Reklasifikasi' : 'Pengalihan'} ${a.nomor_aset} ke ${kb.kode} ${kb.nama}`, rujukan_tabel: 'aset', rujukan_id: a.id, baris, post: d.postJurnal, penyetuju_id: d.penyetuju_id }) : null;
  await insertTx(t, who, { aset_id: a.id, jenis: 'T-09', efek: 'keluar', arah: 'kurang', bagian: 'C.d', tanggal, unit_id: a.lokasi_id, klasifikasi_id: kl.id, nomor_aset: a.nomor_aset, jumlah: a.jumlah, nilai: H, akumulasi: -A, keterangan: `${alasan === 'pengalihan_bdp' ? 'Pengalihan' : 'Reklasifikasi'} ke ${kb.kode}: ${d.alasan || ''}`, rujukan_tabel: 'aset', rujukan_id: a.id, jurnal_id: jr && jr.id });
  await insertTx(t, who, { aset_id: a.id, jenis: 'T-02', efek: 'masuk', arah: 'tambah', bagian: 'B.2', tanggal, unit_id: a.lokasi_id, klasifikasi_id: kb.id, nomor_aset: nomorBaru, jumlah: d.jumlah || a.jumlah, nilai: H, akumulasi: A, keterangan: `${alasan === 'pengalihan_bdp' ? 'Pengalihan' : 'Reklasifikasi'} dari ${kl.kode}: ${d.alasan || ''}`, rujukan_tabel: 'aset', rujukan_id: a.id, jurnal_id: jr && jr.id });
  let masa = kb.disusutkan ? Number(d.masa_manfaat_bulan || 0) : 0;
  if (kb.disusutkan && !masa) { const c = await ref.load(); const kh = c.khById[kb.kelompok_harta_id]; masa = Math.max(a.masa_manfaat_bulan, kh ? kh.masa_manfaat_tahun * 12 : 0); }
  const mulai = a.mulai_susut || (masa ? addMonths(tanggal, 1) : null);
  await t.query(`UPDATE aset SET klasifikasi_id=$2, nup=$3, nomor_aset=$4, kelompok_harta_id=$5, masa_manfaat_bulan=$6, mulai_susut=$7, satuan=$8, jumlah=$9, diubah_pada=now(), diubah_oleh=$10 WHERE id=$1`,
    [a.id, kb.id, nup, nomorBaru, kb.kelompok_harta_id, masa, kl.golongan === 4 || kl.kode === '7.04.01' ? addMonths(tanggal, 1) : mulai, kb.satuan, d.jumlah || a.jumlah, who.user_id]);
  await t.query('INSERT INTO riwayat_nomor (aset_id, nomor_lama, nomor_baru, alasan, tanggal, dibuat_oleh) VALUES ($1,$2,$3,$4,$5,$6)', [a.id, a.nomor_aset, nomorBaru, alasan, tanggal, who.user_id]);
  if (kl.golongan !== kb.golongan) await simpanDetail(t, kb.golongan, a.id, d.detail || {});
  if (kl.golongan === 4) await t.query('UPDATE aset_bdp SET aset_hasil_id = $1, persen_fisik = 100 WHERE aset_id = $1', [a.id]);
  await t.query("UPDATE label_aset SET status='nonaktif', alasan_nonaktif='Nomor berubah (reklasifikasi)' WHERE aset_id=$1 AND status IN ('belum_cetak','tercetak','terpasang')", [a.id]);
  const na = await t.one('SELECT * FROM aset WHERE id = $1', [a.id]);
  await buatLabel(t, who, na, kb);
  await audit.log(t, who, 'reklasifikasi', 'aset', a.id, `${a.nomor_aset} menjadi ${nomorBaru}`, { nomor_aset: a.nomor_aset, klasifikasi: kl.kode }, { nomor_aset: nomorBaru, klasifikasi: kb.kode, alasan: d.alasan });
  return na;
}

/* ------------------------------------------------------------------ mutasi antar unit (F-04) */
async function ajukanMutasi(t, who, asetId, d) {
  const a = await t.one('SELECT * FROM aset WHERE id = $1', [asetId]);
  if (!a || a.status !== 'aktif') throw new UserError('Hanya aset aktif yang dapat dimutasi.');
  if (a.lokasi_id === d.unit_tujuan_id) throw new UserError('Unit tujuan sama dengan unit asal.');
  const tuj = await ref.unit(d.unit_tujuan_id); if (!tuj || tuj.tingkat !== 2) throw new UserError('Unit tujuan harus sub unit berkode lokasi.');
  const ada = await t.one("SELECT 1 FROM mutasi_aset WHERE aset_id = $1 AND status IN ('diajukan','disetujui')", [asetId]);
  if (ada) throw new UserError('Aset ini sudah memiliki mutasi yang sedang diproses.');
  if (!d.alasan) throw new UserError('Alasan mutasi wajib diisi.');
  const no = await jurnal.nextNo(t, 'MUT', String(d.tanggal).slice(0, 4));
  const m = await t.one(`INSERT INTO mutasi_aset (nomor, aset_id, unit_asal_id, unit_tujuan_id, ruangan_asal_id, ruangan_tujuan_id, nomor_lama, alasan, tanggal_ajuan, pengaju_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, [`MUT/${String(d.tanggal).slice(0, 4)}/${String(no).padStart(4, '0')}`, a.id, a.lokasi_id, tuj.id, a.ruangan_id, d.ruangan_tujuan_id || null, a.nomor_aset, d.alasan, d.tanggal, who.user_id]);
  await audit.log(t, who, 'ajukan', 'mutasi_aset', m.id, `Ajukan mutasi ${a.nomor_aset} ke ${tuj.kode} ${tuj.nama}`, null, { nomor: m.nomor, tujuan: tuj.kode });
  return m;
}
async function setujuiMutasi(t, who, id, setuju, catatan, tanggal) {
  const m = await t.one('SELECT * FROM mutasi_aset WHERE id = $1 FOR UPDATE', [id]);
  if (m.status !== 'diajukan') throw new UserError('Mutasi tidak dalam status diajukan.');
  await t.query('UPDATE mutasi_aset SET status=$2, penyetuju_id=$3, tanggal_setuju=$4, catatan_setuju=$5 WHERE id=$1', [id, setuju ? 'disetujui' : 'ditolak', who.user_id, tanggal, catatan || null]);
  await audit.log(t, who, setuju ? 'setuju' : 'tolak', 'mutasi_aset', id, `${setuju ? 'Setujui' : 'Tolak'} mutasi ${m.nomor}`, { status: 'diajukan' }, { status: setuju ? 'disetujui' : 'ditolak' });
}
async function konfirmasiMutasi(t, who, id, tanggal, d = {}) {
  const m = await t.one('SELECT * FROM mutasi_aset WHERE id = $1 FOR UPDATE', [id]);
  if (m.status !== 'disetujui') throw new UserError('Mutasi belum disetujui pimpinan unit asal.');
  const a = await t.one('SELECT * FROM aset WHERE id = $1 FOR UPDATE', [m.aset_id]);
  if (a.status !== 'aktif') throw new UserError('Aset tidak lagi aktif.');
  const k = await ref.klas(a.klasifikasi_id); const mp = await ref.akunAset(k); const tuj = await ref.unit(m.unit_tujuan_id);
  const nup = await nextNup(t, tuj.id, a.tahun_perolehan, k.id);
  const nomorBaru = formatNomor(tuj.kode_lokasi, a.tahun_perolehan, k.kode_lima_digit, nup);
  const H = r2(a.harga_perolehan); const A = r2(a.akumulasi_penyusutan);
  const baris = [{ akun: mp.akun_aset, unit_id: tuj.id, debit: H, aset_id: a.id }, { akun: mp.akun_aset, unit_id: a.lokasi_id, kredit: H, aset_id: a.id }];
  if (A && mp.akun_akumulasi) baris.push({ akun: mp.akun_akumulasi, unit_id: a.lokasi_id, debit: A }, { akun: mp.akun_akumulasi, unit_id: tuj.id, kredit: A });
  const jr = await jurnal.create(t, who, { tanggal, aturan: 'J-12', uraian: `Mutasi ${a.nomor_aset} ke ${tuj.kode} (${m.nomor})`, rujukan_tabel: 'mutasi_aset', rujukan_id: id, baris, post: d.postJurnal, penyetuju_id: d.penyetuju_id });
  await insertTx(t, who, { aset_id: a.id, jenis: 'T-11', efek: 'keluar', arah: 'kurang', bagian: 'C.f', tanggal, unit_id: a.lokasi_id, klasifikasi_id: k.id, nomor_aset: a.nomor_aset, jumlah: a.jumlah, nilai: H, akumulasi: -A, keterangan: `Mutasi keluar ke ${tuj.kode} ${tuj.nama}`, rujukan_tabel: 'mutasi_aset', rujukan_id: id, jurnal_id: jr && jr.id });
  await insertTx(t, who, { aset_id: a.id, jenis: 'T-11', efek: 'masuk', arah: 'tambah', bagian: 'B.6', tanggal, unit_id: tuj.id, klasifikasi_id: k.id, nomor_aset: nomorBaru, jumlah: a.jumlah, nilai: H, akumulasi: A, keterangan: `Mutasi masuk dari ${(await ref.unit(a.lokasi_id)).kode}`, rujukan_tabel: 'mutasi_aset', rujukan_id: id, jurnal_id: jr && jr.id });
  await t.query('UPDATE aset SET lokasi_id=$2, ruangan_id=$3, unit_pemakai_id=$4, nup=$5, nomor_aset=$6, diubah_pada=now(), diubah_oleh=$7 WHERE id=$1', [a.id, tuj.id, m.ruangan_tujuan_id || d.ruangan_tujuan_id || null, d.unit_pemakai_id || null, nup, nomorBaru, who.user_id]);
  await t.query('INSERT INTO riwayat_nomor (aset_id, nomor_lama, nomor_baru, alasan, tanggal, dibuat_oleh) VALUES ($1,$2,$3,$4,$5,$6)', [a.id, a.nomor_aset, nomorBaru, 'mutasi', tanggal, who.user_id]);
  await t.query("UPDATE label_aset SET status='nonaktif', alasan_nonaktif='Ditarik karena mutasi' WHERE aset_id=$1 AND status IN ('belum_cetak','tercetak','terpasang')", [a.id]);
  await t.query("UPDATE mutasi_aset SET status='dikonfirmasi', nomor_baru=$2, penerima_id=$3, tanggal_serah=$4 WHERE id=$1", [id, nomorBaru, who.user_id, tanggal]);
  // keterkaitan ATB yang terpasang ikut ditinjau (FR-77): tandai berakhir; pengelola dapat membuat kaitan baru
  await t.query("UPDATE keterkaitan_aset SET berlaku_sampai = $2, catatan = coalesce(catatan,'') || ' (ditinjau: aset induk dimutasi)' WHERE aset_berwujud_id = $1 AND berlaku_sampai IS NULL", [a.id, tanggal]);
  const na = await t.one('SELECT * FROM aset WHERE id = $1', [a.id]);
  await buatLabel(t, who, na, k, d.statusLabel);
  await audit.log(t, who, 'mutasi', 'aset', a.id, `Mutasi ${a.nomor_aset} menjadi ${nomorBaru}`, { nomor_aset: a.nomor_aset, lokasi: (await ref.unit(a.lokasi_id)).kode }, { nomor_aset: nomorBaru, lokasi: tuj.kode });
  return na;
}

/* ------------------------------------------------------------------ label (F-21) */
async function labelStatus(t, who, labelId, status, alasan, tanggal) {
  const l = await t.one('SELECT * FROM label_aset WHERE id = $1 FOR UPDATE', [labelId]);
  if (!l) throw new UserError('Label tidak ditemukan');
  if (l.status === 'nonaktif') throw new UserError('Label sudah nonaktif');
  if (['rusak', 'hilang'].includes(status)) {
    await t.query('UPDATE label_aset SET status = $2, alasan_nonaktif = $3 WHERE id = $1', [labelId, status, alasan || status]);
    const a = await t.one('SELECT * FROM aset WHERE id = $1', [l.aset_id]); const k = await ref.klas(a.klasifikasi_id);
    await buatLabel(t, who, a, k);
  } else if (status === 'tercetak') await t.query("UPDATE label_aset SET status='tercetak', dicetak_pada=now() WHERE id=$1 AND status='belum_cetak'", [labelId]);
  else if (status === 'terpasang') await t.query("UPDATE label_aset SET status='terpasang', dipasang_pada=$2, dipasang_oleh=$3 WHERE id=$1", [labelId, tanggal, who.user_id]);
  await audit.log(t, who, 'label_' + status, 'label_aset', labelId, `Label ${l.nomor_aset} v${l.versi}: ${status}`, { status: l.status }, { status });
}

/* ------------------------------------------------------------------ keterkaitan ATB (F-22, F-23) */
async function kaitkan(t, who, atb, kt, silent) {
  if (!kt.jenis_kaitan) kt.jenis_kaitan = kt.aset_berwujud_id ? 'terpasang_pada' : 'dipakai_ruangan_unit';
  const r = await t.one(`INSERT INTO keterkaitan_aset (atb_id, jenis_kaitan, aset_berwujud_id, ruangan_id, unit_id, berlaku_dari, catatan, dibuat_oleh)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [atb.id, kt.jenis_kaitan, kt.aset_berwujud_id || null, kt.ruangan_id || null, kt.unit_id || null, kt.berlaku_dari || atb.tanggal_perolehan, kt.catatan || null, who.user_id]);
  if (!silent) await audit.log(t, who, 'kaitkan', 'keterkaitan_aset', r.id, `Kaitkan ATB ${atb.nomor_aset}`, null, r);
  return r;
}
async function lepasKaitan(t, who, id, tanggal) {
  const r = await t.one('UPDATE keterkaitan_aset SET berlaku_sampai = $2 WHERE id = $1 AND berlaku_sampai IS NULL RETURNING *', [id, tanggal]);
  if (r) await audit.log(t, who, 'lepas', 'keterkaitan_aset', id, 'Lepas keterkaitan ATB', null, r);
}
async function perpanjangLisensi(t, who, asetId, sampai, nomor) {
  const r = await t.one('SELECT * FROM aset_atb WHERE aset_id = $1', [asetId]);
  await t.query('UPDATE aset_atb SET berlaku_sampai = $2, nomor_lisensi = coalesce($3, nomor_lisensi) WHERE aset_id = $1', [asetId, sampai, nomor || null]);
  await audit.log(t, who, 'perpanjang', 'aset_atb', asetId, `Perpanjang lisensi sampai ${sampai}`, { berlaku_sampai: r && r.berlaku_sampai }, { berlaku_sampai: sampai });
}

/* ------------------------------------------------------------------ dokumen kepemilikan (UC-29) */
async function catatDokumenKepemilikan(t, who, asetId, d) {
  const r = await t.one(`INSERT INTO dokumen_kepemilikan (aset_id, jenis, nomor, tempat_simpan, tanggal_serah, status, keterangan, dibuat_oleh, dokumen_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [asetId, d.jenis, d.nomor, d.tempat_simpan || (['sertifikat_tanah', 'bpkb'].includes(d.jenis) ? 'pengurus_yayasan' : 'pengelola_aset'), d.tanggal_serah || null, d.status || 'disimpan', d.keterangan || null, who.user_id, d.dokumen_id || null]);
  await audit.log(t, who, 'tambah', 'dokumen_kepemilikan', r.id, `Dokumen kepemilikan ${d.jenis} ${d.nomor}`, null, r);
  return r;
}

module.exports = { registrasi, ubah, ubahDetail, ubahKondisi, pengeluaran, ajukanKoreksi, putuskanKoreksi, reklasifikasi, ajukanMutasi, setujuiMutasi, konfirmasiMutasi, labelStatus, kaitkan, lepasKaitan, perpanjangLisensi, catatDokumenKepemilikan, buatLabel, insertTx, formatNomor, nextNup, addMonths, UserError, DETAIL };
