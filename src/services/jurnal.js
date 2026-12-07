'use strict';
/* Jurnal: pembentukan (otomatis/manual), posting dengan pemisahan tugas, pembalikan, penomoran. */
const audit = require('../core/audit');

const r2 = n => Math.round(Number(n || 0) * 100) / 100;

async function nextNo(t, jenis, periode) {
  const r = await t.one(`INSERT INTO nomor_dokumen (jenis, periode, terakhir) VALUES ($1, $2, 1)
    ON CONFLICT (jenis, periode) DO UPDATE SET terakhir = nomor_dokumen.terakhir + 1 RETURNING terakhir`, [jenis, periode]);
  return r.terakhir;
}

async function ensurePeriode(t, tanggal) {
  const kode = String(tanggal).slice(0, 7);
  const [y, m] = kode.split('-').map(Number);
  const selesai = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  await t.query('INSERT INTO periode_akuntansi (kode, mulai, selesai) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [kode, kode + '-01', selesai]);
  return kode;
}

/*
 * j = { tanggal, jenis, aturan, uraian, kategori_arus, rujukan_tabel, rujukan_id, baris: [{akun, unit_id, debit, kredit, aset_id, uraian}],
 *       post: true|false, penyetuju_id }
 */
async function create(t, who, j) {
  const baris = (j.baris || []).map(b => ({ ...b, debit: r2(b.debit), kredit: r2(b.kredit) }))
    .map(b => (b.debit < 0 ? { ...b, debit: 0, kredit: r2(b.kredit - b.debit) } : b))
    .map(b => (b.kredit < 0 ? { ...b, kredit: 0, debit: r2(b.debit - b.kredit) } : b))
    .filter(b => b.debit !== 0 || b.kredit !== 0);
  // gabungkan debit dan kredit pada baris yang sama
  for (const b of baris) { if (b.debit && b.kredit) { const n = r2(b.debit - b.kredit); b.debit = n > 0 ? n : 0; b.kredit = n < 0 ? -n : 0; } }
  const rows = baris.filter(b => b.debit !== 0 || b.kredit !== 0);
  if (rows.length < 2) return null; // tidak ada nilai untuk dijurnal
  const d = r2(rows.reduce((s, b) => s + b.debit, 0)); const k = r2(rows.reduce((s, b) => s + b.kredit, 0));
  if (Math.abs(d - k) > 0.004) throw Object.assign(new Error(`Jurnal tidak seimbang: debit Rp${d.toLocaleString('id-ID')} dan kredit Rp${k.toLocaleString('id-ID')}.`), { user: true });
  for (const b of rows) if (!b.unit_id) throw Object.assign(new Error('Baris jurnal ' + b.akun + ' belum memiliki unit.'), { user: true });
  const periode = await ensurePeriode(t, j.tanggal);
  const seq = await nextNo(t, 'JU', periode);
  const nomor = `JU-${periode.replace('-', '')}-${String(seq).padStart(4, '0')}`;
  const pembuat = j.pembuat_id || who.user_id || null;
  const jr = await t.one(`INSERT INTO jurnal (nomor, tanggal, periode_kode, jenis, aturan_kode, uraian, kategori_arus, rujukan_tabel, rujukan_id, status, pembuat_id, membalik_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'menunggu',$10,$11) RETURNING id, nomor`,
  [nomor, j.tanggal, periode, j.jenis || 'otomatis', j.aturan || null, String(j.uraian).slice(0, 300), j.kategori_arus || null, j.rujukan_tabel || null, j.rujukan_id == null ? null : String(j.rujukan_id), pembuat, j.membalik_id || null]);
  let i = 0;
  for (const b of rows) {
    i++;
    await t.query('INSERT INTO jurnal_baris (jurnal_id, urut, akun_kode, unit_id, debit, kredit, aset_id, uraian) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [jr.id, i, b.akun, b.unit_id, b.debit, b.kredit, b.aset_id || null, b.uraian || null]);
  }
  await audit.log(t, who, 'tambah', 'jurnal', jr.id, `Jurnal ${nomor}: ${j.uraian} (Rp${d.toLocaleString('id-ID')})`, null, { nomor, tanggal: j.tanggal, jenis: j.jenis || 'otomatis', aturan: j.aturan || null, total: d });
  if (j.post) await post(t, who, jr.id, j.penyetuju_id || who.user_id, true);
  return jr;
}

async function post(t, who, id, penyetujuId, sistem) {
  const j = await t.one('SELECT * FROM jurnal WHERE id = $1 FOR UPDATE', [id]);
  if (!j) throw new Error('Jurnal tidak ditemukan');
  if (j.status === 'diposting') throw new Error('Jurnal sudah diposting');
  if (['manual', 'penyesuaian', 'pembalik'].includes(j.jenis) && j.pembuat_id === penyetujuId) throw new Error('Pemisahan tugas: pembuat jurnal tidak boleh memposting jurnal yang sama.');
  const s = await t.one('SELECT sum(debit) d, sum(kredit) k FROM jurnal_baris WHERE jurnal_id = $1', [id]);
  if (Math.abs(Number(s.d) - Number(s.k)) > 0.004) throw new Error('Jurnal tidak seimbang');
  await t.query("UPDATE jurnal SET status = 'diposting', penyetuju_id = $2, diposting_pada = now() WHERE id = $1", [id, penyetujuId]);
  if (!sistem) await audit.log(t, who, 'posting', 'jurnal', id, `Posting jurnal ${j.nomor}`, { status: j.status }, { status: 'diposting' });
}

async function reject(t, who, id, alasan) {
  const j = await t.one('SELECT * FROM jurnal WHERE id = $1 FOR UPDATE', [id]);
  if (j.status !== 'menunggu' && j.status !== 'draf') throw new Error('Hanya jurnal yang menunggu yang dapat ditolak');
  await t.query("UPDATE jurnal SET status = 'ditolak', catatan_penolakan = $2 WHERE id = $1", [id, alasan]);
  await audit.log(t, who, 'tolak', 'jurnal', id, `Tolak jurnal ${j.nomor}: ${alasan}`, { status: j.status }, { status: 'ditolak' });
}

/* Membuat jurnal pembalik (J-18) untuk jurnal terposting */
async function reverse(t, who, id, tanggal, alasan) {
  const j = await t.one('SELECT * FROM jurnal WHERE id = $1', [id]);
  if (j.status !== 'diposting') throw new Error('Hanya jurnal terposting yang dapat dibalik');
  if (j.dibalik_oleh_id) throw new Error('Jurnal ini sudah dibalik');
  const rows = await t.all('SELECT * FROM jurnal_baris WHERE jurnal_id = $1 ORDER BY urut', [id]);
  const nj = await create(t, who, {
    tanggal, jenis: 'pembalik', aturan: 'J-18', uraian: `Pembalik ${j.nomor}: ${alasan}`, kategori_arus: j.kategori_arus, rujukan_tabel: 'jurnal', rujukan_id: id, membalik_id: id,
    baris: rows.map(b => ({ akun: b.akun_kode, unit_id: b.unit_id, debit: b.kredit, kredit: b.debit, aset_id: b.aset_id, uraian: 'Pembalik: ' + (b.uraian || '') })),
  });
  await t.query('UPDATE jurnal SET dibalik_oleh_id = $2 WHERE id = $1', [id, nj.id]);
  return nj;
}

module.exports = { create, post, reject, reverse, nextNo, ensurePeriode, r2 };
