// PKL / Prakerin berbasis kunjungan guru pembina (digitalisasi "Kartu Kunjungan Prakerin",
// "Surat Permohonan Praktek Kerja", dan "Surat Pengantar PKL").
// Operator: master instansi, penempatan murid ke instansi + guru pembina, verifikasi kunjungan, cetak surat.
// Guru pembina: mencatat kunjungan (tanggal, instansi, murid hadir/tidak hadir, masalah, saran instansi, bukti foto).
// Murid: melihat penempatan dan kehadiran PKL dari kunjungan yang sudah diverifikasi.
const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const { z } = require('zod');
const env = require('#core/config/env');
const { query, one, withTransaction } = require('#core/config/db');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { validate } = require('#core/middleware/validate');
const { requireAuth, requirePerm, can } = require('#core/middleware/auth');
const { runUpload, checkFile, saveFile } = require('#core/middleware/upload');
const { audit } = require('#core/utils/audit');
const { notifyAdmins, notifyTeacherRecord, notifyStudentRecords } = require('#core/utils/notify');

const router = express.Router();
router.use(requireAuth);
const validDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
const STATUS_LABEL = { present: 'Hadir', absent: 'Tidak hadir (absen)', sick: 'Sakit', permission: 'Izin' };

async function teacherOf(userId, conn) {
  return one("SELECT id, full_name FROM teacher_records WHERE user_id=? AND employment_status='active'", [userId], conn);
}
const isAdmin = (user) => can(user, 'academic.setup');

// ===== Master instansi =====
router.get('/industries', requirePerm('academic.setup', 'pkl.manage'), asyncHandler(async (req, res) => {
  const rows = await query(`SELECT i.*, (SELECT COUNT(*) FROM pkl_placements p WHERE p.industry_id=i.id AND p.status='active') AS active_placements
    FROM pkl_industries i ORDER BY i.is_active DESC, i.name`);
  res.json({ data: rows.map((r) => ({ ...r, active_placements: Number(r.active_placements), is_active: !!Number(r.is_active) })) });
}));

const industrySchema = z.object({
  name: z.string().trim().min(3).max(180), business_field: z.string().trim().max(160).optional().default(''),
  address: z.string().trim().max(500).optional().default(''), city: z.string().trim().max(120).optional().default(''),
  contact_name: z.string().trim().max(150).optional().default(''), contact_phone: z.string().trim().max(40).optional().default(''),
  is_active: z.boolean().optional().default(true),
});
router.post('/industries', requirePerm('academic.setup'), validate(industrySchema), asyncHandler(async (req, res) => {
  const v = req.valid;
  const r = await query('INSERT INTO pkl_industries (name, business_field, address, city, contact_name, contact_phone, is_active, created_by) VALUES (?,?,?,?,?,?,?,?)',
    [v.name, v.business_field || null, v.address || null, v.city || null, v.contact_name || null, v.contact_phone || null, v.is_active ? 1 : 0, req.user.id]);
  await audit(req, 'pkl.industry_created', 'pkl_industry', r.insertId, { name: v.name });
  res.status(201).json({ message: 'Instansi PKL ditambahkan.', data: { id: r.insertId } });
}));
router.put('/industries/:id(\\d+)', requirePerm('academic.setup'), validate(industrySchema), asyncHandler(async (req, res) => {
  const v = req.valid; const id = Number(req.params.id);
  const r = await query('UPDATE pkl_industries SET name=?, business_field=?, address=?, city=?, contact_name=?, contact_phone=?, is_active=? WHERE id=?',
    [v.name, v.business_field || null, v.address || null, v.city || null, v.contact_name || null, v.contact_phone || null, v.is_active ? 1 : 0, id]);
  if (!r.affectedRows) throw new HttpError(404, 'Instansi tidak ditemukan.', 'NOT_FOUND');
  await audit(req, 'pkl.industry_updated', 'pkl_industry', id, { name: v.name, is_active: v.is_active });
  res.json({ message: 'Data instansi diperbarui.' });
}));

// ===== Penempatan murid =====
router.get('/options', requirePerm('academic.setup'), asyncHandler(async (_req, res) => {
  const [students, teachers, industries] = await Promise.all([
    query(`SELECT st.id, st.student_number, st.full_name, c.name AS class_name, c.grade_level, COALESCE(sp.title, c.study_program) AS program_title
      FROM student_records st JOIN student_accounts sa ON sa.student_record_id=st.id AND sa.status='active'
      LEFT JOIN student_class_enrollments e ON e.student_record_id=st.id AND e.status='active'
      LEFT JOIN classes c ON c.id=e.class_id LEFT JOIN school_programs sp ON sp.id=st.program_id
      ORDER BY c.grade_level DESC, c.name, st.full_name`),
    query("SELECT t.id, t.full_name, t.teacher_code FROM teacher_records t JOIN users u ON u.id=t.user_id AND u.is_active=1 JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id AND r.code='guru' WHERE t.employment_status='active' ORDER BY t.full_name"),
    query('SELECT id, name, address FROM pkl_industries WHERE is_active=1 ORDER BY name'),
  ]);
  res.json({ data: { students, teachers, industries } });
}));

router.get('/placements', requirePerm('academic.setup'), asyncHandler(async (req, res) => {
  const params = []; const where = ['1=1'];
  if (['active', 'completed', 'withdrawn'].includes(String(req.query.status))) { where.push('p.status=?'); params.push(String(req.query.status)); }
  if (Number(req.query.industry_id)) { where.push('p.industry_id=?'); params.push(Number(req.query.industry_id)); }
  const rows = await query(`SELECT p.*, st.full_name AS student_name, st.student_number, c.name AS class_name, i.name AS industry_name, i.address AS industry_address,
      t.full_name AS teacher_name,
      (SELECT COUNT(*) FROM pkl_visit_students vs JOIN pkl_visits v ON v.id=vs.visit_id AND v.status='verified' WHERE vs.placement_id=p.id) AS verified_visits,
      (SELECT COUNT(*) FROM pkl_visit_students vs JOIN pkl_visits v ON v.id=vs.visit_id AND v.status='verified' WHERE vs.placement_id=p.id AND vs.status='present') AS present_visits
    FROM pkl_placements p JOIN student_records st ON st.id=p.student_record_id JOIN pkl_industries i ON i.id=p.industry_id
    JOIN teacher_records t ON t.id=p.supervising_teacher_id
    LEFT JOIN student_class_enrollments e ON e.student_record_id=st.id AND e.status='active' LEFT JOIN classes c ON c.id=e.class_id
    WHERE ${where.join(' AND ')} ORDER BY p.status, i.name, st.full_name LIMIT 1000`, params);
  res.json({ data: rows.map((r) => ({ ...r, verified_visits: Number(r.verified_visits), present_visits: Number(r.present_visits) })) });
}));

router.post('/placements', requirePerm('academic.setup'), validate(z.object({
  student_record_ids: z.array(z.coerce.number().int().positive()).min(1).max(60),
  industry_id: z.coerce.number().int().positive(), supervising_teacher_id: z.coerce.number().int().positive(),
  starts_on: z.string(), ends_on: z.string(), industry_mentor_name: z.string().trim().max(150).optional().default(''),
  letter_number: z.string().trim().max(120).optional().default(''), notes: z.string().trim().max(500).optional().default(''),
})), asyncHandler(async (req, res) => {
  const v = req.valid;
  if (!validDate(v.starts_on) || !validDate(v.ends_on) || v.ends_on < v.starts_on) throw new HttpError(422, 'Periode PKL tidak valid.', 'VALIDATION_ERROR');
  const created = await withTransaction(async (conn) => {
    const industry = await one('SELECT id, name FROM pkl_industries WHERE id=? AND is_active=1', [v.industry_id], conn);
    const teacher = await one("SELECT id, full_name FROM teacher_records WHERE id=? AND employment_status='active'", [v.supervising_teacher_id], conn);
    if (!industry || !teacher) throw new HttpError(422, 'Instansi atau guru pembina tidak valid.', 'REFERENCE_INVALID');
    const ids = [];
    for (const sid of [...new Set(v.student_record_ids)]) {
      const student = await one("SELECT st.id, st.full_name FROM student_records st JOIN student_accounts sa ON sa.student_record_id=st.id AND sa.status='active' WHERE st.id=?", [sid], conn);
      if (!student) throw new HttpError(422, 'Sebagian murid tidak aktif.', 'STUDENT_INVALID');
      const overlap = await one("SELECT id FROM pkl_placements WHERE student_record_id=? AND status='active' AND starts_on<=? AND ends_on>=? LIMIT 1", [sid, v.ends_on, v.starts_on], conn);
      if (overlap) throw new HttpError(409, `${student.full_name} sudah memiliki penempatan PKL aktif pada periode tersebut.`, 'PLACEMENT_OVERLAP');
      const r = await query(`INSERT INTO pkl_placements (student_record_id, industry_id, supervising_teacher_id, industry_mentor_name, starts_on, ends_on, letter_number, notes, created_by)
        VALUES (?,?,?,?,?,?,?,?,?)`, [sid, v.industry_id, v.supervising_teacher_id, v.industry_mentor_name || null, v.starts_on, v.ends_on, v.letter_number || null, v.notes || null, req.user.id], conn);
      ids.push(r.insertId);
    }
    await audit(req, 'pkl.placements_created', 'pkl_industry', v.industry_id, { count: ids.length, supervising_teacher_id: v.supervising_teacher_id, starts_on: v.starts_on, ends_on: v.ends_on }, conn);
    await notifyTeacherRecord(v.supervising_teacher_id, 'pkl_assigned', 'Penugasan guru pembina PKL',
      `Anda ditetapkan sebagai guru pembina ${ids.length} murid di ${industry.name} (${v.starts_on} s.d. ${v.ends_on}). Catat setiap kunjungan melalui menu Kunjungan PKL.`, '/dashboard/pkl', conn, { action: 'Buka Kunjungan PKL' });
    await notifyStudentRecords(v.student_record_ids, 'pkl_placed', 'Penempatan PKL ditetapkan',
      `Anda ditempatkan PKL di ${industry.name} (${v.starts_on} s.d. ${v.ends_on}) dengan guru pembina ${teacher.full_name}.`, '/dashboard/pkl-saya', conn, { action: 'Lihat PKL' });
    return ids;
  });
  res.status(201).json({ message: `${created.length} penempatan PKL dibuat.`, data: { ids: created } });
}));

router.put('/placements/:id(\\d+)', requirePerm('academic.setup'), validate(z.object({
  status: z.enum(['active', 'completed', 'withdrawn']), ends_on: z.string(), industry_mentor_name: z.string().trim().max(150).optional().default(''),
  letter_number: z.string().trim().max(120).optional().default(''), notes: z.string().trim().max(500).optional().default(''),
})), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const v = req.valid;
  const current = await one('SELECT * FROM pkl_placements WHERE id=?', [id]);
  if (!current) throw new HttpError(404, 'Penempatan tidak ditemukan.', 'NOT_FOUND');
  if (!validDate(v.ends_on) || v.ends_on < String(current.starts_on).slice(0, 10)) throw new HttpError(422, 'Tanggal selesai tidak valid.', 'VALIDATION_ERROR');
  await query('UPDATE pkl_placements SET status=?, ends_on=?, industry_mentor_name=?, letter_number=?, notes=? WHERE id=?', [v.status, v.ends_on, v.industry_mentor_name || null, v.letter_number || null, v.notes || null, id]);
  await audit(req, 'pkl.placement_updated', 'pkl_placement', id, { from: current.status, to: v.status, ends_on: v.ends_on });
  res.json({ message: 'Penempatan PKL diperbarui.' });
}));

// Data surat permohonan/pengantar: seluruh murid aktif pada instansi & periode yang sama.
router.get('/placements/:id(\\d+)/letter', requirePerm('academic.setup'), asyncHandler(async (req, res) => {
  const p = await one(`SELECT p.*, i.name AS industry_name, i.address AS industry_address, i.city AS industry_city, i.contact_name, t.full_name AS teacher_name
    FROM pkl_placements p JOIN pkl_industries i ON i.id=p.industry_id JOIN teacher_records t ON t.id=p.supervising_teacher_id WHERE p.id=?`, [Number(req.params.id)]);
  if (!p) throw new HttpError(404, 'Penempatan tidak ditemukan.', 'NOT_FOUND');
  const students = await query(`SELECT st.full_name, st.student_number, COALESCE(ap.nisn, ap2.nisn) AS nisn, c.name AS class_name, c.grade_level, COALESCE(sp.title, c.study_program) AS program_title
    FROM pkl_placements p JOIN student_records st ON st.id=p.student_record_id
    LEFT JOIN applications a ON a.id=st.source_application_id LEFT JOIN applicants ap ON ap.id=a.applicant_id
    LEFT JOIN student_accounts sa ON sa.student_record_id=st.id LEFT JOIN applicants ap2 ON ap2.user_id=sa.user_id
    LEFT JOIN student_class_enrollments e ON e.student_record_id=st.id AND e.status='active' LEFT JOIN classes c ON c.id=e.class_id
    LEFT JOIN school_programs sp ON sp.id=st.program_id
    WHERE p.industry_id=? AND p.starts_on=? AND p.ends_on=? AND p.status<>'withdrawn' ORDER BY st.full_name`, [p.industry_id, p.starts_on, p.ends_on]);
  const [branding, leader] = await Promise.all([
    one('SELECT school_name, address, phone, logo_path FROM school_branding WHERE id=1'),
    one("SELECT u.full_name FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id AND r.code='school_leader' WHERE u.is_active=1 ORDER BY u.id LIMIT 1"),
  ]);
  await audit(req, 'pkl.letter_generated', 'pkl_placement', p.id, { students: students.length });
  res.json({ data: { placement: p, students, branding: branding || {}, principal_name: leader?.full_name || null } });
}));

// ===== Kunjungan guru pembina =====
router.get('/mine', requirePerm('pkl.manage'), asyncHandler(async (req, res) => {
  const t = await teacherOf(req.user.id);
  if (!t) throw new HttpError(403, 'Akun belum terhubung dengan data guru.', 'TEACHER_PROFILE_REQUIRED');
  const placements = await query(`SELECT p.id, p.student_record_id, p.industry_id, p.starts_on, p.ends_on, p.status, p.industry_mentor_name,
      st.full_name AS student_name, st.student_number, c.name AS class_name, i.name AS industry_name, i.address AS industry_address, i.contact_name, i.contact_phone
    FROM pkl_placements p JOIN student_records st ON st.id=p.student_record_id JOIN pkl_industries i ON i.id=p.industry_id
    LEFT JOIN student_class_enrollments e ON e.student_record_id=st.id AND e.status='active' LEFT JOIN classes c ON c.id=e.class_id
    WHERE p.supervising_teacher_id=? ORDER BY p.status, i.name, st.full_name`, [t.id]);
  const visits = await query(`SELECT v.id, v.industry_id, i.name AS industry_name, v.visit_date, v.status, v.review_notes, v.problems, v.industry_suggestions, v.industry_mentor_name,
      v.evidence_path IS NOT NULL AS has_evidence, v.created_at,
      (SELECT COUNT(*) FROM pkl_visit_students vs WHERE vs.visit_id=v.id AND vs.status='present') AS present_count,
      (SELECT COUNT(*) FROM pkl_visit_students vs WHERE vs.visit_id=v.id) AS student_count
    FROM pkl_visits v JOIN pkl_industries i ON i.id=v.industry_id WHERE v.supervising_teacher_id=? ORDER BY v.visit_date DESC, v.id DESC LIMIT 200`, [t.id]);
  res.json({ data: { teacher: t, placements, visits: visits.map((v) => ({ ...v, present_count: Number(v.present_count), student_count: Number(v.student_count), has_evidence: !!Number(v.has_evidence) })) } });
}));

async function visitPayload(req, res) {
  await runUpload(req, res);
  let students;
  try { students = JSON.parse(String(req.body.students || '[]')); } catch { throw new HttpError(422, 'Daftar murid tidak valid.', 'VALIDATION_ERROR'); }
  const v = {
    industry_id: Number(req.body.industry_id), visit_date: String(req.body.visit_date || ''),
    problems: String(req.body.problems || '').trim().slice(0, 4000), industry_suggestions: String(req.body.industry_suggestions || '').trim().slice(0, 4000),
    industry_mentor_name: String(req.body.industry_mentor_name || '').trim().slice(0, 150), students: Array.isArray(students) ? students : [],
  };
  if (!Number.isInteger(v.industry_id) || v.industry_id < 1 || !validDate(v.visit_date)) throw new HttpError(422, 'Instansi dan tanggal kunjungan wajib valid.', 'VALIDATION_ERROR');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  if (v.visit_date > today) throw new HttpError(422, 'Tanggal kunjungan tidak boleh di masa depan.', 'VISIT_DATE_FUTURE');
  if (!v.students.length || v.students.some((s) => !Number.isInteger(Number(s.placement_id)) || !STATUS_LABEL[s.status])) throw new HttpError(422, 'Tandai status setiap murid (hadir, tidak hadir/absen, sakit, atau izin).', 'VISIT_STUDENTS_INVALID');
  return v;
}

async function savePlacementsForVisit(conn, visitId, v, teacherId) {
  const active = await query(`SELECT id, student_record_id FROM pkl_placements WHERE supervising_teacher_id=? AND industry_id=? AND status IN ('active','completed')
    AND starts_on<=? AND ends_on>=?`, [teacherId, v.industry_id, v.visit_date, v.visit_date], conn);
  if (!active.length) throw new HttpError(409, 'Tidak ada murid bimbingan Anda yang sedang PKL di instansi ini pada tanggal kunjungan.', 'NO_ACTIVE_PLACEMENT');
  const map = new Map(active.map((p) => [Number(p.id), Number(p.student_record_id)]));
  const sent = new Set(v.students.map((s) => Number(s.placement_id)));
  if (sent.size !== v.students.length || sent.size !== map.size || [...sent].some((id) => !map.has(id))) {
    throw new HttpError(422, 'Daftar kunjungan harus memuat tepat seluruh murid bimbingan yang PKL di instansi ini pada tanggal tersebut.', 'VISIT_ROSTER_MISMATCH');
  }
  await query('DELETE FROM pkl_visit_students WHERE visit_id=?', [visitId], conn);
  for (const s of v.students) {
    await query('INSERT INTO pkl_visit_students (visit_id, placement_id, student_record_id, status, notes) VALUES (?,?,?,?,?)',
      [visitId, Number(s.placement_id), map.get(Number(s.placement_id)), s.status, String(s.notes || '').trim().slice(0, 500) || null], conn);
  }
}

async function storeEvidence(req) {
  if (!req.file) return null;
  const detected = checkFile(req.file, ['jpg', 'png', 'webp', 'pdf'], 4000);
  const name = await saveFile(path.join(env.privateStorageDir, 'pkl-visits'), req.file.buffer, detected.type);
  return path.join('pkl-visits', name).replace(/\\/g, '/');
}

router.post('/visits', requirePerm('pkl.manage'), asyncHandler(async (req, res) => {
  const v = await visitPayload(req, res);
  const t = await teacherOf(req.user.id);
  if (!t) throw new HttpError(403, 'Akun belum terhubung dengan data guru.', 'TEACHER_PROFILE_REQUIRED');
  const evidence = await storeEvidence(req);
  let visitId;
  try {
    visitId = await withTransaction(async (conn) => {
      const dup = await one('SELECT id FROM pkl_visits WHERE industry_id=? AND supervising_teacher_id=? AND visit_date=?', [v.industry_id, t.id, v.visit_date], conn);
      if (dup) throw new HttpError(409, 'Kunjungan ke instansi ini pada tanggal tersebut sudah tercatat.', 'VISIT_EXISTS');
      const r = await query(`INSERT INTO pkl_visits (industry_id, supervising_teacher_id, visit_date, problems, industry_suggestions, industry_mentor_name, evidence_path, created_by)
        VALUES (?,?,?,?,?,?,?,?)`, [v.industry_id, t.id, v.visit_date, v.problems || null, v.industry_suggestions || null, v.industry_mentor_name || null, evidence, req.user.id], conn);
      await savePlacementsForVisit(conn, r.insertId, v, t.id);
      const industry = await one('SELECT name FROM pkl_industries WHERE id=?', [v.industry_id], conn);
      const present = v.students.filter((s) => s.status === 'present').length;
      await audit(req, 'pkl.visit_submitted', 'pkl_visit', r.insertId, { industry_id: v.industry_id, visit_date: v.visit_date, students: v.students.length, present }, conn);
      await notifyAdmins('operator', 'pkl_visit_submitted', 'Kartu kunjungan PKL menunggu verifikasi',
        `${t.full_name} mencatat kunjungan ke ${industry?.name || 'instansi'} (${v.visit_date}): ${present}/${v.students.length} murid hadir.${v.problems ? ' Ada masalah yang dilaporkan pembimbing.' : ''}`,
        `/dashboard/pkl?visit=${r.insertId}`, conn, { action: 'Verifikasi kunjungan' });
      return r.insertId;
    });
  } catch (err) { if (evidence) await fs.unlink(path.join(env.privateStorageDir, evidence)).catch(() => {}); throw err; }
  res.status(201).json({ message: 'Kartu kunjungan PKL tersimpan dan dikirim ke Operator untuk diverifikasi.', data: { id: visitId } });
}));

router.put('/visits/:id(\\d+)', requirePerm('pkl.manage'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const v = await visitPayload(req, res);
  const t = await teacherOf(req.user.id);
  const visit = await one('SELECT * FROM pkl_visits WHERE id=?', [id]);
  if (!visit || !t || Number(visit.supervising_teacher_id) !== Number(t.id)) throw new HttpError(404, 'Kunjungan tidak ditemukan.', 'NOT_FOUND');
  if (visit.status !== 'returned') throw new HttpError(409, 'Kunjungan hanya dapat diperbaiki setelah dikembalikan Operator.', 'VISIT_LOCKED');
  if (Number(visit.industry_id) !== v.industry_id) throw new HttpError(422, 'Instansi kunjungan tidak dapat diganti; buat kunjungan baru.', 'INDUSTRY_LOCKED');
  const evidence = await storeEvidence(req);
  await withTransaction(async (conn) => {
    await query(`UPDATE pkl_visits SET visit_date=?, problems=?, industry_suggestions=?, industry_mentor_name=?, evidence_path=COALESCE(?, evidence_path),
      status='submitted', review_notes=NULL, verified_by=NULL, verified_at=NULL WHERE id=?`, [v.visit_date, v.problems || null, v.industry_suggestions || null, v.industry_mentor_name || null, evidence, id], conn);
    await savePlacementsForVisit(conn, id, v, t.id);
    await audit(req, 'pkl.visit_resubmitted', 'pkl_visit', id, { visit_date: v.visit_date }, conn);
    await notifyAdmins('operator', 'pkl_visit_submitted', 'Perbaikan kartu kunjungan PKL', `${t.full_name} mengirim ulang kartu kunjungan tanggal ${v.visit_date}.`, `/dashboard/pkl?visit=${id}`, conn, { action: 'Verifikasi kunjungan' });
  });
  res.json({ message: 'Perbaikan kunjungan dikirim ulang ke Operator.' });
}));

router.get('/visits', requirePerm('academic.setup'), asyncHandler(async (req, res) => {
  const status = String(req.query.status || '');
  const params = []; let where = '1=1';
  if (['submitted', 'verified', 'returned'].includes(status)) { where += ' AND v.status=?'; params.push(status); }
  const rows = await query(`SELECT v.*, i.name AS industry_name, i.address AS industry_address, t.full_name AS teacher_name, v.evidence_path IS NOT NULL AS has_evidence,
      (SELECT COUNT(*) FROM pkl_visit_students vs WHERE vs.visit_id=v.id AND vs.status='present') AS present_count,
      (SELECT COUNT(*) FROM pkl_visit_students vs WHERE vs.visit_id=v.id) AS student_count
    FROM pkl_visits v JOIN pkl_industries i ON i.id=v.industry_id JOIN teacher_records t ON t.id=v.supervising_teacher_id
    WHERE ${where} ORDER BY FIELD(v.status,'submitted','returned','verified'), v.visit_date DESC LIMIT 300`, params);
  res.json({ data: rows.map((r) => ({ ...r, evidence_path: undefined, has_evidence: !!Number(r.has_evidence), present_count: Number(r.present_count), student_count: Number(r.student_count) })) });
}));

async function visitDetail(id, user) {
  const visit = await one(`SELECT v.*, i.name AS industry_name, i.address AS industry_address, i.city AS industry_city, t.full_name AS teacher_name, t.user_id AS teacher_user_id,
      verifier.full_name AS verifier_name
    FROM pkl_visits v JOIN pkl_industries i ON i.id=v.industry_id JOIN teacher_records t ON t.id=v.supervising_teacher_id LEFT JOIN users verifier ON verifier.id=v.verified_by WHERE v.id=?`, [id]);
  if (!visit) throw new HttpError(404, 'Kunjungan tidak ditemukan.', 'NOT_FOUND');
  if (!isAdmin(user) && Number(visit.teacher_user_id) !== Number(user.id)) throw new HttpError(403, 'Anda tidak berhak melihat kunjungan ini.', 'FORBIDDEN');
  const students = await query(`SELECT vs.placement_id, vs.student_record_id, vs.status, vs.notes, st.full_name, st.student_number, c.name AS class_name
    FROM pkl_visit_students vs JOIN student_records st ON st.id=vs.student_record_id
    LEFT JOIN student_class_enrollments e ON e.student_record_id=st.id AND e.status='active' LEFT JOIN classes c ON c.id=e.class_id
    WHERE vs.visit_id=? ORDER BY vs.status='present' DESC, st.full_name`, [id]);
  return { visit: { ...visit, has_evidence: !!visit.evidence_path, evidence_path: undefined }, students, rawEvidence: visit.evidence_path };
}

router.get('/visits/:id(\\d+)', asyncHandler(async (req, res) => {
  const d = await visitDetail(Number(req.params.id), req.user);
  delete d.rawEvidence;
  res.json({ data: d });
}));

router.get('/visits/:id(\\d+)/evidence', asyncHandler(async (req, res) => {
  const d = await visitDetail(Number(req.params.id), req.user);
  if (!d.rawEvidence) throw new HttpError(404, 'Bukti kunjungan tidak tersedia.', 'EVIDENCE_NOT_FOUND');
  const file = path.resolve(env.privateStorageDir, d.rawEvidence);
  if (!file.startsWith(path.resolve(env.privateStorageDir) + path.sep)) throw new HttpError(403, 'Akses bukti ditolak.', 'FORBIDDEN');
  res.setHeader('Cache-Control', 'private, no-store'); res.type(path.extname(file)); res.sendFile(file);
}));

router.post('/visits/:id(\\d+)/review', requirePerm('academic.setup'), validate(z.object({ action: z.enum(['verify', 'return']), notes: z.string().trim().max(1000).optional().default('') })), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const { action, notes } = req.valid;
  if (action === 'return' && notes.length < 5) throw new HttpError(422, 'Alasan pengembalian minimal 5 karakter.', 'NOTES_REQUIRED');
  await withTransaction(async (conn) => {
    const visit = await one(`SELECT v.*, i.name AS industry_name FROM pkl_visits v JOIN pkl_industries i ON i.id=v.industry_id WHERE v.id=? FOR UPDATE`, [id], conn);
    if (!visit) throw new HttpError(404, 'Kunjungan tidak ditemukan.', 'NOT_FOUND');
    if (visit.status !== 'submitted') throw new HttpError(409, 'Kunjungan tidak sedang menunggu verifikasi.', 'INVALID_STATUS');
    await query('UPDATE pkl_visits SET status=?, review_notes=?, verified_by=?, verified_at=? WHERE id=?', [action === 'verify' ? 'verified' : 'returned', notes || null, req.user.id, action === 'verify' ? new Date() : null, id], conn);
    await audit(req, `pkl.visit_${action}`, 'pkl_visit', id, { notes: notes || null }, conn);
    await notifyTeacherRecord(visit.supervising_teacher_id, action === 'verify' ? 'pkl_visit_verified' : 'pkl_visit_returned',
      action === 'verify' ? 'Kunjungan PKL terverifikasi' : 'Kunjungan PKL dikembalikan',
      `Kunjungan ${visit.industry_name} tanggal ${String(visit.visit_date).slice(0, 10)} ${action === 'verify' ? 'telah diverifikasi Operator.' : `perlu diperbaiki: ${notes}`}`, '/dashboard/pkl', conn, { action: action === 'verify' ? 'Lihat kunjungan' : 'Perbaiki kunjungan' });
    if (action === 'verify') {
      const sts = await query('SELECT student_record_id, status FROM pkl_visit_students WHERE visit_id=?', [id], conn);
      await notifyStudentRecords(sts.map((x) => x.student_record_id), 'pkl_visit_recorded', 'Kehadiran PKL tercatat',
        `Guru pembina mengunjungi ${visit.industry_name} pada ${String(visit.visit_date).slice(0, 10)}. Status kehadiran Anda kini dapat dilihat pada menu PKL Saya.`, '/dashboard/pkl-saya', conn, { action: 'Lihat PKL' });
    }
  });
  res.json({ message: action === 'verify' ? 'Kunjungan PKL diverifikasi; kehadiran murid tercatat resmi.' : 'Kunjungan dikembalikan kepada guru pembina.' });
}));

// ===== Murid =====
router.get('/me', requirePerm('academic.self'), asyncHandler(async (req, res) => {
  const st = await one("SELECT st.id FROM student_accounts sa JOIN student_records st ON st.id=sa.student_record_id WHERE sa.user_id=? AND sa.status='active'", [req.user.id]);
  if (!st) throw new HttpError(404, 'Akun belum terhubung dengan data murid aktif.', 'STUDENT_PROFILE_NOT_FOUND');
  const placements = await query(`SELECT p.id, p.starts_on, p.ends_on, p.status, p.industry_mentor_name, i.name AS industry_name, i.address AS industry_address, i.business_field,
      t.full_name AS teacher_name FROM pkl_placements p JOIN pkl_industries i ON i.id=p.industry_id JOIN teacher_records t ON t.id=p.supervising_teacher_id
    WHERE p.student_record_id=? ORDER BY p.starts_on DESC`, [st.id]);
  const visits = await query(`SELECT v.visit_date, i.name AS industry_name, vs.status, vs.notes, t.full_name AS teacher_name
    FROM pkl_visit_students vs JOIN pkl_visits v ON v.id=vs.visit_id AND v.status='verified' JOIN pkl_industries i ON i.id=v.industry_id
    JOIN teacher_records t ON t.id=v.supervising_teacher_id WHERE vs.student_record_id=? ORDER BY v.visit_date DESC`, [st.id]);
  res.json({ data: { placements, visits } });
}));

module.exports = router;
