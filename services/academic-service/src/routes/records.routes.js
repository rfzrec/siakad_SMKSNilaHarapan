// Digitalisasi dokumen sekolah yang sebelumnya manual:
// 1. Buku Induk Peserta Didik (lembar buku induk): data SPMB + data tambahan buku induk + riwayat kelas,
//    nilai rapor per semester, ketidakhadiran, PKL, prestasi, beasiswa, kesehatan, dan status meninggalkan sekolah.
// 2. Program Kerja Kepala Sekolah (papan "Jadwal Program Kerja Kepala Sekolah"): rencana kegiatan awal tahun,
//    harian, mingguan, bulanan, semester, akhir tahun beserta catatan realisasinya.
const express = require('express');
const { z } = require('zod');
const { query, one, withTransaction } = require('#core/config/db');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { validate } = require('#core/middleware/validate');
const { requireAuth, requirePerm, can } = require('#core/middleware/auth');
const { audit } = require('#core/utils/audit');
const path = require('path');
const env = require('#core/config/env');
const { runUpload, checkFile, saveFile } = require('#core/middleware/upload');

const router = express.Router();
router.use(requireAuth);
const parseJson = (v, fb) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch { return fb; } };

// ===== Buku induk =====
const str = (max) => z.string().trim().max(max).optional().default('');
const ledgerSchema = z.object({
  nickname: str(60), citizenship: str(60), child_order: str(10), siblings_biological: str(10), siblings_step: str(10), siblings_adopted: str(10),
  home_language: str(60), blood_type: str(5), rt_rw: str(20), village: str(120), district: str(120), regency: str(120), province: str(120),
  postal_code: str(10), living_with: str(80), distance_to_school: str(40),
  father_education: str(80), mother_education: str(80), guardian_relation: str(60), guardian_education: str(80),
  previous_certificate_date: str(20), previous_certificate_number: str(80),
  transfer_from_school: str(150), transfer_from_grade: str(20), transfer_accepted_on: str(20), transfer_letter_number: str(80),
  graduation_year: str(10), diploma_number: str(80), continued_to: str(150),
  moved_from_grade: str(20), moved_to_school: str(150), moved_to_grade: str(20),
  left_reason: str(300), left_on: str(20),
  health: z.array(z.object({ academic_year: str(20), semester: str(5), height_cm: str(10), weight_kg: str(10), hearing: str(40), vision: str(40), teeth: str(40) })).max(12).optional().default([]),
  achievements: z.array(z.object({ type: str(80), level: str(80), name: str(200), year: str(10), organizer: str(150), rank: str(40) })).max(50).optional().default([]),
  scholarships: z.array(z.object({ type: str(150), notes: str(200), year_start: str(10), year_end: str(10) })).max(20).optional().default([]),
  extracurriculars: z.array(z.object({ academic_year: str(20), semester: str(5), name: str(120), notes: str(200) })).max(40).optional().default([]),
});

router.get('/ledger/students', requirePerm('students.manage', 'leadership.school.view'), asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim();
  const rows = await query(`SELECT st.id, st.student_number, st.full_name, st.entry_year, c.name AS class_name, sp.code AS program_code,
      (SELECT updated_at FROM student_ledger_profiles l WHERE l.student_record_id=st.id) AS ledger_updated_at
    FROM student_records st LEFT JOIN student_class_enrollments e ON e.student_record_id=st.id AND e.status='active'
    LEFT JOIN classes c ON c.id=e.class_id LEFT JOIN school_programs sp ON sp.id=st.program_id
    WHERE (?='' OR st.full_name LIKE ? OR st.student_number LIKE ?) ORDER BY c.grade_level, c.name, st.full_name LIMIT 300`, [q, `%${q}%`, `%${q}%`]);
  res.json({ data: rows });
}));

router.get('/ledger/:studentId(\\d+)', requirePerm('students.manage', 'leadership.school.view'), asyncHandler(async (req, res) => {
  const id = Number(req.params.studentId);
  const identity = await one(`SELECT st.id, st.student_number, st.nik, st.full_name, st.gender, st.birth_date, st.entry_year, sp.code AS program_code, sp.title AS program_title,
      ap.id AS applicant_id, ap.nisn, ap.birth_place, ap.religion, ap.address, ap.phone,
      edu.school_name AS previous_school, edu.npsn AS previous_school_npsn, edu.graduation_year AS previous_graduation_year
    FROM student_records st LEFT JOIN school_programs sp ON sp.id=st.program_id
    LEFT JOIN applications a ON a.id=st.source_application_id
    LEFT JOIN student_accounts sa ON sa.student_record_id=st.id
    LEFT JOIN applicants ap ON ap.id=COALESCE(a.applicant_id,(SELECT x.id FROM applicants x WHERE x.user_id=sa.user_id LIMIT 1))
    LEFT JOIN applicant_education edu ON edu.applicant_id=ap.id WHERE st.id=?`, [id]);
  if (!identity) throw new HttpError(404, 'Data murid tidak ditemukan.', 'NOT_FOUND');
  const [guardians, ledger, enrollments, grades, absences, pkl, graduation] = await Promise.all([
    identity.applicant_id ? query('SELECT relation, full_name, occupation, phone, address FROM applicant_guardians WHERE applicant_id=?', [identity.applicant_id]) : [],
    one('SELECT data_json, updated_at FROM student_ledger_profiles WHERE student_record_id=?', [id]),
    query(`SELECT e.enrolled_on, e.ended_on, e.status, c.name AS class_name, c.grade_level, ay.name AS academic_year FROM student_class_enrollments e
      JOIN classes c ON c.id=e.class_id JOIN academic_years ay ON ay.id=c.academic_year_id WHERE e.student_record_id=? ORDER BY ay.starts_on, e.enrolled_on`, [id]),
    query(`SELECT ay.name AS academic_year, p.semester, c.grade_level, s.name AS subject_name, r.rapor_score, r.desc_achieved, r.desc_improve, sh.kktp
      FROM erapor_results r JOIN erapor_sheets sh ON sh.id=r.sheet_id AND sh.status='verified' JOIN assessment_periods p ON p.id=sh.period_id
      JOIN academic_years ay ON ay.id=p.academic_year_id JOIN teaching_assignments ta ON ta.id=sh.teaching_assignment_id
      JOIN classes c ON c.id=ta.class_id JOIN subjects s ON s.id=ta.subject_id WHERE r.student_record_id=? ORDER BY ay.starts_on, p.semester, s.name`, [id]),
    query(`SELECT ay.name AS academic_year, CASE WHEN MONTH(ats.starts_at) >= 7 THEN 1 ELSE 2 END AS semester,
        COUNT(DISTINCT CASE WHEN ar.status='sick' THEN DATE(ats.starts_at) END) AS sick_days,
        COUNT(DISTINCT CASE WHEN ar.status='permission' THEN DATE(ats.starts_at) END) AS permission_days,
        COUNT(DISTINCT CASE WHEN ar.status='absent' THEN DATE(ats.starts_at) END) AS absent_days
      FROM attendance_records ar JOIN attendance_sessions ats ON ats.id=ar.session_id AND ats.review_status='approved'
      JOIN classes c ON c.id=ats.class_id JOIN academic_years ay ON ay.id=c.academic_year_id
      WHERE ar.student_record_id=? AND ar.person_type='student' GROUP BY ay.name, ay.starts_on, semester ORDER BY ay.starts_on, semester`, [id]),
    query(`SELECT p.starts_on, p.ends_on, p.status, i.name AS industry_name, t.full_name AS teacher_name,
        (SELECT COUNT(*) FROM pkl_visit_students vs JOIN pkl_visits v ON v.id=vs.visit_id AND v.status='verified' WHERE vs.placement_id=p.id AND vs.status='present') AS present_visits,
        (SELECT COUNT(*) FROM pkl_visit_students vs JOIN pkl_visits v ON v.id=vs.visit_id AND v.status='verified' WHERE vs.placement_id=p.id) AS total_visits
      FROM pkl_placements p JOIN pkl_industries i ON i.id=p.industry_id JOIN teacher_records t ON t.id=p.supervising_teacher_id WHERE p.student_record_id=? ORDER BY p.starts_on`, [id]),
    query(`SELECT g.status, g.decision_reason, g.reviewed_at, ay.name AS academic_year FROM graduation_reviews g JOIN academic_years ay ON ay.id=g.academic_year_id WHERE g.student_record_id=? ORDER BY ay.starts_on`, [id]),
  ]);
  res.json({ data: {
    identity, guardians, ledger: parseJson(ledger?.data_json, {}), ledger_updated_at: ledger?.updated_at || null, enrollments, grades,
    absences: absences.map((a) => ({ ...a, sick_days: Number(a.sick_days), permission_days: Number(a.permission_days), absent_days: Number(a.absent_days) })),
    pkl: pkl.map((p) => ({ ...p, present_visits: Number(p.present_visits), total_visits: Number(p.total_visits) })), graduation,
    can_edit: can(req.user, 'students.manage'),
  } });
}));

router.put('/ledger/:studentId(\\d+)', requirePerm('students.manage'), validate(ledgerSchema), asyncHandler(async (req, res) => {
  const id = Number(req.params.studentId);
  const exists = await one('SELECT id FROM student_records WHERE id=?', [id]);
  if (!exists) throw new HttpError(404, 'Data murid tidak ditemukan.', 'NOT_FOUND');
  await query(`INSERT INTO student_ledger_profiles (student_record_id, data_json, updated_by) VALUES (?,?,?)
    ON DUPLICATE KEY UPDATE data_json=VALUES(data_json), updated_by=VALUES(updated_by)`, [id, JSON.stringify(req.valid), req.user.id]);
  await audit(req, 'records.ledger_updated', 'student_record', id, { fields: Object.keys(req.valid).length });
  res.json({ message: 'Buku induk murid tersimpan.' });
}));

// ===== Program kerja Kepala Sekolah =====
const CATEGORIES = ['awal_tahun', 'harian', 'mingguan', 'bulanan', 'semester', 'akhir_tahun'];
const programSchema = z.object({
  academic_year_id: z.coerce.number().int().positive(), category: z.enum(CATEGORIES), title: z.string().trim().min(5).max(300),
  target: str(300), executor: str(200), sort_order: z.coerce.number().int().min(0).max(999).optional().default(0),
  schedule: z.object({
    months: z.array(z.number().int().min(1).max(12)).max(12).optional().default([]),
    days: z.array(z.number().int().min(1).max(7)).max(7).optional().default([]),
    weeks: z.array(z.number().int().min(1).max(5)).max(5).optional().default([]),
    semesters: z.array(z.number().int().min(1).max(2)).max(2).optional().default([]),
  }).optional().default({}),
});

router.get('/work-programs', requirePerm('workprogram.manage', 'leadership.school.view'), asyncHandler(async (req, res) => {
  const years = await query('SELECT id, name, is_active FROM academic_years ORDER BY starts_on DESC');
  const yearId = Number(req.query.academic_year_id || years.find((y) => Number(y.is_active))?.id || years[0]?.id || 0);
  if (!yearId) return res.json({ data: { years, academic_year_id: null, programs: [] } });
  const programs = await query('SELECT * FROM principal_work_programs WHERE academic_year_id=? AND is_active=1 ORDER BY FIELD(category,\'awal_tahun\',\'harian\',\'mingguan\',\'bulanan\',\'semester\',\'akhir_tahun\'), sort_order, id', [yearId]);
  const ids = programs.map((p) => Number(p.id));
  const logs = ids.length ? await query(`SELECT l.id, l.program_id, l.executed_on, l.status, l.notes, l.evidence_path IS NOT NULL AS has_evidence, l.created_at, u.full_name AS created_by_name FROM principal_work_program_logs l
    JOIN users u ON u.id=l.created_by WHERE l.program_id IN (${ids.map(() => '?').join(',')}) ORDER BY l.executed_on DESC, l.id DESC`, ids) : [];
  res.json({ data: { years, academic_year_id: yearId, programs: programs.map((p) => ({ ...p, schedule: parseJson(p.schedule_json, {}), schedule_json: undefined, logs: logs.filter((l) => Number(l.program_id) === Number(p.id)).map((l) => ({ ...l, has_evidence: !!Number(l.has_evidence) })) })) } });
}));

router.post('/work-programs', requirePerm('workprogram.manage'), validate(programSchema), asyncHandler(async (req, res) => {
  const v = req.valid;
  const r = await query('INSERT INTO principal_work_programs (academic_year_id, category, title, schedule_json, target, executor, sort_order, created_by) VALUES (?,?,?,?,?,?,?,?)',
    [v.academic_year_id, v.category, v.title, JSON.stringify(v.schedule || {}), v.target || null, v.executor || null, v.sort_order, req.user.id]);
  await audit(req, 'workprogram.created', 'principal_work_program', r.insertId, { category: v.category });
  res.status(201).json({ message: 'Program kerja ditambahkan.', data: { id: r.insertId } });
}));

router.put('/work-programs/:id(\\d+)', requirePerm('workprogram.manage'), validate(programSchema), asyncHandler(async (req, res) => {
  const v = req.valid; const id = Number(req.params.id);
  const r = await query('UPDATE principal_work_programs SET academic_year_id=?, category=?, title=?, schedule_json=?, target=?, executor=?, sort_order=? WHERE id=? AND is_active=1',
    [v.academic_year_id, v.category, v.title, JSON.stringify(v.schedule || {}), v.target || null, v.executor || null, v.sort_order, id]);
  if (!r.affectedRows) throw new HttpError(404, 'Program kerja tidak ditemukan.', 'NOT_FOUND');
  await audit(req, 'workprogram.updated', 'principal_work_program', id, { category: v.category });
  res.json({ message: 'Program kerja diperbarui.' });
}));

router.delete('/work-programs/:id(\\d+)', requirePerm('workprogram.manage'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const r = await query('UPDATE principal_work_programs SET is_active=0 WHERE id=?', [id]);
  if (!r.affectedRows) throw new HttpError(404, 'Program kerja tidak ditemukan.', 'NOT_FOUND');
  await audit(req, 'workprogram.archived', 'principal_work_program', id, {});
  res.json({ message: 'Program kerja diarsipkan; riwayat realisasi tetap tersimpan.' });
}));

// Realisasi kegiatan; menerima JSON atau multipart (field "file" opsional sebagai bukti pelaksanaan: JPG/PNG/WEBP/PDF ≤ 4 MB).
const logSchema = z.object({
  executed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), status: z.enum(['done', 'partial', 'postponed']).default('done'), notes: str(1000),
});
router.post('/work-programs/:id(\\d+)/logs', requirePerm('workprogram.manage'), asyncHandler(async (req, res) => {
  await runUpload(req, res);
  const parsed = logSchema.safeParse(req.body || {});
  if (!parsed.success) throw new HttpError(422, 'Tanggal dan status realisasi wajib valid.', 'VALIDATION_ERROR');
  const id = Number(req.params.id); const v = parsed.data;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  if (v.executed_on > today) throw new HttpError(422, 'Tanggal realisasi tidak boleh di masa depan.', 'DATE_FUTURE');
  const p = await one('SELECT id FROM principal_work_programs WHERE id=? AND is_active=1', [id]);
  if (!p) throw new HttpError(404, 'Program kerja tidak ditemukan.', 'NOT_FOUND');
  let evidence = null;
  if (req.file) {
    const detected = checkFile(req.file, ['jpg', 'png', 'webp', 'pdf'], 4000);
    evidence = path.join('work-programs', await saveFile(path.join(env.privateStorageDir, 'work-programs'), req.file.buffer, detected.type)).replace(/\\/g, '/');
  }
  const r = await query('INSERT INTO principal_work_program_logs (program_id, executed_on, status, notes, evidence_path, created_by) VALUES (?,?,?,?,?,?)', [id, v.executed_on, v.status, v.notes || null, evidence, req.user.id]);
  await audit(req, 'workprogram.realization_logged', 'principal_work_program', id, { executed_on: v.executed_on, status: v.status, evidence: !!evidence });
  res.status(201).json({ message: 'Realisasi kegiatan dicatat.', data: { id: r.insertId } });
}));

router.get('/work-programs/logs/:logId(\\d+)/evidence', requirePerm('workprogram.manage', 'leadership.school.view'), asyncHandler(async (req, res) => {
  const l = await one('SELECT evidence_path FROM principal_work_program_logs WHERE id=?', [Number(req.params.logId)]);
  if (!l?.evidence_path) throw new HttpError(404, 'Bukti pelaksanaan tidak tersedia.', 'EVIDENCE_NOT_FOUND');
  const file = path.resolve(env.privateStorageDir, l.evidence_path);
  if (!file.startsWith(path.resolve(env.privateStorageDir) + path.sep)) throw new HttpError(403, 'Akses bukti ditolak.', 'FORBIDDEN');
  res.setHeader('Cache-Control', 'private, no-store'); res.type(path.extname(file)); res.sendFile(file);
}));

// Evaluasi program kerja: slot terjadwal yang sudah lewat dibandingkan slot yang memiliki realisasi.
// - awal_tahun/bulanan/akhir_tahun: slot = bulan terjadwal dalam tahun ajaran.
// - semester: slot = semester 1 (Jul–Des) / semester 2 (Jan–Jun).
// - mingguan: slot = minggu (Senin) dalam tahun ajaran; harian: slot = hari terjadwal dalam 30 hari terakhir.
// Realisasi "sebagian" dihitung 0,5; "ditunda" tidak dihitung terlaksana.
function evaluatePrograms(programs, logs, year, todayStr) {
  const start = new Date(`${String(year.starts_on).slice(0, 10)}T00:00:00`); const end = new Date(`${String(year.ends_on).slice(0, 10)}T00:00:00`);
  const today = new Date(`${todayStr}T00:00:00`); const upto = today < end ? today : end;
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const weight = { done: 1, partial: 0.5, postponed: 0 };
  const best = (list) => list.reduce((m, l) => Math.max(m, weight[l.status] || 0), 0);
  const out = [];
  for (const p of programs) {
    const sch = parseJson(p.schedule_json, {}); const plog = logs.filter((l) => Number(l.program_id) === Number(p.id));
    let planned = 0; let realized = 0;
    if (['awal_tahun', 'bulanan', 'akhir_tahun'].includes(p.category)) {
      for (const m of sch.months || []) {
        const y = m >= 7 ? start.getFullYear() : start.getFullYear() + 1;
        const first = new Date(y, m - 1, 1);
        if (first > upto || first < new Date(start.getFullYear(), start.getMonth(), 1)) continue;
        planned += 1; const key = `${y}-${String(m).padStart(2, '0')}`;
        realized += best(plog.filter((l) => String(l.executed_on).slice(0, 7) === key));
      }
    } else if (p.category === 'semester') {
      for (const s of sch.semesters || []) {
        const from = s === 1 ? new Date(start.getFullYear(), 6, 1) : new Date(start.getFullYear() + 1, 0, 1);
        const to = s === 1 ? new Date(start.getFullYear(), 11, 31) : new Date(start.getFullYear() + 1, 5, 30);
        if (from > upto) continue;
        planned += 1; realized += best(plog.filter((l) => { const d = String(l.executed_on).slice(0, 10); return d >= ymd(from) && d <= ymd(to); }));
      }
    } else if (p.category === 'mingguan') {
      const d = new Date(start); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      for (; d <= upto; d.setDate(d.getDate() + 7)) {
        const weekOfMonth = Math.min(5, Math.floor((d.getDate() - 1) / 7) + 1);
        if ((sch.weeks || []).length && !sch.weeks.includes(weekOfMonth)) continue;
        const from = ymd(d); const toD = new Date(d); toD.setDate(toD.getDate() + 6); const to = ymd(toD);
        planned += 1; realized += best(plog.filter((l) => { const x = String(l.executed_on).slice(0, 10); return x >= from && x <= to; }));
      }
    } else if (p.category === 'harian') {
      const d = new Date(upto); d.setDate(d.getDate() - 29);
      for (; d <= upto; d.setDate(d.getDate() + 1)) {
        if (d < start) continue;
        const dow = d.getDay() === 0 ? 7 : d.getDay();
        if (!(sch.days || []).includes(dow)) continue;
        planned += 1; realized += best(plog.filter((l) => String(l.executed_on).slice(0, 10) === ymd(d)));
      }
    }
    out.push({ id: Number(p.id), category: p.category, title: p.title, executor: p.executor, planned, realized, rate: planned ? Math.round((realized / planned) * 1000) / 10 : null,
      last_log: plog[0] ? { executed_on: plog[0].executed_on, status: plog[0].status, notes: plog[0].notes } : null, logs_total: plog.length });
  }
  return out;
}

router.get('/work-programs/evaluation', requirePerm('workprogram.manage', 'leadership.school.view'), asyncHandler(async (req, res) => {
  const year = Number(req.query.academic_year_id)
    ? await one('SELECT id, name, starts_on, ends_on FROM academic_years WHERE id=?', [Number(req.query.academic_year_id)])
    : await one('SELECT id, name, starts_on, ends_on FROM academic_years WHERE is_active=1 ORDER BY starts_on DESC LIMIT 1');
  if (!year) throw new HttpError(404, 'Tahun ajaran tidak ditemukan.', 'YEAR_NOT_FOUND');
  const programs = await query('SELECT * FROM principal_work_programs WHERE academic_year_id=? AND is_active=1 ORDER BY FIELD(category,\'awal_tahun\',\'harian\',\'mingguan\',\'bulanan\',\'semester\',\'akhir_tahun\'), sort_order, id', [year.id]);
  const ids = programs.map((p) => Number(p.id));
  const logs = ids.length ? await query(`SELECT program_id, executed_on, status, notes FROM principal_work_program_logs WHERE program_id IN (${ids.map(() => '?').join(',')}) ORDER BY executed_on DESC, id DESC`, ids) : [];
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const items = evaluatePrograms(programs, logs, year, todayStr);
  const byCategory = {};
  for (const it of items) {
    const c = byCategory[it.category] || { category: it.category, programs: 0, planned: 0, realized: 0 };
    c.programs += 1; c.planned += it.planned; c.realized += it.realized; byCategory[it.category] = c;
  }
  const cats = Object.values(byCategory).map((c) => ({ ...c, realized: Math.round(c.realized * 10) / 10, rate: c.planned ? Math.round((c.realized / c.planned) * 1000) / 10 : null }));
  const planned = cats.reduce((s, c) => s + c.planned, 0); const realized = cats.reduce((s, c) => s + c.realized, 0);
  res.json({ data: { year, as_of: todayStr, overall_rate: planned ? Math.round((realized / planned) * 1000) / 10 : null, planned, realized: Math.round(realized * 10) / 10,
    by_category: cats, items, attention: items.filter((i) => i.rate !== null && i.rate < 50).sort((a, b) => a.rate - b.rate).slice(0, 10) } });
}));

// ===== Monitoring & evaluasi akademik (Kepala Sekolah) =====
// Sumber data: lembar nilai e-Rapor TERVERIFIKASI (daya serap, ketuntasan, TP terlemah), penugasan mengajar
// (pencapaian pengisian kurikulum & beban mengajar), serta presensi tervalidasi (tren kehadiran).
router.get('/academic-monitor', requirePerm('leadership.school.view', 'academic.reports.view'), asyncHandler(async (req, res) => {
  const periods = await query(`SELECT p.id, p.academic_year_id, y.name AS academic_year, p.semester, p.label, p.status FROM assessment_periods p
    JOIN academic_years y ON y.id=p.academic_year_id WHERE p.period_type='semester' ORDER BY y.starts_on DESC, p.semester DESC`);
  const period = periods.find((x) => Number(x.id) === Number(req.query.period_id)) || periods.find((x) => ['open', 'closed', 'locked'].includes(x.status)) || periods[0] || null;
  const year = period ? await one('SELECT id, name FROM academic_years WHERE id=?', [period.academic_year_id]) : await one('SELECT id, name FROM academic_years WHERE is_active=1 ORDER BY starts_on DESC LIMIT 1');
  const round1 = (n) => (n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 10) / 10);
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  // 1. Pengisian nilai per kelas (pencapaian kurikulum dari sisi penilaian).
  const assignments = year ? await query(`SELECT ta.id, ta.weekly_periods, c.id AS class_id, c.name AS class_name, s.id AS subject_id, s.name AS subject_name, tr.id AS teacher_id, tr.full_name AS teacher_name,
      sh.id AS sheet_id, sh.status AS sheet_status, sh.kktp, (SELECT COUNT(*) FROM erapor_objectives o WHERE o.sheet_id=sh.id) AS tp_count
    FROM teaching_assignments ta JOIN classes c ON c.id=ta.class_id JOIN subjects s ON s.id=ta.subject_id JOIN teacher_records tr ON tr.id=ta.teacher_record_id
    LEFT JOIN erapor_sheets sh ON sh.teaching_assignment_id=ta.id AND sh.period_id=?
    WHERE c.academic_year_id=? AND c.is_active=1 ORDER BY c.name, s.name`, [period ? period.id : 0, year.id]) : [];
  const progress = new Map();
  for (const a of assignments) {
    const p = progress.get(a.class_name) || { class_name: a.class_name, total: 0, verified: 0, submitted: 0, returned: 0, draft: 0, none: 0 };
    p.total += 1; p[a.sheet_status || 'none'] += 1; progress.set(a.class_name, p);
  }

  // 2. Daya serap & ketuntasan (hanya lembar terverifikasi Operator).
  const results = period ? await query(`SELECT r.rapor_score, sh.kktp, sh.id AS sheet_id, s.name AS subject_name, c.name AS class_name
    FROM erapor_results r JOIN erapor_sheets sh ON sh.id=r.sheet_id JOIN teaching_assignments ta ON ta.id=sh.teaching_assignment_id
    JOIN subjects s ON s.id=ta.subject_id JOIN classes c ON c.id=ta.class_id
    WHERE sh.period_id=? AND sh.status='verified' AND r.rapor_score IS NOT NULL`, [period.id]) : [];
  const group = (key) => {
    const m = new Map();
    for (const r of results) { const k = r[key]; const g = m.get(k) || { name: k, scores: [], passed: 0 }; g.scores.push(Number(r.rapor_score)); if (Number(r.rapor_score) >= Number(r.kktp)) g.passed += 1; m.set(k, g); }
    return [...m.values()].map((g) => ({ name: g.name, students: g.scores.length, average: round1(avg(g.scores)), mastery_pct: round1((g.passed / g.scores.length) * 100), min: Math.min(...g.scores), max: Math.max(...g.scores) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  };
  const bins = [['< 60', 0, 59.99], ['60–69', 60, 69.99], ['70–79', 70, 79.99], ['80–89', 80, 89.99], ['90–100', 90, 100]];
  const distribution = bins.map(([label, lo, hi]) => ({ label, count: results.filter((r) => Number(r.rapor_score) >= lo && Number(r.rapor_score) <= hi).length }));

  // 3. Daya serap per Tujuan Pembelajaran: % murid mencapai KKTP pada sumatif lingkup materi.
  const tpRows = period ? await query(`SELECT o.id, o.code, o.description, sh.kktp, s.name AS subject_name, c.name AS class_name,
      COUNT(sc.score) AS n, SUM(sc.score >= sh.kktp) AS passed, AVG(sc.score) AS average
    FROM erapor_objectives o JOIN erapor_sheets sh ON sh.id=o.sheet_id JOIN teaching_assignments ta ON ta.id=sh.teaching_assignment_id
    JOIN subjects s ON s.id=ta.subject_id JOIN classes c ON c.id=ta.class_id
    LEFT JOIN erapor_scores sc ON sc.sheet_id=sh.id AND sc.component='slm' AND sc.objective_key=o.id AND sc.score IS NOT NULL
    WHERE sh.period_id=? AND sh.status='verified' GROUP BY o.id, o.code, o.description, sh.kktp, s.name, c.name HAVING n > 0`, [period.id]) : [];
  const weakest = tpRows.map((t) => ({ subject_name: t.subject_name, class_name: t.class_name, code: t.code, description: t.description, students: Number(t.n),
    mastery_pct: round1((Number(t.passed) / Number(t.n)) * 100), average: round1(Number(t.average)) })).sort((a, b) => a.mastery_pct - b.mastery_pct).slice(0, 12);

  // 4. Beban mengajar guru (tahun ajaran periode).
  const loadMap = new Map();
  for (const a of assignments) {
    const l = loadMap.get(a.teacher_id) || { teacher_name: a.teacher_name, assignments: 0, classes: new Set(), subjects: new Set(), weekly_periods: 0, sheets_verified: 0 };
    l.assignments += 1; l.classes.add(a.class_name); l.subjects.add(a.subject_name); l.weekly_periods += Number(a.weekly_periods || 0); if (a.sheet_status === 'verified') l.sheets_verified += 1;
    loadMap.set(a.teacher_id, l);
  }
  const homerooms = year ? await query('SELECT homeroom_teacher_id AS tid, COUNT(*) AS n FROM classes WHERE academic_year_id=? AND is_active=1 AND homeroom_teacher_id IS NOT NULL GROUP BY homeroom_teacher_id', [year.id]) : [];
  const teaching_load = [...loadMap.entries()].map(([tid, l]) => ({ teacher_name: l.teacher_name, assignments: l.assignments, classes: l.classes.size, subjects: l.subjects.size, weekly_periods: l.weekly_periods,
    homeroom: Number(homerooms.find((h) => Number(h.tid) === Number(tid))?.n || 0), sheets_verified: l.sheets_verified })).sort((a, b) => b.weekly_periods - a.weekly_periods);

  // 5. Tren kehadiran 8 minggu (presensi tervalidasi Operator).
  const studentWeeks = await query(`SELECT YEARWEEK(s.starts_at, 3) AS yw, MIN(DATE(s.starts_at)) AS week_start, COUNT(*) AS n, SUM(r.status IN ('present','late')) AS present, SUM(r.status='late') AS late, SUM(r.status='absent') AS absent
    FROM attendance_sessions s JOIN attendance_records r ON r.session_id=s.id AND r.person_type='student'
    WHERE s.attendance_type='student' AND s.review_status='approved' AND s.starts_at >= DATE_SUB(CURDATE(), INTERVAL 56 DAY) GROUP BY yw ORDER BY yw`);
  const teacherWeeks = await query(`SELECT YEARWEEK(s.starts_at, 3) AS yw, MIN(DATE(s.starts_at)) AS week_start, COUNT(*) AS n, SUM(t.status='present') AS present
    FROM teacher_session_attendance t JOIN attendance_sessions s ON s.id=t.session_id
    WHERE t.review_status='approved' AND s.starts_at >= DATE_SUB(CURDATE(), INTERVAL 56 DAY) GROUP BY yw ORDER BY yw`);
  const classAttendance = await query(`SELECT c.name AS class_name, COUNT(*) AS n, SUM(r.status IN ('present','late')) AS present, SUM(r.status='absent') AS absent
    FROM attendance_sessions s JOIN attendance_records r ON r.session_id=s.id AND r.person_type='student' JOIN classes c ON c.id=s.class_id
    WHERE s.attendance_type='student' AND s.review_status='approved' AND s.starts_at >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) GROUP BY c.name ORDER BY c.name`);
  const pct = (a, b) => (Number(b) ? round1((Number(a) / Number(b)) * 100) : null);

  const allScores = results.map((r) => Number(r.rapor_score));
  res.json({ data: {
    periods, period, year,
    totals: { assignments: assignments.length, sheets_verified: assignments.filter((a) => a.sheet_status === 'verified').length, students_scored: results.length,
      average: round1(avg(allScores)), mastery_pct: results.length ? round1((results.filter((r) => Number(r.rapor_score) >= Number(r.kktp)).length / results.length) * 100) : null },
    progress: [...progress.values()].sort((a, b) => a.class_name.localeCompare(b.class_name, 'id')),
    by_subject: group('subject_name'), by_class: group('class_name'), distribution, weakest_objectives: weakest, teaching_load,
    attendance: {
      student_weeks: studentWeeks.map((w) => ({ week_start: w.week_start, records: Number(w.n), present_pct: pct(w.present, w.n), late: Number(w.late || 0), absent: Number(w.absent || 0) })),
      teacher_weeks: teacherWeeks.map((w) => ({ week_start: w.week_start, sessions: Number(w.n), present_pct: pct(w.present, w.n) })),
      by_class: classAttendance.map((c) => ({ class_name: c.class_name, records: Number(c.n), present_pct: pct(c.present, c.n), absent: Number(c.absent || 0) })),
    },
  } });
}));

// Template awal ditranskripsi dari papan "Jadwal Program Kerja Kepala Sekolah (Program Pengajaran)" sekolah.
const ALL_MONTHS = [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6];
const TEMPLATE = [
  ['awal_tahun', 'Menyusun pembagian tugas guru setiap mata pelajaran', { months: [7] }],
  ['awal_tahun', 'Menyusun tugas mengajar', { months: [7] }],
  ['awal_tahun', 'Menyusun kalender pendidikan, jadwal pelajaran, dan program pengajaran', { months: [7] }],
  ['awal_tahun', 'Menyusun kebutuhan buku pelajaran dan buku pegangan guru', { months: [7] }],
  ['awal_tahun', 'Menyusun kelengkapan media pelajaran dan media pembelajaran', { months: [7] }],
  ['awal_tahun', 'Menyiapkan data-data administrasi awal tahun', { months: [7, 8] }],
  ['awal_tahun', 'Mengadakan rapat dewan guru', { months: [7, 8] }],
  ['harian', 'Memeriksa daftar hadir guru, tenaga teknis pendidikan, dan tenaga tata usaha', { days: [1, 2, 3, 4, 5, 6] }],
  ['harian', 'Mengatur dan memeriksa kegiatan 7K di sekolah', { days: [1, 2, 3, 4, 5, 6] }],
  ['harian', 'Memeriksa program pengajaran dan persiapan lain yang menunjang proses belajar mengajar', { days: [1, 2, 3, 4, 5] }],
  ['harian', 'Menyelesaikan surat-surat, angka kredit guru, menerima tamu, dan pekerjaan kantor lainnya', { days: [1, 2, 3, 4, 5, 6] }],
  ['harian', 'Mengatasi hambatan terhadap berlangsungnya kegiatan belajar mengajar', { days: [1, 2, 3, 4, 5, 6] }],
  ['harian', 'Mengatasi kasus yang terjadi', { days: [1, 2, 3, 4, 5, 6] }],
  ['harian', 'Memeriksa segala sesuatu menjelang sekolah usai', { days: [1, 2, 3, 4, 5, 6] }],
  ['harian', 'Melaksanakan supervisi kegiatan belajar mengajar', { days: [1, 2, 3, 4, 5, 6] }],
  ['mingguan', 'Melaksanakan upacara bendera pada hari Senin dan hari-hari besar', { weeks: [1, 2, 3, 4, 5] }],
  ['mingguan', 'Melaksanakan senam kesegaran jasmani', { weeks: [1, 2, 3, 4] }],
  ['mingguan', 'Memeriksa agenda dan menyelesaikan surat-menyurat', { weeks: [1, 2, 3, 4] }],
  ['mingguan', 'Mengadakan rapat mingguan sebagai bahan rencana kegiatan mingguan', { weeks: [1, 2, 3, 4] }],
  ['mingguan', 'Memeriksa keuangan sekolah', { weeks: [1, 2, 3, 4] }],
  ['mingguan', 'Mengatur penyediaan keperluan perlengkapan kantor/sekolah', { weeks: [1, 3] }],
  ['bulanan', 'Awal bulan: menyelesaikan setoran SPP, gaji pegawai/guru, laporan bulanan, rencana keperluan perlengkapan, dan rencana belajar bulanan', { months: ALL_MONTHS }],
  ['bulanan', 'Awal bulan: memeriksa buku kelas, daftar hadir guru, dan pegawai tata usaha', { months: ALL_MONTHS }],
  ['bulanan', 'Awal bulan: memeriksa kumpulan bahan evaluasi beserta analisisnya dan kumpulan program pengajaran', { months: ALL_MONTHS }],
  ['bulanan', 'Awal bulan: memeriksa diagram pencapaian kurikulum, daya serap siswa, program perbaikan dan pengayaan, serta catatan pelaksanaan BK', { months: ALL_MONTHS }],
  ['bulanan', 'Memberi petunjuk kepada guru tentang siswa yang perlu diperhatikan dan kasus yang perlu diketahui dalam pembinaan siswa', { months: ALL_MONTHS }],
  ['bulanan', 'Akhir bulan: penutupan buku, pertanggungjawaban keuangan, evaluasi perlengkapan dan penggunaan alat sekolah, mutasi siswa dan klaper', { months: ALL_MONTHS }],
  ['semester', 'Menyelenggarakan perbaikan alat-alat sekolah yang diperlukan', { semesters: [1, 2] }],
  ['semester', 'Menyelenggarakan pengisian buku induk siswa', { semesters: [1, 2] }],
  ['semester', 'Menyelenggarakan persiapan pelaksanaan ulangan umum semester', { semesters: [1, 2] }],
  ['semester', 'Menyelenggarakan evaluasi kegiatan BK, OSIS, UKS, dan ekstrakurikuler', { semesters: [1, 2] }],
  ['semester', 'Kegiatan akhir semester: daftar kelas, kumpulan nilai (leger), catatan siswa yang perlu perhatian khusus, pengisian buku nilai, pembagian laporan hasil belajar, dan pemanggilan orang tua bila diperlukan', { semesters: [1, 2] }],
  ['akhir_tahun', 'Menyelenggarakan penutupan buku inventaris dan keuangan', { months: [6] }],
  ['akhir_tahun', 'Menyelenggarakan ulangan umum dan ujian akhir', { months: [5, 6] }],
  ['akhir_tahun', 'Kegiatan kenaikan kelas dan kelulusan: leger, bahan rapat guru, pengisian buku laporan hasil belajar, pemilihan program', { months: [6] }],
  ['akhir_tahun', 'Mengevaluasi pelaksanaan program sekolah tahun berjalan dan menyusun program sekolah tahun pelajaran berikutnya', { months: [6] }],
  ['akhir_tahun', 'Menyusun rencana anggaran pendapatan dan belanja sekolah (RAPBS)', { months: [5, 6] }],
  ['akhir_tahun', 'Menyusun rencana perbaikan dan pemeliharaan sekolah serta alat pendidikan', { months: [6] }],
  ['akhir_tahun', 'Membuat laporan akhir tahun pelajaran', { months: [6] }],
  ['akhir_tahun', 'Melaksanakan SPMB (penerimaan murid baru): panitia, syarat pendaftaran, formulir, pengumuman, dan daftar ulang', { months: [3, 4, 5, 6] }],
];
router.post('/work-programs/template', requirePerm('workprogram.manage'), validate(z.object({ academic_year_id: z.coerce.number().int().positive() })), asyncHandler(async (req, res) => {
  const yearId = req.valid.academic_year_id;
  const existing = await one('SELECT COUNT(*) AS n FROM principal_work_programs WHERE academic_year_id=? AND is_active=1', [yearId]);
  if (Number(existing.n)) throw new HttpError(409, 'Tahun ajaran ini sudah memiliki program kerja. Template hanya untuk tahun ajaran yang masih kosong.', 'ALREADY_FILLED');
  await withTransaction(async (conn) => {
    for (let i = 0; i < TEMPLATE.length; i += 1) {
      const [category, title, schedule] = TEMPLATE[i];
      await query('INSERT INTO principal_work_programs (academic_year_id, category, title, schedule_json, executor, sort_order, created_by) VALUES (?,?,?,?,?,?,?)',
        [yearId, category, title, JSON.stringify(schedule), 'Kepala Sekolah', i, req.user.id], conn);
    }
    await audit(req, 'workprogram.template_applied', 'academic_year', yearId, { items: TEMPLATE.length }, conn);
  });
  res.status(201).json({ message: `${TEMPLATE.length} kegiatan dari papan program kerja ditambahkan. Sesuaikan bila ada perubahan.` });
}));

module.exports = router;
