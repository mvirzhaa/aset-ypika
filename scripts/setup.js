'use strict';
/*
 * Membuat struktur basis data dan data acuan.
 *   node scripts/setup.js          -> membuat tabel bila belum ada
 *   node scripts/setup.js --reset  -> MENGHAPUS seluruh isi skema public lalu membuat ulang
 * Akun administrator awal: ADMIN_EMAIL / ADMIN_PASSWORD (bawaan admin@uika-bogor.ac.id / Admin2026!)
 */
const fs = require('fs');
const path = require('path');
const db = require('../src/db');
const { hashPassword } = require('../src/core/auth');
const R = require('../db/ref');
const { UNIT_KERJA } = require('../db/units');

async function main() {
  const reset = process.argv.includes('--reset');
  const c = await db.pool.connect();
  const run = (sql) => (c.exec ? c.exec(sql) : c.query(sql));
  try {
    const exists = (await c.query("SELECT to_regclass('public.aset') AS t")).rows[0].t;
    if (exists && !reset) { console.log('Tabel sudah ada. Pakai --reset untuk membuat ulang (data akan hilang).'); return; }
    if (reset) {
      console.log('Menghapus skema lama...');
      await run('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    }
    console.log('Membuat tabel...');
    await run(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    await c.query('BEGIN');
    const q = (s, p) => c.query(s, p);
    for (const p of R.PERAN) await q('INSERT INTO peran (kode, nama, deskripsi, lingkup) VALUES ($1,$2,$3,$4)', p);
    for (const k of R.KELOMPOK_HARTA) await q('INSERT INTO kelompok_harta (id, nama, jenis_harta, masa_manfaat_tahun, tarif_garis_lurus, contoh) VALUES ($1,$2,$3,$4,$5,$6)', k);
    // klasifikasi
    const ids = {};
    for (const [g, [nama, satuan, kh, label, susut, gerak]] of Object.entries(R.GOLONGAN)) {
      const r = await q('INSERT INTO klasifikasi_aset (kode, nama, tingkat, golongan, satuan, label_fisik, disusutkan, bergerak, kelompok_harta_id) VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8) RETURNING id', [g, nama, Number(g), satuan, label, susut, gerak, kh]);
      ids[g] = r.rows[0].id;
    }
    for (const [kode, nama, subs] of R.KELOMPOK) {
      const g = kode[0]; const G = R.GOLONGAN[g];
      const kr = await q('INSERT INTO klasifikasi_aset (kode, nama, tingkat, golongan, induk_id, satuan, label_fisik, disusutkan, bergerak, kelompok_harta_id) VALUES ($1,$2,2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
        [kode, nama, Number(g), ids[g], G[1], G[3], G[4], G[5], G[2]]);
      for (const s of subs) {
        const [sk, sn, sat, khOverride] = s;
        const kh = khOverride === undefined ? G[2] : khOverride;
        let label = G[3]; if (kode === '3.06') label = false; // kendaraan bermotor tanpa label (draft Bab II G.1)
        const susut = G[4] && kh !== null;
        await q('INSERT INTO klasifikasi_aset (kode, kode_lima_digit, nama, tingkat, golongan, induk_id, satuan, label_fisik, disusutkan, bergerak, kelompok_harta_id, aktif) VALUES ($1,$2,$3,3,$4,$5,$6,$7,$8,$9,$10,$11)',
          [sk, sk.replace(/\./g, ''), sn, Number(g), kr.rows[0].id, sat || G[1], label, susut, G[5], kh, !['6', '8'].includes(g)]);
      }
    }
    for (const a of R.AKUN) await q('INSERT INTO akun (kode, nama, jenis, saldo_normal, induk_kode, bisa_diposting, kas) VALUES ($1,$2,$3,$4,$5,$6,$7)', [a[0], a[1], a[2], a[3], a[4], a[5] !== false, a[6] === true]);
    for (const m of R.PEMETAAN) await q('INSERT INTO pemetaan_akun_aset VALUES ($1,$2,$3,$4)', m);
    for (const j of R.ATURAN_JURNAL) await q('INSERT INTO aturan_jurnal (kode, transaksi, sisi_debit, sisi_kredit, pemicu) VALUES ($1,$2,$3,$4,$5)', j);
    for (const p of R.PARAMETER) await q('INSERT INTO parameter_sistem (kunci, nilai, tipe, keterangan) VALUES ($1,$2,$3,$4)', p);
    for (const t of R.TEMPLAT_LABEL) await q('INSERT INTO templat_label VALUES ($1,$2,$3,$4,$5)', t);
    for (const [kode, nama, singkat, jenis, subs] of UNIT_KERJA) {
      const r = await q('INSERT INTO unit_kerja (kode, nama, singkatan, jenis, tingkat) VALUES ($1,$2,$3,$4,1) RETURNING id', [kode, nama, singkat, jenis]);
      for (const [sk, sn, ss, sj] of subs) {
        await q('INSERT INTO unit_kerja (kode, kode_lokasi, nama, singkatan, jenis, tingkat, induk_id, alamat) VALUES ($1,$1,$2,$3,$4,2,$5,$6)', [sk, sn, ss, sj, r.rows[0].id, 'Jl. KH. Sholeh Iskandar Km 2, Kedung Badak, Tanah Sareal, Kota Bogor']);
      }
    }
    // periode akuntansi 2024-12 s.d. 2027-12
    await q(`INSERT INTO periode_akuntansi (kode, mulai, selesai)
             SELECT to_char(d, 'YYYY-MM'), d::date, (d + interval '1 month - 1 day')::date FROM generate_series('2024-12-01'::date, '2027-12-01'::date, interval '1 month') d`);
    const email = process.env.ADMIN_EMAIL || 'admin@uika-bogor.ac.id';
    const pw = process.env.ADMIN_PASSWORD || 'Admin2026!';
    const u = await q("INSERT INTO pengguna (email, nama_lengkap, jabatan, kata_sandi_hash, harus_ganti_sandi) VALUES ($1, 'Administrator Sistem', 'Administrator Sistem', $2, $3) RETURNING id", [email, hashPassword(pw), !process.env.ADMIN_PASSWORD]);
    await q("INSERT INTO pengguna_peran (pengguna_id, peran_kode, berlaku_dari) VALUES ($1, 'A15', '2024-01-01')", [u.rows[0].id]);
    await q('COMMIT');
    console.log('Selesai. Administrator:', email);
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch (e2) { /* abaikan */ }
    throw e;
  } finally { c.release(); await db.pool.end(); }
}
main().catch(e => { console.error('GAGAL:', e.message, e.detail || ''); process.exit(1); });
