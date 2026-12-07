'use strict';
/* Perakitan aplikasi: sesi, CSRF, pengguna, Masuk sebagai, tata letak, menu per peran, penanganan galat. */
const path = require('path');
const db = require('./db');
const config = require('./config');
const { Router, createHandler, HttpError } = require('./core/http');
const auth = require('./core/auth');
const audit = require('./core/audit');
const { h, raw, esc } = require('./core/html');

const router = new Router();
const PUBLIC = ['/masuk', '/kesehatan'];

const MENU = [
  ['Beranda', '/', null],
  ['ASET', null, null],
  ['Daftar aset', '/aset', null],
  ['Registrasi aset', '/aset/baru', ['A7']],
  ['Mutasi antar unit', '/mutasi', null],
  ['Koreksi nilai', '/koreksi', ['A7', 'A10', 'A16', 'A14', 'A15', 'A5', 'A4']],
  ['Label aset', '/label', ['A7', 'A8', 'A11', 'A14', 'A15', 'A4', 'A5']],
  ['Daftar Inventaris Ruangan', '/dir', ['A7', 'A8', 'A5', 'A4', 'A14', 'A15', 'A11', 'A9']],
  ['Inventarisasi', '/inventarisasi', ['A1', 'A3', 'A4', 'A5', 'A7', 'A11', 'A14', 'A15']],
  ['Penghapusan', '/penghapusan', ['A1', 'A2', 'A3', 'A4', 'A5', 'A7', 'A12', 'A13', 'A10', 'A16', 'A14', 'A15']],
  ['Pemanfaatan aset', '/pemanfaatan', ['A1', 'A3', 'A4', 'A5', 'A7', 'A10', 'A16', 'A14', 'A15']],
  ['Perencanaan kebutuhan', '/perencanaan', ['A3', 'A4', 'A5', 'A7', 'A9', 'A14', 'A15']],
  ['Penyusutan', '/penyusutan', ['A10', 'A16', 'A14', 'A15', 'A4']],
  ['LAPORAN', null, null],
  ['Laporan aset', '/laporan', null],
  ['Pengiriman laporan', '/laporan/status', ['A1', 'A3', 'A4', 'A5', 'A6', 'A7', 'A14', 'A15']],
  ['Rekonsiliasi', '/rekonsiliasi', ['A7', 'A10', 'A16', 'A14', 'A15', 'A4']],
  ['AKUNTANSI', null, ['A10', 'A16', 'A14', 'A15', 'A1', 'A3']],
  ['Jurnal', '/akuntansi/jurnal', ['A10', 'A16', 'A14', 'A15']],
  ['Buku besar', '/akuntansi/buku-besar', ['A10', 'A16', 'A14', 'A15']],
  ['Neraca saldo', '/akuntansi/neraca-saldo', ['A10', 'A16', 'A14', 'A15']],
  ['Laporan keuangan', '/akuntansi/laporan', ['A10', 'A16', 'A14', 'A15', 'A1', 'A3']],
  ['Anggaran dan realisasi', '/akuntansi/anggaran', ['A10', 'A16', 'A14', 'A15', 'A3']],
  ['Periode akuntansi', '/akuntansi/periode', ['A10', 'A16', 'A15']],
  ['ADMINISTRASI', null, ['A15', 'A14']],
  ['Pengguna dan peran', '/admin/pengguna', ['A15']],
  ['Unit dan ruangan', '/admin/unit', ['A15']],
  ['Klasifikasi aset', '/admin/klasifikasi', ['A15']],
  ['Parameter dan akun', '/admin/parameter', ['A15']],
  ['Log audit', '/admin/audit', ['A15', 'A14']],
];

function flashHtml(ctx) {
  const f = ctx.session.flash || []; ctx.session.flash = [];
  return f.map(x => h`<div class="flash ${x.type}">${x.msg}</div>`);
}
function menuHtml(ctx) {
  const u = ctx.user; const out = [];
  const best = MENU.filter(([, href]) => href && (href === '/' ? ctx.path === '/' : ctx.path === href || ctx.path.startsWith(href + '/'))).sort((a, b) => b[1].length - a[1].length)[0];
  for (const [label, href, roles] of MENU) {
    if (roles && !u.has(...roles)) continue;
    if (!href) { out.push(h`<div class="nav-sec">${label}</div>`); continue; }
    const active = best && best[1] === href;
    out.push(h`<a href="${href}" class="${active ? 'on' : ''}">${label}</a>`);
  }
  return out;
}
function page(ctx, title, body, opts = {}) {
  const u = ctx.user; const ls = ctx.session.loginAs;
  return h`<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - Aset YPIKA</title><link rel="stylesheet" href="/static/app.css"><link rel="icon" href="/static/logo-ypika.png"></head>
<body class="${opts.cls || ''}">
${ls ? h`<div class="loginas">Anda (Administrator) sedang <b>Masuk sebagai ${u.nama_lengkap}</b> (${u.email}). Semua tindakan tercatat atas nama Anda. Batas waktu ${new Date(new Date(ls.batas).getTime() + 7 * 3600000).toISOString().slice(11, 16)} WIB.
  <form method="post" action="/masuk-sebagai/akhiri" class="inline"><input type="hidden" name="_csrf" value="${ctx.session.csrf}"><button class="btn sm">Akhiri</button></form></div>` : ''}
<header class="top"><button type="button" class="menu-btn" onclick="document.body.classList.toggle('menu-buka')" aria-label="Menu">&#9776;</button><a href="/" class="brand"><img src="/static/logo-ypika.png" alt=""><span>Aset Tetap YPIKA</span></a>
  <form action="/aset" method="get" class="search"><input name="q" placeholder="Cari nomor aset, nama, merk..." value="${ctx.path === '/aset' ? ctx.query.q || '' : ''}"></form>
  <div class="me"><a href="/sandi" title="Akun">${u.nama_lengkap}</a><small>${u.roleLabel}</small>
  <form method="post" action="/keluar" class="inline"><input type="hidden" name="_csrf" value="${ctx.session.csrf}"><button class="link">Keluar</button></form></div></header>
<div class="wrap"><nav class="side">${menuHtml(ctx)}</nav>
<main>${opts.crumbs ? h`<div class="crumbs">${opts.crumbs.map(([t, l], i) => h`${i ? ' / ' : ''}${l ? h`<a href="${l}">${t}</a>` : t}`)}</div>` : ''}
<h1>${title}</h1>${flashHtml(ctx)}${body}</main></div>
<script src="/static/app.js"></script></body></html>`;
}
/* Halaman laporan siap cetak (A4) */
function reportPage(ctx, title, body, opts = {}) {
  const q = new URLSearchParams(ctx.query);
  const back = opts.back || '/laporan';
  return h`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${title}</title><link rel="stylesheet" href="/static/report.css">
<style>@page { size: A4 ${opts.landscape ? 'landscape' : 'portrait'}; margin: ${opts.landscape ? '10mm 10mm 12mm' : '15mm 15mm 15mm'}; }</style></head>
<body class="${opts.landscape ? 'landscape' : 'portrait'}">
<div class="toolbar noprint"><a href="${back}">&larr; Kembali</a>
${opts.filters || ''}
<span class="sp"></span>${opts.excel !== false ? h`<a class="btn" href="?${raw(esc(q.toString()))}${q.toString() ? '&' : ''}format=xlsx">Unduh Excel</a>` : ''}<button class="btn" onclick="window.print()">Cetak / simpan PDF</button></div>
${body}</body></html>`;
}

async function before(ctx) {
  await auth.loadSession(ctx);
  const send = ctx.send.bind(ctx);
  ctx.send = async (...a) => { ctx._responded = true; try { await auth.saveSession(ctx); } catch (e) { console.error('[sesi]', e.message); } send(...a); };
  ctx.html = (s, status) => { const html = String(s); ctx.send(ctx.basePath ? html.replace(/\b(href|action|src)="(\/[^"]*)"/g, (m, attr, val) => (val.startsWith('//') || val === ctx.basePath || val.startsWith(ctx.basePath + '/') ? m : `${attr}="${ctx.basePath}${val}"`)) : html, 'text/html; charset=utf-8', status); };
  ctx.redirect = async (to) => { ctx._responded = true; try { await auth.saveSession(ctx); } catch (e) { /* */ } if (ctx.res.headersSent) return; ctx.res.statusCode = 303; ctx.res.setHeader('Location', ctx.url(to)); ctx.res.end(); };
  ctx.flash = (type, msg) => auth.flash(ctx, type, msg);
  ctx.back = (fallback) => { const r = ctx.req.headers.referer; let to = fallback || '/'; try { if (r) { const u = new URL(r); to = u.pathname + u.search; } } catch (e) { /* */ } return ctx.redirect(to); };
  if (ctx.method === 'POST' && ctx.path !== '/masuk') {
    const tok = ctx.body._csrf || ctx.req.headers['x-csrf-token'];
    if (!tok || tok !== ctx.session.csrf) throw new HttpError(403, 'Token formulir tidak valid atau sesi berakhir. Muat ulang halaman lalu coba lagi.');
  }
  if (ctx.session.user_id) {
    const ls = ctx.session.loginAs;
    if (ls && new Date(ls.batas) < new Date()) {
      await db.query("UPDATE sesi_masuk_sebagai SET status='habis_waktu', selesai=now() WHERE id=$1", [ls.sesi_id]);
      ctx.session.user_id = ls.admin_id; delete ctx.session.loginAs;
      auth.flash(ctx, 'warn', 'Sesi Masuk sebagai berakhir karena melewati batas waktu.');
    }
    ctx.user = await auth.loadUser(ctx.session.user_id);
    if (ctx.session.loginAs) ctx.admin = await auth.loadUser(ctx.session.loginAs.admin_id);
  }
  ctx.who = () => audit.actorOf(ctx);
  ctx.page = (title, body, opts) => ctx.html(page(ctx, title, body, opts));
  ctx.report = (title, body, opts) => ctx.html(reportPage(ctx, title, body, opts));
  if (!ctx.user && !PUBLIC.includes(ctx.path)) {
    if (ctx.method === 'GET') { ctx.session.next = ctx.req.url; return ctx.redirect('/masuk'), true; }
    throw new HttpError(401, 'Sesi berakhir. Silakan masuk kembali.');
  }
  if (ctx.user && ctx.user.harus_ganti_sandi && !['/sandi', '/keluar'].includes(ctx.path) && !ctx.session.loginAs) {
    auth.flash(ctx, 'warn', 'Silakan ganti kata sandi awal Anda terlebih dahulu.');
    return ctx.redirect('/sandi'), true;
  }
  const allowed = ctx.route.opts.roles;
  if (allowed && !ctx.user.has(...allowed)) throw new HttpError(403, 'Halaman ini memerlukan peran ' + allowed.join(' / ') + '.');
  return false;
}

function friendly(e) {
  if (e.user) return e.message;
  if (e.code === '23505') return 'Data yang sama sudah ada (' + (e.constraint || 'nilai unik') + ').';
  if (e.code === '23502') return 'Kolom wajib belum diisi: ' + (e.column || '') + '.';
  if (e.code === '23503') return 'Data masih dipakai atau rujukan tidak ditemukan (' + (e.constraint || '') + ').';
  if (e.code === '23514') return 'Nilai tidak memenuhi aturan (' + (e.constraint || '') + ').';
  if (e.code === '22P02' || e.code === '22007' || e.code === '22008') return 'Format isian tidak valid (angka atau tanggal).';
  if (e.code === 'P0001') return e.message;
  return null;
}
function onError(ctx, e) {
  const msg = friendly(e);
  const status = e.status || (msg ? 400 : 500);
  if (ctx.method === 'POST' && (msg || status === 403) && ctx.session && ctx.user) {
    auth.flash(ctx, 'err', msg || e.message);
    return ctx.back();
  }
  if (status === 500 && !msg) console.error('[galat]', ctx.method, ctx.path, e.stack || e, e.query || '');
  const text = msg || (status === 500 ? 'Terjadi kesalahan pada server. Kesalahan sudah dicatat.' : e.message);
  const body = h`<div class="card"><p>${text}</p><p><a href="/">Kembali ke beranda</a></p></div>`;
  try {
    if (ctx.user && ctx.session) return ctx.html(page(ctx, status === 404 ? 'Tidak ditemukan' : status === 403 ? 'Akses ditolak' : 'Terjadi kesalahan', body), status);
  } catch (e2) { /* */ }
  ctx.res.statusCode = status; ctx.res.setHeader('Content-Type', 'text/html; charset=utf-8'); ctx.res.end(`<!doctype html><meta charset="utf-8"><p>${esc(text)}</p><p><a href="${esc(ctx.url('/'))}">Beranda</a></p>`);
}

for (const f of ['auth', 'beranda', 'aset', 'transaksi', 'inventarisasi', 'penghapusan', 'pemanfaatan', 'penyusutan', 'laporan', 'akuntansi', 'admin']) require('./routes/' + f)(router);
router.get('/kesehatan', async ctx => { await db.one('SELECT 1'); ctx.send(JSON.stringify({ ok: true, driver: db.driver() }), 'application/json'); });

const handler = createHandler(router, { before, staticDir: path.join(config.root, 'public'), onError, basePath: config.basePath });
module.exports = { handler, router, page, reportPage };
