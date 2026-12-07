'use strict';
/* Server HTTP tanpa kerangka kerja: router, pembacaan body (form, JSON, multipart), cookie, berkas statis. */
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const MIME = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.woff2': 'font/woff2' };

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

class Router {
  constructor() { this.routes = []; }
  add(method, pattern, handler, opts = {}) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/\/:([a-zA-Z_]+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; }) + '/?$');
    this.routes.push({ method, re, keys, handler, opts });
  }
  get(p, h, o) { this.add('GET', p, h, o); }
  post(p, h, o) { this.add('POST', p, h, o); }
  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = pathname.match(r.re); if (!m) continue;
      const params = {}; r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params };
    }
    return null;
  }
}

function addValue(obj, k, v) {
  const key = k.endsWith('[]') ? k.slice(0, -2) : k;
  if (k.endsWith('[]')) { (obj[key] = obj[key] || []).push(v); return; }
  if (obj[key] === undefined) obj[key] = v; else if (Array.isArray(obj[key])) obj[key].push(v); else obj[key] = [obj[key], v];
}
function parseQuery(sp) { const o = {}; for (const [k, v] of sp) addValue(o, k, v); return o; }
function parseCookies(s) {
  const o = {}; (s || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }); return o;
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new HttpError(413, 'Berkas terlalu besar (maksimum ' + Math.round(limit / 1048576) + ' MB)')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function parseMultipart(buf, boundary) {
  const fields = {}; const files = [];
  const sep = Buffer.from('--' + boundary);
  let pos = buf.indexOf(sep);
  while (pos !== -1) {
    const start = pos + sep.length;
    if (buf.slice(start, start + 2).toString() === '--') break;
    const next = buf.indexOf(sep, start);
    if (next === -1) break;
    const part = buf.slice(start + 2, next - 2); // lewati \r\n di awal dan akhir
    const he = part.indexOf('\r\n\r\n');
    const head = part.slice(0, he).toString('utf8'); const body = part.slice(he + 4);
    const name = (head.match(/name="([^"]*)"/) || [])[1];
    const filename = (head.match(/filename="([^"]*)"/) || [])[1];
    const ctype = (head.match(/Content-Type:\s*([^\r\n]+)/i) || [])[1] || 'application/octet-stream';
    if (name !== undefined) {
      if (filename !== undefined) { if (filename) files.push({ field: name, filename: path.basename(filename), type: ctype, data: body }); }
      else addValue(fields, name, body.toString('utf8'));
    }
    pos = next;
  }
  return { fields, files };
}

function createHandler(router, { before, staticDir, onError, basePath = '' }) {
  const bp = String(basePath || '').replace(/\/+$/, '');
  const prefixUrl = p => {
    if (!bp || !p || typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//')) return p;
    if (p === bp || p.startsWith(bp + '/')) return p;
    return bp + p;
  };
  const rewriteHtml = s => {
    const str = String(s);
    if (!bp) return str;
    return str.replace(/\b(href|action|src)="(\/[^"]*)"/g, (m, attr, val) => {
      if (val.startsWith('//') || val === bp || val.startsWith(bp + '/')) return m;
      return `${attr}="${bp}${val}"`;
    });
  };
  return async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let reqPath = url.pathname;
    if (bp && (reqPath === bp || reqPath.startsWith(bp + '/'))) reqPath = reqPath.slice(bp.length) || '/';
    const ctx = {
      req, res, method: req.method, path: reqPath, basePath: bp, url: prefixUrl, query: parseQuery(url.searchParams), params: {}, body: {}, files: [],
      cookies: parseCookies(req.headers.cookie), headers: {}, status: 200, ip: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(),
    };
    ctx.setCookie = (name, value, o = {}) => {
      const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${bp || '/'}`, 'HttpOnly', 'SameSite=Lax'];
      if (o.maxAge !== undefined) parts.push('Max-Age=' + o.maxAge);
      if (o.secure) parts.push('Secure');
      const prev = res.getHeader('Set-Cookie') || []; res.setHeader('Set-Cookie', prev.concat(parts.join('; ')));
    };
    ctx.send = (body, type = 'text/html; charset=utf-8', status) => {
      ctx._responded = true;
      if (res.headersSent) return;
      res.statusCode = status || ctx.status;
      res.setHeader('Content-Type', type);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.setHeader('Referrer-Policy', 'same-origin');
      if (type.startsWith('text/html')) res.setHeader('Cache-Control', 'no-store');
      res.end(body);
    };
    ctx.html = (s, status) => ctx.send(rewriteHtml(s), 'text/html; charset=utf-8', status);
    ctx.redirect = (to) => { ctx._responded = true; res.statusCode = 303; res.setHeader('Location', prefixUrl(to)); res.end(); };
    ctx.download = (filename, body, type) => {
      res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.\- ]/g, '_')}"`);
      ctx.send(body, type);
    };
    try {
      if (staticDir && ctx.path.startsWith('/static/')) {
        const f = path.join(staticDir, path.normalize(ctx.path.slice(8)).replace(/^(\.\.[\/\\])+/, ''));
        if (f.startsWith(staticDir) && fs.existsSync(f) && fs.statSync(f).isFile()) {
          res.setHeader('Cache-Control', 'public, max-age=3600');
          return ctx.send(fs.readFileSync(f), MIME[path.extname(f).toLowerCase()] || 'application/octet-stream');
        }
        throw new HttpError(404, 'Berkas tidak ditemukan');
      }
      const m = router.match(req.method, ctx.path);
      if (!m) throw new HttpError(404, 'Halaman tidak ditemukan');
      ctx.params = m.params; ctx.route = m.route;
      if (req.method === 'POST') {
        const ct = req.headers['content-type'] || '';
        const buf = await readBody(req, ct.startsWith('multipart/') ? 20 * 1048576 : 2 * 1048576);
        if (ct.startsWith('multipart/form-data')) {
          const b = (ct.match(/boundary=(?:"([^"]+)"|([^;]+))/) || []);
          const mp = parseMultipart(buf, b[1] || b[2]); ctx.body = mp.fields; ctx.files = mp.files;
        } else if (ct.startsWith('application/json')) ctx.body = buf.length ? JSON.parse(buf.toString('utf8')) : {};
        else ctx.body = parseQuery(new URLSearchParams(buf.toString('utf8')));
      }
      if (before) { const stop = await before(ctx); if (stop) return; }
      await m.route.handler(ctx);
      if (!ctx._responded && !res.writableEnded && !res.headersSent) ctx.html('', 204);
    } catch (e) {
      onError(ctx, e);
    }
  };
}

module.exports = { Router, createHandler, HttpError };
