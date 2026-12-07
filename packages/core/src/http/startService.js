// Proses startup bersama: tunggu database, jalankan HTTP server, job latar opsional, dan shutdown rapi.
// Dipanggil dari `services/<nama>/src/server.js` dan `tools/dev-server/server.js`.
const env = require('#core/config/env');
const { pool } = require('#core/config/db');
const { createServiceApp } = require('#core/http/createServiceApp');

async function waitForDatabase(retries = 30) {
  for (let i = 1; i <= retries; i += 1) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      console.log(`[startup] menunggu database (${i}/${retries}): ${err.code || err.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('Database tidak dapat dihubungi');
}

/**
 * @param {object} def  Definisi layanan (lihat createServiceApp) ditambah:
 * @param {() => void} [def.jobs]     Job latar (scheduler). Dijalankan bila ENABLE_SCHEDULER=true atau def.runJobs.
 * @param {boolean}    [def.runJobs]  Paksa jalankan job (dipakai dev-server all-in-one).
 * @param {() => import('express').Express} [def.createApp] Pabrik app khusus (default: createServiceApp(def)).
 */
function startService(def) {
  (async () => {
    await waitForDatabase();
    const app = def.createApp ? def.createApp() : createServiceApp(def);
    const server = app.listen(env.port, '0.0.0.0', () => console.log(`[startup] ${def.name} berjalan di port ${env.port}`));
    if (def.jobs && (def.runJobs || env.enableScheduler)) def.jobs();
    const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  })().catch((err) => {
    console.error(`[startup] ${def.name} gagal:`, err.message);
    process.exit(1);
  });
}

module.exports = { startService, waitForDatabase };
