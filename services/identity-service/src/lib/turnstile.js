// Verifikasi token Cloudflare Turnstile ke endpoint Siteverify (server-side).
// - Batas waktu per percobaan agar permintaan login tidak menggantung.
// - Satu kali percobaan ulang untuk gangguan jaringan/HTTP 5xx/internal-error. Percobaan ulang memakai
//   idempotency_key yang sama sehingga token tidak dianggap "duplikat" (rekomendasi dokumentasi Cloudflare).
// - Hasil dibedakan: ok, invalid (token ditolak), misconfigured (secret key ditolak), unavailable
//   (Cloudflare tidak terjangkau) agar pengguna menerima pesan yang tepat.
const crypto = require('crypto');
const net = require('net');

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const ATTEMPT_TIMEOUT_MS = 8000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 500;
const CONFIG_ERRORS = new Set(['missing-input-secret', 'invalid-input-secret']);

// Alamat internal (jaringan Docker, loopback, privat) tidak bermakna bagi Cloudflare; tidak dikirim.
const NON_PUBLIC = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]]
  .forEach(([a, p]) => NON_PUBLIC.addSubnet(a, p, 'ipv4'));
[['::1', 128], ['fc00::', 7], ['fe80::', 10]].forEach(([a, p]) => NON_PUBLIC.addSubnet(a, p, 'ipv6'));

function publicIp(ip) {
  let v = String(ip || '').trim();
  if (v.startsWith('::ffff:') && net.isIPv4(v.slice(7))) v = v.slice(7);
  const family = net.isIP(v);
  if (!family) return null;
  return NON_PUBLIC.check(v, family === 6 ? 'ipv6' : 'ipv4') ? null : v;
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function verifyTurnstileToken({
  secret, token, remoteip,
  fetchImpl = globalThis.fetch, timeoutMs = ATTEMPT_TIMEOUT_MS, retryDelayMs = RETRY_DELAY_MS,
}) {
  if (!token) return { status: 'invalid', codes: ['missing-input-response'], attempts: 0 };
  const idempotencyKey = crypto.randomUUID();
  const ip = publicIp(remoteip);
  let reason = 'network';
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (attempt > 1) await sleep(retryDelayMs);
    let data = null;
    try {
      const body = new URLSearchParams({ secret, response: token, idempotency_key: idempotencyKey });
      if (ip) body.set('remoteip', ip);
      const res = await fetchImpl(SITEVERIFY_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      data = await res.json().catch(() => null);
      if (!data || typeof data.success !== 'boolean') { reason = `http_${res.status}`; continue; }
    } catch (err) {
      reason = err && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timeout' : 'network';
      continue;
    }
    const codes = Array.isArray(data['error-codes']) ? data['error-codes'].map(String) : [];
    if (data.success) return { status: 'ok', codes, hostname: data.hostname || null, attempts: attempt };
    if (codes.includes('internal-error')) { reason = 'internal-error'; continue; }
    if (codes.some((c) => CONFIG_ERRORS.has(c))) return { status: 'misconfigured', codes, attempts: attempt };
    return { status: 'invalid', codes, attempts: attempt };
  }
  return { status: 'unavailable', codes: [], reason, attempts: MAX_ATTEMPTS };
}

module.exports = { verifyTurnstileToken, publicIp, SITEVERIFY_URL };
