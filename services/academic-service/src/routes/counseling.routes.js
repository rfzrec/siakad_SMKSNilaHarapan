// Pembinaan siswa (catatan BK/wali kelas) dengan akses terbatas.
// - Guru mencatat pembinaan untuk murid di kelas yang ia ajar atau walikan.
// - Catatan "normal" dapat dibaca pembuat, wali kelas murid, dan Kepala Sekolah.
// - Catatan "rahasia" hanya dapat dibaca pembuat dan Kepala Sekolah.
// - Admin Sekolah dan murid tidak membaca isi catatan. Setiap akses ke catatan rahasia dicatat di audit log.
const express = require('express');
const { z } = require('zod');
const { query, one, withTransaction } = require('#core/config/db');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { validate } = require('#core/middleware/validate');
const { requireAuth, requirePerm, can } = require('#core/middleware/auth');
const { audit } = require('#core/utils/audit');
const { notify, notifyLeaders, safeNotify } = require('#core/utils/notify');

const router = express.Router();
router.use(requireAuth, requirePerm('counseling.manage'));

const CATEGORY = { akademik: 'Akademik', kehadiran: 'Kehadiran', perilaku: 'Perilaku', pribadi: 'Pribadi/sosial', karier: 'Karier', lainnya: 'Lainnya' };
const STATUS = { open: 'Terbuka', in_progress: 'Dalam pembinaan', resolved: 'Selesai' };
const isLeader = (u) => u.role === 'school_leader' && can(u, 'leadership.school.view');
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

async function teacherOf(userId, conn) {
  return one("SELECT id, full_name FROM teacher_records WHERE user_id=? AND employment_status='active'", [userId], conn);
}

// Murid yang berada di kelas aktif yang diajar atau diwalikan guru.
async function studentsOfTeacher(teacherId, conn) {
  return query(`SELECT DISTINCT st.id, st.student_number, st.full_name, c.id AS class_id, c.name AS class_name, (c.homeroom_teacher_id=?) AS is_homeroom
    FROM classes c JOIN academic_years ay ON ay.id=c.academic_year_id AND ay.is_active=1
    JOIN student_class_enrollments e ON e.class_id=c.id AND e.status='active' JOIN student_records st ON st.id=e.student_record_id
    WHERE c.homeroom_teacher_id=? OR EXISTS (SELECT 1 FROM teaching_assignments ta WHERE ta.class_id=c.id AND ta.teacher_record_id=?)
    ORDER BY c.name, st.full_name`, [teacherId, teacherId, teacherId], conn);
}

async function homeroomUserOf(studentRecordId, conn) {
  return one(`SELECT tr.user_id, tr.id AS teacher_record_id, c.name AS class_name FROM student_class_enrollments e JOIN classes c ON c.id=e.class_id
    JOIN academic_years ay ON ay.id=c.academic_year_id AND ay.is_active=1 LEFT JOIN teacher_records tr ON tr.id=c.homeroom_teacher_id
    WHERE e.student_record_id=? AND e.status='active' LIMIT 1`, [studentRecordId], conn);
}

// Klausa visibilitas untuk daftar kasus.
async function scopeFor(user, conn) {
  if (isLeader(user)) return { sql: '1=1', params: [] };
  const t = await teacherOf(user.id, conn);
  if (!t) throw new HttpError(403, 'Akun belum terhubung dengan data guru.', 'TEACHER_PROFILE_REQUIRED');
  return {
    teacher: t,
    sql: `(cc.created_by=? OR (cc.confidentiality='normal' AND EXISTS (SELECT 1 FROM student_class_enrollments e JOIN classes c ON c.id=e.class_id
      JOIN academic_years ay ON ay.id=c.academic_year_id AND ay.is_active=1 WHERE e.student_record_id=cc.student_record_id AND e.status='active' AND c.homeroom_teacher_id=?)))`,
    params: [user.id, t.id],
  };
}

const CASE_SELECT = `SELECT cc.*, st.student_number, st.full_name AS student_name, u.full_name AS created_by_name,
    (SELECT c.name FROM student_class_enrollments e JOIN classes c ON c.id=e.class_id WHERE e.student_record_id=cc.student_record_id AND e.status='active' ORDER BY e.id DESC LIMIT 1) AS class_name,
    (SELECT COUNT(*) FROM counseling_notes n WHERE n.case_id=cc.id) AS note_count,
    (SELECT MIN(n.next_follow_up_on) FROM counseling_notes n WHERE n.case_id=cc.id AND n.next_follow_up_on >= CURDATE()) AS next_follow_up_on
  FROM counseling_cases cc JOIN student_records st ON st.id=cc.student_record_id LEFT JOIN users u ON u.id=cc.created_by`;
const shape = (r) => ({ ...r, note_count: Number(r.note_count || 0), category_label: CATEGORY[r.category], status_label: STATUS[r.status], parent_contacted: !!Number(r.parent_contacted) });

router.get('/students', asyncHandler(async (req, res) => {
  if (isLeader(req.user)) {
    const rows = await query(`SELECT st.id, st.student_number, st.full_name, c.id AS class_id, c.name AS class_name FROM student_records st
      JOIN student_class_enrollments e ON e.student_record_id=st.id AND e.status='active' JOIN classes c ON c.id=e.class_id
      JOIN academic_years ay ON ay.id=c.academic_year_id AND ay.is_active=1 ORDER BY c.name, st.full_name`);
    return res.json({ data: rows });
  }
  const t = await teacherOf(req.user.id);
  if (!t) throw new HttpError(403, 'Akun belum terhubung dengan data guru.', 'TEACHER_PROFILE_REQUIRED');
  res.json({ data: (await studentsOfTeacher(t.id)).map((r) => ({ ...r, is_homeroom: !!Number(r.is_homeroom) })) });
}));

router.get('/cases', asyncHandler(async (req, res) => {
  const scope = await scopeFor(req.user);
  const where = [scope.sql]; const params = [...scope.params];
  if (STATUS[req.query.status]) { where.push('cc.status=?'); params.push(req.query.status); }
  if (req.query.status === 'active') where.push("cc.status IN ('open','in_progress')");
  if (CATEGORY[req.query.category]) { where.push('cc.category=?'); params.push(req.query.category); }
  if (Number(req.query.student_id)) { where.push('cc.student_record_id=?'); params.push(Number(req.query.student_id)); }
  const rows = await query(`${CASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY FIELD(cc.status,'open','in_progress','resolved'), cc.occurred_on DESC, cc.id DESC LIMIT 500`, params);
  res.json({ data: rows.map(shape) });
}));

async function caseFor(req, id, conn) {
  const scope = await scopeFor(req.user, conn);
  const row = await one(`${CASE_SELECT} WHERE cc.id=? AND ${scope.sql}`, [id, ...scope.params], conn);
  if (!row) throw new HttpError(404, 'Catatan pembinaan tidak ditemukan atau di luar kewenangan Anda.', 'CASE_NOT_FOUND');
  return row;
}

router.get('/cases/:id(\\d+)', asyncHandler(async (req, res) => {
  const c = await caseFor(req, Number(req.params.id));
  const notes = await query('SELECT n.*, u.full_name AS created_by_name FROM counseling_notes n LEFT JOIN users u ON u.id=n.created_by WHERE n.case_id=? ORDER BY n.id', [c.id]);
  if (c.confidentiality === 'rahasia') await audit(req, 'counseling.confidential_view', 'counseling_case', c.id, {});
  res.json({ data: { ...shape(c), notes } });
}));

const caseSchema = z.object({
  student_record_id: z.coerce.number().int().positive(),
  category: z.enum(Object.keys(CATEGORY)),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().min(10, 'Uraian minimal 10 karakter.').max(4000),
  occurred_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  confidentiality: z.enum(['normal', 'rahasia']).default('normal'),
  parent_contacted: z.preprocess((v) => [true, 'true', 1, '1', 'on'].includes(v), z.boolean()),
});

router.post('/cases', validate(caseSchema), asyncHandler(async (req, res) => {
  const v = req.valid;
  if (v.occurred_on > today()) throw new HttpError(422, 'Tanggal kejadian tidak boleh di masa depan.', 'DATE_FUTURE');
  const out = await withTransaction(async (conn) => {
    if (!isLeader(req.user)) {
      const t = await teacherOf(req.user.id, conn);
      if (!t) throw new HttpError(403, 'Akun belum terhubung dengan data guru.', 'TEACHER_PROFILE_REQUIRED');
      const allowed = (await studentsOfTeacher(t.id, conn)).some((s) => Number(s.id) === v.student_record_id);
      if (!allowed) throw new HttpError(403, 'Murid ini tidak berada di kelas yang Anda ajar atau walikan.', 'STUDENT_OUT_OF_SCOPE');
    }
    const r = await query('INSERT INTO counseling_cases (student_record_id, category, title, description, occurred_on, confidentiality, parent_contacted, created_by) VALUES (?,?,?,?,?,?,?,?)',
      [v.student_record_id, v.category, v.title, v.description, v.occurred_on, v.confidentiality, v.parent_contacted ? 1 : 0, req.user.id], conn);
    await audit(req, 'counseling.case_create', 'counseling_case', r.insertId, { category: v.category, confidentiality: v.confidentiality }, conn);
    return { id: r.insertId, homeroom: await homeroomUserOf(v.student_record_id, conn) };
  });
  await safeNotify(async () => {
    if (v.confidentiality === 'normal' && out.homeroom?.user_id && Number(out.homeroom.user_id) !== Number(req.user.id)) {
      await notify(out.homeroom.user_id, 'counseling_case_created', 'Catatan pembinaan murid perwalian', `Catatan ${CATEGORY[v.category].toLowerCase()} baru untuk murid kelas ${out.homeroom.class_name}.`, `/dashboard/pembinaan?case=${out.id}`, null, { category: 'pembinaan', action: 'Lihat catatan' });
    }
    if (!isLeader(req.user) && (v.confidentiality === 'rahasia' || v.category === 'perilaku')) {
      await notifyLeaders('counseling_case_created', 'Catatan pembinaan memerlukan perhatian', `Kategori ${CATEGORY[v.category].toLowerCase()}${v.confidentiality === 'rahasia' ? ' (rahasia)' : ''} dicatat oleh ${req.user.full_name}.`, `/dashboard/pembinaan?case=${out.id}`, null, { category: 'pembinaan', action: 'Tinjau' });
    }
  });
  res.status(201).json({ message: 'Catatan pembinaan disimpan.', data: { id: out.id } });
}));

router.post('/cases/:id(\\d+)/notes', validate(z.object({
  note: z.string().trim().min(5).max(4000), action_taken: z.string().trim().max(1000).optional().default(''),
  next_follow_up_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).default(''),
  status: z.enum(['', 'open', 'in_progress', 'resolved']).optional().default(''),
})), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const v = req.valid;
  await withTransaction(async (conn) => {
    const c = await caseFor(req, id, conn);
    await query('INSERT INTO counseling_notes (case_id, note, action_taken, next_follow_up_on, created_by) VALUES (?,?,?,?,?)', [id, v.note, v.action_taken || null, v.next_follow_up_on || null, req.user.id], conn);
    const status = v.status || (c.status === 'open' ? 'in_progress' : c.status);
    if (status !== c.status) await query('UPDATE counseling_cases SET status=? WHERE id=?', [status, id], conn);
    await audit(req, 'counseling.note_add', 'counseling_case', id, { status: [c.status, status] }, conn);
  });
  res.status(201).json({ message: 'Tindak lanjut pembinaan dicatat.' });
}));

router.put('/cases/:id(\\d+)', validate(caseSchema.omit({ student_record_id: true })), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const v = req.valid;
  await withTransaction(async (conn) => {
    const c = await caseFor(req, id, conn);
    if (Number(c.created_by) !== Number(req.user.id) && !isLeader(req.user)) throw new HttpError(403, 'Hanya pembuat catatan atau Kepala Sekolah yang dapat mengubah data pokok.', 'FORBIDDEN');
    await query('UPDATE counseling_cases SET category=?, title=?, description=?, occurred_on=?, confidentiality=?, parent_contacted=? WHERE id=?',
      [v.category, v.title, v.description, v.occurred_on, v.confidentiality, v.parent_contacted ? 1 : 0, id], conn);
    await audit(req, 'counseling.case_update', 'counseling_case', id, { confidentiality: [c.confidentiality, v.confidentiality] }, conn);
  });
  res.json({ message: 'Catatan pembinaan diperbarui.' });
}));

// Ringkasan agregat tanpa identitas murid untuk dashboard Kepala Sekolah.
router.get('/summary', asyncHandler(async (req, res) => {
  if (!isLeader(req.user)) throw new HttpError(403, 'Ringkasan hanya untuk Kepala Sekolah.', 'FORBIDDEN');
  const rows = await query(`SELECT category, status, COUNT(*) AS n FROM counseling_cases WHERE occurred_on >= DATE_SUB(CURDATE(), INTERVAL 365 DAY) GROUP BY category, status`);
  const by = Object.fromEntries(Object.keys(CATEGORY).map((k) => [k, { open: 0, in_progress: 0, resolved: 0 }]));
  rows.forEach((r) => { by[r.category][r.status] = Number(r.n); });
  res.json({ data: { by_category: by, labels: CATEGORY } });
}));

module.exports = router;
