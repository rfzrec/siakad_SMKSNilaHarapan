const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');
const { one, query } = require('#core/config/db');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { validate } = require('#core/middleware/validate');
const { requireAuth } = require('#core/middleware/auth');
const { ensureCsrfToken, loginLimiter, registerLimiter, forgotLimiter } = require('#core/middleware/security');
const { audit } = require('#core/utils/audit');
const env = require('#core/config/env');
const { processIntegration } = require('#domain/integrationService');
const auth = require('#domain/authService');
const { verifyTurnstileToken } = require('../lib/turnstile');
const fs = require('fs/promises');
const path = require('path');
const { runUpload, checkFile, detectType } = require('#core/middleware/upload');

const router = express.Router();

const password = z.string().min(8, 'Kata sandi minimal 8 karakter').max(72)
  .regex(/[A-Za-z]/, 'Kata sandi harus mengandung huruf').regex(/[0-9]/, 'Kata sandi harus mengandung angka');
const email = z.string().trim().toLowerCase().email('Format email tidak valid').max(190);

const maskEmail = (e) => String(e).replace(/^(.{2}).*(@.*)$/, '$1***$2');

function publicUser(u) {
  return {
    id: u.id, email: u.email, full_name: u.full_name, phone: u.phone, role: u.role, role_name: u.role_name, position_code: u.position_code, position_name: u.position_name, positions: u.positions || [],
    account_stage: u.account_stage || 'staff', permissions: u.permissions, must_change_password: !!u.must_change_password,
  };
}

const regenerate = (req) => new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));

async function startSession(req, userId) {
  await regenerate(req);
  req.session.userId = userId;
  ensureCsrfToken(req);
}

router.get('/csrf', (req, res) => res.json({ csrfToken: ensureCsrfToken(req) }));

// Cloudflare Turnstile: token diverifikasi di server menggunakan secret key.
router.get('/captcha', (req, res) => {
  if (env.nodeEnv !== 'test') throw new HttpError(404, 'Tidak ditemukan.', 'NOT_FOUND');
  const a = crypto.randomInt(2, 10), b = crypto.randomInt(1, 10);
  const id = crypto.randomBytes(16).toString('hex');
  req.session.loginCaptcha = { id, answer: String(a + b), expiresAt: Date.now() + 300000 };
  res.set('Cache-Control', 'no-store');
  res.json({ challengeId: id, question: `${a} + ${b} = ?`, expiresInSeconds: 300 });
});

router.get('/turnstile-config', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ siteKey: process.env.CLOUDFLARE_TURNSTILE_SITE_KEY || '' });
});

// Foto profil pengguna (semua peran). Disimpan di penyimpanan privat, satu berkas per akun; tipe dideteksi dari isi.
const AVATAR_DIR = path.join(env.privateStorageDir, 'avatars');
const avatarPath = (userId) => path.join(AVATAR_DIR, `u${Number(userId)}`);
async function avatarVersion(userId) {
  try { return Math.round((await fs.stat(avatarPath(userId))).mtimeMs); } catch { return null; }
}

router.get('/me', requireAuth, asyncHandler(async (req, res) => res.json({ user: { ...publicUser(req.user), avatar_version: await avatarVersion(req.user.id) } })));

router.get('/me/avatar', requireAuth, asyncHandler(async (req, res) => {
  let buffer;
  try { buffer = await fs.readFile(avatarPath(req.user.id)); } catch { throw new HttpError(404, 'Foto profil belum diunggah.', 'AVATAR_NOT_FOUND'); }
  const type = detectType(buffer);
  if (!type || !['jpg', 'png', 'webp'].includes(type.type)) throw new HttpError(404, 'Foto profil tidak valid.', 'AVATAR_NOT_FOUND');
  res.set({ 'Content-Type': type.mime, 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff' });
  res.send(buffer);
}));

router.post('/me/avatar', requireAuth, asyncHandler(async (req, res) => {
  await runUpload(req, res);
  checkFile(req.file, ['jpg', 'png', 'webp'], 1024);
  await fs.mkdir(AVATAR_DIR, { recursive: true });
  const tmp = `${avatarPath(req.user.id)}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmp, req.file.buffer, { mode: 0o640 });
  await fs.rename(tmp, avatarPath(req.user.id));
  await audit(req, 'auth.avatar_updated', 'user', req.user.id, { size: req.file.size });
  res.json({ message: 'Foto profil diperbarui.', avatar_version: await avatarVersion(req.user.id) });
}));

router.delete('/me/avatar', requireAuth, asyncHandler(async (req, res) => {
  try { await fs.unlink(avatarPath(req.user.id)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  await audit(req, 'auth.avatar_removed', 'user', req.user.id, {});
  res.json({ message: 'Foto profil dihapus.', avatar_version: null });
}));

router.post('/active-position', requireAuth, asyncHandler(async (req,res) => {
  const id=Number(req.body.position_id);
  const position=(req.user.positions||[]).find((p)=>Number(p.id)===id);
  if(!position) throw new HttpError(403,'Penugasan jabatan tidak tersedia untuk akun ini.','POSITION_FORBIDDEN');
  req.session.activePositionId=id;
  res.json({message:`Dashboard ${position.position_name} diaktifkan.`,data:{position_id:id,role:position.role_code,position_code:position.position_code}});
}));

router.post('/register', registerLimiter, validate(z.object({
  full_name: z.string().trim().min(3, 'Nama minimal 3 karakter').max(150),
  email,
  password,
})), asyncHandler(async (req, res) => {
  const userId = await auth.registerApplicant(req.valid);
  await startSession(req, userId);
  req.user = { id: userId };
  await audit(req, 'auth.register', 'user', userId, { email: maskEmail(req.valid.email) });
  res.status(201).json({ message: 'Registrasi berhasil.', csrfToken: req.session.csrfToken });
}));

router.post('/login', loginLimiter, validate(z.object({
  email, password: z.string().min(1).max(72),
  turnstile_token: z.string().min(10).max(2048).optional(),
  captcha_id: z.string().length(32).optional(), captcha_answer: z.string().trim().min(1).max(8).optional(),
})), asyncHandler(async (req, res) => {
  if (env.isTest) {
    const challenge = req.session.loginCaptcha;
    req.session.loginCaptcha = null;
    if (!challenge || challenge.id !== req.valid.captcha_id || challenge.expiresAt < Date.now()
      || challenge.answer !== String(req.valid.captcha_answer || '').trim()) {
      throw new HttpError(422, 'CAPTCHA salah atau kedaluwarsa.', 'CAPTCHA_INVALID');
    }
  } else {
    const turnstileSecret = process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
    if (!turnstileSecret) throw new HttpError(503, 'Verifikasi Cloudflare belum dikonfigurasi oleh administrator.', 'TURNSTILE_NOT_CONFIGURED');
    const verification = await verifyTurnstileToken({
      secret: turnstileSecret, token: req.valid.turnstile_token || '', remoteip: req.ip,
    });
    if (verification.status !== 'ok') {
      await audit(req, 'auth.captcha_failed', 'user', null, {
        reason: `turnstile_${verification.status}`, codes: verification.codes, detail: verification.reason || null,
      });
      if (verification.status === 'unavailable') {
        console.warn(`[auth] Siteverify Cloudflare tidak terjangkau setelah ${verification.attempts} percobaan (${verification.reason}).`);
        throw new HttpError(503, 'Server belum dapat menghubungi layanan verifikasi Cloudflare. Silakan coba lagi beberapa saat.', 'TURNSTILE_UNAVAILABLE');
      }
      if (verification.status === 'misconfigured') {
        console.error(`[auth] Secret key Turnstile ditolak Cloudflare: ${verification.codes.join(', ')}`);
        throw new HttpError(503, 'Konfigurasi kunci rahasia Cloudflare Turnstile tidak valid. Hubungi administrator.', 'TURNSTILE_MISCONFIGURED');
      }
      const expired = verification.codes.includes('timeout-or-duplicate');
      throw new HttpError(422, expired
        ? 'Token verifikasi sudah kedaluwarsa atau sudah dipakai. Tunggu verifikasi diperbarui, lalu klik Masuk lagi.'
        : 'Verifikasi manusia gagal atau kedaluwarsa. Silakan coba kembali.', 'CAPTCHA_INVALID');
    }
  }
  const user = await one('SELECT id, password_hash, is_active, deleted_at FROM users WHERE email = ?', [req.valid.email]);
  const ok = user && (await auth.verifyPassword(req.valid.password, user.password_hash));
  if (!ok || !user.is_active || user.deleted_at) {
    await audit(req, 'auth.login_failed', 'user', user ? user.id : null, { email: maskEmail(req.valid.email), reason: ok ? 'inactive' : 'credentials' });
    throw new HttpError(401, 'Email atau kata sandi salah, atau akun tidak aktif.', 'INVALID_CREDENTIALS');
  }
  await startSession(req, user.id);
  await query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
  req.user = { id: user.id };
  // Pemulihan otomatis: jika akun role applicant masih pada tahap applicant tetapi integrasi SPMB
  // sebelumnya terlewat/gagal sementara, coba integrasikan setelah login. Error integrasi
  // tidak membatalkan login; akun tetap bisa melihat status SPMB sampai admin memperbaikinya.
  try {
    const eligible = await query(
      `SELECT a.id FROM applications a JOIN applicants ap ON ap.id = a.applicant_id
       JOIN selection_results sr ON sr.application_id = a.id AND sr.is_official = 1
       WHERE ap.user_id = ? AND a.selection_status = 'accepted' AND a.re_registration_status = 'completed'
       AND (a.integration_status <> 'success' OR a.student_record_id IS NULL)
       ORDER BY a.id DESC`, [user.id],
    );
    for (const row of eligible) {
      try { await processIntegration(req, Number(row.id)); }
      catch (integrationError) { console.error(`[auth] integrasi otomatis gagal untuk application ${row.id}:`, integrationError.message); }
    }
    // Backfill juga akun yang data induknya sudah terintegrasi namun account_stage belum diperbarui.
    const completed = await query(
      `SELECT a.id FROM applications a JOIN applicants ap ON ap.id = a.applicant_id
       JOIN selection_results sr ON sr.application_id = a.id AND sr.is_official = 1
       WHERE ap.user_id = ? AND a.selection_status = 'accepted' AND a.re_registration_status = 'completed'
       AND a.integration_status = 'success' AND a.student_record_id IS NOT NULL ORDER BY a.id DESC`, [user.id],
    );
    for (const row of completed) {
      try { await processIntegration(req, Number(row.id)); }
      catch (integrationError) { console.error(`[auth] sinkronisasi tahap akun gagal untuk application ${row.id}:`, integrationError.message); }
    }
  } catch (integrationError) {
    console.error('[auth] pemeriksaan integrasi otomatis gagal:', integrationError.message);
  }
  await audit(req, 'auth.login', 'user', user.id);
  res.json({ message: 'Login berhasil.', csrfToken: req.session.csrfToken });
}));

router.post('/logout', asyncHandler(async (req, res) => {
  if (req.user) await audit(req, 'auth.logout', 'user', req.user.id);
  await new Promise((resolve) => req.session.destroy(() => resolve()));
  res.clearCookie('nh.sid');
  res.json({ message: 'Anda telah keluar.' });
}));

router.post('/forgot-password', forgotLimiter, validate(z.object({ email })), asyncHandler(async (req, res) => {
  const user = await one('SELECT id FROM users WHERE email = ? AND is_active = 1', [req.valid.email]);
  if (user) {
    const token = await auth.createResetToken(user.id);
    await audit(req, 'auth.password_reset_requested', 'user', user.id);
    // Email belum dikonfigurasi: di lingkungan development tautan dicatat pada log server.
    if (!env.isProduction && !env.isTest) {
      console.log(`[password-reset] ${maskEmail(req.valid.email)} -> ${env.appBaseUrl}/portal/reset-sandi?token=${token}`);
    }
  }
  res.json({ message: 'Jika email terdaftar, instruksi pemulihan kata sandi akan dikirimkan.' });
}));

router.post('/reset-password', validate(z.object({ token: z.string().length(64), password })), asyncHandler(async (req, res) => {
  const userId = await auth.resetPassword(req.valid.token, req.valid.password);
  await audit({ user: { id: userId }, ip: req.ip }, 'auth.password_reset', 'user', userId);
  res.json({ message: 'Kata sandi berhasil diperbarui. Silakan login.' });
}));

router.put('/password', requireAuth, validate(z.object({ current_password: z.string().min(1), new_password: password })), asyncHandler(async (req, res) => {
  const row = await one('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!(await auth.verifyPassword(req.valid.current_password, row.password_hash))) {
    throw new HttpError(422, 'Kata sandi saat ini salah.', 'WRONG_PASSWORD');
  }
  await query('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [await auth.hashPassword(req.valid.new_password), req.user.id]);
  await audit(req, 'auth.password_changed', 'user', req.user.id);
  res.json({ message: 'Kata sandi berhasil diubah.' });
}));

router.put('/profile', requireAuth, validate(z.object({
  full_name: z.string().trim().min(3).max(150),
  phone: z.string().trim().max(30).regex(/^[0-9+\-\s]*$/, 'Nomor telepon tidak valid').optional().or(z.literal('')),
})), asyncHandler(async (req, res) => {
  await query('UPDATE users SET full_name = ?, phone = ? WHERE id = ?', [req.valid.full_name, req.valid.phone || null, req.user.id]);
  res.json({ message: 'Profil akun diperbarui.' });
}));

module.exports = { router, password, email };
