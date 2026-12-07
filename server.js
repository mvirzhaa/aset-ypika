'use strict';
/* Aplikasi Pengelolaan Aset Tetap YPIKA - titik masuk. Jalankan: node server.js */
const http = require('http');
const config = require('./src/config');
const db = require('./src/db');
const { handler } = require('./src/app');

const server = http.createServer(handler);
server.listen(config.port, config.host, () => {
  console.log(`Aset YPIKA berjalan di http://localhost:${config.port}${config.basePath} (driver basis data: ${db.driver()})`);
});
// bersihkan sesi kedaluwarsa setiap jam
setInterval(() => db.query('DELETE FROM sesi WHERE kedaluwarsa < now()').catch(() => {}), 3600 * 1000).unref();
process.on('SIGTERM', () => server.close(() => db.pool.end().then(() => process.exit(0))));
