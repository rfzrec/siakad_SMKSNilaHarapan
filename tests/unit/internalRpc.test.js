// Uji unit RPC internal antar-layanan (#core/http/internalRpc). Tanpa database & tanpa jaringan luar:
// server HTTP lokal di 127.0.0.1 berperan sebagai layanan pemilik.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

// Nilai tiruan khusus uji (bukan rahasia). Pool MySQL dibuat malas, jadi tidak ada koneksi ke database.
const TOKEN = 'token-uji-internal-rpc-0123456789abcdef';
Object.assign(process.env, {
  APP_PORT: '0', DB_HOST: '127.0.0.1', DB_PORT: '1', DB_USER: 'uji', DB_PASSWORD: 'uji', DB_NAME: 'uji',
  SESSION_SECRET: 'uji-session-secret', PRIVATE_STORAGE_DIR: 'storage/private', PUBLIC_UPLOAD_DIR: 'storage/uploads',
  APP_BASE_URL: 'http://localhost', INTERNAL_SERVICE_TOKEN: TOKEN,
});

const express = require('express');
const { HttpError } = require('#core/utils/http');
const { errorHandler } = require('#core/middleware/errorHandler');
const { pool } = require('#core/config/db');
const { callService, compensate, internalRouter, registerLocal } = require('#core/http/internalRpc');

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
});
const urlOf = (server) => `http://127.0.0.1:${server.address().port}`;

test.after(() => pool.end().catch(() => {}));

test('jalur dalam-proses: payload & hasil diserialisasi JSON seperti jalur HTTP', async () => {
  registerLocal('uji-lokal', {
    async 'data.echo'(p) { p.mutated = true; return { got: p, at: new Date(0), nothing: undefined }; },
  });
  const payload = { a: 1 };
  const out = await callService('uji-lokal', 'data.echo', payload);
  assert.deepEqual(out, { got: { a: 1, mutated: true }, at: '1970-01-01T00:00:00.000Z' });
  assert.equal(payload.mutated, undefined, 'handler tidak boleh mengubah objek milik pemanggil');
});

test('jalur dalam-proses: metode tak dikenal dan galat pemilik diteruskan apa adanya', async () => {
  registerLocal('uji-galat', {
    async 'data.fail'() { throw new HttpError(409, 'Email sudah terdaftar.', 'EMAIL_TAKEN', { email: 'x@contoh.test' }); },
  });
  await assert.rejects(callService('uji-galat', 'tidak.ada'), (e) => e.status === 500 && e.code === 'RPC_UNKNOWN_METHOD');
  await assert.rejects(callService('uji-galat', 'data.fail'), (e) => e instanceof HttpError && e.status === 409 && e.code === 'EMAIL_TAKEN' && e.details.email === 'x@contoh.test');
});

test('router internal menolak token salah/kosong dan metode tak dikenal', async () => {
  const app = express();
  app.use(express.json());
  app.use(internalRouter({ 'uji-router': { async 'ping.pong'(p) { return { pong: p.n + 1 }; } } }));
  app.use(errorHandler);
  const server = await listen(app);
  try {
    const post = (path, token) => fetch(`${urlOf(server)}${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-internal-token': token } : {}) }, body: JSON.stringify({ n: 1 }),
    });
    let r = await post('/internal/rpc/uji-router/ping.pong');
    assert.equal(r.status, 401);
    assert.equal((await r.json()).error.code, 'INTERNAL_UNAUTHORIZED');
    r = await post('/internal/rpc/uji-router/ping.pong', `${TOKEN}x`);
    assert.equal(r.status, 401);
    r = await post('/internal/rpc/uji-router/tidak.ada', TOKEN);
    assert.equal(r.status, 404);
    assert.equal((await r.json()).error.code, 'RPC_UNKNOWN_METHOD');
    r = await post('/internal/rpc/uji-router/ping.pong', TOKEN);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { data: { pong: 2 } });
  } finally {
    server.close();
  }
});

test('klien HTTP: mengirim token, mengembalikan data, dan meneruskan galat pemilik', async () => {
  const seen = [];
  const server = await listen((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ url: req.url, token: req.headers['x-internal-token'], body: JSON.parse(body) });
      res.setHeader('content-type', 'application/json');
      if (req.url.endsWith('/users.fail')) { res.statusCode = 409; return res.end(JSON.stringify({ error: { code: 'EMAIL_TAKEN', message: 'Email sudah terdaftar.', details: { email: 'a@contoh.test' } } })); }
      if (req.url.endsWith('/users.weird')) { res.statusCode = 200; return res.end('bukan json'); }
      return res.end(JSON.stringify({ data: { ok: true } }));
    });
  });
  process.env.INTERNAL_URL_UJI_HTTP = urlOf(server);
  try {
    assert.deepEqual(await callService('uji-http', 'users.ok', { id: 7 }), { ok: true });
    assert.equal(seen[0].url, '/internal/rpc/uji-http/users.ok');
    assert.equal(seen[0].token, TOKEN);
    assert.deepEqual(seen[0].body, { id: 7 });
    await assert.rejects(callService('uji-http', 'users.fail'), (e) => e.status === 409 && e.code === 'EMAIL_TAKEN' && e.details.email === 'a@contoh.test');
    await assert.rejects(callService('uji-http', 'users.weird'), (e) => e.status === 502 && e.code === 'SERVICE_BAD_RESPONSE');
  } finally {
    server.close();
    delete process.env.INTERNAL_URL_UJI_HTTP;
  }
});

test('klien HTTP: layanan mati → 503 SERVICE_UNAVAILABLE setelah percobaan ulang; lambat → 503 SERVICE_TIMEOUT', async () => {
  // Port yang baru saja ditutup: koneksi ditolak (ECONNREFUSED) → aman diulang, lalu menyerah.
  const closed = await listen(() => {});
  const deadUrl = urlOf(closed);
  await new Promise((r) => closed.close(r));
  process.env.INTERNAL_URL_UJI_MATI = deadUrl;
  const t0 = Date.now();
  await assert.rejects(callService('uji-mati', 'x.y'), (e) => e.status === 503 && e.code === 'SERVICE_UNAVAILABLE');
  assert.ok(Date.now() - t0 >= 800, 'harus ada jeda percobaan ulang (300 ms + 600 ms)');
  delete process.env.INTERNAL_URL_UJI_MATI;

  let hits = 0;
  const slow = await listen(() => { hits += 1; /* tidak pernah menjawab */ });
  process.env.INTERNAL_URL_UJI_LAMBAT = urlOf(slow);
  try {
    await assert.rejects(callService('uji-lambat', 'x.y', {}, { timeoutMs: 150 }), (e) => e.status === 503 && e.code === 'SERVICE_TIMEOUT');
    assert.equal(hits, 1, 'request yang sudah terkirim tidak boleh diulang (bisa berefek ganda)');
  } finally {
    slow.closeAllConnections();
    slow.close();
    delete process.env.INTERNAL_URL_UJI_LAMBAT;
  }
});

test('compensate tidak menutupi galat asli dan tidak melempar bila kompensasi gagal', async () => {
  let ran = false;
  await compensate('uji.ok', async () => { ran = true; });
  assert.equal(ran, true);
  const origError = console.error;
  console.error = () => {};
  try {
    await assert.doesNotReject(compensate('uji.gagal', async () => { throw new Error('layanan pemilik mati'); }));
  } finally {
    console.error = origError;
  }
});
