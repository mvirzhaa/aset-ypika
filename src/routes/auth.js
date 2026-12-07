'use strict';
/* Masuk dengan surel dan kata sandi, keluar, ganti kata sandi, Masuk sebagai (A15). */
const db = require('../db');
const config = require('../config');
const auth = require('../core/auth');
const audit = require('../core/audit');
const { h, raw, field, input, form } = require('../core/html');

function loginPage(ctx, msg, email) {
  return h`<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Masuk - Aset YPIKA</title><link rel="stylesheet" href="/static/app.css"></head>
<body class="login"><div class="login-box"><img src="/static/logo-ypika.png" alt="Logo YPIKA"><h1>Aplikasi Pengelolaan Aset Tetap</h1>
<p class="muted">${config.orgName}<br>${config.univName}</p>
${msg ? h`<div class="flash err">${msg}</div>` : ''}${(ctx.session.flash || []).splice(0).map(f => h`<div class="flash ${f.type}">${f.msg}</div>`)}
<form method="post" action="/masuk" class="frm"><input type="hidden" name="_csrf" value="${ctx.session.csrf}">
${field('Surel (email)', input('email', email, 'type="email" required autofocus autocomplete="username"'))}
${field('Kata sandi', raw('<input name="password" type="password" required autocomplete="current-password">'))}
<button class="btn primary wide">Masuk</button></form>
<p class="muted small">Lupa kata sandi? Hubungi Administrator Sistem untuk penyetelan ulang.</p></div></body></html>`;
}

module.exports = (r) => {
  r.get('/masuk', async ctx => { if (ctx.user) return ctx.redirect('/'); ctx.html(loginPage(ctx)); });
  r.post('/masuk', async ctx => {
    if (ctx.body._csrf !== ctx.session.csrf) return ctx.html(loginPage(ctx, 'Sesi formulir berakhir, silakan coba lagi.'), 403);
    const email = String(ctx.body.email || '').trim().toLowerCase();
    const u = await db.one('SELECT * FROM pengguna WHERE lower(email) = $1', [email]);
    const fail = async (msg) => {
      if (u) {
        const n = u.gagal_masuk + 1;
        await db.query("UPDATE pengguna SET gagal_masuk = $2::int, terkunci_sampai = CASE WHEN $2::int >= 5 THEN now() + interval '15 minutes' ELSE terkunci_sampai END WHERE id = $1", [u.id, n]);
        await audit.log(null, { pelaku_id: u.id, ip: ctx.ip }, 'gagal_masuk', 'pengguna', u.id, 'Gagal masuk: ' + msg, null, null);
      }
      return ctx.html(loginPage(ctx, 'Surel atau kata sandi salah.', email), 401);
    };
    if (!u) { await new Promise(r => setTimeout(r, 300)); return fail('tidak dikenal'); }
    if (u.terkunci_sampai && new Date(u.terkunci_sampai) > new Date()) return ctx.html(loginPage(ctx, 'Akun dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi 15 menit lagi.', email), 429);
    if (u.status !== 'aktif') return ctx.html(loginPage(ctx, 'Akun tidak aktif. Hubungi Administrator Sistem.', email), 403);
    if (!auth.verifyPassword(ctx.body.password || '', u.kata_sandi_hash)) return fail('kata sandi salah');
    const next = ctx.session.next;
    await auth.regenerate(ctx);
    ctx.session.user_id = u.id;
    await db.query('UPDATE pengguna SET gagal_masuk = 0, terkunci_sampai = NULL, terakhir_masuk = now() WHERE id = $1', [u.id]);
    await audit.log(null, { pelaku_id: u.id, ip: ctx.ip }, 'masuk', 'pengguna', u.id, 'Masuk ke aplikasi', null, null);
    return ctx.redirect(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
  });
  r.post('/keluar', async ctx => {
    if (ctx.session.loginAs) await db.query("UPDATE sesi_masuk_sebagai SET status='selesai', selesai=now() WHERE id=$1", [ctx.session.loginAs.sesi_id]);
    await audit.log(null, ctx.who(), 'keluar', 'pengguna', ctx.user.id, 'Keluar dari aplikasi', null, null);
    await db.query('DELETE FROM sesi WHERE id = $1', [ctx.sessionId]);
    ctx.setCookie('sid', '', { maxAge: 0 });
    ctx.res.statusCode = 303; ctx.res.setHeader('Location', ctx.url('/masuk')); ctx.res.end();
  });
  r.get('/sandi', async ctx => {
    const u = ctx.user;
    const roles = u.roles.map(x => h`<li><b>${x.kode}</b> ${x.nama}${x.unit_nama ? h` &mdash; ${x.unit_kode} ${x.unit_nama}` : ' (seluruh Yayasan)'}${x.keterangan ? h` <span class="muted">(${x.keterangan})</span>` : ''}</li>`);
    ctx.page('Akun saya', h`<div class="grid2"><div class="card"><h2>Profil</h2><dl class="kv"><dt>Nama</dt><dd>${u.nama_lengkap}</dd><dt>Surel</dt><dd>${u.email}</dd><dt>Jabatan</dt><dd>${u.jabatan}</dd><dt>Unit</dt><dd>${u.unit_kode} ${u.unit_nama}</dd></dl>
      <h3>Peran</h3><ul>${roles}</ul></div>
      <div class="card"><h2>Ganti kata sandi</h2>${ctx.session.loginAs ? h`<p class="muted">Tidak tersedia saat Masuk sebagai.</p>` : form(ctx, '/sandi', h`
      ${field('Kata sandi sekarang', raw('<input type="password" name="lama" required autocomplete="current-password">'))}
      ${field('Kata sandi baru', raw('<input type="password" name="baru" required minlength="8" autocomplete="new-password">'), 'Minimal 8 karakter, berisi huruf dan angka.')}
      ${field('Ulangi kata sandi baru', raw('<input type="password" name="ulang" required autocomplete="new-password">'))}
      <button class="btn primary">Simpan</button>`)}</div></div>`);
  });
  r.post('/sandi', async ctx => {
    if (ctx.session.loginAs) throw Object.assign(new Error('Tidak dapat mengganti kata sandi saat Masuk sebagai.'), { user: true });
    const u = await db.one('SELECT * FROM pengguna WHERE id = $1', [ctx.user.id]);
    const b = ctx.body; let err = null;
    if (!auth.verifyPassword(b.lama || '', u.kata_sandi_hash)) err = 'Kata sandi sekarang salah.';
    else if (b.baru !== b.ulang) err = 'Ulangan kata sandi baru tidak sama.';
    else err = auth.passwordProblem(b.baru);
    if (err) { ctx.flash('err', err); return ctx.redirect('/sandi'); }
    await db.query('UPDATE pengguna SET kata_sandi_hash = $2, harus_ganti_sandi = false, diubah_pada = now(), diubah_oleh = $1 WHERE id = $1', [u.id, auth.hashPassword(b.baru)]);
    await audit.log(null, ctx.who(), 'ganti_sandi', 'pengguna', u.id, 'Ganti kata sandi', null, null);
    ctx.flash('ok', 'Kata sandi diganti.'); ctx.redirect('/');
  });
  // Masuk sebagai (UC-30): hanya A15, wajib alasan, berbatas waktu, tercatat di log audit
  r.post('/masuk-sebagai', async ctx => {
    if (ctx.session.loginAs) throw Object.assign(new Error('Akhiri sesi Masuk sebagai yang berjalan terlebih dahulu.'), { user: true });
    auth.requireRole(ctx, 'A15');
    const target = await auth.loadUser(ctx.body.pengguna_id);
    if (!target) throw Object.assign(new Error('Pengguna tidak ditemukan atau tidak aktif.'), { user: true });
    if (target.has('A15')) throw Object.assign(new Error('Tidak dapat Masuk sebagai sesama Administrator Sistem.'), { user: true });
    const alasan = String(ctx.body.alasan || '').trim();
    if (alasan.length < 10) throw Object.assign(new Error('Alasan Masuk sebagai wajib diisi (minimal 10 karakter).'), { user: true });
    const s = await db.one(`INSERT INTO sesi_masuk_sebagai (admin_id, pengguna_target_id, alasan, batas_waktu, alamat_ip) VALUES ($1,$2,$3, now() + make_interval(mins => $4), $5) RETURNING *`,
      [ctx.user.id, target.id, alasan, config.loginAsMinutes, ctx.ip]);
    await audit.log(null, { pelaku_id: ctx.user.id, atas_nama_id: target.id, peran_kode: 'A15', ip: ctx.ip, sesi_masuk_sebagai_id: s.id }, 'masuk_sebagai', 'pengguna', target.id, `Masuk sebagai ${target.email}: ${alasan}`, null, null);
    ctx.session.loginAs = { admin_id: ctx.user.id, sesi_id: s.id, batas: new Date(String(s.batas_waktu).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')).toISOString() };
    ctx.session.user_id = target.id;
    ctx.flash('warn', `Anda sekarang Masuk sebagai ${target.nama_lengkap}.`);
    ctx.redirect('/');
  });
  r.post('/masuk-sebagai/akhiri', async ctx => {
    const ls = ctx.session.loginAs; if (!ls) return ctx.redirect('/');
    await db.query("UPDATE sesi_masuk_sebagai SET status='selesai', selesai=now() WHERE id=$1", [ls.sesi_id]);
    await audit.log(null, ctx.who(), 'akhiri_masuk_sebagai', 'pengguna', ctx.user.id, 'Akhiri Masuk sebagai', null, null);
    ctx.session.user_id = ls.admin_id; delete ctx.session.loginAs;
    ctx.flash('ok', 'Sesi Masuk sebagai diakhiri.'); ctx.redirect('/admin/pengguna');
  });
};
