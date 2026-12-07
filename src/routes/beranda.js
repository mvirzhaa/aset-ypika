'use strict';
/* Beranda: ringkasan aset dalam lingkup pengguna, tugas yang menunggu per peran, dan notifikasi (UC-21, UC-28). */
const db = require('../db');
const ref = require('../services/ref');
const auth = require('../core/auth');
const pg = require('../services/penghapusan');
const { h, num, rp, tgl, badge, today } = require('../core/html');

async function tugas(u) {
  const T = [];
  const add = (n, text, href) => { if (Number(n) > 0) T.push({ n: Number(n), text, href }); };
  const sc = (codes, col) => { const p = []; return { sql: auth.scopeSql(u.unitsFor(...codes), col, p), p }; };
  if (u.has('A5')) {
    const s = sc(['A5'], 'ua.kode');
    add((await db.one(`SELECT count(*) n FROM mutasi_aset m JOIN unit_kerja ua ON ua.id = m.unit_asal_id WHERE m.status='diajukan' AND ${s.sql}`, s.p)).n, 'mutasi menunggu persetujuan Anda', '/mutasi?status=diajukan');
  }
  if (u.has('A7')) {
    const s = sc(['A7'], 'ut.kode');
    add((await db.one(`SELECT count(*) n FROM mutasi_aset m JOIN unit_kerja ut ON ut.id = m.unit_tujuan_id WHERE m.status='disetujui' AND ${s.sql}`, s.p)).n, 'mutasi masuk menunggu konfirmasi serah terima', '/mutasi?status=disetujui');
    const s2 = sc(['A7'], 'u.kode');
    add((await db.one(`SELECT count(*) n FROM label_aset l JOIN aset a ON a.id=l.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE l.status IN ('belum_cetak','tercetak') AND ${s2.sql}`, s2.p)).n, 'label aset belum terpasang', '/label?status=belum');
    const s3 = sc(['A7'], 'u.kode');
    add((await db.one(`SELECT count(*) n FROM laporan_aset l JOIN unit_kerja u ON u.id=l.unit_id WHERE l.status='draf' AND ${s3.sql}`, s3.p)).n, 'laporan aset masih draf', '/laporan/status');
  }
  if (u.has('A5', 'A4')) {
    const s = sc(['A5', 'A4'], 'u.kode');
    add((await db.one(`SELECT count(*) n FROM laporan_aset l JOIN unit_kerja u ON u.id=l.unit_id WHERE l.status='draf' AND ${s.sql}`, s.p)).n, 'laporan aset menunggu pengesahan', '/laporan/status');
  }
  if (u.has('A6')) add((await db.one("SELECT count(*) n FROM laporan_aset l JOIN unit_kerja u ON u.id=l.unit_id WHERE l.status='disahkan' AND u.kode LIKE '1.%'")).n, 'laporan disahkan belum dikirim ke Pengurus Yayasan', '/laporan/status');
  if (u.has('A1')) add((await db.one("SELECT count(*) n FROM laporan_aset WHERE status='dikirim'")).n, 'laporan aset belum diterima', '/laporan/status');
  if (u.has('A10', 'A16')) add((await db.one("SELECT count(*) n FROM koreksi_nilai WHERE status='diajukan'")).n, 'koreksi nilai menunggu persetujuan', '/koreksi');
  if (u.has('A16')) {
    add((await db.one("SELECT count(*) n FROM jurnal WHERE status='menunggu'")).n, 'jurnal menunggu verifikasi dan posting', '/akuntansi/jurnal?status=menunggu');
    add((await db.one("SELECT count(*) n FROM penyusutan_periode WHERE status='pratinjau'")).n, 'pratinjau penyusutan menunggu persetujuan', '/penyusutan');
  }
  if (u.has('A10')) {
    const last = await db.one("SELECT max(periode) p FROM penyusutan_periode WHERE status <> 'pratinjau'");
    const cur = today().slice(0, 7);
    if (last && last.p < cur) {
      const [y, m] = last.p.split('-').map(Number); const nx = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
      if (nx < cur) T.push({ n: 1, text: `penyusutan periode ${nx} belum dihitung`, href: '/penyusutan' });
    }
  }
  const usulan = await db.all("SELECT u.*, uk.kode FROM usulan_penghapusan u JOIN unit_kerja uk ON uk.id=u.unit_id WHERE u.status NOT IN ('selesai','ditolak')");
  const cnt = {};
  for (const x of usulan) { const nx = await pg.tahapBerikut(x); if (nx && u.has(nx.peran)) cnt[nx.label] = (cnt[nx.label] || 0) + 1; }
  for (const [k, v] of Object.entries(cnt)) add(v, 'usulan penghapusan menunggu: ' + k.toLowerCase(), '/penghapusan');
  if (u.has('A3')) add((await db.one("SELECT count(*) n FROM pemanfaatan_aset p JOIN aset a ON a.id=p.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE p.status='diajukan' AND u.kode LIKE '1.%'")).n, 'pemanfaatan aset menunggu rekomendasi', '/pemanfaatan');
  if (u.has('A1')) add((await db.one("SELECT count(*) n FROM pemanfaatan_aset p JOIN aset a ON a.id=p.aset_id JOIN unit_kerja u ON u.id=a.lokasi_id WHERE p.status='direkomendasi' OR (p.status='diajukan' AND u.kode NOT LIKE '1.%')")).n, 'pemanfaatan aset menunggu persetujuan', '/pemanfaatan');
  if (u.has('A4', 'A3')) add((await db.one("SELECT count(*) n FROM perencanaan_kebutuhan WHERE status='diajukan'")).n, 'usulan kebutuhan aset menunggu keputusan', '/perencanaan');
  if (u.has('A11')) add((await db.one("SELECT count(*) n FROM inventarisasi_hasil h JOIN inventarisasi i ON i.id=h.inventarisasi_id WHERE i.status='berjalan' AND h.hasil IS NULL")).n, 'aset belum diperiksa pada inventarisasi berjalan', '/inventarisasi');
  return T;
}

async function notifikasi(u) {
  const N = [];
  const scope = u.readScope(); const p = [];
  const cond = auth.scopeSql(scope, 'uk.kode', p);
  const lis = await db.all(`SELECT a.id, a.nomor_aset, a.nama, t.berlaku_sampai, (t.berlaku_sampai - current_date) AS sisa FROM aset_atb t JOIN aset a ON a.id=t.aset_id JOIN unit_kerja uk ON uk.id=a.lokasi_id
     WHERE a.status IN ('aktif','dimanfaatkan') AND t.berlaku_sampai IS NOT NULL AND t.berlaku_sampai - current_date <= 90 AND ${cond} ORDER BY t.berlaku_sampai`, p);
  for (const l of lis) N.push({ cls: l.sisa < 0 ? 'err' : l.sisa <= 30 ? 'warn' : 'info', text: h`Lisensi <a href="/aset/${l.id}">${l.nomor_aset} ${l.nama}</a> ${l.sisa < 0 ? 'sudah berakhir' : 'berakhir'} ${tgl(l.berlaku_sampai)} (${l.sisa} hari). Perpanjang atau usulkan penghapusan.` });
  const hari = await ref.paramNum('hari_batas_laporan', 10);
  const d = today(); const [y, m, dd] = d.split('-').map(Number);
  if ((m === 1 || m === 7) && dd <= hari) N.push({ cls: 'warn', text: `Batas pengiriman laporan aset ${m === 1 ? 'Semester II dan Tahunan' : 'Semester I'} ke Pengurus Yayasan: ${hari} ${m === 1 ? 'Januari' : 'Juli'} ${y}.` });
  if (m === 6 || m === 12) N.push({ cls: 'info', text: `Akhir semester: siapkan rekonsiliasi nilai aset dengan akuntansi dan laporan aset ${m === 6 ? 'Semester I' : 'Semester II dan Tahunan'} ${y} (batas kirim ${hari} ${m === 6 ? 'Juli' : 'Januari'} ${m === 6 ? y : y + 1}).` });
  return N;
}

module.exports = (r) => {
  r.get('/', async ctx => {
    const u = ctx.user; const scope = u.readScope(); const p = [];
    const cond = auth.scopeSql(scope, 'u.kode', p);
    const [sum, gol, unit, T, N, akt] = await Promise.all([
      db.one(`SELECT count(*) n, sum(a.harga_perolehan) h, sum(a.harga_perolehan - a.akumulasi_penyusutan) nb FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id WHERE a.status NOT IN ('dihapus','dibatalkan') AND ${cond}`, p),
      db.all(`SELECT k.golongan, g.nama, count(*) n, sum(a.harga_perolehan) h, sum(a.harga_perolehan - a.akumulasi_penyusutan) nb FROM aset a JOIN klasifikasi_aset k ON k.id=a.klasifikasi_id JOIN klasifikasi_aset g ON g.kode = k.golongan::text JOIN unit_kerja u ON u.id=a.lokasi_id WHERE a.status NOT IN ('dihapus','dibatalkan') AND ${cond} GROUP BY 1,2 ORDER BY 1`, p),
      db.all(`SELECT u.kode, u.nama, count(*) n, sum(a.harga_perolehan) h FROM aset a JOIN unit_kerja u ON u.id=a.lokasi_id WHERE a.status NOT IN ('dihapus','dibatalkan') AND ${cond} GROUP BY 1,2 ORDER BY 1`, p),
      tugas(u), notifikasi(u),
      db.all(`SELECT l.waktu, l.ringkasan, pg.nama_lengkap FROM log_audit l LEFT JOIN pengguna pg ON pg.id = coalesce(l.atas_nama_id, l.pelaku_id) WHERE l.aksi NOT IN ('masuk','keluar','gagal_masuk') ${scope === null ? '' : 'AND (l.pelaku_id = $1 OR l.atas_nama_id = $1)'} ORDER BY l.id DESC LIMIT 8`, scope === null ? [] : [u.id]),
    ]);
    const maxH = Math.max(1, ...gol.map(g => Number(g.h)));
    ctx.page('Beranda', h`
      <p class="lead">Selamat datang, <b>${u.nama_lengkap}</b> &mdash; ${u.roles.map(r => h`<span class="chip">${r.kode} ${r.unit_kode ? r.unit_kode : 'Yayasan'}</span>`)}</p>
      <div class="stats"><div class="stat"><b>${num(sum.n)}</b><span>aset tercatat</span></div><div class="stat"><b>Rp${rp(sum.h)}</b><span>nilai perolehan</span></div><div class="stat"><b>Rp${rp(sum.nb)}</b><span>nilai buku</span></div><div class="stat"><b>${unit.length}</b><span>sub unit dalam lingkup</span></div></div>
      <div class="grid2">
        <div class="card"><h2>Tugas menunggu</h2>${T.length ? h`<ul class="tasks">${T.map(t => h`<li><a href="${t.href}"><b>${t.n}</b> ${t.text}</a></li>`)}</ul>` : h`<p class="muted">Tidak ada tugas yang menunggu.</p>`}
          ${N.length ? h`<h3>Pemberitahuan</h3>${N.map(n => h`<div class="flash ${n.cls}">${n.text}</div>`)}` : ''}</div>
        <div class="card"><h2>Nilai per golongan</h2><table class="bars">${gol.map(g => h`<tr><td>${g.golongan} ${g.nama}</td><td class="r">${num(g.n)}</td><td class="barc"><span style="width:${(Number(g.h) / maxH * 100).toFixed(1)}%"></span></td><td class="r">Rp${rp(g.h)}</td></tr>`)}</table></div>
      </div>
      <div class="grid2">
        <div class="card"><h2>Aset per sub unit</h2><table class="data compact"><thead><tr><th>Kode</th><th>Sub unit</th><th class="r">Jumlah</th><th class="r">Nilai perolehan</th></tr></thead><tbody>
          ${unit.map(x => h`<tr><td>${x.kode}</td><td><a href="/aset?unit=${x.kode}">${x.nama}</a></td><td class="r">${num(x.n)}</td><td class="r">${rp(x.h)}</td></tr>`)}</tbody></table></div>
        <div class="card"><h2>${scope === null ? 'Aktivitas terbaru' : 'Aktivitas saya'}</h2><ul class="log">${akt.map(a => h`<li><small>${String(a.waktu).slice(0, 16).replace('T', ' ')}</small> ${a.ringkasan} <span class="muted">(${a.nama_lengkap || 'sistem'})</span></li>`)}</ul></div>
      </div>`);
  });
};
module.exports.tugas = tugas;
