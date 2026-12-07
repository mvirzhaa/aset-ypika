'use strict';
/*
 * Klien PostgreSQL minimal (protokol wire v3) tanpa dependensi.
 * Dipakai bila paket "pg" tidak terpasang. Antarmuka mengikuti pg:
 *   const pool = new Pool(cfg); await pool.query(text, params) -> { rows, rowCount, fields }
 *   const c = await pool.connect(); await c.query(...); c.release();
 * Mendukung autentikasi trust, cleartext, md5, dan SCRAM-SHA-256.
 */
const net = require('net');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const PARSERS = {
  16: v => v === 't',                 // bool
  20: v => Number(v),                 // int8
  21: v => Number(v), 23: v => Number(v), 26: v => Number(v),
  700: v => Number(v), 701: v => Number(v),
  1700: v => Number(v),               // numeric
  114: v => JSON.parse(v), 3802: v => JSON.parse(v),
};

function toParam(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'boolean') return v ? 't' : 'f';
  if (Buffer.isBuffer(v)) return '\\x' + v.toString('hex');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

class Writer {
  constructor() { this.parts = []; }
  int32(n) { const b = Buffer.alloc(4); b.writeInt32BE(n); this.parts.push(b); return this; }
  int16(n) { const b = Buffer.alloc(2); b.writeInt16BE(n); this.parts.push(b); return this; }
  cstr(s) { this.parts.push(Buffer.from(s, 'utf8'), Buffer.from([0])); return this; }
  bytes(b) { this.parts.push(b); return this; }
  msg(type) {
    const body = Buffer.concat(this.parts);
    const head = Buffer.alloc(type ? 5 : 4);
    if (type) { head.write(type, 0, 'ascii'); head.writeInt32BE(body.length + 4, 1); }
    else head.writeInt32BE(body.length + 4, 0);
    return Buffer.concat([head, body]);
  }
}

function parseError(buf) {
  const f = {}; let i = 0;
  while (i < buf.length && buf[i] !== 0) {
    const code = String.fromCharCode(buf[i]); const end = buf.indexOf(0, i + 1);
    f[code] = buf.toString('utf8', i + 1, end); i = end + 1;
  }
  const e = new Error(f.M || 'Kesalahan PostgreSQL');
  e.code = f.C; e.detail = f.D; e.severity = f.S; e.constraint = f.n; e.table = f.t; e.column = f.c; e.hint = f.H;
  return e;
}

class Client extends EventEmitter {
  constructor(cfg) {
    super();
    this.cfg = cfg; this.buf = Buffer.alloc(0); this.queue = []; this.current = null; this.dead = false;
  }
  connect() {
    return new Promise((resolve, reject) => {
      const c = this.cfg;
      const sock = c.socketPath ? net.createConnection(c.socketPath) : net.createConnection({ host: c.host || '127.0.0.1', port: Number(c.port || 5432) });
      this.sock = sock;
      sock.setNoDelay(true);
      this._ready = { resolve, reject };
      sock.on('connect', () => {
        const w = new Writer().int32(196608).cstr('user').cstr(c.user).cstr('database').cstr(c.database || c.user)
          .cstr('client_encoding').cstr('UTF8').cstr('DateStyle').cstr('ISO, YMD').cstr('application_name').cstr('aset-ypika').cstr('TimeZone').cstr(c.timezone || 'Asia/Jakarta');
        w.parts.push(Buffer.from([0]));
        sock.write(w.msg(null));
      });
      sock.on('data', d => this._onData(d));
      sock.on('error', e => this._fail(e));
      sock.on('close', () => this._fail(new Error('Koneksi PostgreSQL tertutup')));
    });
  }
  _fail(e) {
    if (this.dead) return; this.dead = true;
    if (this._ready) { this._ready.reject(e); this._ready = null; }
    if (this.current) { this.current.reject(e); this.current = null; }
    for (const q of this.queue) q.reject(e);
    this.queue = [];
    this.emit('error', e);
  }
  _onData(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (this.buf.length >= 5) {
      const type = String.fromCharCode(this.buf[0]); const len = this.buf.readInt32BE(1);
      if (this.buf.length < len + 1) break;
      const body = this.buf.subarray(5, len + 1);
      this.buf = this.buf.subarray(len + 1);
      try { this._handle(type, body); } catch (e) { this._fail(e); return; }
    }
  }
  _send(b) { this.sock.write(b); }
  _handle(type, body) {
    if (type === 'R') return this._auth(body);
    if (type === 'S' || type === 'K' || type === 'N' || type === 'A') return;
    if (type === 'E') {
      const err = parseError(body);
      if (this._ready) { this._ready.reject(err); this._ready = null; this.sock.destroy(); return; }
      if (this.current) { err.query = String(this.current.text).slice(0, 300); this.current.error = err; }
      return;
    }
    if (type === 'Z') {
      if (this._ready) { const r = this._ready; this._ready = null; r.resolve(this); return; }
      if (this.current) {
        const q = this.current; this.current = null;
        if (q.error) q.reject(q.error); else q.resolve({ rows: q.rows, rowCount: q.rowCount, fields: q.fields, command: q.command });
      }
      this._next();
      return;
    }
    const q = this.current; if (!q) return;
    if (type === 'T') {
      const n = body.readInt16BE(0); let i = 2; q.fields = [];
      for (let k = 0; k < n; k++) {
        const end = body.indexOf(0, i); const name = body.toString('utf8', i, end); i = end + 1;
        const oid = body.readInt32BE(i + 6); i += 18;
        q.fields.push({ name, dataTypeID: oid });
      }
    } else if (type === 'D') {
      const n = body.readInt16BE(0); let i = 2; const row = {};
      for (let k = 0; k < n; k++) {
        const len = body.readInt32BE(i); i += 4; const f = q.fields[k];
        if (len === -1) { row[f.name] = null; continue; }
        const s = body.toString('utf8', i, i + len); i += len;
        const p = PARSERS[f.dataTypeID];
        row[f.name] = p ? p(s) : s;
      }
      q.rows.push(row);
    } else if (type === 'C') {
      const tag = body.toString('utf8', 0, body.length - 1); q.command = tag.split(' ')[0];
      const m = tag.match(/(\d+)$/); q.rowCount = m ? Number(m[1]) : 0;
    }
  }
  _auth(body) {
    const code = body.readInt32BE(0); const c = this.cfg;
    if (code === 0) return;
    if (code === 3) return this._send(new Writer().cstr(c.password || '').msg('p'));
    if (code === 5) {
      const salt = body.subarray(4, 8);
      const inner = crypto.createHash('md5').update((c.password || '') + c.user).digest('hex');
      const outer = crypto.createHash('md5').update(Buffer.concat([Buffer.from(inner), salt])).digest('hex');
      return this._send(new Writer().cstr('md5' + outer).msg('p'));
    }
    if (code === 10) {
      this.nonce = crypto.randomBytes(18).toString('base64');
      this.firstBare = 'n=*,r=' + this.nonce;
      const first = Buffer.from('n,,' + this.firstBare);
      return this._send(new Writer().cstr('SCRAM-SHA-256').int32(first.length).bytes(first).msg('p'));
    }
    if (code === 11) {
      const server = body.toString('utf8', 4);
      const a = Object.fromEntries(server.split(',').map(x => [x[0], x.slice(2)]));
      if (!a.r.startsWith(this.nonce)) throw new Error('SCRAM: nonce tidak cocok');
      const salted = crypto.pbkdf2Sync(String(c.password || ''), Buffer.from(a.s, 'base64'), Number(a.i), 32, 'sha256');
      const clientKey = crypto.createHmac('sha256', salted).update('Client Key').digest();
      const storedKey = crypto.createHash('sha256').update(clientKey).digest();
      const finalNoProof = 'c=biws,r=' + a.r;
      const authMsg = this.firstBare + ',' + server + ',' + finalNoProof;
      const sig = crypto.createHmac('sha256', storedKey).update(authMsg).digest();
      const proof = Buffer.alloc(32); for (let k = 0; k < 32; k++) proof[k] = clientKey[k] ^ sig[k];
      const serverKey = crypto.createHmac('sha256', salted).update('Server Key').digest();
      this.serverSig = crypto.createHmac('sha256', serverKey).update(authMsg).digest('base64');
      const msg = Buffer.from(finalNoProof + ',p=' + proof.toString('base64'));
      return this._send(new Writer().bytes(msg).msg('p'));
    }
    if (code === 12) {
      const v = body.toString('utf8', 4).replace(/^v=/, '');
      if (v !== this.serverSig) throw new Error('SCRAM: tanda tangan server tidak valid');
      return;
    }
    throw new Error('Metode autentikasi PostgreSQL tidak didukung: ' + code);
  }
  query(text, params) {
    if (typeof text === 'object') { params = text.values; text = text.text; }
    return new Promise((resolve, reject) => {
      if (this.dead) return reject(new Error('Koneksi PostgreSQL sudah mati'));
      this.queue.push({ text, params: params || [], resolve, reject, rows: [], fields: [], rowCount: 0 });
      if (!this.current) this._next();
    });
  }
  _next() {
    if (this.current || !this.queue.length) return;
    const q = this.current = this.queue.shift();
    if (q.params.length === 0 && q.simple) {
      return this._send(new Writer().cstr(q.text).msg('Q'));
    }
    const parse = new Writer().cstr('').cstr(q.text).int16(0).msg('P');
    const bind = new Writer().cstr('').cstr('').int16(0).int16(q.params.length);
    for (const p of q.params) {
      const v = toParam(p);
      if (v === null) bind.int32(-1); else { const b = Buffer.from(v, 'utf8'); bind.int32(b.length).bytes(b); }
    }
    bind.int16(0);
    const describe = new Writer().bytes(Buffer.from('P')).cstr('').msg('D');
    const execute = new Writer().cstr('').int32(0).msg('E');
    const sync = new Writer().msg('S');
    this._send(Buffer.concat([parse, bind.msg('B'), describe, execute, sync]));
  }
  /* Menjalankan banyak pernyataan sekaligus (protokol sederhana), misalnya isi schema.sql. */
  exec(text) {
    return new Promise((resolve, reject) => {
      this.queue.push({ text, params: [], simple: true, resolve, reject, rows: [], fields: [], rowCount: 0 });
      if (!this.current) this._next();
    });
  }
  end() { try { this.sock.end(new Writer().msg('X')); } catch (e) { /* abaikan */ } this.dead = true; }
}

class Pool {
  constructor(cfg) { this.cfg = cfg; this.max = cfg.max || 10; this.idle = []; this.all = new Set(); this.waiting = []; }
  async _create() {
    const c = new Client(this.cfg);
    c.on('error', () => { this.all.delete(c); this.idle = this.idle.filter(x => x !== c); });
    this.all.add(c);
    try { await c.connect(); } catch (e) { this.all.delete(c); throw e; }
    c.release = (destroy) => {
      if (destroy || c.dead) { this.all.delete(c); c.end(); }
      else if (this.waiting.length) { this.waiting.shift().resolve(c); return; }
      else this.idle.push(c);
      if (this.waiting.length && this.all.size < this.max) this._create().then(n => this.waiting.shift().resolve(n), e => this.waiting.shift().reject(e));
    };
    return c;
  }
  connect() {
    while (this.idle.length) { const c = this.idle.pop(); if (!c.dead) return Promise.resolve(c); }
    if (this.all.size < this.max) return this._create();
    return new Promise((resolve, reject) => this.waiting.push({ resolve, reject }));
  }
  async query(text, params) {
    const c = await this.connect();
    try { return await c.query(text, params); } finally { c.release(); }
  }
  async end() { for (const c of this.all) c.end(); this.all.clear(); this.idle = []; }
}

module.exports = { Pool, Client };
