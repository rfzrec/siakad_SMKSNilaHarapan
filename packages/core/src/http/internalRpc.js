// RPC internal antar-layanan: satu-satunya cara sebuah layanan MENULIS data milik layanan lain.
//
//   const { callService } = require('#core/http/internalRpc');
//   const { userId } = await callService('identity-service', 'users.createStaff', { ... });
//
// - Layanan pemilik mendaftarkan handler di `services/<nama>/src/internal/index.js` dan mengekspornya
//   sebagai `internal` pada definisi layanan (src/index.js). createServiceApp memasang rutenya.
// - Di container: panggilan dikirim lewat HTTP ke `http://<layanan>:3000/internal/rpc/<layanan>/<metode>`
//   dengan header `X-Internal-Token` (= INTERNAL_SERVICE_TOKEN). Rute /internal/* tidak pernah
//   diteruskan gateway ke publik.
// - Di dev-server/tes (semua layanan dalam satu proses): handler dipanggil langsung di proses yang sama,
//   dengan payload & hasil diserialisasi JSON agar perilakunya sama dengan jalur HTTP.
// - Galat dari layanan pemilik diteruskan apa adanya (status, code, message, details), sehingga respons
//   API publik tidak berubah.
// - Panggilan RPC TIDAK ikut transaksi database pemanggil. Lakukan di luar `withTransaction` dan siapkan
//   kompensasi bila langkah lokal sesudahnya gagal (lihat docs/architecture/STRUKTUR_PROYEK.md §6).
const crypto = require('crypto');
const express = require('express');
const env = require('#core/config/env');
const { query } = require('#core/config/db');
const { HttpError } = require('#core/utils/http');

const local = new Map(); // nama layanan -> handler yang berjalan di proses ini

function registerLocal(service, handlers) {
  local.set(service, handlers);
}

const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function baseUrl(service) {
  const key = `INTERNAL_URL_${service.toUpperCase().replace(/-/g, '_')}`;
  return (process.env[key] || `http://${service}:3000`).replace(/\/$/, '');
}

// Hanya galat yang pasti terjadi SEBELUM request terkirim yang aman diulang (tidak ada efek ganda).
const RETRYABLE = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']);

/**
 * @param {string} service  nama layanan pemilik, mis. 'identity-service'
 * @param {string} method   nama metode, mis. 'users.createStaff'
 * @param {object} payload  data JSON
 * @param {{timeoutMs?: number}} [opts]
 */
async function callService(service, method, payload = {}, { timeoutMs = 10000 } = {}) {
  const handlers = local.get(service);
  if (handlers) {
    const fn = handlers[method];
    if (typeof fn !== 'function') throw new HttpError(500, `Metode internal ${service}.${method} tidak dikenal.`, 'RPC_UNKNOWN_METHOD');
    return clone(await fn(clone(payload)));
  }
  if (!env.internalServiceToken) throw new HttpError(503, 'Token layanan internal belum dikonfigurasi.', 'INTERNAL_RPC_DISABLED');
  const url = `${baseUrl(service)}/internal/rpc/${service}/${encodeURIComponent(method)}`;
  for (let attempt = 1; ; attempt += 1) {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-internal-token': env.internalServiceToken },
        body: JSON.stringify(payload ?? {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (RETRYABLE.has(err?.cause?.code) && attempt < 3) { await sleep(300 * attempt); continue; }
      const timedOut = err?.name === 'TimeoutError';
      console.error(`[rpc] ${service}.${method} gagal: ${timedOut ? 'timeout' : err?.cause?.code || err?.message}`);
      throw new HttpError(503, `Layanan ${service} sedang tidak dapat dihubungi. Coba lagi beberapa saat.`, timedOut ? 'SERVICE_TIMEOUT' : 'SERVICE_UNAVAILABLE', { service });
    }
    let body = null;
    try { body = await res.json(); } catch { /* respons bukan JSON */ }
    if (res.ok && body && Object.prototype.hasOwnProperty.call(body, 'data')) return body.data;
    const e = body?.error;
    if (e) throw new HttpError(res.status, e.message, e.code, e.details);
    throw new HttpError(502, `Layanan ${service} memberi respons yang tidak dikenali.`, 'SERVICE_BAD_RESPONSE', { service, status: res.status });
  }
}

/**
 * Menjalankan langkah kompensasi (membatalkan perubahan di layanan lain) tanpa menutupi galat asli.
 * Kegagalan kompensasi dicatat ke system_error_logs agar terlihat di Monitoring Bug Superadmin.
 */
async function compensate(label, fn) {
  try {
    await fn();
  } catch (err) {
    console.error(`[rpc] kompensasi ${label} gagal: ${err?.message}`);
    query('INSERT INTO system_error_logs (method, path, message) VALUES (?,?,?)', ['RPC', `compensate:${label}`.slice(0, 255), String(err?.message || 'unknown').slice(0, 500)]).catch(() => {});
  }
}

function tokenOk(given) {
  const expected = env.internalServiceToken;
  if (!expected || typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Rute HTTP untuk handler internal milik layanan di proses ini.
 * @param {Record<string, Record<string, Function>>} byService  { 'identity-service': { 'users.createStaff': fn } }
 */
function internalRouter(byService) {
  for (const [service, handlers] of Object.entries(byService)) registerLocal(service, handlers);
  const router = express.Router();
  router.post('/internal/rpc/:service/:method', (req, res, next) => {
    if (!tokenOk(req.get('x-internal-token'))) return next(new HttpError(401, 'Token layanan internal tidak valid.', 'INTERNAL_UNAUTHORIZED'));
    const fn = byService[req.params.service]?.[req.params.method];
    if (typeof fn !== 'function') return next(new HttpError(404, 'Metode internal tidak dikenal.', 'RPC_UNKNOWN_METHOD'));
    return Promise.resolve(fn(req.body || {})).then((data) => res.json({ data: data === undefined ? null : data })).catch(next);
  });
  return router;
}

module.exports = { callService, compensate, internalRouter, registerLocal };
