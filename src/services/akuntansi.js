'use strict';
/*
 * Data laporan keuangan entitas nirlaba (asumsi ISAK 35, perlu dikonfirmasi akuntan): Laporan Posisi Keuangan,
 * Laporan Penghasilan Komprehensif, Laporan Perubahan Aset Neto, Laporan Arus Kas (langsung + rekonsiliasi tidak langsung),
 * Catatan atas Laporan Keuangan (rincian aset tetap), neraca saldo, buku besar, anggaran dan realisasi.
 * Hanya jurnal berstatus diposting yang dihitung.
 */
const db = require('../db');
const ref = require('./ref');
const LP = require('./laporan');

const r2 = n => Math.round(Number(n || 0) * 100) / 100;
const kemarin = LP.kemarin;

/* Saldo bertanda (debit - kredit) per akun sampai tanggal (inklusif), atau dalam rentang */
async function saldo(unit, sampai, dari) {
  const p = [sampai]; let w = `j.status='diposting' AND j.tanggal <= $1`;
  if (dari) { p.push(dari); w += ` AND j.tanggal >= $${p.length}`; }
  const rows = await db.all(`SELECT b.akun_kode, sum(b.debit) d, sum(b.kredit) k FROM jurnal_baris b JOIN jurnal j ON j.id=b.jurnal_id JOIN unit_kerja u ON u.id=b.unit_id WHERE ${w} AND ${LP.lingkup(unit, 'u', p)} GROUP BY 1`, p);
  const o = {}; for (const r of rows) o[r.akun_kode] = { d: Number(r.d), k: Number(r.k), s: r2(Number(r.d) - Number(r.k)) };
  return o;
}
const sum = (S, pref, credit) => r2(Object.entries(S).filter(([k]) => [].concat(pref).some(p => k.startsWith(p))).reduce((t, [, v]) => t + (credit ? -v.s : v.s), 0));

/* Aset neto tanpa dan dengan pembatasan pada tanggal (sebelum penutupan buku) */
function asetNeto(S) {
  const surplusKum = sum(S, ['4', '6'], true) - sum(S, '5') - (-(S['4-12-002'] ? S['4-12-002'].s : 0));
  const tanpa = r2(sum(S, '3-11', true) + surplusKum);
  const dengan = r2(sum(S, '3-12', true) + (S['4-12-002'] ? -S['4-12-002'].s : 0));
  return { tanpa, dengan };
}

async function posisi(unit, tanggal) {
  const S = await saldo(unit, tanggal); const an = asetNeto(S);
  const v = (p, c) => sum(S, p, c);
  const lancar = { kas: v('1-11'), piutang: v('1-12'), persediaan: v('1-13'), dimuka: v('1-14') };
  lancar.jumlah = r2(lancar.kas + lancar.piutang + lancar.persediaan + lancar.dimuka);
  const tetap = { tanah: v('1-21'), bangunan: v('1-22'), peralatan: v('1-23'), bdp: v('1-24'), lainnya: v('1-25'), akum: v(['1-29-002', '1-29-003', '1-29-005']) };
  tetap.neto = r2(tetap.tanah + tetap.bangunan + tetap.peralatan + tetap.bdp + tetap.lainnya + tetap.akum);
  const atb = { nilai: v('1-27'), akum: v('1-29-007') }; atb.neto = r2(atb.nilai + atb.akum);
  const tidakLancar = r2(tetap.neto + atb.neto);
  const jumlahAset = r2(lancar.jumlah + tidakLancar);
  const pendek = { usaha: v('2-11-001', true), gaji: v('2-11-002', true), retensi: v('2-11-003', true), dimuka: v('2-12', true) };
  pendek.jumlah = r2(pendek.usaha + pendek.gaji + pendek.retensi + pendek.dimuka);
  const panjang = v('2-21', true); const liabilitas = r2(pendek.jumlah + panjang);
  const jumlahPasiva = r2(liabilitas + an.tanpa + an.dengan);
  return { tanggal, lancar, tetap, atb, tidakLancar, jumlahAset, pendek, panjang, liabilitas, an, jumlahPasiva, seimbang: Math.abs(jumlahAset - jumlahPasiva) < 1 };
}

async function pelepasan(unit, d1, d2) {
  const p = [d1, d2];
  const r = await db.one(`SELECT coalesce(sum(b.kredit - b.debit),0) v FROM jurnal_baris b JOIN jurnal j ON j.id=b.jurnal_id JOIN unit_kerja u ON u.id=b.unit_id WHERE j.status='diposting' AND j.aturan_kode='J-10' AND b.akun_kode='3-11-001' AND j.tanggal BETWEEN $1 AND $2 AND ${LP.lingkup(unit, 'u', p)}`, p);
  return Number(r.v);
}
async function koreksiAsetNeto(unit, d1, d2) {
  const p = [d1, d2];
  const r = await db.one(`SELECT coalesce(sum(b.kredit - b.debit) FILTER (WHERE j.jenis <> 'saldo_awal'),0) k, coalesce(sum(b.kredit - b.debit) FILTER (WHERE j.jenis = 'saldo_awal'),0) s FROM jurnal_baris b JOIN jurnal j ON j.id=b.jurnal_id JOIN unit_kerja u ON u.id=b.unit_id
    WHERE j.status='diposting' AND coalesce(j.aturan_kode,'') <> 'J-10' AND b.akun_kode LIKE '3-11%' AND j.tanggal BETWEEN $1 AND $2 AND ${LP.lingkup(unit, 'u', p)}`, p);
  return { koreksi: Number(r.k), saldoAwal: Number(r.s) };
}

async function penghasilan(unit, d1, d2) {
  const M = await saldo(unit, d2, d1); const v = (p, c) => sum(M, p, c);
  const lepas = await pelepasan(unit, d1, d2);
  const pend = { kuliah: v('4-11', true), sumbangan: v('4-12-001', true), pemanfaatan: v('4-13', true), lain: v('4-14', true), pelepasan: lepas };
  pend.jumlah = r2(pend.kuliah + pend.sumbangan + pend.pemanfaatan + pend.lain + pend.pelepasan);
  const beban = { gaji: v('5-11'), pemeliharaan: v('5-12-001'), langganan: v('5-12-002'), susut: v(['5-21-002', '5-21-003', '5-21-005']), amortisasi: v('5-21-007'), umum: v('5-31') };
  beban.jumlah = r2(beban.gaji + beban.pemeliharaan + beban.langganan + beban.susut + beban.amortisasi + beban.umum);
  const nonop = { pelepasanAset: v('6-11', true), hilang: -v('6-12'), penurunan: -v('6-13') }; nonop.jumlah = r2(nonop.pelepasanAset + nonop.hilang + nonop.penurunan);
  const surplusTanpa = r2(pend.jumlah - beban.jumlah + nonop.jumlah);
  const dengan = { sumbangan: v('4-12-002', true), pelepasan: -lepas }; dengan.jumlah = r2(dengan.sumbangan + dengan.pelepasan);
  return { d1, d2, pend, beban, nonop, surplusTanpa, dengan, pkl: 0, total: r2(surplusTanpa + dengan.jumlah) };
}

async function perubahanAsetNeto(unit, d1, d2) {
  const awal = asetNeto(await saldo(unit, kemarin(d1))); const akhir = asetNeto(await saldo(unit, d2));
  const ph = await penghasilan(unit, d1, d2); const kr = await koreksiAsetNeto(unit, d1, d2);
  const tanpa = { awal: awal.tanpa, saldoAwalSistem: kr.saldoAwal, surplus: r2(ph.surplusTanpa - ph.pend.pelepasan), pelepasan: ph.pend.pelepasan, koreksi: kr.koreksi, akhir: akhir.tanpa };
  const dengan = { awal: awal.dengan, sumbangan: ph.dengan.sumbangan, pelepasan: ph.dengan.pelepasan, akhir: akhir.dengan };
  tanpa.cek = Math.abs(tanpa.awal + tanpa.saldoAwalSistem + tanpa.surplus + tanpa.pelepasan + tanpa.koreksi - tanpa.akhir) < 1;
  dengan.cek = Math.abs(dengan.awal + dengan.sumbangan + dengan.pelepasan - dengan.akhir) < 1;
  return { d1, d2, tanpa, dengan, total: { awal: r2(awal.tanpa + awal.dengan), akhir: r2(akhir.tanpa + akhir.dengan) } };
}

async function arusKas(unit, d1, d2) {
  const p = [d1, d2];
  const rows = await db.all(`SELECT j.id, j.kategori_arus, j.aturan_kode, j.jenis, b.akun_kode, a.kas, b.debit, b.kredit FROM jurnal j JOIN jurnal_baris b ON b.jurnal_id=j.id JOIN akun a ON a.kode=b.akun_kode JOIN unit_kerja u ON u.id=b.unit_id
    WHERE j.status='diposting' AND j.jenis <> 'saldo_awal' AND j.tanggal BETWEEN $1 AND $2 AND ${LP.lingkup(unit, 'u', p)} AND j.id IN (SELECT jb.jurnal_id FROM jurnal_baris jb JOIN akun ak ON ak.kode=jb.akun_kode WHERE ak.kas)`, p);
  const byJ = {}; for (const r of rows) (byJ[r.id] = byJ[r.id] || []).push(r);
  const L = { op: {}, inv: {}, fin: {} };
  const add = (g, k, v) => { L[g][k] = r2((L[g][k] || 0) + v); };
  for (const lines of Object.values(byJ)) {
    const non = lines.filter(l => !l.kas); if (!non.length) continue;
    let kat = lines[0].kategori_arus;
    if (!kat) kat = non.some(l => l.akun_kode.startsWith('1-2')) ? 'investasi' : non.some(l => l.akun_kode.startsWith('2-21') || l.akun_kode === '4-12-002') ? 'pendanaan' : 'operasi';
    for (const l of non) {
      const v = r2(Number(l.kredit) - Number(l.debit)); const a = l.akun_kode;
      if (kat === 'investasi') { if (v >= 0 && (a.startsWith('1-2') || a.startsWith('6-'))) add('inv', 'jual', v); else add('inv', 'beli', v); }
      else if (kat === 'pendanaan') add('fin', a.startsWith('2-21') ? 'utang' : 'terikat', v);
      else if (a.startsWith('4-11')) add('op', 'kuliah', v); else if (a.startsWith('4-12') || a.startsWith('4-14')) add('op', 'sumbangan', v); else if (a.startsWith('4-13')) add('op', 'pemanfaatan', v);
      else if (a.startsWith('5-11') || a === '2-11-002') add('op', 'gaji', v); else add('op', 'pemasok', v);
    }
  }
  const tot = g => r2(Object.values(L[g]).reduce((s, x) => s + x, 0));
  const op = tot('op'), inv = tot('inv'), fin = tot('fin');
  const kasAwal = sum(await saldo(unit, kemarin(d1)), '1-11'); const kasAkhir = sum(await saldo(unit, d2), '1-11');
  // rekonsiliasi metode tidak langsung
  const ph = await penghasilan(unit, d1, d2); const M = await saldo(unit, d2, d1);
  const p2 = [d1, d2];
  const nonkas = await db.one(`SELECT coalesce(sum(b.kredit - b.debit) FILTER (WHERE b.akun_kode LIKE '4%'),0) pend FROM jurnal_baris b JOIN jurnal j ON j.id=b.jurnal_id JOIN unit_kerja u ON u.id=b.unit_id
     WHERE j.status='diposting' AND j.jenis <> 'saldo_awal' AND j.tanggal BETWEEN $1 AND $2 AND ${LP.lingkup(unit, 'u', p2)} AND NOT EXISTS (SELECT 1 FROM jurnal_baris x JOIN akun ak ON ak.kode=x.akun_kode WHERE x.jurnal_id=j.id AND ak.kas)`, p2);
  const p3 = [d1, d2];
  const wcl = await db.one(`SELECT coalesce(sum(b.kredit - b.debit),0) v FROM jurnal_baris b JOIN jurnal j ON j.id=b.jurnal_id JOIN unit_kerja u ON u.id=b.unit_id WHERE j.status='diposting' AND j.jenis <> 'saldo_awal' AND j.tanggal BETWEEN $1 AND $2 AND (b.akun_kode LIKE '2-11%' OR b.akun_kode LIKE '2-12%')
     AND coalesce(j.kategori_arus,'operasi') = 'operasi' AND NOT EXISTS (SELECT 1 FROM jurnal_baris x WHERE x.jurnal_id=j.id AND x.akun_kode LIKE '1-2%') AND ${LP.lingkup(unit, 'u', p3)}`, p3);
  const ind = {
    perubahan: ph.total, susut: r2(sum(M, '5-21')), pelepasan: r2(-sum(M, '6-11', true) + sum(M, '6-12') + sum(M, '6-13')),
    nonkas: -r2(Number(nonkas.pend)), terikat: -L.fin.terikat || 0, wca: -r2(sum(M, ['1-12', '1-13', '1-14'])), wcl: r2(Number(wcl.v)),
  };
  ind.jumlah = r2(Object.values(ind).reduce((s, x) => s + x, 0)); ind.selisih = r2(op - ind.jumlah);
  return { L, op, inv, fin, naik: r2(op + inv + fin), kasAwal, kasAkhir, cek: Math.abs(kasAwal + op + inv + fin - kasAkhir) < 1, ind };
}

/* Rincian pergerakan aset tetap per golongan untuk Catatan atas Laporan Keuangan */
async function rincianAsetTetap(unit, d1, d2) {
  const lap = await LP.laporanAset('tahunan', unit, Number(d2.slice(0, 4)));
  const awal = await LP.posisi(unit, kemarin(d1)); const akhir = await LP.posisi(unit, d2); const mut = await LP.mutasi(unit, d1, d2); const beban = await LP.bebanPenyusutan(unit, d1, d2);
  const c = await ref.load(); const G = {};
  const g = id => { const k = c.klasById[id]; const key = k.golongan; return G[key] = G[key] || { golongan: key, nama: c.klasByKode[String(key)].nama, awal: 0, tambah: 0, kurang: 0, transfer: 0, akhir: 0, akumAwal: 0, beban: 0, akumKurang: 0, akumTransfer: 0, akumAkhir: 0 }; };
  for (const [id, v] of Object.entries(awal)) { g(id).awal += v.nilai; g(id).akumAwal += v.akum; }
  for (const [id, v] of Object.entries(akhir)) { g(id).akhir += v.nilai; g(id).akumAkhir += v.akum; }
  for (const m of mut) {
    const x = g(m.klasifikasi_id); const transfer = ['B.2', 'C.d', 'B.6', 'C.f'].includes(m.bagian) && (m.bagian !== 'B.2' || Number(m.akum) !== 0 || true);
    const sign = m.arah === 'tambah' ? 1 : -1;
    if (m.bagian === 'C.d' || m.bagian === 'B.6' || m.bagian === 'C.f') { x.transfer += sign * Number(m.nilai); x.akumTransfer += Number(m.akum); }
    else if (m.arah === 'tambah') { if (m.bagian === 'B.2' && Number(m.akum) !== 0) { x.transfer += Number(m.nilai); x.akumTransfer += Number(m.akum); } else x.tambah += Number(m.nilai); }
    else { x.kurang += Number(m.nilai); x.akumKurang += Number(m.akum); }
    void transfer;
  }
  for (const [id, b] of Object.entries(beban)) g(id).beban += b;
  return { rows: Object.values(G).sort((a, b) => a.golongan - b.golongan).map(x => { for (const k of Object.keys(x)) if (typeof x[k] === 'number' && k !== 'golongan') x[k] = r2(x[k]); return x; }), lap };
}

async function neracaSaldo(unit, d1, d2) {
  const awal = await saldo(unit, kemarin(d1)); const mut = await saldo(unit, d2, d1); const c = await ref.load();
  return c.akun.filter(a => a.bisa_diposting).map(a => {
    const aw = awal[a.kode] ? awal[a.kode].s : 0; const m = mut[a.kode] || { d: 0, k: 0 };
    return { ...a, awal: aw, debit: m.d, kredit: m.k, akhir: r2(aw + m.d - m.k) };
  }).filter(a => a.awal || a.debit || a.kredit);
}

async function anggaranRealisasi(unit, tahun) {
  const p = [tahun];
  const ang = await db.all(`SELECT g.akun_kode, sum(g.jumlah) j FROM anggaran g JOIN unit_kerja u ON u.id=g.unit_id WHERE g.tahun=$1 AND ${LP.lingkup(unit, 'u', p)} GROUP BY 1`, p);
  const M = await saldo(unit, `${tahun}-12-31`, `${tahun}-01-01`);
  const p2 = [`${tahun}-01-01`, `${tahun}-12-31`];
  const modal = await db.all(`SELECT b.akun_kode, sum(b.debit) v FROM jurnal_baris b JOIN jurnal j ON j.id=b.jurnal_id JOIN unit_kerja u ON u.id=b.unit_id WHERE j.status='diposting' AND j.aturan_kode IN ('J-01','J-02','J-03','J-05','J-19','J-20') AND b.akun_kode LIKE '1-2%' AND j.tanggal BETWEEN $1 AND $2 AND ${LP.lingkup(unit, 'u', p2)} GROUP BY 1`, p2);
  const mod = Object.fromEntries(modal.map(m => [m.akun_kode, Number(m.v)]));
  const c = await ref.load(); const keys = new Set([...ang.map(a => a.akun_kode)]);
  return [...keys].sort().map(k => {
    const a = c.akunByKode[k]; const angg = Number((ang.find(x => x.akun_kode === k) || {}).j || 0);
    let real = 0;
    if (k.startsWith('1-2')) real = Object.entries(mod).filter(([kk]) => kk.slice(0, 4) === k.slice(0, 4) || kk === k).reduce((s, [, v]) => s + v, 0);
    else if (M[k]) real = a.saldo_normal === 'kredit' ? -M[k].s : M[k].s;
    return { akun: k, nama: a.nama, anggaran: angg, realisasi: r2(real), sisa: r2(angg - real), persen: angg ? r2(real / angg * 100) : null };
  });
}

module.exports = { saldo, posisi, penghasilan, perubahanAsetNeto, arusKas, rincianAsetTetap, neracaSaldo, anggaranRealisasi, asetNeto };
