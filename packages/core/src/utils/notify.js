const { query } = require('#core/config/db');
const env = require('#core/config/env');

// Notifikasi in-app berbasis aksi. Setiap notifikasi membawa:
// - category: domain alur kerja (nilai, presensi, pkl, spmb, honor, akun, dll.) untuk filter UI.
// - workspace_code: ruang kerja Admin Sekolah tujuan (operator/tu/admin_ppdb) bila relevan, agar
//   petugas tahu sub-jabatan mana yang harus menindaklanjuti.
// - link + action_label: tombol aksi yang membawa pengguna langsung ke halaman tindak lanjut.
// opts.email = true: email ikut diantrekan (diproses scheduler) bila Resend terkonfigurasi.
async function notify(userId, type, title, message, link, conn, opts = {}) {
  if (!userId) return;
  const emailStatus = !opts.email ? 'skipped' : env.emailProvider ? 'queued' : 'not_configured';
  await query(
    'INSERT INTO notifications (user_id, type, category, workspace_code, title, message, link, action_label, email_status) VALUES (?,?,?,?,?,?,?,?,?)',
    [userId, type, opts.category || categoryOf(type), opts.workspace || null, String(title).slice(0, 200), String(message).slice(0, 1000), link || null, opts.action || null, emailStatus],
    conn,
  );
}

function categoryOf(type) {
  const t = String(type || '');
  if (/^(application|document|selection|re_registration|spmb|integration)/.test(t)) return 'spmb';
  if (/^(erapor|grade|report)/.test(t)) return 'nilai';
  if (/^(attendance|presensi|revision)/.test(t)) return 'presensi';
  if (/^pkl/.test(t)) return 'pkl';
  if (/^(payroll|honor|realization)/.test(t)) return 'honor';
  if (/^finance/.test(t)) return 'keuangan';
  if (/^inventory/.test(t)) return 'sarpras';
  if (/^counseling/.test(t)) return 'pembinaan';
  if (/^(aid|graduation|letter|meeting)/.test(t)) return 'administrasi';
  if (/^(schedule|roster|assignment|homeroom|academic)/.test(t)) return 'akademik';
  return 'umum';
}

async function notifyMany(userIds, type, title, message, link, conn, opts = {}) {
  const unique = [...new Set((userIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  for (const id of unique) await notify(id, type, title, message, link, conn, opts);
  return unique.length;
}

// Semua akun Admin Sekolah aktif. workspace menandai sub-jabatan tujuan (Operator, TU, Admin SPMB).
async function notifyAdmins(workspace, type, title, message, link, conn, opts = {}) {
  const rows = await query(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
    WHERE r.code='admin' AND u.is_active=1 AND u.deleted_at IS NULL`, [], conn);
  return notifyMany(rows.map((r) => r.id), type, title, message, link, conn, { ...opts, workspace });
}

async function notifyLeaders(type, title, message, link, conn, opts = {}) {
  const rows = await query(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
    WHERE r.code='school_leader' AND u.is_active=1 AND u.deleted_at IS NULL`, [], conn);
  return notifyMany(rows.map((r) => r.id), type, title, message, link, conn, opts);
}

async function notifyTeacherRecord(teacherRecordId, type, title, message, link, conn, opts = {}) {
  const rows = await query('SELECT user_id FROM teacher_records WHERE id=?', [teacherRecordId], conn);
  if (rows[0]?.user_id) await notify(rows[0].user_id, type, title, message, link, conn, opts);
}

async function notifyStudentRecords(studentRecordIds, type, title, message, link, conn, opts = {}) {
  const ids = [...new Set((studentRecordIds || []).map(Number).filter((n) => n > 0))];
  if (!ids.length) return 0;
  const rows = await query(`SELECT user_id FROM student_accounts WHERE status='active' AND student_record_id IN (${ids.map(() => '?').join(',')})`, ids, conn);
  return notifyMany(rows.map((r) => r.user_id), type, title, message, link, conn, opts);
}

async function notifyClassStudents(classId, type, title, message, link, conn, opts = {}) {
  const rows = await query(`SELECT sa.user_id FROM student_class_enrollments e JOIN student_accounts sa ON sa.student_record_id=e.student_record_id AND sa.status='active'
    WHERE e.class_id=? AND e.status='active' AND e.ended_on IS NULL`, [classId], conn);
  return notifyMany(rows.map((r) => r.user_id), type, title, message, link, conn, opts);
}

async function notifyApplicationOwner(applicationId, type, title, message, link, conn, opts) {
  const rows = await query(
    `SELECT ap.user_id FROM applications a JOIN applicants ap ON ap.id = a.applicant_id WHERE a.id = ?`,
    [applicationId], conn,
  );
  if (rows[0]) await notify(rows[0].user_id, type, title, message, link || '/dashboard', conn, { category: 'spmb', ...(opts || {}) });
}

// Notifikasi tidak boleh menggagalkan transaksi bisnis yang sudah sah; kegagalan dicatat ke log.
async function safeNotify(fn) {
  try { await fn(); } catch (err) { console.error('[notify] gagal membuat notifikasi:', err.message); }
}

module.exports = { notify, notifyMany, notifyAdmins, notifyLeaders, notifyTeacherRecord, notifyStudentRecords, notifyClassStudents, notifyApplicationOwner, safeNotify };
