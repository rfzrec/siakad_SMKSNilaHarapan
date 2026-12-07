// Pengajuan revisi presensi dengan toleransi 7 hari setelah status dirilis.
// - Presensi guru: guru mengajukan -> Operator memutuskan.
// - Presensi murid: murid mengajukan -> guru pengampu (atau Operator) memutuskan.
//   Guru pengampu juga dapat merevisi langsung status murid pada sesinya selama masa toleransi.
// Setiap perubahan menyimpan status lama/baru, alasan, aktor, dan waktu (audit log).
const express = require('express');
const { z } = require('zod');
const { query, one, withTransaction } = require('#core/config/db');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { validate } = require('#core/middleware/validate');
const { requireAuth, can } = require('#core/middleware/auth');
const { audit } = require('#core/utils/audit');
const { notify, notifyAdmins, notifyTeacherRecord, notifyStudentRecords } = require('#core/utils/notify');
const { REVISION_WINDOW_DAYS, isWithinRevisionWindow, fmtDeadline, STUDENT_STATUSES, TEACHER_STATUSES, STATUS_LABEL } = require('../lib/attendancePolicy');
const { safeRecalc } = require('#domain/teacherHonorService');

const router = express.Router();
router.use(requireAuth);

async function teacherOf(userId, conn) {
  return one("SELECT id, full_name FROM teacher_records WHERE user_id=? AND employment_status='active'", [userId], conn);
}
async function studentOf(userId, conn) {
  return one("SELECT st.id, st.full_name FROM student_accounts sa JOIN student_records st ON st.id=sa.student_record_id WHERE sa.user_id=? AND sa.status='active'", [userId], conn);
}
const windowError = () => new HttpError(409, `Masa toleransi revisi ${REVISION_WINDOW_DAYS} hari sejak status dirilis telah berakhir.`, 'REVISION_WINDOW_CLOSED');

// ===== Daftar pengajuan sesuai peran =====
router.get('/', asyncHandler(async (req, res) => {
  const status = String(req.query.status || '');
  const params = []; const filters = [];
  if (['pending', 'approved', 'rejected', 'cancelled'].includes(status)) { filters.push('r.status=?'); params.push(status); }
  let scope;
  if (can(req.user, 'attendance.view')) {
    scope = '1=1';
  } else if (req.user.role === 'guru') {
    const t = await teacherOf(req.user.id);
    if (!t) return res.json({ data: [] });
    // Guru melihat pengajuan miliknya dan pengajuan murid pada sesi yang ia ampu.
    scope = '(r.requested_by=? OR (r.target_type=\'student_record\' AND ta.teacher_record_id=?))';
    params.unshift(req.user.id, t.id);
  } else {
    scope = 'r.requested_by=?';
    params.unshift(req.user.id);
  }
  const rows = await query(`SELECT r.*, ats.starts_at, c.name AS class_name, sub.name AS subject_name,
      requester.full_name AS requester_name, decider.full_name AS decider_name, tr.full_name AS teacher_name, st.full_name AS student_name, st.student_number,
      ta.teacher_record_id AS session_teacher_id
    FROM attendance_revision_requests r JOIN attendance_sessions ats ON ats.id=r.session_id
    LEFT JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id LEFT JOIN classes c ON c.id=ats.class_id LEFT JOIN subjects sub ON sub.id=ta.subject_id
    JOIN users requester ON requester.id=r.requested_by LEFT JOIN users decider ON decider.id=r.decided_by
    LEFT JOIN teacher_records tr ON tr.id=r.teacher_record_id LEFT JOIN student_records st ON st.id=r.student_record_id
    WHERE ${scope}${filters.length ? ` AND ${filters.join(' AND ')}` : ''} ORDER BY FIELD(r.status,'pending','approved','rejected','cancelled'), r.id DESC LIMIT 300`, params);
  const me = req.user.role === 'guru' ? await teacherOf(req.user.id) : null;
  res.json({ data: rows.map((r) => ({
    ...r,
    current_label: STATUS_LABEL[r.current_status] || r.current_status,
    requested_label: STATUS_LABEL[r.requested_status] || r.requested_status,
    can_decide: r.status === 'pending' && (
      (r.target_type === 'teacher_session' && can(req.user, 'attendance.view'))
      || (r.target_type === 'student_record' && (can(req.user, 'attendance.view') || (me && Number(me.id) === Number(r.session_teacher_id))))),
    can_cancel: r.status === 'pending' && Number(r.requested_by) === Number(req.user.id),
  })), meta: { window_days: REVISION_WINDOW_DAYS } });
}));

const requestSchema = z.object({
  requested_status: z.string().trim(),
  reason: z.string().trim().min(10, 'Jelaskan alasan revisi minimal 10 karakter.').max(1000),
});

// ===== Guru: ajukan revisi presensi mengajar =====
router.post('/teacher-session/:sessionId(\\d+)', validate(requestSchema), asyncHandler(async (req, res) => {
  if (req.user.role !== 'guru') throw new HttpError(403, 'Hanya guru yang dapat mengajukan revisi presensi mengajar.', 'FORBIDDEN');
  const { requested_status: requested, reason } = req.valid;
  if (!TEACHER_STATUSES.includes(requested)) throw new HttpError(422, 'Status revisi tidak valid.', 'STATUS_INVALID');
  const sessionId = Number(req.params.sessionId);
  const created = await withTransaction(async (conn) => {
    const teacher = await teacherOf(req.user.id, conn);
    if (!teacher) throw new HttpError(404, 'Profil guru aktif tidak ditemukan.', 'TEACHER_PROFILE_NOT_FOUND');
    const tsa = await one(`SELECT tsa.*, c.name AS class_name, sub.name AS subject_name, ats.starts_at FROM teacher_session_attendance tsa
      JOIN attendance_sessions ats ON ats.id=tsa.session_id LEFT JOIN classes c ON c.id=ats.class_id
      LEFT JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id LEFT JOIN subjects sub ON sub.id=ta.subject_id
      WHERE tsa.session_id=? AND tsa.teacher_record_id=? FOR UPDATE`, [sessionId, teacher.id], conn);
    if (!tsa || !['approved', 'returned'].includes(tsa.review_status) || !tsa.reviewed_at) throw new HttpError(409, 'Revisi hanya dapat diajukan setelah status presensi dirilis oleh Operator.', 'NOT_RELEASED');
    if (!isWithinRevisionWindow(tsa.reviewed_at)) throw windowError();
    const pending = await one("SELECT id FROM attendance_revision_requests WHERE target_type='teacher_session' AND teacher_session_attendance_id=? AND status='pending'", [tsa.id], conn);
    if (pending) throw new HttpError(409, 'Masih ada pengajuan revisi yang menunggu keputusan untuk pertemuan ini.', 'REVISION_PENDING');
    const current = tsa.review_status === 'returned' ? 'returned' : tsa.status;
    const ins = await query(`INSERT INTO attendance_revision_requests (target_type, session_id, teacher_session_attendance_id, teacher_record_id, requested_by, current_status, requested_status, reason)
      VALUES ('teacher_session',?,?,?,?,?,?,?)`, [sessionId, tsa.id, teacher.id, req.user.id, current, requested, reason], conn);
    await audit(req, 'attendance.revision_requested', 'attendance_revision_request', ins.insertId, { target: 'teacher_session', session_id: sessionId, current, requested }, conn);
    await notifyAdmins('operator', 'revision_teacher_requested', 'Pengajuan revisi presensi guru',
      `${teacher.full_name} mengajukan revisi presensi ${tsa.subject_name || ''} ${tsa.class_name || ''} (${String(tsa.starts_at).slice(0, 16)}) menjadi "${STATUS_LABEL[requested]}". Alasan: ${reason}`,
      '/dashboard/revisi-presensi', conn, { action: 'Tinjau revisi' });
    return ins.insertId;
  });
  res.status(201).json({ message: 'Pengajuan revisi dikirim ke Operator.', data: { id: created } });
}));

// ===== Murid: ajukan revisi status presensi per pertemuan =====
router.post('/student-record/:sessionId(\\d+)', validate(requestSchema), asyncHandler(async (req, res) => {
  const { requested_status: requested, reason } = req.valid;
  if (!STUDENT_STATUSES.includes(requested)) throw new HttpError(422, 'Status revisi tidak valid.', 'STATUS_INVALID');
  const sessionId = Number(req.params.sessionId);
  const created = await withTransaction(async (conn) => {
    const student = await studentOf(req.user.id, conn);
    if (!student) throw new HttpError(403, 'Akun belum terhubung dengan data murid aktif.', 'STUDENT_PROFILE_REQUIRED');
    const rec = await one(`SELECT ar.id, ar.status, ats.review_status, ats.reviewed_at, ats.starts_at, ta.teacher_record_id, c.name AS class_name, sub.name AS subject_name
      FROM attendance_records ar JOIN attendance_sessions ats ON ats.id=ar.session_id JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id
      LEFT JOIN classes c ON c.id=ats.class_id LEFT JOIN subjects sub ON sub.id=ta.subject_id
      WHERE ar.session_id=? AND ar.person_type='student' AND ar.student_record_id=? FOR UPDATE`, [sessionId, student.id], conn);
    if (!rec || rec.review_status !== 'approved' || !rec.reviewed_at) throw new HttpError(409, 'Revisi hanya dapat diajukan untuk presensi yang sudah divalidasi.', 'NOT_RELEASED');
    if (!isWithinRevisionWindow(rec.reviewed_at)) throw windowError();
    if (rec.status === requested) throw new HttpError(422, 'Status yang diajukan sama dengan status saat ini.', 'STATUS_UNCHANGED');
    const pending = await one("SELECT id FROM attendance_revision_requests WHERE target_type='student_record' AND attendance_record_id=? AND status='pending'", [rec.id], conn);
    if (pending) throw new HttpError(409, 'Masih ada pengajuan revisi yang menunggu keputusan untuk pertemuan ini.', 'REVISION_PENDING');
    const ins = await query(`INSERT INTO attendance_revision_requests (target_type, session_id, attendance_record_id, teacher_record_id, student_record_id, requested_by, current_status, requested_status, reason)
      VALUES ('student_record',?,?,?,?,?,?,?,?)`, [sessionId, rec.id, rec.teacher_record_id, student.id, req.user.id, rec.status, requested, reason], conn);
    await audit(req, 'attendance.revision_requested', 'attendance_revision_request', ins.insertId, { target: 'student_record', session_id: sessionId, current: rec.status, requested }, conn);
    await notifyTeacherRecord(rec.teacher_record_id, 'revision_student_requested', 'Murid mengajukan revisi presensi',
      `${student.full_name} mengajukan revisi presensi ${rec.subject_name || ''} ${rec.class_name || ''} (${String(rec.starts_at).slice(0, 16)}) dari "${STATUS_LABEL[rec.status]}" menjadi "${STATUS_LABEL[requested]}". Alasan: ${reason}`,
      '/dashboard/revisi-presensi', conn, { action: 'Tinjau revisi' });
    return ins.insertId;
  });
  res.status(201).json({ message: 'Pengajuan revisi dikirim kepada guru pengampu.', data: { id: created } });
}));

// ===== Keputusan revisi =====
router.post('/:id(\\d+)/decide', validate(z.object({ decision: z.enum(['approved', 'rejected']), notes: z.string().trim().max(1000).optional().default('') })), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const { decision, notes } = req.valid;
  if (decision === 'rejected' && notes.length < 5) throw new HttpError(422, 'Alasan penolakan minimal 5 karakter.', 'NOTES_REQUIRED');
  const result = await withTransaction(async (conn) => {
    const r = await one(`SELECT r.*, ta.teacher_record_id AS session_teacher_id, ats.starts_at, c.name AS class_name, sub.name AS subject_name
      FROM attendance_revision_requests r JOIN attendance_sessions ats ON ats.id=r.session_id
      LEFT JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id LEFT JOIN classes c ON c.id=ats.class_id LEFT JOIN subjects sub ON sub.id=ta.subject_id
      WHERE r.id=? FOR UPDATE`, [id], conn);
    if (!r) throw new HttpError(404, 'Pengajuan revisi tidak ditemukan.', 'NOT_FOUND');
    if (r.status !== 'pending') throw new HttpError(409, 'Pengajuan revisi sudah diputuskan.', 'ALREADY_DECIDED');
    const label = `${r.subject_name || 'Pertemuan'} ${r.class_name || ''} (${String(r.starts_at).slice(0, 16)})`;
    if (r.target_type === 'teacher_session') {
      if (!can(req.user, 'attendance.view')) throw new HttpError(403, 'Revisi presensi guru diputuskan oleh Operator.', 'FORBIDDEN');
      if (decision === 'approved') {
        await query(`UPDATE teacher_session_attendance SET status=?, review_status='approved', reviewed_by=?, reviewed_at=reviewed_at,
          corrected_by=?, corrected_at=NOW(), correction_reason=? WHERE id=?`, [r.requested_status, req.user.id, req.user.id, `Revisi #${r.id}: ${r.reason}`.slice(0, 500), r.teacher_session_attendance_id], conn);
      }
      await notifyTeacherRecord(r.teacher_record_id, `revision_teacher_${decision}`, decision === 'approved' ? 'Revisi presensi disetujui' : 'Revisi presensi ditolak',
        `${label}: ${decision === 'approved' ? `status diperbarui menjadi "${STATUS_LABEL[r.requested_status]}".` : `ditolak Operator — ${notes}`}`, '/dashboard/checkin', conn, { action: 'Buka kalender' });
    } else {
      const me = await teacherOf(req.user.id, conn);
      const allowed = can(req.user, 'attendance.view') || (me && Number(me.id) === Number(r.session_teacher_id));
      if (!allowed) throw new HttpError(403, 'Revisi presensi murid diputuskan oleh guru pengampu atau Operator.', 'FORBIDDEN');
      if (decision === 'approved') {
        await query('UPDATE attendance_records SET status=?, corrected_by=?, corrected_at=NOW(), correction_reason=? WHERE id=?',
          [r.requested_status, req.user.id, `Revisi #${r.id}: ${r.reason}`.slice(0, 500), r.attendance_record_id], conn);
        await notifyAdmins('operator', 'revision_student_applied', 'Revisi presensi murid diterapkan',
          `Status presensi murid pada ${label} diubah dari "${STATUS_LABEL[r.current_status]}" menjadi "${STATUS_LABEL[r.requested_status]}" oleh ${req.user.full_name}.`, '/dashboard/revisi-presensi', conn, { action: 'Lihat riwayat' });
      }
      await notify(r.requested_by, `revision_student_${decision}`, decision === 'approved' ? 'Revisi presensi disetujui' : 'Revisi presensi ditolak',
        `${label}: ${decision === 'approved' ? `status kini "${STATUS_LABEL[r.requested_status]}".` : `ditolak — ${notes}`}`, '/dashboard/presensi-saya', conn, { action: 'Lihat presensi' });
    }
    await query('UPDATE attendance_revision_requests SET status=?, decided_by=?, decided_at=NOW(), decision_notes=? WHERE id=?', [decision, req.user.id, notes || null, id], conn);
    await audit(req, `attendance.revision_${decision}`, 'attendance_revision_request', id, { target: r.target_type, from: r.current_status, to: r.requested_status, notes }, conn);
    return { id, decision, honor: r.target_type === 'teacher_session' && decision === 'approved' ? { teacher: r.teacher_record_id, date: String(r.starts_at).slice(0, 10) } : null };
  });
  // Revisi status presensi guru mengubah JP yang dibayar: hitung ulang honor harian setelah commit.
  if (result.honor) await safeRecalc(result.honor.teacher, result.honor.date);
  delete result.honor;
  res.json({ message: decision === 'approved' ? 'Revisi disetujui dan status presensi diperbarui.' : 'Revisi ditolak dan pemohon telah diberi tahu.', data: result });
}));

router.post('/:id(\\d+)/cancel', asyncHandler(async (req, res) => {
  const r = await one('SELECT id, requested_by, status FROM attendance_revision_requests WHERE id=?', [Number(req.params.id)]);
  if (!r || Number(r.requested_by) !== Number(req.user.id)) throw new HttpError(404, 'Pengajuan revisi tidak ditemukan.', 'NOT_FOUND');
  if (r.status !== 'pending') throw new HttpError(409, 'Pengajuan sudah diputuskan.', 'ALREADY_DECIDED');
  await query("UPDATE attendance_revision_requests SET status='cancelled' WHERE id=?", [r.id]);
  await audit(req, 'attendance.revision_cancelled', 'attendance_revision_request', r.id, {});
  res.json({ message: 'Pengajuan revisi dibatalkan.' });
}));

// ===== Guru pengampu: revisi langsung status murid dalam masa toleransi =====
router.put('/teacher-direct/:sessionId(\\d+)', validate(z.object({
  student_record_id: z.coerce.number().int().positive(), status: z.string().trim(), reason: z.string().trim().min(5).max(500),
})), asyncHandler(async (req, res) => {
  const sessionId = Number(req.params.sessionId); const v = req.valid;
  if (!STUDENT_STATUSES.includes(v.status)) throw new HttpError(422, 'Status tidak valid.', 'STATUS_INVALID');
  await withTransaction(async (conn) => {
    const session = await one(`SELECT ats.id, ats.review_status, ats.reviewed_at, ats.starts_at, ta.teacher_record_id, c.name AS class_name, sub.name AS subject_name
      FROM attendance_sessions ats JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id LEFT JOIN classes c ON c.id=ats.class_id LEFT JOIN subjects sub ON sub.id=ta.subject_id
      WHERE ats.id=? AND ats.attendance_type='student' FOR UPDATE`, [sessionId], conn);
    if (!session) throw new HttpError(404, 'Sesi presensi tidak ditemukan.', 'NOT_FOUND');
    const me = await teacherOf(req.user.id, conn);
    if (!can(req.user, 'attendance.view') && (!me || Number(me.id) !== Number(session.teacher_record_id))) throw new HttpError(403, 'Sesi ini bukan tanggung jawab Anda.', 'FORBIDDEN');
    if (session.review_status !== 'approved' || !session.reviewed_at) throw new HttpError(409, 'Revisi langsung hanya untuk presensi yang sudah divalidasi. Sebelum validasi, perbaiki melalui pengiriman ulang.', 'NOT_RELEASED');
    if (!isWithinRevisionWindow(session.reviewed_at)) throw windowError();
    const rec = await one("SELECT id, status FROM attendance_records WHERE session_id=? AND person_type='student' AND student_record_id=? FOR UPDATE", [sessionId, v.student_record_id], conn);
    if (!rec) throw new HttpError(404, 'Catatan presensi murid tidak ditemukan.', 'NOT_FOUND');
    if (rec.status === v.status) throw new HttpError(422, 'Status baru sama dengan status saat ini.', 'STATUS_UNCHANGED');
    await query('UPDATE attendance_records SET status=?, corrected_by=?, corrected_at=NOW(), correction_reason=? WHERE id=?', [v.status, req.user.id, v.reason, rec.id], conn);
    await audit(req, 'attendance.student_revised_in_window', 'attendance_record', rec.id, { session_id: sessionId, from: rec.status, to: v.status, reason: v.reason }, conn);
    const label = `${session.subject_name || ''} ${session.class_name || ''} (${String(session.starts_at).slice(0, 16)})`;
    await notifyStudentRecords([v.student_record_id], 'revision_student_direct', 'Status presensi Anda direvisi',
      `${label}: status diperbarui dari "${STATUS_LABEL[rec.status]}" menjadi "${STATUS_LABEL[v.status]}". Alasan: ${v.reason}`, '/dashboard/presensi-saya', conn, { action: 'Lihat presensi' });
    if (!can(req.user, 'attendance.view')) {
      await notifyAdmins('operator', 'revision_student_applied', 'Guru merevisi presensi murid',
        `${req.user.full_name} merevisi presensi murid pada ${label}: "${STATUS_LABEL[rec.status]}" → "${STATUS_LABEL[v.status]}".`, '/dashboard/revisi-presensi', conn, { action: 'Lihat riwayat' });
    }
  });
  res.json({ message: 'Status presensi murid direvisi dan tercatat pada audit log.' });
}));

// ===== Guru: sesi yang sudah dirilis dan masih dalam masa revisi =====
router.get('/teacher-sessions', asyncHandler(async (req, res) => {
  const me = await teacherOf(req.user.id);
  if (!me) return res.json({ data: [] });
  const rows = await query(`SELECT ats.id AS session_id, ats.starts_at, ats.reviewed_at, c.name AS class_name, sub.name AS subject_name,
      (SELECT COUNT(*) FROM attendance_records ar WHERE ar.session_id=ats.id AND ar.person_type='student') AS student_count
    FROM attendance_sessions ats JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id JOIN classes c ON c.id=ats.class_id JOIN subjects sub ON sub.id=ta.subject_id
    WHERE ats.attendance_type='student' AND ta.teacher_record_id=? AND ats.review_status='approved' AND ats.reviewed_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
    ORDER BY ats.starts_at DESC LIMIT 100`, [me.id, REVISION_WINDOW_DAYS]);
  res.json({ data: rows.map((r) => ({ ...r, student_count: Number(r.student_count), revision_deadline: fmtDeadline(r.reviewed_at) })) });
}));

module.exports = router;
