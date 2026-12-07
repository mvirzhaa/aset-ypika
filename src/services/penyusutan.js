'use strict';
/*
 * Penyusutan dan amortisasi garis lurus bulanan (F-07, FR-27, FR-79).
 * Beban bulan ini = (harga perolehan - nilai sisa - akumulasi) / sisa bulan masa manfaat; bulan terakhir mengambil sisanya.
 * Penyusutan dimulai bulan berikutnya setelah bulan perolehan. Tanah, BDP, barang seni/bersejarah, dan ATB dalam pengerjaan tidak disusutkan.
 */
const ref = require('./ref');
const jurnal = require('./jurnal');
const audit = require('../core/audit');
const { UserError } = require('./aset');

const r2 = jurnal.r2;
const endOfMonth = p => { const [y, m] = p.split('-').map(Number); const d = new Date(Date.UTC(y, m, 0)); return d.toISOString().slice(0, 10); };
const prevPeriod = p => { const [y, m] = p.split('-').map(Number); const t = y * 12 + m - 2; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };

async function hitung(t, who, periode) {
  if (!/^\d{4}-\d{2}$/.test(periode)) throw new UserError('Format periode YYYY-MM');
  const ada = await t.one('SELECT * FROM penyusutan_periode WHERE periode = $1', [periode]);
  if (ada && ada.status !== 'pratinjau') throw new UserError('Penyusutan periode ' + periode + ' sudah disetujui.');
  const prev = await t.one('SELECT status FROM penyusutan_periode WHERE periode = $1', [prevPeriod(periode)]);
  if (!prev || prev.status === 'pratinjau') throw new UserError('Penyusutan periode sebelumnya (' + prevPeriod(periode) + ') belum disetujui.');
  if (ada) await t.query('DELETE FROM penyusutan_periode WHERE id = $1', [ada.id]);
  const akhir = endOfMonth(periode);
  const p = await t.one("INSERT INTO penyusutan_periode (periode, tanggal_akhir, status, dijalankan_oleh, dijalankan_pada) VALUES ($1,$2,'pratinjau',$3, now()) RETURNING *", [periode, akhir, who.user_id]);
  const rows = await t.all(`SELECT a.id, a.lokasi_id, a.klasifikasi_id, a.harga_perolehan, a.nilai_sisa, a.akumulasi_penyusutan, a.masa_manfaat_bulan, a.bulan_tersusut
      FROM aset a JOIN klasifikasi_aset k ON k.id = a.klasifikasi_id
      WHERE a.status IN ('aktif','dimanfaatkan','usulan_hapus') AND k.disusutkan AND a.masa_manfaat_bulan > 0 AND a.mulai_susut <= $1::date
        AND a.bulan_tersusut < a.masa_manfaat_bulan AND a.harga_perolehan - a.nilai_sisa - a.akumulasi_penyusutan > 0`, [akhir]);
  let total = 0;
  for (const a of rows) {
    const base = r2(a.harga_perolehan - a.nilai_sisa - a.akumulasi_penyusutan);
    const sisa = a.masa_manfaat_bulan - a.bulan_tersusut;
    const beban = sisa <= 1 ? base : Math.min(base, Math.round(base / sisa)); // dibulatkan ke rupiah penuh; bulan terakhir menyerap sisa pembulatan
    if (beban <= 0) continue;
    const akum = r2(Number(a.akumulasi_penyusutan) + beban);
    await t.query(`INSERT INTO penyusutan_detail (periode_id, aset_id, unit_id, klasifikasi_id, beban, bulan_ke, akumulasi_akhir, nilai_buku_akhir, berhenti) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [p.id, a.id, a.lokasi_id, a.klasifikasi_id, beban, a.bulan_tersusut + 1, akum, r2(a.harga_perolehan - akum), a.bulan_tersusut + 1 >= a.masa_manfaat_bulan || akum >= r2(a.harga_perolehan - a.nilai_sisa)]);
    total += beban;
  }
  await t.query('UPDATE penyusutan_periode SET total_beban = $2 WHERE id = $1', [p.id, r2(total)]);
  await audit.log(t, who, 'hitung', 'penyusutan_periode', p.id, `Hitung penyusutan ${periode}: ${rows.length} aset, Rp${r2(total).toLocaleString('id-ID')}`, null, { periode, total: r2(total) });
  return { ...p, total_beban: r2(total), jumlah: rows.length };
}

async function setujui(t, who, periode, opts = {}) {
  const p = await t.one('SELECT * FROM penyusutan_periode WHERE periode = $1 FOR UPDATE', [periode]);
  if (!p || p.status !== 'pratinjau') throw new UserError('Tidak ada pratinjau penyusutan untuk periode ini.');
  if (p.dijalankan_oleh === who.user_id && !opts.izinkanSama) throw new UserError('Pemisahan tugas: penghitung penyusutan tidak dapat menyetujui hasilnya sendiri.');
  const det = await t.all(`SELECT d.*, k.kode AS klas_kode, k.golongan FROM penyusutan_detail d JOIN klasifikasi_aset k ON k.id = d.klasifikasi_id WHERE d.periode_id = $1`, [p.id]);
  // perbarui aset
  await t.query(`UPDATE aset a SET akumulasi_penyusutan = d.akumulasi_akhir, bulan_tersusut = d.bulan_ke FROM penyusutan_detail d WHERE d.periode_id = $1 AND d.aset_id = a.id`, [p.id]);
  // jurnal per unit: J-09 (aset berwujud) dan J-22 (ATB)
  const groups = {};
  for (const d of det) {
    const m = await ref.akunAset(d.klasifikasi_id);
    const jenis = d.golongan === 7 ? 'J-22' : 'J-09';
    const key = d.unit_id + '|' + jenis;
    const g = groups[key] = groups[key] || { unit_id: d.unit_id, aturan: jenis, akun: {} };
    const ak = m.akun_beban + '|' + m.akun_akumulasi;
    g.akun[ak] = r2((g.akun[ak] || 0) + Number(d.beban));
  }
  for (const g of Object.values(groups)) {
    const u = await ref.unit(g.unit_id);
    const baris = [];
    for (const [ak, v] of Object.entries(g.akun)) { const [beban, akum] = ak.split('|'); baris.push({ akun: beban, unit_id: g.unit_id, debit: v }, { akun: akum, unit_id: g.unit_id, kredit: v }); }
    await jurnal.create(t, who, { tanggal: p.tanggal_akhir, aturan: g.aturan, uraian: `${g.aturan === 'J-22' ? 'Amortisasi ATB' : 'Penyusutan aset tetap'} ${periode} ${u.kode} ${u.nama}`, rujukan_tabel: 'penyusutan_periode', rujukan_id: p.id, baris, post: true, penyetuju_id: who.user_id });
  }
  await t.query("UPDATE penyusutan_periode SET status='disetujui', disetujui_oleh=$2, disetujui_pada=now() WHERE id=$1", [p.id, who.user_id]);
  await audit.log(t, who, 'setuju', 'penyusutan_periode', p.id, `Setujui penyusutan ${periode} Rp${Number(p.total_beban).toLocaleString('id-ID')}`, { status: 'pratinjau' }, { status: 'disetujui' });
}

async function batal(t, who, periode) {
  const p = await t.one("SELECT * FROM penyusutan_periode WHERE periode = $1 AND status = 'pratinjau'", [periode]);
  if (!p) throw new UserError('Tidak ada pratinjau untuk dibatalkan.');
  await t.query('DELETE FROM penyusutan_periode WHERE id = $1', [p.id]);
  await audit.log(t, who, 'batal', 'penyusutan_periode', p.id, `Batalkan pratinjau penyusutan ${periode}`, null, null);
}

/* Saldo awal akumulasi saat sistem mulai dipakai (dipakai oleh skrip data awal/impor). */
async function saldoAwal(t, who, periode) {
  const akhir = endOfMonth(periode);
  const p = await t.one("INSERT INTO penyusutan_periode (periode, tanggal_akhir, status, dijalankan_oleh, dijalankan_pada, disetujui_oleh, disetujui_pada) VALUES ($1,$2,'saldo_awal',$3,now(),$3,now()) RETURNING *", [periode, akhir, who.user_id]);
  const rows = await t.all(`SELECT a.* FROM aset a JOIN klasifikasi_aset k ON k.id = a.klasifikasi_id WHERE k.disusutkan AND a.masa_manfaat_bulan > 0 AND a.mulai_susut <= $1::date AND a.status <> 'dibatalkan'`, [akhir]);
  let total = 0;
  for (const a of rows) {
    const [y1, m1] = a.mulai_susut.split('-').map(Number); const [y2, m2] = akhir.split('-').map(Number);
    const bulan = Math.min(a.masa_manfaat_bulan, (y2 * 12 + m2) - (y1 * 12 + m1) + 1);
    if (bulan <= 0) continue;
    const base = r2(a.harga_perolehan - a.nilai_sisa);
    const akum = bulan >= a.masa_manfaat_bulan ? base : Math.round(base * bulan / a.masa_manfaat_bulan);
    await t.query('INSERT INTO penyusutan_detail (periode_id, aset_id, unit_id, klasifikasi_id, beban, bulan_ke, akumulasi_akhir, nilai_buku_akhir, berhenti) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [p.id, a.id, a.lokasi_id, a.klasifikasi_id, akum, bulan, akum, r2(a.harga_perolehan - akum), bulan >= a.masa_manfaat_bulan]);
    await t.query('UPDATE aset SET akumulasi_penyusutan = $2, bulan_tersusut = $3 WHERE id = $1', [a.id, akum, bulan]);
    total += akum;
  }
  await t.query('UPDATE penyusutan_periode SET total_beban = $2 WHERE id = $1', [p.id, r2(total)]);
  return p;
}

module.exports = { hitung, setujui, batal, saldoAwal, endOfMonth, prevPeriod };
