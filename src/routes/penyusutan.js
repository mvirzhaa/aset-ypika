'use strict';
/* Penyusutan dan amortisasi bulanan (F-07; UC-17): hitung (A10) -> pratinjau -> setujui (A16) -> jurnal J-09/J-22 */
const db = require('../db');
const P = require('../services/penyusutan');
const { h, num, rp, tgl, input, field, form, button, badge, waktu, today } = require('../core/html');

module.exports = (r) => {
  r.get('/penyusutan', async ctx => {
    const rows = await db.all(`SELECT p.*, a.nama_lengkap oleh, b.nama_lengkap setuju, (SELECT count(*) FROM penyusutan_detail d WHERE d.periode_id=p.id) n FROM penyusutan_periode p LEFT JOIN pengguna a ON a.id=p.dijalankan_oleh LEFT JOIN pengguna b ON b.id=p.disetujui_oleh ORDER BY p.periode DESC`);
    const last = rows.find(x => x.status !== 'pratinjau'); const pra = rows.find(x => x.status === 'pratinjau');
    let next = null; if (last) { const [y, m] = last.periode.split('-').map(Number); next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`; }
    const det = pra ? await db.all(`SELECT u.kode, u.nama, k.golongan, count(*) n, sum(d.beban) b FROM penyusutan_detail d JOIN unit_kerja u ON u.id=d.unit_id JOIN klasifikasi_aset k ON k.id=d.klasifikasi_id WHERE d.periode_id=$1 GROUP BY 1,2,3 ORDER BY 1,3`, [pra.id]) : [];
    ctx.page('Penyusutan dan amortisasi', h`<p class="muted">Metode garis lurus saja: beban per bulan = (harga perolehan - nilai sisa - akumulasi) / sisa bulan masa manfaat yang diisi per aset. Dimulai bulan berikutnya setelah perolehan; berhenti saat masa manfaat habis. Tanah, Bangunan Dalam Pengerjaan, barang seni/bersejarah, dan ATB dalam pengerjaan tidak disusutkan. Penghitung (A10) dan penyetuju (A16) harus berbeda orang.</p>
      <div class="grid2"><div class="card">${pra ? h`<h2>Pratinjau ${pra.periode}</h2><p>${num(pra.n)} aset, total beban Rp${rp(pra.total_beban)}; dihitung ${pra.oleh} ${waktu(pra.dijalankan_pada)}.</p>
        <table class="data compact"><tr><th>Sub unit</th><th>Golongan</th><th class="r">Aset</th><th class="r">Beban</th></tr>${det.map(d => h`<tr><td>${d.kode} ${d.nama}</td><td>${d.golongan}</td><td class="r">${d.n}</td><td class="r">${rp(d.b)}</td></tr>`)}</table>
        <p><a class="btn" href="/laporan/penyusutan?periode=${pra.periode}" target="_blank">Rincian per aset</a>
        ${ctx.user.has('A16') ? button(ctx, '/penyusutan/setujui', 'Setujui dan posting jurnal', { cls: 'btn primary', fields: h`<input type="hidden" name="periode" value="${pra.periode}">`, confirm: 'Akumulasi aset diperbarui dan jurnal diposting. Lanjutkan?' }) : ''}
        ${ctx.user.has('A10') ? button(ctx, '/penyusutan/batal', 'Batalkan pratinjau', { cls: 'btn', fields: h`<input type="hidden" name="periode" value="${pra.periode}">` }) : ''}</p>`
        : h`<h2>Hitung periode berikutnya</h2>${ctx.user.has('A10') && next ? form(ctx, '/penyusutan/hitung', h`${field('Periode', input('periode', next, 'readonly'))}<p class="muted small">Periode harus berurutan; jalankan setelah akhir bulan dan setelah seluruh transaksi aset bulan itu dicatat.</p><button class="btn primary"${next >= today().slice(0, 7) ? ' disabled title="Bulan belum berakhir"' : ''}>Hitung pratinjau ${next}</button>`) : h`<p class="muted">Periode berikutnya: ${next}. Perhitungan oleh Unit Akuntansi Keuangan (A10).</p>`}`}</div>
      <div class="card"><h2>Riwayat</h2><table class="data compact"><tr><th>Periode</th><th class="r">Aset</th><th class="r">Total beban</th><th>Status</th><th>Disetujui</th><th></th></tr>
        ${rows.map(p => h`<tr><td>${p.periode}</td><td class="r">${num(p.n)}</td><td class="r">${rp(p.total_beban)}</td><td>${badge(p.status)}</td><td>${p.setuju || ''}</td><td><a href="/laporan/penyusutan?periode=${p.periode}" target="_blank">rincian</a></td></tr>`)}</table></div></div>`);
  }, { roles: ['A10', 'A16', 'A14', 'A15', 'A4'] });
  r.post('/penyusutan/hitung', async ctx => {
    if (String(ctx.body.periode) >= today().slice(0, 7)) throw Object.assign(new Error('Periode ' + ctx.body.periode + ' belum berakhir.'), { user: true });
    const p = await db.tx(t => P.hitung(t, ctx.who(), ctx.body.periode)); ctx.flash('ok', `Pratinjau ${p.periode}: ${p.jumlah} aset, Rp${rp(p.total_beban)}. Menunggu persetujuan Kepala Unit Akuntansi.`); ctx.redirect('/penyusutan');
  }, { roles: ['A10'] });
  r.post('/penyusutan/setujui', async ctx => { await db.tx(t => P.setujui(t, ctx.who(), ctx.body.periode)); ctx.flash('ok', 'Penyusutan disetujui dan jurnal diposting.'); ctx.redirect('/penyusutan'); }, { roles: ['A16'] });
  r.post('/penyusutan/batal', async ctx => { await db.tx(t => P.batal(t, ctx.who(), ctx.body.periode)); ctx.flash('ok', 'Pratinjau dibatalkan.'); ctx.redirect('/penyusutan'); }, { roles: ['A10'] });
};
