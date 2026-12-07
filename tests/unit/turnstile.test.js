// Uji unit verifikasi Cloudflare Turnstile (Siteverify) memakai fetch tiruan; tidak butuh jaringan/database.
const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyTurnstileToken, publicIp } = require('../../services/identity-service/src/lib/turnstile');

const json = (obj, status = 200) => ({ status, json: async () => obj });
const fakeFetch = (sequence, calls) => async (_url, opts) => {
  calls.push(Object.fromEntries(opts.body));
  const next = sequence.shift();
  if (next instanceof Error) throw next;
  return next;
};
const base = { secret: 'secret-uji', token: 'tok-1234567890', remoteip: '203.0.113.9', retryDelayMs: 1 };

test('token valid diterima pada percobaan pertama', async () => {
  const calls = [];
  const r = await verifyTurnstileToken({ ...base, fetchImpl: fakeFetch([json({ success: true })], calls) });
  assert.equal(r.status, 'ok');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].remoteip, '203.0.113.9');
  assert.ok(calls[0].idempotency_key);
});

test('token kedaluwarsa/duplikat ditolak tanpa percobaan ulang', async () => {
  const calls = [];
  const r = await verifyTurnstileToken({ ...base, fetchImpl: fakeFetch([json({ success: false, 'error-codes': ['timeout-or-duplicate'] })], calls) });
  assert.equal(r.status, 'invalid');
  assert.deepEqual(r.codes, ['timeout-or-duplicate']);
  assert.equal(calls.length, 1);
});

test('gangguan jaringan diulang sekali dengan idempotency_key yang sama', async () => {
  const calls = [];
  const r = await verifyTurnstileToken({ ...base, fetchImpl: fakeFetch([new TypeError('fetch failed'), json({ success: true })], calls) });
  assert.equal(r.status, 'ok');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].idempotency_key, calls[1].idempotency_key);
});

test('internal-error Cloudflare diulang, lalu unavailable bila tetap gagal', async () => {
  const calls = [];
  const err = json({ success: false, 'error-codes': ['internal-error'] });
  const r = await verifyTurnstileToken({ ...base, fetchImpl: fakeFetch([err, err], calls) });
  assert.equal(r.status, 'unavailable');
  assert.equal(r.reason, 'internal-error');
  assert.equal(calls.length, 2);
});

test('secret key ditolak dilaporkan sebagai misconfigured', async () => {
  const r = await verifyTurnstileToken({ ...base, fetchImpl: fakeFetch([json({ success: false, 'error-codes': ['invalid-input-secret'] })], []) });
  assert.equal(r.status, 'misconfigured');
});

test('token kosong ditolak tanpa memanggil Cloudflare', async () => {
  const calls = [];
  const r = await verifyTurnstileToken({ ...base, token: '', fetchImpl: fakeFetch([], calls) });
  assert.equal(r.status, 'invalid');
  assert.equal(calls.length, 0);
});

test('fetch yang menggantung dihentikan oleh batas waktu', async () => {
  const keepAlive = setInterval(() => {}, 1000); // AbortSignal.timeout memakai timer unref
  try {
    const hang = (_url, opts) => new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason)));
    const started = Date.now();
    const r = await verifyTurnstileToken({ ...base, timeoutMs: 100, fetchImpl: hang });
    assert.equal(r.status, 'unavailable');
    assert.equal(r.reason, 'timeout');
    assert.ok(Date.now() - started < 2000);
  } finally {
    clearInterval(keepAlive);
  }
});

test('alamat IP internal tidak dikirim sebagai remoteip', () => {
  assert.equal(publicIp('::ffff:172.18.0.4'), null);
  assert.equal(publicIp('127.0.0.1'), null);
  assert.equal(publicIp('192.168.1.10'), null);
  assert.equal(publicIp('fe80::1'), null);
  assert.equal(publicIp('bukan-ip'), null);
  assert.equal(publicIp('::ffff:8.8.8.8'), '8.8.8.8');
  assert.equal(publicIp('2001:4860::8888'), '2001:4860::8888');
});
