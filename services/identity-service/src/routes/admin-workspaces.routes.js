// Ruang kerja Admin Sekolah (Operator, Tata Usaha, Admin SPMB) dengan kata sandi terpisah.
// Karena setiap ruang kerja dipegang orang berbeda, perubahan kata sandi wajib membuktikan bahwa pelakunya
// adalah pemegang sah ruang kerja tersebut:
//   1. Ganti sandi   : sandi akun Admin + sandi ruang kerja LAMA (tidak cukup sandi akun saja).
//   2. Lupa sandi (A): sandi akun Admin + OTP 6 digit ke email pemulihan pemegang yang sudah terverifikasi
//                      (berlaku 10 menit, maksimal 5 percobaan).
//   3. Lupa sandi (B): bila email tidak tersedia/hilang akses — ajukan permintaan; Superadmin memverifikasi identitas
//                      pemegang di luar sistem (tatap muka/telepon) lalu menyetujui; sistem membuat kode pemulihan
//                      sekali pakai (30 menit) yang hanya ditampilkan sekali kepada Superadmin untuk diserahkan langsung.
//                      Pemegang memasukkan kode + sandi akun Admin + sandi baru. Superadmin tidak mengetahui sandi baru.
// Setiap penggantian: versi kredensial naik (semua sesi yang membuka ruang kerja terkunci), seluruh Admin Sekolah dan
// Superadmin menerima notifikasi, email peringatan dikirim ke pemegang, dan tercatat di audit log.
const crypto = require('crypto');
const express = require('express');
const { one, query, withTransaction } = require('#core/config/db');
const env = require('#core/config/env');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { requireAuth } = require('#core/middleware/auth');
const { verifyPassword, hashPassword } = require('#domain/authService');
const { audit } = require('#core/utils/audit');
const { notifyAdmins, notifyMany, safeNotify } = require('#core/utils/notify');
const { sendDirectEmail, emailAvailable } = require('#core/mail/emailService');
const { isUnlocked, markUnlocked, invalidateWorkspaceVersions } = require('#core/utils/workspaceCredentials');

const router = express.Router();
const labels = { operator: 'Operator', tu: 'Tata Usaha', admin_ppdb: 'Admin SPMB' };
const CODE = ':code(operator|tu|admin_ppdb)';
const OTP_MINUTES = 10; const TICKET_MINUTES = 30; const MAX_ATTEMPTS = 5; const COOLDOWN_SECONDS = 60;
// Mode pengembangan tanpa penyedia email: OTP ditulis ke log server (sama seperti tautan reset sandi akun).
const devOtpLog = !emailAvailable() && env.nodeEnv === 'development';

const hmac = (v) => crypto.createHmac('sha256', env.sessionSecret).update(String(v)).digest('hex');
const safeEqual = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const otp = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const ticket = () => { const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 10; i += 1) s += abc[crypto.randomInt(0, abc.length)]; return `${s.slice(0, 5)}-${s.slice(5)}`; };
const maskEmail = (e) => { if (!e) return null; const [u, d] = String(e).split('@'); return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${d}`; };
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || ''));
function checkStrength(pw) {
  const p = String(pw || '');
  if (p.length < 8 || !/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) throw new HttpError(422, 'Kata sandi ruang kerja minimal 8 karakter dan mengandung huruf serta angka.', 'PASSWORD_INVALID');
  return p;
}
async function requireAccountPassword(req, field = 'current_password') {
  const u = await one('SELECT password_hash FROM users WHERE id=?', [req.user.id]);
  if (!u || !await verifyPassword(String(req.body[field] || ''), u.password_hash)) throw new HttpError(401, 'Kata sandi akun Admin Sekolah tidak sesuai.', 'ACCOUNT_PASSWORD_INVALID');
}
const credentialOf = (code, conn) => one('SELECT * FROM admin_workspace_credentials WHERE workspace_code=?', [code], conn);

async function sendOtpEmail(to, code, label, purpose) {
  const heading = purpose === 'verify_email' ? `Verifikasi email pemegang ruang kerja ${label}` : `Kode pemulihan kata sandi ruang kerja ${label}`;
  const lines = [`Kode Anda: ${code}`, `Kode berlaku ${OTP_MINUTES} menit dan hanya dapat dipakai sekali.`,
    'Jangan berikan kode ini kepada siapa pun, termasuk petugas sekolah lain. Abaikan email ini bila Anda tidak memintanya.'];
  if (devOtpLog) { console.log(`[workspace-otp] ${label} ${maskEmail(to)} -> ${code} (mode pengembangan, email belum dikonfigurasi)`); return 'dev_log'; }
  return (await sendDirectEmail({ to, subject: heading, heading, lines })) ? 'email' : null;
}

async function alertPasswordChanged(req, code, method, cred) {
  const label = labels[code];
  const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date());
  const how = { change: 'diganti menggunakan sandi lama', email_otp: 'dipulihkan melalui OTP email pemegang', superadmin_ticket: 'dipulihkan melalui kode dari Superadmin', setup: 'dibuat pertama kali' }[method];
  await safeNotify(async () => {
    await notifyAdmins(code, 'workspace_password_changed', `Kata sandi ruang kerja ${label} ${method === 'setup' ? 'dibuat' : 'diperbarui'}`, `Kata sandi ${label} ${how} oleh akun ${req.user.full_name} pada ${when}. Semua sesi yang membuka ruang kerja ini dikunci. Jika ini bukan tindakan pemegang ${label}, segera hubungi Superadmin.`, '/dashboard/workspaces', null, { category: 'akun', action: 'Lihat ruang kerja' });
    const supers = await query(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE r.code='superadmin' AND u.is_active=1 AND u.deleted_at IS NULL`);
    await notifyMany(supers.map((s) => s.id), 'workspace_password_changed', `Kata sandi ruang kerja ${label} diperbarui`, `Metode: ${how}. Akun: ${req.user.full_name}.`, '/dashboard/pemulihan-ruang-kerja', null, { category: 'akun' });
    if (cred?.recovery_email && cred.recovery_email_verified_at && method !== 'setup') {
      await sendDirectEmail({ to: cred.recovery_email, subject: `Kata sandi ruang kerja ${label} diperbarui`, heading: `Kata sandi ruang kerja ${label} diperbarui`, lines: [`Kata sandi ${how} pada ${when} melalui akun ${req.user.full_name}.`, 'Jika bukan Anda yang melakukannya, segera hubungi Superadmin agar ruang kerja diamankan.'] }).catch(() => false);
    }
  });
}

async function setPassword(req, code, newPassword, method, extra = {}, conn) {
  const hash = await hashPassword(newPassword);
  await query(`INSERT INTO admin_workspace_credentials (workspace_code, password_hash, updated_by, credential_version, password_changed_at, holder_name, holder_user_id, recovery_email)
    VALUES (?,?,?,1,NOW(),?,?,?)
    ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash), updated_by=VALUES(updated_by), credential_version=credential_version+1, password_changed_at=NOW(), updated_at=NOW()`,
  [code, hash, req.user.id, extra.holder_name || null, extra.holder_user_id || null, extra.recovery_email || null], conn);
  invalidateWorkspaceVersions();
  const row = await one('SELECT credential_version FROM admin_workspace_credentials WHERE workspace_code=?', [code], conn);
  markUnlocked(req.session, code, row.credential_version);
  await audit(req, `admin.workspace_password_${method}`, 'admin_workspace', code, { version: Number(row.credential_version) }, conn);
}

// ===== Akses: Admin Sekolah (dan Superadmin untuk antrean pemulihan) =====
router.use(requireAuth, (req, _res, next) => (['admin', 'superadmin'].includes(req.user.role) ? next() : next(new HttpError(403, 'Ruang kerja hanya tersedia untuk Admin Sekolah.', 'FORBIDDEN'))));
const adminOnly = (req, _res, next) => (req.user.role === 'admin' ? next() : next(new HttpError(403, 'Tindakan ini hanya untuk Admin Sekolah.', 'FORBIDDEN')));
const superOnly = (req, _res, next) => (req.user.role === 'superadmin' ? next() : next(new HttpError(403, 'Tindakan ini hanya untuk Superadmin.', 'FORBIDDEN')));

router.get('/', asyncHandler(async (req, res) => {
  const rows = await query('SELECT * FROM admin_workspace_credentials');
  const pending = await query("SELECT workspace_code, purpose, status, expires_at FROM admin_workspace_recovery WHERE purpose='superadmin_ticket' AND status IN ('pending','approved') AND (expires_at IS NULL OR expires_at > NOW())");
  const data = [];
  for (const code of Object.keys(labels)) {
    const c = rows.find((r) => r.workspace_code === code);
    const p = pending.find((x) => x.workspace_code === code);
    data.push({
      code, label: labels[code], configured: !!c, unlocked: c ? await isUnlocked(req.session, code) : false,
      holder_name: c?.holder_name || null, holder_is_me: c ? Number(c.holder_user_id) === Number(req.user.id) : false, holder_bound: !!c?.holder_user_id,
      recovery_email: maskEmail(c?.recovery_email), recovery_verified: !!c?.recovery_email_verified_at,
      password_changed_at: c?.password_changed_at || c?.updated_at || null,
      recovery_request: p ? { status: p.status, expires_at: p.expires_at } : null,
    });
  }
  res.json({ data, meta: { email_channel: emailAvailable() || devOtpLog, email_dev_log: devOtpLog, otp_minutes: OTP_MINUTES, ticket_minutes: TICKET_MINUTES } });
}));

router.post(`/${CODE}/unlock`, adminOnly, asyncHandler(async (req, res) => {
  const code = req.params.code;
  const row = await credentialOf(code);
  if (!row) throw new HttpError(409, 'Kata sandi ruang kerja belum dibuat. Buat kata sandi terlebih dahulu.', 'WORKSPACE_NOT_CONFIGURED');
  if (!await verifyPassword(String(req.body.password || ''), row.password_hash)) {
    await audit(req, 'admin.workspace_unlock_failed', 'admin_workspace', code, {});
    throw new HttpError(401, 'Kata sandi ruang kerja salah.', 'WORKSPACE_PASSWORD_INVALID');
  }
  markUnlocked(req.session, code, row.credential_version);
  await audit(req, 'admin.workspace_unlocked', 'admin_workspace', code, { expires_in_minutes: 30 });
  res.json({ message: `Ruang kerja ${labels[code]} terbuka selama 30 menit.`, data: { code, expires_in_minutes: 30 } });
}));

router.post(`/${CODE}/lock`, adminOnly, asyncHandler(async (req, res) => {
  const code = req.params.code;
  if (req.session.workspaceUnlocks) delete req.session.workspaceUnlocks[code];
  if (req.session.workspaceUnlockVersions) delete req.session.workspaceUnlockVersions[code];
  await audit(req, 'admin.workspace_locked', 'admin_workspace', code, {});
  res.json({ message: `Ruang kerja ${labels[code]} berhasil dikunci.` });
}));

// Buat (pertama kali) atau ganti kata sandi.
// - Belum dikonfigurasi: sandi akun Admin + sandi baru (+ nama & email pemegang, opsional namun disarankan).
// - Sudah dikonfigurasi: WAJIB sandi ruang kerja lama. Lupa sandi lama -> gunakan alur pemulihan.
router.put(`/${CODE}/password`, adminOnly, asyncHandler(async (req, res) => {
  const code = req.params.code;
  await requireAccountPassword(req);
  const next = checkStrength(req.body.workspace_password);
  const cred = await credentialOf(code);
  if (cred) {
    if (!req.body.old_workspace_password || !await verifyPassword(String(req.body.old_workspace_password), cred.password_hash)) {
      await audit(req, 'admin.workspace_password_change_failed', 'admin_workspace', code, {});
      throw new HttpError(401, 'Kata sandi ruang kerja lama tidak sesuai. Jika lupa, gunakan "Lupa sandi" untuk pemulihan terverifikasi.', 'WORKSPACE_OLD_PASSWORD_INVALID');
    }
    if (await verifyPassword(next, cred.password_hash)) throw new HttpError(422, 'Kata sandi baru harus berbeda dari kata sandi lama.', 'PASSWORD_REUSED');
    await setPassword(req, code, next, 'change');
    await alertPasswordChanged(req, code, 'change', cred);
    return res.json({ message: `Kata sandi ruang kerja ${labels[code]} berhasil diganti. Sesi lain yang membuka ruang kerja ini telah dikunci.`, data: { code } });
  }
  const holderName = String(req.body.holder_name || '').trim().slice(0, 150);
  const email = String(req.body.recovery_email || '').trim().toLowerCase();
  if (email && !validEmail(email)) throw new HttpError(422, 'Email pemulihan tidak valid.', 'EMAIL_INVALID');
  await setPassword(req, code, next, 'setup', { holder_name: holderName || null, holder_user_id: req.user.id, recovery_email: email || null });
  let verification = null;
  if (email) verification = await startEmailVerification(req, code, email);
  await alertPasswordChanged(req, code, 'setup', null);
  res.json({ message: `Kata sandi ruang kerja ${labels[code]} berhasil dibuat dan ruang kerja dibuka.${verification ? ' Masukkan kode verifikasi yang dikirim ke email pemulihan.' : ''}`, data: { code, verification } });
}));

async function startEmailVerification(req, code, email) {
  const recent = await one("SELECT id FROM admin_workspace_recovery WHERE workspace_code=? AND purpose='verify_email' AND created_at > DATE_SUB(NOW(), INTERVAL ? SECOND) LIMIT 1", [code, COOLDOWN_SECONDS]);
  if (recent) throw new HttpError(429, `Tunggu ${COOLDOWN_SECONDS} detik sebelum meminta kode baru.`, 'OTP_COOLDOWN');
  const c = otp();
  await query("UPDATE admin_workspace_recovery SET status='cancelled' WHERE workspace_code=? AND purpose='verify_email' AND status='pending'", [code]);
  await query("INSERT INTO admin_workspace_recovery (workspace_code, purpose, code_hash, target_email, expires_at, requested_by) VALUES (?, 'verify_email', ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE), ?)", [code, hmac(c), email, OTP_MINUTES, req.user.id]);
  const channel = await sendOtpEmail(email, c, labels[code], 'verify_email');
  return { sent: !!channel, channel, email: maskEmail(email), expires_in_minutes: OTP_MINUTES };
}

// Data pemegang (nama & email pemulihan). Wajib sandi ruang kerja saat ini.
router.put(`/${CODE}/holder`, adminOnly, asyncHandler(async (req, res) => {
  const code = req.params.code;
  const cred = await credentialOf(code);
  if (!cred) throw new HttpError(409, 'Buat kata sandi ruang kerja terlebih dahulu.', 'WORKSPACE_NOT_CONFIGURED');
  if (!await verifyPassword(String(req.body.workspace_password || ''), cred.password_hash)) throw new HttpError(401, 'Kata sandi ruang kerja tidak sesuai.', 'WORKSPACE_PASSWORD_INVALID');
  const holderName = String(req.body.holder_name || '').trim();
  const email = String(req.body.recovery_email || '').trim().toLowerCase();
  if (holderName.length < 3) throw new HttpError(422, 'Nama pemegang minimal 3 karakter.', 'HOLDER_NAME_INVALID');
  if (!validEmail(email)) throw new HttpError(422, 'Email pemulihan tidak valid. Gunakan email pribadi pemegang yang tidak dipakai bersama.', 'EMAIL_INVALID');
  const emailChanged = email !== String(cred.recovery_email || '').toLowerCase();
  await query(`UPDATE admin_workspace_credentials SET holder_name=?, holder_user_id=?, recovery_email=?, recovery_email_verified_at=${emailChanged ? 'NULL' : 'recovery_email_verified_at'} WHERE workspace_code=?`, [holderName, req.user.id, email, code]);
  await audit(req, 'admin.workspace_holder_updated', 'admin_workspace', code, { email_changed: emailChanged });
  const verification = emailChanged || !cred.recovery_email_verified_at ? await startEmailVerification(req, code, email) : null;
  res.json({ message: verification ? 'Data pemegang disimpan. Masukkan kode verifikasi yang dikirim ke email pemulihan.' : 'Data pemegang disimpan.', data: { verification } });
}));

router.post(`/${CODE}/holder/resend`, adminOnly, asyncHandler(async (req, res) => {
  const code = req.params.code; const cred = await credentialOf(code);
  if (!cred?.recovery_email) throw new HttpError(409, 'Email pemulihan belum diisi.', 'EMAIL_REQUIRED');
  if (!await verifyPassword(String(req.body.workspace_password || ''), cred.password_hash)) throw new HttpError(401, 'Kata sandi ruang kerja tidak sesuai.', 'WORKSPACE_PASSWORD_INVALID');
  res.json({ message: 'Kode verifikasi dikirim ulang.', data: { verification: await startEmailVerification(req, code, cred.recovery_email) } });
}));

async function consumeOtp(code, purpose, input, conn) {
  const row = await one(`SELECT * FROM admin_workspace_recovery WHERE workspace_code=? AND purpose=? AND status IN ('pending','approved') ORDER BY id DESC LIMIT 1 FOR UPDATE`, [code, purpose], conn);
  if (!row) throw new HttpError(404, 'Tidak ada kode aktif. Minta kode baru.', 'OTP_NOT_FOUND');
  if (row.expires_at && new Date(String(row.expires_at).replace(' ', 'T')) < new Date()) {
    await query("UPDATE admin_workspace_recovery SET status='expired' WHERE id=?", [row.id], conn);
    throw new HttpError(410, 'Kode sudah kedaluwarsa. Minta kode baru.', 'OTP_EXPIRED');
  }
  if (Number(row.attempts) >= MAX_ATTEMPTS) {
    await query("UPDATE admin_workspace_recovery SET status='expired' WHERE id=?", [row.id], conn);
    throw new HttpError(429, 'Terlalu banyak percobaan. Minta kode baru.', 'OTP_LOCKED');
  }
  const normalized = String(input || '').trim().toUpperCase();
  if (!row.code_hash || !safeEqual(hmac(normalized), row.code_hash)) {
    await query('UPDATE admin_workspace_recovery SET attempts=attempts+1 WHERE id=?', [row.id], conn);
    throw new HttpError(401, `Kode salah. Sisa percobaan ${Math.max(0, MAX_ATTEMPTS - Number(row.attempts) - 1)}.`, 'OTP_INVALID');
  }
  await query("UPDATE admin_workspace_recovery SET status='used', used_at=NOW() WHERE id=?", [row.id], conn);
  return row;
}

router.post(`/${CODE}/holder/verify`, adminOnly, asyncHandler(async (req, res) => {
  const code = req.params.code;
  // Percobaan gagal harus tetap tercatat, sehingga verifikasi tidak dibungkus satu transaksi yang ikut di-rollback.
  const row = await consumeOtp(code, 'verify_email', req.body.code);
  await query('UPDATE admin_workspace_credentials SET recovery_email_verified_at=NOW() WHERE workspace_code=? AND recovery_email=?', [code, row.target_email]);
  await audit(req, 'admin.workspace_holder_email_verified', 'admin_workspace', code, {});
  res.json({ message: 'Email pemulihan terverifikasi. Jalur "Lupa sandi" melalui OTP email kini tersedia.' });
}));

// ===== Lupa sandi · Jalur A: OTP ke email pemulihan pemegang =====
router.post(`/${CODE}/recovery/email-otp`, adminOnly, asyncHandler(async (req, res) => {
  const code = req.params.code;
  await requireAccountPassword(req);
  const cred = await credentialOf(code);
  if (!cred) throw new HttpError(409, 'Ruang kerja belum memiliki kata sandi.', 'WORKSPACE_NOT_CONFIGURED');
  if (!cred.recovery_email || !cred.recovery_email_verified_at) throw new HttpError(409, 'Email pemulihan pemegang belum terverifikasi. Gunakan jalur verifikasi Superadmin.', 'RECOVERY_EMAIL_UNVERIFIED');
  if (!(emailAvailable() || devOtpLog)) throw new HttpError(503, 'Layanan email belum dikonfigurasi. Gunakan jalur verifikasi Superadmin.', 'EMAIL_UNAVAILABLE');
  if (cred.holder_user_id && Number(cred.holder_user_id) !== Number(req.user.id)) {
    await audit(req, 'admin.workspace_recovery_denied', 'admin_workspace', code, { reason: 'not_holder_account' });
    throw new HttpError(403, `Pemulihan harus dilakukan dari akun Admin milik pemegang ${labels[code]} (${cred.holder_name || 'terdaftar'}). Bila pemegang berganti, ajukan verifikasi Superadmin.`, 'NOT_WORKSPACE_HOLDER');
  }
  const recent = await one("SELECT id FROM admin_workspace_recovery WHERE workspace_code=? AND purpose='reset_email_otp' AND created_at > DATE_SUB(NOW(), INTERVAL ? SECOND) LIMIT 1", [code, COOLDOWN_SECONDS]);
  if (recent) throw new HttpError(429, `Tunggu ${COOLDOWN_SECONDS} detik sebelum meminta kode baru.`, 'OTP_COOLDOWN');
  const c = otp();
  await query("UPDATE admin_workspace_recovery SET status='cancelled' WHERE workspace_code=? AND purpose='reset_email_otp' AND status='pending'", [code]);
  await query("INSERT INTO admin_workspace_recovery (workspace_code, purpose, code_hash, target_email, expires_at, requested_by) VALUES (?, 'reset_email_otp', ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE), ?)", [code, hmac(c), cred.recovery_email, OTP_MINUTES, req.user.id]);
  const channel = await sendOtpEmail(cred.recovery_email, c, labels[code], 'reset');
  await audit(req, 'admin.workspace_recovery_otp_sent', 'admin_workspace', code, { channel });
  res.json({ message: `Kode pemulihan dikirim ke ${maskEmail(cred.recovery_email)}${channel === 'dev_log' ? ' (mode pengembangan: kode ditulis di log server)' : ''}.`, data: { email: maskEmail(cred.recovery_email), expires_in_minutes: OTP_MINUTES } });
}));

// ===== Lupa sandi · Jalur B: permintaan verifikasi Superadmin =====
router.post(`/${CODE}/recovery/request`, adminOnly, asyncHandler(async (req, res) => {
  const code = req.params.code;
  await requireAccountPassword(req);
  const reason = String(req.body.reason || '').trim(); const claimed = String(req.body.holder_name || '').trim();
  if (reason.length < 10) throw new HttpError(422, 'Jelaskan alasan pemulihan minimal 10 karakter.', 'REASON_REQUIRED');
  if (claimed.length < 3) throw new HttpError(422, 'Tuliskan nama lengkap pemegang ruang kerja yang mengajukan.', 'HOLDER_NAME_REQUIRED');
  const open = await one("SELECT id FROM admin_workspace_recovery WHERE workspace_code=? AND purpose='superadmin_ticket' AND status IN ('pending','approved') AND (expires_at IS NULL OR expires_at > NOW())", [code]);
  if (open) throw new HttpError(409, 'Sudah ada permintaan pemulihan yang sedang diproses untuk ruang kerja ini.', 'RECOVERY_PENDING');
  const r = await query("INSERT INTO admin_workspace_recovery (workspace_code, purpose, request_reason, claimed_holder_name, requested_by) VALUES (?, 'superadmin_ticket', ?, ?, ?)", [code, reason.slice(0, 500), claimed.slice(0, 150), req.user.id]);
  await audit(req, 'admin.workspace_recovery_requested', 'admin_workspace', code, { request_id: r.insertId });
  await safeNotify(async () => {
    const supers = await query(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE r.code='superadmin' AND u.is_active=1 AND u.deleted_at IS NULL`);
    await notifyMany(supers.map((s) => s.id), 'workspace_recovery_requested', `Permintaan pemulihan sandi ruang kerja ${labels[code]}`, `${claimed} (akun ${req.user.full_name}) meminta pemulihan. Verifikasi identitas pemegang secara langsung sebelum menyetujui.`, '/dashboard/pemulihan-ruang-kerja', null, { category: 'akun', action: 'Verifikasi permintaan' });
  });
  res.status(201).json({ message: 'Permintaan dikirim ke Superadmin. Superadmin akan memverifikasi identitas Anda secara langsung dan menyerahkan kode pemulihan sekali pakai.' });
}));

router.post(`/${CODE}/recovery/cancel`, adminOnly, asyncHandler(async (req, res) => {
  const r = await query("UPDATE admin_workspace_recovery SET status='cancelled' WHERE workspace_code=? AND purpose='superadmin_ticket' AND status IN ('pending','approved')", [req.params.code]);
  await audit(req, 'admin.workspace_recovery_cancelled', 'admin_workspace', req.params.code, { rows: r.affectedRows });
  res.json({ message: 'Permintaan pemulihan dibatalkan.' });
}));

// Selesaikan pemulihan (OTP email atau kode Superadmin) dan tetapkan sandi baru.
router.post(`/${CODE}/recovery/reset`, adminOnly, asyncHandler(async (req, res) => {
  const code = req.params.code;
  const method = req.body.method === 'superadmin_ticket' ? 'superadmin_ticket' : 'email_otp';
  await requireAccountPassword(req);
  const next = checkStrength(req.body.workspace_password);
  const cred = await credentialOf(code);
  if (method === 'email_otp' && cred?.holder_user_id && Number(cred.holder_user_id) !== Number(req.user.id)) throw new HttpError(403, 'Pemulihan harus dilakukan dari akun pemegang.', 'NOT_WORKSPACE_HOLDER');
  if (method === 'superadmin_ticket' && !(await one("SELECT id FROM admin_workspace_recovery WHERE workspace_code=? AND purpose='superadmin_ticket' AND status='approved' AND expires_at > NOW() LIMIT 1", [code]))) {
    throw new HttpError(409, 'Belum ada permintaan pemulihan yang disetujui Superadmin (atau kode sudah kedaluwarsa).', 'RECOVERY_NOT_APPROVED');
  }
  const row = await consumeOtp(code, method === 'email_otp' ? 'reset_email_otp' : 'superadmin_ticket', req.body.code);
  await withTransaction(async (conn) => {
    await setPassword(req, code, next, method === 'email_otp' ? 'reset_email' : 'reset_ticket', {}, conn);
    if (method === 'superadmin_ticket') {
      // Pemegang (baru) diikat ke akun yang menyelesaikan pemulihan; email pemulihan baru wajib diverifikasi ulang.
      await query(`UPDATE admin_workspace_credentials SET holder_user_id=?, holder_name=COALESCE(?, holder_name),
        recovery_email=COALESCE(?, recovery_email), recovery_email_verified_at=IF(? IS NULL, recovery_email_verified_at, NULL) WHERE workspace_code=?`,
      [req.user.id, row.new_holder_name, row.new_recovery_email, row.new_recovery_email, code], conn);
    }
  });
  await alertPasswordChanged(req, code, method, cred);
  res.json({ message: `Kata sandi ruang kerja ${labels[code]} berhasil dipulihkan dan ruang kerja dibuka. Semua sesi lain telah dikunci.` });
}));

// ===== Superadmin: verifikasi permintaan pemulihan =====
router.get('/recovery-requests', superOnly, asyncHandler(async (_req, res) => {
  await query("UPDATE admin_workspace_recovery SET status='expired' WHERE purpose='superadmin_ticket' AND status='approved' AND expires_at < NOW()");
  const rows = await query(`SELECT r.id, r.workspace_code, r.status, r.request_reason, r.claimed_holder_name, r.created_at, r.decided_at, r.decision_note, r.expires_at, r.used_at,
      u.full_name AS requested_by_name, u.email AS requested_by_email, d.full_name AS decided_by_name, c.holder_name AS registered_holder, c.recovery_email AS registered_email
    FROM admin_workspace_recovery r JOIN users u ON u.id=r.requested_by LEFT JOIN users d ON d.id=r.decided_by
    LEFT JOIN admin_workspace_credentials c ON c.workspace_code=r.workspace_code
    WHERE r.purpose='superadmin_ticket' ORDER BY FIELD(r.status,'pending','approved','used','rejected','expired','cancelled'), r.id DESC LIMIT 200`);
  res.json({ data: rows.map((r) => ({ ...r, label: labels[r.workspace_code], registered_email: maskEmail(r.registered_email) })) });
}));

router.post('/recovery-requests/:id(\\d+)/approve', superOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const note = String(req.body.verification_note || '').trim();
  if (note.length < 10) throw new HttpError(422, 'Catat cara verifikasi identitas pemegang (mis. tatap muka di ruang TU, cek KTP) minimal 10 karakter.', 'VERIFICATION_NOTE_REQUIRED');
  await requireAccountPassword(req);
  const newHolder = String(req.body.new_holder_name || '').trim() || null;
  const newEmail = String(req.body.new_recovery_email || '').trim().toLowerCase() || null;
  if (newEmail && !validEmail(newEmail)) throw new HttpError(422, 'Email pemulihan baru tidak valid.', 'EMAIL_INVALID');
  const t = ticket();
  const r = await query(`UPDATE admin_workspace_recovery SET status='approved', code_hash=?, expires_at=DATE_ADD(NOW(), INTERVAL ? MINUTE), decided_by=?, decided_at=NOW(), decision_note=?, new_holder_name=?, new_recovery_email=?
    WHERE id=? AND purpose='superadmin_ticket' AND status='pending'`, [hmac(t), TICKET_MINUTES, req.user.id, note.slice(0, 500), newHolder, newEmail, id]);
  if (!r.affectedRows) throw new HttpError(409, 'Permintaan tidak lagi menunggu persetujuan.', 'RECOVERY_NOT_PENDING');
  const row = await one('SELECT workspace_code, requested_by FROM admin_workspace_recovery WHERE id=?', [id]);
  await audit(req, 'superadmin.workspace_recovery_approved', 'admin_workspace', row.workspace_code, { request_id: id, holder_changed: !!newHolder });
  await safeNotify(() => notifyMany([row.requested_by], 'workspace_recovery_approved', `Pemulihan ruang kerja ${labels[row.workspace_code]} disetujui`, `Minta kode pemulihan langsung kepada Superadmin. Kode berlaku ${TICKET_MINUTES} menit dan hanya dapat dipakai sekali.`, '/dashboard/workspaces', null, { category: 'akun', action: 'Masukkan kode' }));
  res.json({ message: 'Permintaan disetujui. Serahkan kode berikut secara langsung kepada pemegang; kode tidak akan ditampilkan lagi.', data: { recovery_code: t, expires_in_minutes: TICKET_MINUTES } });
}));

router.post('/recovery-requests/:id(\\d+)/reject', superOnly, asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const note = String(req.body.note || '').trim();
  if (note.length < 5) throw new HttpError(422, 'Alasan penolakan minimal 5 karakter.', 'NOTE_REQUIRED');
  const r = await query("UPDATE admin_workspace_recovery SET status='rejected', decided_by=?, decided_at=NOW(), decision_note=? WHERE id=? AND purpose='superadmin_ticket' AND status IN ('pending','approved')", [req.user.id, note.slice(0, 500), id]);
  if (!r.affectedRows) throw new HttpError(409, 'Permintaan tidak dapat ditolak.', 'RECOVERY_NOT_PENDING');
  const row = await one('SELECT workspace_code, requested_by FROM admin_workspace_recovery WHERE id=?', [id]);
  await audit(req, 'superadmin.workspace_recovery_rejected', 'admin_workspace', row.workspace_code, { request_id: id });
  await safeNotify(() => notifyMany([row.requested_by], 'workspace_recovery_rejected', `Pemulihan ruang kerja ${labels[row.workspace_code]} ditolak`, note, '/dashboard/workspaces', null, { category: 'akun' }));
  res.json({ message: 'Permintaan ditolak.' });
}));

module.exports = router;
