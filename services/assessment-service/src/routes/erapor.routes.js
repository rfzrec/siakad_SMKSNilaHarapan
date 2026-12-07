// Lembar Nilai Rapor model e-Rapor SMK (Kurikulum Merdeka).
// Alur: Guru mapel mengisi TP, Sumatif Lingkup Materi per TP, Sumatif Akhir Semester (non-tes & tes)
// -> nilai akhir dan deskripsi capaian kompetensi dihitung otomatis (deskripsi dapat disunting)
// -> Guru mengirim ke Operator -> Operator memeriksa output, memverifikasi/mengembalikan
// -> Operator mengekspor XLSX/CSV untuk diimpor ke aplikasi e-Rapor sehingga nilai tidak diinput dua kali.
// Murid hanya melihat lembar yang sudah diverifikasi (halaman Monitoring Nilai).
// Revisi 2026-12: guru juga dapat mengimpor "Daftar Nilai" (template Excel sekolah: Pengetahuan &
// Keterampilan), melampirkan PDF, wali kelas melengkapi data rapor, Operator mengekspor leger resmi
// (f_leger) dan paket e-Rapor, serta murid melihat rapor seperti PDF resmi.
const express = require('express');
const path = require('path');
const env = require('#core/config/env');
const { z } = require('zod');
const { query, one, withTransaction } = require('#core/config/db');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { validate } = require('#core/middleware/validate');
const { requireAuth, requirePerm, can } = require('#core/middleware/auth');
const { audit } = require('#core/utils/audit');
const { toCsv } = require('#core/utils/csv');
const { buildXlsx } = require('#core/utils/xlsxWriter');
const { notifyAdmins, notifyTeacherRecord, notifyClassStudents } = require('#core/utils/notify');
const { runUpload, checkFile, saveFile } = require('#core/middleware/upload');
const { isZip } = require('#core/utils/xlsx');
const { callService } = require('#core/http/internalRpc');
const formats = require('../services/eraporFormats');

const router = express.Router();
router.use(requireAuth);

const round2 = (n) => (n === null || n === undefined || !Number.isFinite(Number(n)) ? null : Math.round(Number(n) * 100) / 100);
const mean = (list) => (list.length ? list.reduce((s, x) => s + Number(x), 0) / list.length : null);
const lowerFirst = (s) => { const t = String(s || '').trim().replace(/[.\s]+$/, ''); return t ? t.charAt(0).toLowerCase() + t.slice(1) : t; };
const STATUS_LABEL = { draft: 'Draf', submitted: 'Menunggu verifikasi Operator', returned: 'Dikembalikan ke guru', verified: 'Terverifikasi' };

async function teacherIdOf(userId, conn) {
  const row = await one("SELECT id FROM teacher_records WHERE user_id=? AND employment_status='active'", [userId], conn);
  return row ? Number(row.id) : null;
}

async function assignmentInfo(assignmentId, conn) {
  return one(`SELECT ta.id AS teaching_assignment_id, ta.class_id, ta.subject_id, ta.teacher_record_id, c.name AS class_name, c.grade_level,
      c.academic_year_id, COALESCE(sp.title, c.study_program) AS program_title, s.code AS subject_code, s.name AS subject_name,
      tr.full_name AS teacher_name, tr.teacher_code
    FROM teaching_assignments ta JOIN classes c ON c.id=ta.class_id JOIN subjects s ON s.id=ta.subject_id
    JOIN teacher_records tr ON tr.id=ta.teacher_record_id LEFT JOIN school_programs sp ON sp.id=c.program_id
    WHERE ta.id=?`, [assignmentId], conn);
}

async function isHomeroomOf(classId, user, conn) {
  const tid = await teacherIdOf(user.id, conn);
  if (!tid) return false;
  const row = await one(`SELECT c.id FROM classes c LEFT JOIN class_homeroom_assignments h ON h.class_id=c.id
    WHERE c.id=? AND (c.homeroom_teacher_id=? OR (h.teacher_record_id=? AND h.starts_on<=CURDATE() AND (h.ends_on IS NULL OR h.ends_on>=CURDATE()))) LIMIT 1`, [classId, tid, tid], conn);
  return !!row;
}

async function assertOwner(assignment, user) {
  const tid = await teacherIdOf(user.id);
  if (!tid || Number(assignment.teacher_record_id) !== tid) {
    throw new HttpError(403, 'Hanya guru mata pelajaran pada penugasan ini yang dapat mengisi lembar nilai rapor.', 'ERAPOR_FORBIDDEN');
  }
  return tid;
}

async function semesterPeriod(periodId, conn) {
  const period = await one(`SELECT p.*, y.name AS academic_year FROM assessment_periods p JOIN academic_years y ON y.id=p.academic_year_id WHERE p.id=?`, [periodId], conn);
  if (!period) throw new HttpError(404, 'Periode rapor tidak ditemukan.', 'PERIOD_NOT_FOUND');
  if (period.period_type !== 'semester') throw new HttpError(422, 'Lembar nilai rapor hanya dapat diisi pada periode Rapor Semester.', 'PERIOD_TYPE_INVALID');
  return period;
}

async function rosterOf(classId, conn) {
  return query(`SELECT st.id AS student_record_id, st.student_number, COALESCE(ap.nisn, ap2.nisn) AS nisn, st.full_name FROM student_class_enrollments e
    JOIN student_records st ON st.id=e.student_record_id
    LEFT JOIN applications a ON a.id=st.source_application_id LEFT JOIN applicants ap ON ap.id=a.applicant_id
    LEFT JOIN student_accounts sa ON sa.student_record_id=st.id LEFT JOIN applicants ap2 ON ap2.user_id=sa.user_id
    WHERE e.class_id=? AND e.status='active' AND e.ended_on IS NULL ORDER BY st.full_name`, [classId], conn);
}

// Hitung nilai akhir dan deskripsi capaian kompetensi satu siswa.
function computeResult({ objectives, scores, kktp, slmWeight, sasWeight }) {
  const tp = objectives.map((o) => {
    const s = scores.find((x) => x.component === 'slm' && Number(x.objective_key) === Number(o.id));
    return { ...o, score: s && s.score !== null && s.score !== '' ? Number(s.score) : null };
  });
  const filled = tp.filter((x) => x.score !== null);
  const slmAverage = filled.length ? mean(filled.map((x) => x.score)) : null;
  const sasValues = ['sas_nontes', 'sas_tes'].map((c) => scores.find((x) => x.component === c)).filter((x) => x && x.score !== null && x.score !== '').map((x) => Number(x.score));
  const sasScore = sasValues.length ? mean(sasValues) : null;
  const finalScore = slmAverage !== null && sasScore !== null ? (slmAverage * Number(slmWeight) + sasScore * Number(sasWeight)) / 100 : null;
  let descAchieved = null; let descImprove = null;
  if (filled.length) {
    const sorted = [...filled].sort((a, b) => b.score - a.score || a.sort_order - b.sort_order);
    const top = sorted[0]; const low = sorted[sorted.length - 1];
    descAchieved = top.score >= Number(kktp)
      ? `Menunjukkan penguasaan yang baik dalam ${lowerFirst(top.description)}.`
      : `Mulai berkembang dalam ${lowerFirst(top.description)}.`;
    if (low && low.id !== top.id) {
      descImprove = low.score < Number(kktp)
        ? `Perlu bantuan dalam ${lowerFirst(low.description)}.`
        : `Perlu peningkatan dalam ${lowerFirst(low.description)}.`;
    }
  }
  return {
    slm_average: round2(slmAverage), sas_score: round2(sasScore), final_score: round2(finalScore),
    rapor_score: finalScore === null ? null : Math.round(finalScore), desc_achieved: descAchieved, desc_improve: descImprove, tp,
  };
}

async function loadSheetBundle(sheetId, conn) {
  const sheet = await one(`SELECT sh.*, submitter.full_name AS submitted_by_name, verifier.full_name AS verified_by_name
    FROM erapor_sheets sh LEFT JOIN users submitter ON submitter.id=sh.submitted_by LEFT JOIN users verifier ON verifier.id=sh.verified_by
    WHERE sh.id=?`, [sheetId], conn);
  if (!sheet) throw new HttpError(404, 'Lembar nilai rapor tidak ditemukan.', 'SHEET_NOT_FOUND');
  const [assignment, period, objectives, scores, results, logs] = await Promise.all([
    assignmentInfo(sheet.teaching_assignment_id, conn),
    semesterPeriod(sheet.period_id, conn),
    query('SELECT id, code, description, sort_order FROM erapor_objectives WHERE sheet_id=? ORDER BY sort_order, id', [sheetId], conn),
    query('SELECT student_record_id, component, objective_key, score FROM erapor_scores WHERE sheet_id=?', [sheetId], conn),
    query('SELECT * FROM erapor_results WHERE sheet_id=?', [sheetId], conn),
    query(`SELECT l.action, l.notes, l.created_at, u.full_name AS actor_name FROM erapor_sheet_logs l LEFT JOIN users u ON u.id=l.actor_id WHERE l.sheet_id=? ORDER BY l.id DESC LIMIT 50`, [sheetId], conn),
  ]);
  const roster = await rosterOf(assignment.class_id, conn);
  return { sheet: { ...sheet, status_label: STATUS_LABEL[sheet.status] || sheet.status }, assignment, period, objectives, scores, results, roster, logs };
}

async function canViewSheet(bundle, user) {
  if (can(user, 'erapor.verify') || can(user, 'academic.setup')) return true;
  const tid = await teacherIdOf(user.id);
  if (tid && Number(bundle.assignment.teacher_record_id) === tid) return true;
  return isHomeroomOf(bundle.assignment.class_id, user);
}

async function logSheet(sheetId, action, actorId, notes, conn) {
  await query('INSERT INTO erapor_sheet_logs (sheet_id, action, actor_id, notes) VALUES (?,?,?,?)', [sheetId, action, actorId || null, notes || null], conn);
}

// ===== Utilitas revisi 2026-12 (Daftar Nilai, leger resmi, rapor murid) =====
const parseJson = (v, fallback) => {
  if (v === null || v === undefined || v === '') return fallback;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return fallback; }
};
// Kelompok rapor mengikuti metadata mapel; tanpa metadata, mapel tanpa jurusan = Umum dan mapel jurusan = Kejuruan.
const SUBJECT_META_SQL = "s.rapor_code, COALESCE(s.rapor_group, IF(s.program_id IS NULL,'umum','kejuruan')) AS rapor_group, s.rapor_order";
const SUBJECT_ORDER_SQL = "FIELD(COALESCE(s.rapor_group, IF(s.program_id IS NULL,'umum','kejuruan')),'umum','kejuruan','muatan_lokal'), COALESCE(s.rapor_order, 999), s.name";
const GROUP_LABEL = { umum: 'Mata Pelajaran Umum', kejuruan: 'Mata Pelajaran Kejuruan', muatan_lokal: 'Muatan Lokal' };
// Kode leger otomatis = inisial setiap kata (mengikuti template: "Pendidikan Agama Islam dan Budi Pekerti" -> PAIDBP).
// Kode leger otomatis: inisial tiap kata (Pendidikan Pancasila -> PP). Mapel satu kata memakai huruf
// pertama + dua konsonan berikutnya (Matematika -> MTK, Informatika -> INF) agar tidak ambigu.
const autoCode = (name) => {
  const words = String(name || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  if (!words.length) return 'MAPEL';
  if (words.length > 1) return words.map((w) => w[0]).join('').slice(0, 12);
  const w = words[0];
  if (w.length <= 4) return w; // PJOK, IPA, SENI
  const cons = [...new Set(w.slice(1).replace(/[AEIOU]/g, '').split(''))].filter((c) => c !== w[0]).join('');
  return cons.length >= 2 ? w[0] + cons.slice(0, 2) : w.slice(0, 3);
};

// Kode kolom leger per kelas: rapor_code dari Operator dipakai apa adanya; mapel tanpa kode
// mendapat kode otomatis yang dibuat unik (tidak bentrok dengan kode Operator maupun kode otomatis lain).
function legerCodes(subjects, nameKey = 'name') {
  const used = new Set(subjects.map((s) => s.rapor_code).filter(Boolean));
  return subjects.map((s) => {
    if (s.rapor_code) return s.rapor_code;
    const base = autoCode(s[nameKey]); let code = base; let n = 2;
    while (used.has(code)) { code = `${base}${n}`; n += 1; }
    used.add(code);
    return code;
  });
}

async function brandingRow(conn) {
  const row = await one('SELECT school_name, short_name, address, logo_path FROM school_branding WHERE id=1', [], conn).catch(() => null);
  return row || { school_name: 'SMK SWASTA NILA HARAPAN', short_name: 'SMK SWASTA NILA HARAPAN', address: '', logo_path: null };
}

async function homeroomTeacherOf(classId, onDate, conn) {
  const d = onDate || new Date().toISOString().slice(0, 10);
  const row = await one(`SELECT tr.id, tr.full_name, tr.nip FROM class_homeroom_assignments h JOIN teacher_records tr ON tr.id=h.teacher_record_id
      WHERE h.class_id=? AND h.starts_on<=? AND (h.ends_on IS NULL OR h.ends_on>=?) ORDER BY h.starts_on DESC LIMIT 1`, [classId, d, d], conn)
    || await one('SELECT tr.id, tr.full_name, tr.nip FROM classes c JOIN teacher_records tr ON tr.id=c.homeroom_teacher_id WHERE c.id=?', [classId], conn);
  return row ? { id: Number(row.id), full_name: row.full_name, nip: row.nip || '' } : null;
}

// Ketidakhadiran rapor dihitung per HARI dari presensi per sesi yang sudah divalidasi:
// hari dengan minimal satu sesi hadir/terlambat = hadir; selain itu status terbanyak (seri: sakit > izin > alpa).
async function attendanceDays(classId, from, to, conn) {
  const out = new Map();
  if (!from || !to) return out;
  const rows = await query(`SELECT ar.student_record_id, DATE_FORMAT(ats.starts_at,'%Y-%m-%d') AS d, ar.status
    FROM attendance_records ar JOIN attendance_sessions ats ON ats.id=ar.session_id
    WHERE ats.class_id=? AND ats.attendance_type='student' AND ats.review_status='approved' AND ar.person_type='student'
      AND DATE(ats.starts_at) BETWEEN ? AND ?`, [classId, from, to], conn);
  const byKey = new Map();
  for (const r of rows) { const k = `${r.student_record_id}|${r.d}`; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(r.status); }
  for (const [k, list] of byKey) {
    const id = Number(k.split('|')[0]);
    const agg = out.get(id) || { sick: 0, permission: 0, absent: 0, present: 0 };
    if (list.some((s) => s === 'present' || s === 'late')) agg.present += 1;
    else {
      const c = { sick: 0, permission: 0, absent: 0 };
      list.forEach((s) => { if (c[s] !== undefined) c[s] += 1; });
      agg[['sick', 'permission', 'absent'].sort((a, b) => c[b] - c[a])[0]] += 1;
    }
    out.set(id, agg);
  }
  return out;
}

async function canAccessClass(user, classId) {
  if (can(user, 'erapor.verify') || can(user, 'academic.setup') || can(user, 'leadership.school.view')) return true;
  return can(user, 'attendance.homeroom.manage') && isHomeroomOf(classId, user);
}

const semesterValue = (sem, key, fallback) => (sem && sem[key] !== null && sem[key] !== undefined ? Number(sem[key]) : Number(fallback || 0));

// Data leger satu kelas-periode. verifiedOnly: hanya lembar terverifikasi Operator yang diisi nilainya.
async function legerData(classId, periodId, { verifiedOnly = true } = {}, conn) {
  const period = await semesterPeriod(periodId, conn);
  const cls = await one('SELECT c.id, c.name, c.grade_level, c.academic_year_id, y.starts_on, y.ends_on FROM classes c JOIN academic_years y ON y.id=c.academic_year_id WHERE c.id=?', [classId], conn);
  if (!cls) throw new HttpError(404, 'Kelas tidak ditemukan.', 'CLASS_NOT_FOUND');
  const subjects = await query(`SELECT s.id, s.code, s.name, ${SUBJECT_META_SQL}, sh.id AS sheet_id, sh.status
    FROM teaching_assignments ta JOIN subjects s ON s.id=ta.subject_id
    LEFT JOIN erapor_sheets sh ON sh.teaching_assignment_id=ta.id AND sh.period_id=?
    WHERE ta.class_id=? ORDER BY ${SUBJECT_ORDER_SQL}`, [periodId, classId], conn);
  const usable = new Set(subjects.filter((s) => s.sheet_id && (!verifiedOnly || s.status === 'verified')).map((s) => Number(s.sheet_id)));
  const ids = [...usable];
  const from = period.starts_on || cls.starts_on; const to = period.ends_on || cls.ends_on;
  const [results, roster, branding, days, semRows] = await Promise.all([
    ids.length ? query(`SELECT sheet_id, student_record_id, rapor_score FROM erapor_results WHERE sheet_id IN (${ids.map(() => '?').join(',')})`, ids, conn) : [],
    rosterOf(classId, conn), brandingRow(conn), attendanceDays(classId, from, to, conn),
    query('SELECT * FROM erapor_student_semester WHERE class_id=? AND period_id=?', [classId, periodId], conn),
  ]);
  const codes = legerCodes(subjects);
  const subjOut = subjects.map((s, i) => {
    const code = codes[i];
    return { id: Number(s.id), code, name: s.name, sheet_id: s.sheet_id ? Number(s.sheet_id) : null, status: s.status || null, rapor_group: s.rapor_group };
  });
  const ekskul = [];
  const semOf = new Map(semRows.map((r) => [Number(r.student_record_id), r]));
  semRows.forEach((r) => parseJson(r.extracurricular_json, []).forEach((e) => { if (e && e.name && !ekskul.includes(e.name)) ekskul.push(e.name); }));
  const students = roster.map((st) => {
    const sem = semOf.get(Number(st.student_record_id)); const d = days.get(Number(st.student_record_id)) || {};
    const ex = {}; parseJson(sem?.extracurricular_json, []).forEach((e) => { if (e && e.name) ex[e.name] = e.predicate || ''; });
    return {
      ...st,
      scores: subjOut.map((s) => {
        if (!s.sheet_id || !usable.has(s.sheet_id)) return null;
        const r = results.find((x) => Number(x.sheet_id) === s.sheet_id && Number(x.student_record_id) === Number(st.student_record_id));
        return r && r.rapor_score !== null ? Number(r.rapor_score) : null;
      }),
      sick: semesterValue(sem, 'sick_days', d.sick), permission: semesterValue(sem, 'permission_days', d.permission), absent: semesterValue(sem, 'absent_days', d.absent),
      extracurricular: ex,
    };
  });
  return {
    schoolName: branding.school_name, academicYear: period.academic_year, semester: period.semester, className: cls.name,
    subjects: subjOut, students, extracurriculars: ekskul, unverified: subjects.filter((s) => s.status !== 'verified').length, period, cls,
  };
}

// Rapor satu murid satu periode (struktur mengikuti PDF rapor resmi sekolah).
async function buildReport(studentId, periodId, { verifiedOnly = true } = {}) {
  const period = await semesterPeriod(periodId);
  const student = await one(`SELECT st.id, st.student_number, st.full_name, COALESCE(ap.nisn, ap2.nisn) AS nisn FROM student_records st
    LEFT JOIN applications a ON a.id=st.source_application_id LEFT JOIN applicants ap ON ap.id=a.applicant_id
    LEFT JOIN student_accounts sa ON sa.student_record_id=st.id LEFT JOIN applicants ap2 ON ap2.user_id=sa.user_id
    WHERE st.id=? LIMIT 1`, [studentId]);
  if (!student) throw new HttpError(404, 'Data murid tidak ditemukan.', 'STUDENT_NOT_FOUND');
  const cls = await one(`SELECT c.id, c.name, c.grade_level, y.starts_on, y.ends_on FROM student_class_enrollments e
    JOIN classes c ON c.id=e.class_id JOIN academic_years y ON y.id=c.academic_year_id
    WHERE e.student_record_id=? AND c.academic_year_id=? ORDER BY (e.status='active' AND e.ended_on IS NULL) DESC, e.enrolled_on DESC LIMIT 1`, [studentId, period.academic_year_id]);
  if (!cls) throw new HttpError(404, 'Murid tidak terdaftar pada kelas di tahun ajaran periode ini.', 'STUDENT_CLASS_NOT_FOUND');
  const rows = await query(`SELECT s.id AS subject_id, s.code, s.name, ${SUBJECT_META_SQL}, sh.status, sh.kktp, tr.full_name AS teacher_name,
      r.rapor_score, r.final_score, r.desc_achieved, r.desc_improve, r.knowledge_score, r.knowledge_predicate, r.skill_score, r.skill_predicate
    FROM teaching_assignments ta JOIN subjects s ON s.id=ta.subject_id JOIN teacher_records tr ON tr.id=ta.teacher_record_id
    LEFT JOIN erapor_sheets sh ON sh.teaching_assignment_id=ta.id AND sh.period_id=?
    LEFT JOIN erapor_results r ON r.sheet_id=sh.id AND r.student_record_id=?
    WHERE ta.class_id=? ORDER BY ${SUBJECT_ORDER_SQL}`, [periodId, studentId, cls.id]);
  const to = period.ends_on || cls.ends_on; const from = period.starts_on || cls.starts_on;
  const [sem, settings, branding, homeroom, days] = await Promise.all([
    one('SELECT * FROM erapor_student_semester WHERE student_record_id=? AND period_id=?', [studentId, periodId]),
    one('SELECT * FROM erapor_period_settings WHERE period_id=?', [periodId]),
    brandingRow(), homeroomTeacherOf(cls.id, to), attendanceDays(cls.id, from, to),
  ]);
  const groups = []; const pending = [];
  for (const r of rows) {
    const verified = r.status === 'verified';
    if (!verified) { pending.push({ name: r.name, status: r.status || 'none', status_label: r.status ? STATUS_LABEL[r.status] : 'Belum diisi' }); if (verifiedOnly) continue; }
    // Mapel yang tidak diikuti murid (mis. agama lain) tidak memiliki nilai sehingga tidak dicetak.
    if (verified && (r.rapor_score === null || r.rapor_score === undefined)) continue;
    let g = groups.find((x) => x.key === r.rapor_group);
    if (!g) { g = { key: r.rapor_group, label: GROUP_LABEL[r.rapor_group] || 'Mata Pelajaran', subjects: [] }; groups.push(g); }
    g.subjects.push({
      no: g.subjects.length + 1, subject_id: Number(r.subject_id), code: r.rapor_code || autoCode(r.name), name: r.name, teacher_name: r.teacher_name,
      score: r.rapor_score === null || r.rapor_score === undefined ? null : Number(r.rapor_score), final_score: r.final_score === null || r.final_score === undefined ? null : Number(r.final_score),
      kktp: r.kktp === null || r.kktp === undefined ? null : Number(r.kktp), verified,
      achieved: r.desc_achieved || '', improve: r.desc_improve || '',
      knowledge: r.knowledge_score === null || r.knowledge_score === undefined ? null : { score: Number(r.knowledge_score), predicate: r.knowledge_predicate || '' },
      skill: r.skill_score === null || r.skill_score === undefined ? null : { score: Number(r.skill_score), predicate: r.skill_predicate || '' },
    });
  }
  const scores = groups.flatMap((g) => g.subjects.map((s) => s.score)).filter((x) => x !== null);
  const d = days.get(Number(studentId)) || {};
  return {
    student: { id: Number(student.id), full_name: student.full_name, student_number: student.student_number || '', nisn: student.nisn || '' },
    class: { id: Number(cls.id), name: cls.name, grade_level: Number(cls.grade_level), fase: Number(cls.grade_level) <= 10 ? 'E' : 'F' },
    period: { id: Number(period.id), label: period.label, semester: Number(period.semester), academic_year: period.academic_year, status: period.status },
    school: { name: branding.school_name, short_name: branding.short_name, address: branding.address || '', logo_path: branding.logo_path || null },
    groups, pending, complete: pending.length === 0,
    average: scores.length ? round2(mean(scores)) : null,
    cocurricular: sem?.cocurricular_text || '',
    extracurricular: parseJson(sem?.extracurricular_json, []).filter((e) => e && e.name),
    attendance: {
      sick: semesterValue(sem, 'sick_days', d.sick), permission: semesterValue(sem, 'permission_days', d.permission), absent: semesterValue(sem, 'absent_days', d.absent),
      source: sem && (sem.sick_days !== null || sem.permission_days !== null || sem.absent_days !== null) ? 'wali_kelas' : 'presensi',
    },
    homeroom_note: sem?.homeroom_note || '',
    place: settings?.report_place || '', report_date: settings?.report_date || null,
    homeroom, principal: { name: settings?.principal_name || '', nip: settings?.principal_nip || '' },
  };
}


// ===== Data referensi =====
router.get('/periods', asyncHandler(async (req, res) => {
  const manage = can(req.user, 'academic.setup') || can(req.user, 'erapor.verify');
  const rows = await query(`SELECT p.id, p.academic_year_id, y.name AS academic_year, p.semester, p.label, p.status, p.starts_on, p.ends_on,
      p.task_weight AS slm_weight, p.exam_weight AS sas_weight
    FROM assessment_periods p JOIN academic_years y ON y.id=p.academic_year_id
    WHERE p.period_type='semester' ${manage ? '' : "AND p.status IN ('open','closed','locked')"}
    ORDER BY y.starts_on DESC, p.semester DESC`);
  res.json({ data: rows });
}));

router.get('/assignments/mine', requirePerm('grades.manage'), asyncHandler(async (req, res) => {
  const tid = await teacherIdOf(req.user.id);
  if (!tid) throw new HttpError(403, 'Akun guru belum terhubung ke data guru aktif.', 'TEACHER_PROFILE_REQUIRED');
  const periodId = Number(req.query.period_id || 0);
  const rows = await query(`SELECT ta.id AS teaching_assignment_id, c.id AS class_id, c.name AS class_name, c.grade_level, y.name AS academic_year, c.academic_year_id,
      s.code AS subject_code, s.name AS subject_name,
      (SELECT COUNT(*) FROM student_class_enrollments e WHERE e.class_id=c.id AND e.status='active' AND e.ended_on IS NULL) AS student_count,
      sh.id AS sheet_id, sh.status AS sheet_status, sh.review_reason, sh.updated_at AS sheet_updated_at, sh.input_mode, sh.attachment_name
    FROM teaching_assignments ta JOIN classes c ON c.id=ta.class_id JOIN academic_years y ON y.id=c.academic_year_id JOIN subjects s ON s.id=ta.subject_id
    LEFT JOIN erapor_sheets sh ON sh.teaching_assignment_id=ta.id AND sh.period_id=?
    WHERE ta.teacher_record_id=? AND c.is_active=1 ORDER BY y.starts_on DESC, c.grade_level, c.name, s.name`, [periodId, tid]);
  res.json({ data: rows.map((r) => ({ ...r, student_count: Number(r.student_count), sheet_status_label: r.sheet_status ? STATUS_LABEL[r.sheet_status] : 'Belum diisi' })) });
}));

// ===== Lembar milik guru =====
router.get('/sheet', requirePerm('grades.manage'), asyncHandler(async (req, res) => {
  const periodId = Number(req.query.period_id); const assignmentId = Number(req.query.assignment_id);
  if (!periodId || !assignmentId) throw new HttpError(422, 'Periode dan penugasan wajib dipilih.', 'VALIDATION_ERROR');
  const period = await semesterPeriod(periodId);
  const assignment = await assignmentInfo(assignmentId);
  if (!assignment) throw new HttpError(404, 'Penugasan mengajar tidak ditemukan.', 'ASSIGNMENT_NOT_FOUND');
  await assertOwner(assignment, req.user);
  if (Number(period.academic_year_id) !== Number(assignment.academic_year_id)) throw new HttpError(409, 'Periode rapor dan tahun ajaran kelas tidak cocok.', 'ACADEMIC_YEAR_MISMATCH');
  const existing = await one('SELECT id FROM erapor_sheets WHERE period_id=? AND teaching_assignment_id=?', [periodId, assignmentId]);
  if (existing) return res.json({ data: await loadSheetBundle(existing.id) });
  const roster = await rosterOf(assignment.class_id);
  res.json({ data: {
    sheet: { id: null, status: 'draft', status_label: 'Belum disimpan', kktp: 75, slm_weight: Number(period.task_weight), sas_weight: Number(period.exam_weight), version_no: 1 },
    assignment, period, objectives: [], scores: [], results: [], roster, logs: [],
  } });
}));

const saveSchema = z.object({
  period_id: z.coerce.number().int().positive(),
  teaching_assignment_id: z.coerce.number().int().positive(),
  kktp: z.coerce.number().min(0).max(100),
  slm_weight: z.coerce.number().min(0).max(100),
  sas_weight: z.coerce.number().min(0).max(100),
  objectives: z.array(z.object({
    code: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9._-]+$/, 'Kode TP hanya huruf, angka, titik, garis bawah atau minus.'),
    description: z.string().trim().min(5).max(500),
  })).min(1, 'Minimal satu Tujuan Pembelajaran (TP).').max(20),
  scores: z.array(z.object({
    student_record_id: z.coerce.number().int().positive(),
    component: z.enum(['slm', 'sas_nontes', 'sas_tes']),
    objective_code: z.string().trim().max(20).optional().default(''),
    score: z.number().min(0).max(100).nullable(),
  })).max(20000),
  descriptions: z.array(z.object({
    student_record_id: z.coerce.number().int().positive(),
    desc_achieved: z.string().trim().max(1000).optional().default(''),
    desc_improve: z.string().trim().max(1000).optional().default(''),
    edited: z.boolean().optional().default(false),
  })).max(2000).optional().default([]),
}).refine((v) => Math.round((v.slm_weight + v.sas_weight) * 100) / 100 === 100, { message: 'Bobot Sumatif Lingkup Materi dan Sumatif Akhir Semester harus berjumlah 100%.', path: ['sas_weight'] })
  .refine((v) => new Set(v.objectives.map((o) => o.code.toUpperCase())).size === v.objectives.length, { message: 'Kode TP tidak boleh ganda.', path: ['objectives'] });

router.put('/sheet', requirePerm('grades.manage'), validate(saveSchema), asyncHandler(async (req, res) => {
  const v = req.valid;
  const period = await semesterPeriod(v.period_id);
  if (period.status !== 'open') throw new HttpError(409, 'Periode rapor tidak sedang dibuka untuk input nilai.', 'PERIOD_CLOSED');
  const assignment = await assignmentInfo(v.teaching_assignment_id);
  if (!assignment) throw new HttpError(404, 'Penugasan mengajar tidak ditemukan.', 'ASSIGNMENT_NOT_FOUND');
  await assertOwner(assignment, req.user);
  if (Number(period.academic_year_id) !== Number(assignment.academic_year_id)) throw new HttpError(409, 'Periode rapor dan tahun ajaran kelas tidak cocok.', 'ACADEMIC_YEAR_MISMATCH');
  const sheetId = await withTransaction(async (conn) => {
    const roster = await rosterOf(assignment.class_id, conn);
    const rosterIds = new Set(roster.map((r) => Number(r.student_record_id)));
    if (!rosterIds.size) throw new HttpError(409, 'Kelas belum memiliki murid aktif.', 'EMPTY_ROSTER');
    const outsider = v.scores.find((s) => !rosterIds.has(Number(s.student_record_id))) || v.descriptions.find((d) => !rosterIds.has(Number(d.student_record_id)));
    if (outsider) throw new HttpError(422, 'Sebagian murid tidak termasuk roster aktif kelas ini.', 'STUDENT_NOT_IN_CLASS');
    let sheet = await one('SELECT * FROM erapor_sheets WHERE period_id=? AND teaching_assignment_id=? FOR UPDATE', [v.period_id, v.teaching_assignment_id], conn);
    if (sheet && !['draft', 'returned'].includes(sheet.status)) throw new HttpError(409, 'Lembar nilai sudah dikirim/diverifikasi. Minta Operator mengembalikan lembar bila perlu koreksi.', 'SHEET_LOCKED');
    if (!sheet) {
      const ins = await query('INSERT INTO erapor_sheets (period_id, teaching_assignment_id, kktp, slm_weight, sas_weight, status, created_by) VALUES (?,?,?,?,?,\'draft\',?)',
        [v.period_id, v.teaching_assignment_id, v.kktp, v.slm_weight, v.sas_weight, req.user.id], conn);
      sheet = { id: ins.insertId, status: 'draft' };
      await logSheet(sheet.id, 'created', req.user.id, null, conn);
    } else {
      await query("UPDATE erapor_sheets SET kktp=?, slm_weight=?, sas_weight=?, input_mode='editor' WHERE id=?", [v.kktp, v.slm_weight, v.sas_weight, sheet.id], conn);
      if (sheet.input_mode === 'import') {
        // Beralih dari hasil impor Daftar Nilai ke editor TP: nilai impor dibersihkan agar tidak tercampur.
        await query(`UPDATE erapor_results SET knowledge_score=NULL, knowledge_predicate=NULL, knowledge_desc=NULL, skill_score=NULL,
          skill_predicate=NULL, skill_desc=NULL, desc_edited=0 WHERE sheet_id=?`, [sheet.id], conn);
        await logSheet(sheet.id, 'mode_editor', req.user.id, 'Beralih dari impor Daftar Nilai ke editor TP.', conn);
      }
    }
    // Sinkronisasi TP berdasarkan kode. TP yang dihapus guru ikut menghapus nilai TP tersebut (masih draf).
    const current = await query('SELECT id, code FROM erapor_objectives WHERE sheet_id=?', [sheet.id], conn);
    const byCode = new Map(current.map((o) => [o.code.toUpperCase(), o]));
    const keep = new Set();
    for (let i = 0; i < v.objectives.length; i += 1) {
      const o = v.objectives[i]; const key = o.code.toUpperCase();
      if (byCode.has(key)) {
        await query('UPDATE erapor_objectives SET code=?, description=?, sort_order=? WHERE id=?', [o.code, o.description, i, byCode.get(key).id], conn);
        keep.add(Number(byCode.get(key).id));
      } else {
        const ins = await query('INSERT INTO erapor_objectives (sheet_id, code, description, sort_order) VALUES (?,?,?,?)', [sheet.id, o.code, o.description, i], conn);
        byCode.set(key, { id: ins.insertId, code: o.code }); keep.add(Number(ins.insertId));
      }
    }
    for (const o of current) {
      if (!keep.has(Number(o.id))) {
        await query("DELETE FROM erapor_scores WHERE sheet_id=? AND component='slm' AND objective_key=?", [sheet.id, o.id], conn);
        await query('DELETE FROM erapor_objectives WHERE id=?', [o.id], conn);
      }
    }
    for (const s of v.scores) {
      let key = 0;
      if (s.component === 'slm') {
        const obj = byCode.get(String(s.objective_code || '').toUpperCase());
        if (!obj) throw new HttpError(422, `Kode TP "${s.objective_code}" pada nilai tidak dikenal.`, 'OBJECTIVE_UNKNOWN');
        key = Number(obj.id);
      }
      await query(`INSERT INTO erapor_scores (sheet_id, student_record_id, component, objective_key, score, updated_by) VALUES (?,?,?,?,?,?)
        ON DUPLICATE KEY UPDATE score=VALUES(score), updated_by=VALUES(updated_by)`, [sheet.id, s.student_record_id, s.component, key, s.score, req.user.id], conn);
    }
    await recomputeResults(sheet.id, v.descriptions, conn);
    if (sheet.status === 'returned') await query("UPDATE erapor_sheets SET status='draft' WHERE id=?", [sheet.id], conn);
    await audit(req, 'erapor.sheet_saved', 'erapor_sheet', sheet.id, { class_id: assignment.class_id, subject_id: assignment.subject_id, score_rows: v.scores.length }, conn);
    return sheet.id;
  });
  res.json({ message: 'Lembar nilai rapor tersimpan sebagai draf.', data: await loadSheetBundle(sheetId) });
}));

async function recomputeResults(sheetId, descriptions, conn) {
  const sheet = await one('SELECT * FROM erapor_sheets WHERE id=?', [sheetId], conn);
  const assignment = await assignmentInfo(sheet.teaching_assignment_id, conn);
  const [objectives, scores, previous, roster] = await Promise.all([
    query('SELECT id, code, description, sort_order FROM erapor_objectives WHERE sheet_id=? ORDER BY sort_order, id', [sheetId], conn),
    query('SELECT student_record_id, component, objective_key, score FROM erapor_scores WHERE sheet_id=?', [sheetId], conn),
    query('SELECT * FROM erapor_results WHERE sheet_id=?', [sheetId], conn),
    rosterOf(assignment.class_id, conn),
  ]);
  for (const st of roster) {
    const own = scores.filter((s) => Number(s.student_record_id) === Number(st.student_record_id));
    const r = computeResult({ objectives, scores: own, kktp: sheet.kktp, slmWeight: sheet.slm_weight, sasWeight: sheet.sas_weight });
    const prev = previous.find((p) => Number(p.student_record_id) === Number(st.student_record_id));
    const custom = (descriptions || []).find((d) => Number(d.student_record_id) === Number(st.student_record_id));
    let achieved = r.desc_achieved; let improve = r.desc_improve; let edited = 0;
    if (custom && custom.edited) { achieved = custom.desc_achieved || null; improve = custom.desc_improve || null; edited = 1; }
    else if (!custom && prev && Number(prev.desc_edited)) { achieved = prev.desc_achieved; improve = prev.desc_improve; edited = 1; }
    await query(`INSERT INTO erapor_results (sheet_id, student_record_id, slm_average, sas_score, final_score, rapor_score, desc_achieved, desc_improve, desc_edited)
      VALUES (?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE slm_average=VALUES(slm_average), sas_score=VALUES(sas_score), final_score=VALUES(final_score),
      rapor_score=VALUES(rapor_score), desc_achieved=VALUES(desc_achieved), desc_improve=VALUES(desc_improve), desc_edited=VALUES(desc_edited)`,
    [sheetId, st.student_record_id, r.slm_average, r.sas_score, r.final_score, r.rapor_score, achieved, improve, edited], conn);
  }
}

router.post('/sheets/:id(\\d+)/submit', requirePerm('grades.manage'), asyncHandler(async (req, res) => {
  const bundle = await loadSheetBundle(Number(req.params.id));
  await assertOwner(bundle.assignment, req.user);
  if (bundle.period.status !== 'open') throw new HttpError(409, 'Periode rapor sudah ditutup.', 'PERIOD_CLOSED');
  if (!['draft', 'returned'].includes(bundle.sheet.status)) throw new HttpError(409, 'Lembar ini sudah dikirim atau diverifikasi.', 'INVALID_SHEET_STATUS');
  const missing = [];
  if (bundle.sheet.input_mode === 'import') {
    for (const st of bundle.roster) {
      const r = bundle.results.find((x) => Number(x.student_record_id) === Number(st.student_record_id));
      if (!r || r.final_score === null || r.final_score === undefined) missing.push({ student: st.full_name, tp: [], sas: false, import: true });
    }
    if (missing.length) throw new HttpError(422, `Nilai Daftar Nilai belum lengkap untuk ${missing.length} murid. Lengkapi berkas lalu impor ulang.`, 'GRADES_INCOMPLETE', { missing: missing.slice(0, 50) });
  } else if (!bundle.objectives.length) throw new HttpError(422, 'Tambahkan minimal satu Tujuan Pembelajaran.', 'OBJECTIVES_REQUIRED');
  for (const st of bundle.sheet.input_mode === 'import' ? [] : bundle.roster) {
    const own = bundle.scores.filter((s) => Number(s.student_record_id) === Number(st.student_record_id) && s.score !== null);
    const lackTp = bundle.objectives.filter((o) => !own.some((s) => s.component === 'slm' && Number(s.objective_key) === Number(o.id))).map((o) => o.code);
    const hasSas = own.some((s) => s.component === 'sas_nontes' || s.component === 'sas_tes');
    if (lackTp.length || !hasSas) missing.push({ student: st.full_name, tp: lackTp, sas: !hasSas });
  }
  if (missing.length) {
    throw new HttpError(422, `Nilai belum lengkap untuk ${missing.length} murid. Setiap murid wajib memiliki nilai seluruh TP dan minimal satu nilai Sumatif Akhir Semester.`, 'GRADES_INCOMPLETE', { missing: missing.slice(0, 50) });
  }
  await withTransaction(async (conn) => {
    await query("UPDATE erapor_sheets SET status='submitted', submitted_by=?, submitted_at=NOW(), verified_by=NULL, verified_at=NULL, review_reason=NULL WHERE id=?", [req.user.id, bundle.sheet.id], conn);
    await logSheet(bundle.sheet.id, 'submitted', req.user.id, null, conn);
    await audit(req, 'erapor.sheet_submitted', 'erapor_sheet', bundle.sheet.id, { class_id: bundle.assignment.class_id, subject_id: bundle.assignment.subject_id }, conn);
    await notifyAdmins('operator', 'erapor_submitted', 'Nilai rapor menunggu verifikasi',
      `${bundle.assignment.teacher_name} mengirim nilai ${bundle.assignment.subject_name} kelas ${bundle.assignment.class_name} (${bundle.period.label}). Periksa output lalu verifikasi atau kembalikan.`,
      `/dashboard/verifikasi-nilai?sheet=${bundle.sheet.id}`, conn, { action: 'Periksa nilai' });
  });
  res.json({ message: 'Lembar nilai dikirim ke Operator untuk diverifikasi. Anda akan menerima notifikasi hasil pemeriksaan.' });
}));

// ===== Detail lembar (guru pemilik, wali kelas, operator) =====
router.get('/sheets/:id(\\d+)', asyncHandler(async (req, res) => {
  const bundle = await loadSheetBundle(Number(req.params.id));
  if (!(await canViewSheet(bundle, req.user))) throw new HttpError(403, 'Anda tidak berhak melihat lembar nilai ini.', 'FORBIDDEN');
  res.json({ data: bundle });
}));

// ===== Operator: antrean verifikasi =====
router.get('/verification', requirePerm('erapor.verify'), asyncHandler(async (req, res) => {
  const periodId = Number(req.query.period_id || 0);
  if (!periodId) return res.json({ data: { sheets: [], missing: [], summary: {} } });
  await semesterPeriod(periodId);
  const status = String(req.query.status || '');
  const params = [periodId]; let where = 'sh.period_id=?';
  if (['draft', 'submitted', 'returned', 'verified'].includes(status)) { where += ' AND sh.status=?'; params.push(status); }
  if (Number(req.query.class_id)) { where += ' AND ta.class_id=?'; params.push(Number(req.query.class_id)); }
  const sheets = await query(`SELECT sh.id, sh.status, sh.kktp, sh.input_mode, sh.attachment_name, sh.import_file_name, sh.submitted_at, sh.verified_at, sh.review_reason, sh.export_count, sh.last_exported_at, sh.updated_at,
      c.id AS class_id, c.name AS class_name, s.code AS subject_code, s.name AS subject_name, tr.full_name AS teacher_name,
      (SELECT COUNT(*) FROM erapor_results r WHERE r.sheet_id=sh.id) AS student_count,
      (SELECT ROUND(AVG(r.final_score),2) FROM erapor_results r WHERE r.sheet_id=sh.id) AS average_score,
      (SELECT COUNT(*) FROM erapor_results r WHERE r.sheet_id=sh.id AND r.final_score < sh.kktp) AS below_kktp
    FROM erapor_sheets sh JOIN teaching_assignments ta ON ta.id=sh.teaching_assignment_id JOIN classes c ON c.id=ta.class_id
    JOIN subjects s ON s.id=ta.subject_id JOIN teacher_records tr ON tr.id=ta.teacher_record_id
    WHERE ${where} ORDER BY FIELD(sh.status,'submitted','returned','draft','verified'), c.grade_level, c.name, s.name`, params);
  const missing = await query(`SELECT ta.id AS teaching_assignment_id, c.id AS class_id, c.name AS class_name, s.name AS subject_name, tr.full_name AS teacher_name
    FROM teaching_assignments ta JOIN classes c ON c.id=ta.class_id JOIN subjects s ON s.id=ta.subject_id JOIN teacher_records tr ON tr.id=ta.teacher_record_id
    JOIN assessment_periods p ON p.id=? AND p.academic_year_id=c.academic_year_id
    WHERE c.is_active=1 AND NOT EXISTS (SELECT 1 FROM erapor_sheets x WHERE x.teaching_assignment_id=ta.id AND x.period_id=p.id)
    ORDER BY c.grade_level, c.name, s.name`, [periodId]);
  const summaryRows = await query('SELECT status, COUNT(*) AS n FROM erapor_sheets WHERE period_id=? GROUP BY status', [periodId]);
  const summary = Object.fromEntries(summaryRows.map((r) => [r.status, Number(r.n)]));
  summary.not_started = missing.length;
  res.json({ data: { sheets: sheets.map((x) => ({ ...x, status_label: STATUS_LABEL[x.status], student_count: Number(x.student_count), below_kktp: Number(x.below_kktp) })), missing, summary } });
}));

router.post('/sheets/:id(\\d+)/review', requirePerm('erapor.verify'), validate(z.object({ action: z.enum(['verify', 'return']), reason: z.string().trim().max(1000).optional().default('') })), asyncHandler(async (req, res) => {
  const bundle = await loadSheetBundle(Number(req.params.id));
  const { action, reason } = req.valid;
  if (action === 'return' && reason.length < 5) throw new HttpError(422, 'Alasan pengembalian minimal 5 karakter.', 'REASON_REQUIRED');
  if (action === 'verify' && bundle.sheet.status !== 'submitted') throw new HttpError(409, 'Hanya lembar berstatus menunggu verifikasi yang dapat diverifikasi.', 'INVALID_SHEET_STATUS');
  if (action === 'return' && !['submitted', 'verified'].includes(bundle.sheet.status)) throw new HttpError(409, 'Lembar belum dikirim guru.', 'INVALID_SHEET_STATUS');
  await withTransaction(async (conn) => {
    if (action === 'verify') {
      await query("UPDATE erapor_sheets SET status='verified', verified_by=?, verified_at=NOW(), review_reason=NULL WHERE id=?", [req.user.id, bundle.sheet.id], conn);
    } else {
      await query("UPDATE erapor_sheets SET status='returned', verified_by=NULL, verified_at=NULL, review_reason=?, version_no=version_no+1 WHERE id=?", [reason, bundle.sheet.id], conn);
    }
    await logSheet(bundle.sheet.id, action === 'verify' ? 'verified' : 'returned', req.user.id, reason || null, conn);
    await audit(req, `erapor.sheet_${action}`, 'erapor_sheet', bundle.sheet.id, { reason: reason || null, previous_status: bundle.sheet.status }, conn);
    const label = `${bundle.assignment.subject_name} · ${bundle.assignment.class_name}`;
    if (action === 'verify') {
      await notifyTeacherRecord(bundle.assignment.teacher_record_id, 'erapor_verified', 'Nilai rapor terverifikasi',
        `Lembar nilai ${label} (${bundle.period.label}) telah diverifikasi Operator dan siap diekspor ke e-Rapor.`, '/dashboard/nilai', conn, { action: 'Lihat lembar nilai' });
      await notifyClassStudents(bundle.assignment.class_id, 'erapor_published_student', 'Nilai rapor baru tersedia',
        `Nilai ${bundle.assignment.subject_name} ${bundle.period.label} sudah dapat dilihat pada Monitoring Nilai.`, '/dashboard/monitoring-nilai', conn, { action: 'Lihat nilai' });
    } else {
      await notifyTeacherRecord(bundle.assignment.teacher_record_id, 'erapor_returned', 'Nilai rapor dikembalikan',
        `Lembar nilai ${label} dikembalikan Operator: ${reason}`, '/dashboard/nilai', conn, { action: 'Perbaiki nilai' });
    }
  });
  res.json({ message: action === 'verify' ? 'Lembar nilai diverifikasi. Data siap diekspor dan tampil pada monitoring murid.' : 'Lembar nilai dikembalikan kepada guru beserta alasannya.' });
}));

// ===== Ekspor e-Rapor =====
function exportRowsForBundle(bundle) {
  const resultOf = (id) => bundle.results.find((r) => Number(r.student_record_id) === Number(id)) || {};
  const scoreOf = (id, comp, key = 0) => {
    const s = bundle.scores.find((x) => Number(x.student_record_id) === Number(id) && x.component === comp && Number(x.objective_key) === Number(key));
    return s && s.score !== null ? Number(s.score) : null;
  };
  return bundle.roster.map((st, i) => {
    const r = resultOf(st.student_record_id);
    return {
      no: i + 1, nis: st.student_number || '', nisn: st.nisn || '', nama: st.full_name, kelas: bundle.assignment.class_name,
      mapel: bundle.assignment.subject_name, kode_mapel: bundle.assignment.subject_code,
      tp: bundle.objectives.map((o) => scoreOf(st.student_record_id, 'slm', o.id)),
      slm: r.slm_average === undefined || r.slm_average === null ? null : Number(r.slm_average),
      sas_nontes: scoreOf(st.student_record_id, 'sas_nontes'), sas_tes: scoreOf(st.student_record_id, 'sas_tes'),
      sas: r.sas_score === undefined || r.sas_score === null ? null : Number(r.sas_score),
      nilai_akhir: r.rapor_score === undefined || r.rapor_score === null ? null : Number(r.rapor_score),
      nilai_desimal: r.final_score === undefined || r.final_score === null ? null : Number(r.final_score),
      capaian_tercapai: r.desc_achieved || '', capaian_peningkatan: r.desc_improve || '',
      kkm: Number(bundle.sheet.kktp),
      p_angka: r.knowledge_score === undefined || r.knowledge_score === null ? null : Number(r.knowledge_score), p_predikat: r.knowledge_predicate || '', p_deskripsi: r.knowledge_desc || '',
      k_angka: r.skill_score === undefined || r.skill_score === null ? null : Number(r.skill_score), k_predikat: r.skill_predicate || '', k_deskripsi: r.skill_desc || '',
    };
  });
}

function sheetWorksheets(bundle, prefix = '') {
  const rows = exportRowsForBundle(bundle);
  const main = [['No', 'NIS', 'NISN', 'Nama Peserta Didik', 'Nilai Akhir', 'Capaian Kompetensi (Tercapai Optimal)', 'Capaian Kompetensi (Perlu Peningkatan)'],
    ...rows.map((r) => [r.no, r.nis, r.nisn, r.nama, r.nilai_akhir, r.capaian_tercapai, r.capaian_peningkatan])];
  const detail = [['No', 'NIS', 'Nama Peserta Didik', ...bundle.objectives.map((o) => `S-LM ${o.code}`), 'Rata-rata S-LM', 'SAS Non-Tes', 'SAS Tes', 'Nilai SAS', 'Nilai Akhir (desimal)', 'Nilai Rapor'],
    ...rows.map((r) => [r.no, r.nis, r.nama, ...r.tp, r.slm, r.sas_nontes, r.sas_tes, r.sas, r.nilai_desimal, r.nilai_akhir])];
  const tp = [['Kode TP', 'Deskripsi Tujuan Pembelajaran'], ...bundle.objectives.map((o) => [o.code, o.description])];
  const name = (s) => `${prefix}${s}`.slice(0, 31);
  if (bundle.sheet.input_mode === 'import') {
    const dn = [['No', 'NIS', 'NISN', 'Nama Peserta Didik', 'KKM', 'Pengetahuan Angka', 'Pengetahuan Predikat', 'Pengetahuan Deskripsi', 'Keterampilan Angka', 'Keterampilan Predikat', 'Keterampilan Deskripsi', 'Nilai Akhir'],
      ...rows.map((r) => [r.no, r.nis, r.nisn, r.nama, r.kkm, r.p_angka, r.p_predikat, r.p_deskripsi, r.k_angka, r.k_predikat, r.k_deskripsi, r.nilai_akhir])];
    return [
      { name: name(prefix ? 'Nilai' : 'Nilai Akhir e-Rapor'), rows: main, widths: [5, 12, 14, 32, 11, 60, 60] },
      { name: name(prefix ? 'Daftar Nilai' : 'Daftar Nilai (P & K)'), rows: dn, widths: [5, 12, 14, 32, 7, 11, 11, 50, 11, 11, 50, 11] },
    ];
  }
  return [
    { name: name(prefix ? 'Nilai' : 'Nilai Akhir e-Rapor'), rows: main, widths: [5, 12, 14, 32, 11, 60, 60] },
    { name: name(prefix ? 'Rincian' : 'Rincian Komponen'), rows: detail, widths: [5, 12, 32, ...bundle.objectives.map(() => 10), 13, 12, 10, 10, 18, 11] },
    { name: name(prefix ? 'TP' : 'Tujuan Pembelajaran'), rows: tp, widths: [10, 90] },
  ];
}

const safeFile = (s) => String(s || '').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'nilai';

async function markExported(sheetIds, req) {
  if (!sheetIds.length) return;
  await query(`UPDATE erapor_sheets SET export_count=export_count+1, last_exported_at=NOW() WHERE id IN (${sheetIds.map(() => '?').join(',')})`, sheetIds);
  for (const id of sheetIds) await logSheet(id, 'exported', req.user.id, `Format ${req.query.format === 'csv' ? 'CSV' : 'XLSX'}`);
}

router.get('/sheets/:id(\\d+)/export', requirePerm('erapor.verify'), asyncHandler(async (req, res) => {
  const bundle = await loadSheetBundle(Number(req.params.id));
  if (bundle.sheet.status !== 'verified') throw new HttpError(409, 'Hanya lembar nilai yang sudah diverifikasi yang dapat diekspor.', 'SHEET_NOT_VERIFIED');
  const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
  const base = safeFile(`erapor-${bundle.assignment.class_name}-${bundle.assignment.subject_code}-${bundle.period.academic_year}-S${bundle.period.semester}`);
  await markExported([bundle.sheet.id], req);
  await audit(req, 'erapor.export', 'erapor_sheet', bundle.sheet.id, { format });
  if (format === 'csv') {
    const rows = exportRowsForBundle(bundle);
    res.set('Content-Disposition', `attachment; filename="${base}.csv"`);
    return res.type('text/csv').send(toCsv([
      { label: 'No', key: 'no' }, { label: 'NIS', key: 'nis' }, { label: 'NISN', key: 'nisn' }, { label: 'Nama Peserta Didik', key: 'nama' },
      { label: 'Nilai Akhir', key: 'nilai_akhir' }, { label: 'Capaian Kompetensi (Tercapai Optimal)', key: 'capaian_tercapai' },
      { label: 'Capaian Kompetensi (Perlu Peningkatan)', key: 'capaian_peningkatan' }], rows));
  }
  res.set('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(buildXlsx(sheetWorksheets(bundle)));
}));

router.get('/export', requirePerm('erapor.verify'), asyncHandler(async (req, res) => {
  const periodId = Number(req.query.period_id); const classId = Number(req.query.class_id);
  if (!periodId || !classId) throw new HttpError(422, 'Pilih periode rapor dan kelas untuk ekspor.', 'VALIDATION_ERROR');
  const period = await semesterPeriod(periodId);
  const cls = await one('SELECT id, name FROM classes WHERE id=?', [classId]);
  if (!cls) throw new HttpError(404, 'Kelas tidak ditemukan.', 'CLASS_NOT_FOUND');
  const ids = await query(`SELECT sh.id FROM erapor_sheets sh JOIN teaching_assignments ta ON ta.id=sh.teaching_assignment_id JOIN subjects s ON s.id=ta.subject_id
    WHERE sh.period_id=? AND ta.class_id=? AND sh.status='verified' ORDER BY s.name`, [periodId, classId]);
  if (!ids.length) throw new HttpError(409, 'Belum ada lembar nilai terverifikasi untuk kelas ini.', 'NOTHING_TO_EXPORT');
  const bundles = [];
  for (const r of ids) bundles.push(await loadSheetBundle(r.id));
  const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
  const base = safeFile(`erapor-${cls.name}-${period.academic_year}-S${period.semester}`);
  await markExported(bundles.map((b) => b.sheet.id), req);
  await audit(req, 'erapor.export_class', 'class', classId, { period_id: periodId, sheets: bundles.length, format });
  if (format === 'csv') {
    const rows = bundles.flatMap((b) => exportRowsForBundle(b));
    res.set('Content-Disposition', `attachment; filename="${base}.csv"`);
    return res.type('text/csv').send(toCsv([
      { label: 'Kelas', key: 'kelas' }, { label: 'Kode Mapel', key: 'kode_mapel' }, { label: 'Mata Pelajaran', key: 'mapel' },
      { label: 'NIS', key: 'nis' }, { label: 'NISN', key: 'nisn' }, { label: 'Nama Peserta Didik', key: 'nama' }, { label: 'Nilai Akhir', key: 'nilai_akhir' },
      { label: 'Capaian Kompetensi (Tercapai Optimal)', key: 'capaian_tercapai' }, { label: 'Capaian Kompetensi (Perlu Peningkatan)', key: 'capaian_peningkatan' }], rows));
  }
  // Leger resmi (format f_leger) + satu worksheet e-Rapor per mata pelajaran.
  const lg = await legerData(classId, periodId, { verifiedOnly: true });
  const sheets = [{ name: 'Leger Kelas', ...formats.legerSheet(lg) }];
  for (const b of bundles) {
    const main = sheetWorksheets(b)[0];
    sheets.push({ ...main, name: safeFile(b.assignment.subject_code || b.assignment.subject_name).slice(0, 31) });
  }
  res.set('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(buildXlsx(sheets));
}));

// ===== Wali kelas: leger & kelengkapan =====
router.get('/homeroom/classes', requirePerm('attendance.homeroom.manage'), asyncHandler(async (req, res) => {
  const tid = await teacherIdOf(req.user.id);
  if (!tid) return res.json({ data: [] });
  const rows = await query(`SELECT DISTINCT c.id, c.name, c.grade_level, y.name AS academic_year, c.academic_year_id FROM classes c
    JOIN academic_years y ON y.id=c.academic_year_id LEFT JOIN class_homeroom_assignments h ON h.class_id=c.id
    WHERE c.is_active=1 AND (c.homeroom_teacher_id=? OR (h.teacher_record_id=? AND h.starts_on<=CURDATE() AND (h.ends_on IS NULL OR h.ends_on>=CURDATE())))
    ORDER BY c.grade_level, c.name`, [tid, tid]);
  res.json({ data: rows });
}));

router.get('/homeroom/:classId(\\d+)/:periodId(\\d+)', asyncHandler(async (req, res) => {
  const classId = Number(req.params.classId); const periodId = Number(req.params.periodId);
  const allowed = can(req.user, 'erapor.verify') || can(req.user, 'academic.setup') || (can(req.user, 'attendance.homeroom.manage') && await isHomeroomOf(classId, req.user));
  if (!allowed) throw new HttpError(403, 'Kelas ini bukan tanggung jawab wali kelas akun Anda.', 'HOMEROOM_FORBIDDEN');
  const period = await semesterPeriod(periodId);
  const cls = await one('SELECT c.id, c.name, c.grade_level, y.starts_on, y.ends_on FROM classes c JOIN academic_years y ON y.id=c.academic_year_id WHERE c.id=?', [classId]);
  if (!cls) throw new HttpError(404, 'Kelas tidak ditemukan.', 'CLASS_NOT_FOUND');
  const subjects = await query(`SELECT ta.id AS teaching_assignment_id, s.id AS subject_id, s.code AS subject_code, s.name AS subject_name, ${SUBJECT_META_SQL}, tr.full_name AS teacher_name, sh.id AS sheet_id, sh.status, sh.kktp, sh.input_mode
    FROM teaching_assignments ta JOIN subjects s ON s.id=ta.subject_id JOIN teacher_records tr ON tr.id=ta.teacher_record_id
    LEFT JOIN erapor_sheets sh ON sh.teaching_assignment_id=ta.id AND sh.period_id=? WHERE ta.class_id=? ORDER BY ${SUBJECT_ORDER_SQL}`, [periodId, classId]);
  const roster = await rosterOf(classId);
  const sheetIds = subjects.filter((s) => s.sheet_id).map((s) => Number(s.sheet_id));
  const results = sheetIds.length ? await query(`SELECT sheet_id, student_record_id, rapor_score, final_score FROM erapor_results WHERE sheet_id IN (${sheetIds.map(() => '?').join(',')})`, sheetIds) : [];
  const from = period.starts_on || cls.starts_on; const to = period.ends_on || cls.ends_on;
  const attendance = await query(`SELECT ar.student_record_id,
      SUM(ar.status='sick') AS sick, SUM(ar.status='permission') AS permission, SUM(ar.status='absent') AS absent, SUM(ar.status IN ('present','late')) AS present
    FROM attendance_records ar JOIN attendance_sessions ats ON ats.id=ar.session_id
    WHERE ats.class_id=? AND ats.attendance_type='student' AND ats.review_status='approved' AND ar.person_type='student'
      AND DATE(ats.starts_at) BETWEEN ? AND ? GROUP BY ar.student_record_id`, [classId, from, to]);
  const [semesterRows, days, settings, ekskulOptions, homeroom] = await Promise.all([
    query('SELECT * FROM erapor_student_semester WHERE class_id=? AND period_id=?', [classId, periodId]),
    attendanceDays(classId, from, to),
    one('SELECT * FROM erapor_period_settings WHERE period_id=?', [periodId]),
    query("SELECT title FROM school_extracurriculars WHERE status='published' ORDER BY title").catch(() => []),
    homeroomTeacherOf(classId, to),
  ]);
  res.json({ data: {
    period, class: cls, settings: settings || null, homeroom, extracurricular_options: ekskulOptions.map((x) => x.title),
    can_edit_semester: period.status !== 'locked',
    subjects: (() => { const codes = legerCodes(subjects, 'subject_name'); return subjects.map((s, i) => ({ ...s, leger_code: codes[i], status_label: s.status ? STATUS_LABEL[s.status] : 'Belum diisi' })); })(),
    students: roster.map((st) => {
      const a = attendance.find((x) => Number(x.student_record_id) === Number(st.student_record_id)) || {};
      const sem = semesterRows.find((x) => Number(x.student_record_id) === Number(st.student_record_id));
      return {
        ...st,
        attendance_days: days.get(Number(st.student_record_id)) || { sick: 0, permission: 0, absent: 0, present: 0 },
        semester: sem ? { sick_days: sem.sick_days, permission_days: sem.permission_days, absent_days: sem.absent_days, extracurricular: parseJson(sem.extracurricular_json, []), cocurricular_text: sem.cocurricular_text || '', homeroom_note: sem.homeroom_note || '', updated_at: sem.updated_at } : null,
        scores: subjects.map((s) => { const r = results.find((x) => Number(x.sheet_id) === Number(s.sheet_id) && Number(x.student_record_id) === Number(st.student_record_id)); return r ? { rapor_score: r.rapor_score === null ? null : Number(r.rapor_score), status: s.status } : null; }),
        attendance: { sick: Number(a.sick || 0), permission: Number(a.permission || 0), absent: Number(a.absent || 0), present: Number(a.present || 0) },
      };
    }),
  } });
}));

// ===== Murid: monitoring & track record =====
router.get('/me', requirePerm('academic.self', 'grades.self'), asyncHandler(async (req, res) => {
  const student = await one(`SELECT st.id, st.student_number, st.full_name FROM student_accounts sa JOIN student_records st ON st.id=sa.student_record_id
    WHERE sa.user_id=? AND sa.status='active'`, [req.user.id]);
  if (!student) throw new HttpError(403, 'Akun belum terhubung ke data murid aktif.', 'STUDENT_PROFILE_REQUIRED');
  const rows = await query(`SELECT sh.id AS sheet_id, sh.kktp, sh.verified_at, p.id AS period_id, p.label AS period_label, p.semester, y.name AS academic_year, y.starts_on AS year_start,
      c.name AS class_name, c.grade_level, s.code AS subject_code, s.name AS subject_name, tr.full_name AS teacher_name,
      r.slm_average, r.sas_score, r.final_score, r.rapor_score, r.desc_achieved, r.desc_improve,
      (SELECT ROUND(AVG(r2.final_score),2) FROM erapor_results r2 WHERE r2.sheet_id=sh.id) AS class_average
    FROM erapor_results r JOIN erapor_sheets sh ON sh.id=r.sheet_id AND sh.status='verified'
    JOIN assessment_periods p ON p.id=sh.period_id JOIN academic_years y ON y.id=p.academic_year_id
    JOIN teaching_assignments ta ON ta.id=sh.teaching_assignment_id JOIN classes c ON c.id=ta.class_id
    JOIN subjects s ON s.id=ta.subject_id JOIN teacher_records tr ON tr.id=ta.teacher_record_id
    WHERE r.student_record_id=? ORDER BY y.starts_on, p.semester, s.name`, [student.id]);
  const sheetIds = [...new Set(rows.map((r) => Number(r.sheet_id)))];
  const tps = sheetIds.length ? await query(`SELECT o.sheet_id, o.code, o.description, sc.score FROM erapor_objectives o
    LEFT JOIN erapor_scores sc ON sc.sheet_id=o.sheet_id AND sc.component='slm' AND sc.objective_key=o.id AND sc.student_record_id=?
    WHERE o.sheet_id IN (${sheetIds.map(() => '?').join(',')}) ORDER BY o.sheet_id, o.sort_order, o.id`, [student.id, ...sheetIds]) : [];
  const num = (v) => (v === null || v === undefined ? null : Number(v));
  const subjects = rows.map((r) => ({
    ...r, kktp: num(r.kktp), slm_average: num(r.slm_average), sas_score: num(r.sas_score), final_score: num(r.final_score), rapor_score: num(r.rapor_score), class_average: num(r.class_average),
    objectives: tps.filter((t) => Number(t.sheet_id) === Number(r.sheet_id)).map((t) => ({ code: t.code, description: t.description, score: num(t.score) })),
  }));
  const periods = [];
  for (const s of subjects) {
    let p = periods.find((x) => x.period_id === s.period_id);
    if (!p) { p = { period_id: s.period_id, label: s.period_label, academic_year: s.academic_year, semester: s.semester, class_name: s.class_name, subjects: [] }; periods.push(p); }
    p.subjects.push(s);
  }
  for (const p of periods) {
    const vals = p.subjects.map((s) => s.final_score).filter((x) => x !== null);
    p.average = vals.length ? round2(mean(vals)) : null;
    p.below_kktp = p.subjects.filter((s) => s.final_score !== null && s.final_score < s.kktp).length;
  }
  res.json({ data: { student, periods } });
}));

// ===== Kepala Sekolah: progres agregat =====
router.get('/summary', requirePerm('leadership.school.view', 'erapor.verify'), asyncHandler(async (req, res) => {
  const periods = await query(`SELECT p.id, p.label, p.status, y.name AS academic_year, p.semester FROM assessment_periods p JOIN academic_years y ON y.id=p.academic_year_id
    WHERE p.period_type='semester' ORDER BY y.starts_on DESC, p.semester DESC LIMIT 6`);
  const periodId = Number(req.query.period_id || periods[0]?.id || 0);
  if (!periodId) return res.json({ data: { periods, classes: [] } });
  const classes = await query(`SELECT c.id, c.name, c.grade_level,
      COUNT(DISTINCT ta.id) AS assignments,
      COUNT(DISTINCT CASE WHEN sh.status='verified' THEN sh.id END) AS verified,
      COUNT(DISTINCT CASE WHEN sh.status='submitted' THEN sh.id END) AS submitted,
      ROUND(AVG(CASE WHEN sh.status='verified' THEN r.final_score END),2) AS average
    FROM classes c JOIN assessment_periods p ON p.id=? AND p.academic_year_id=c.academic_year_id
    LEFT JOIN teaching_assignments ta ON ta.class_id=c.id
    LEFT JOIN erapor_sheets sh ON sh.teaching_assignment_id=ta.id AND sh.period_id=p.id
    LEFT JOIN erapor_results r ON r.sheet_id=sh.id
    WHERE c.is_active=1 GROUP BY c.id, c.name, c.grade_level ORDER BY c.grade_level, c.name`, [periodId]);
  res.json({ data: { period_id: periodId, periods, classes: classes.map((c) => ({ ...c, assignments: Number(c.assignments), verified: Number(c.verified), submitted: Number(c.submitted), average: c.average === null ? null : Number(c.average) })) } });
}));


// =====================================================================
// Revisi 2026-12 · Daftar Nilai (template Excel sekolah)
// =====================================================================
const fsp = require('fs/promises');
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ATTACH_DIR = 'erapor-attachments';

async function importTarget(req, periodId, assignmentId) {
  if (!periodId || !assignmentId) throw new HttpError(422, 'Periode dan penugasan wajib dipilih.', 'VALIDATION_ERROR');
  const period = await semesterPeriod(periodId);
  const assignment = await assignmentInfo(assignmentId);
  if (!assignment) throw new HttpError(404, 'Penugasan mengajar tidak ditemukan.', 'ASSIGNMENT_NOT_FOUND');
  await assertOwner(assignment, req.user);
  if (Number(period.academic_year_id) !== Number(assignment.academic_year_id)) throw new HttpError(409, 'Periode rapor dan tahun ajaran kelas tidak cocok.', 'ACADEMIC_YEAR_MISMATCH');
  return { period, assignment };
}

function readDaftarNilai(file, roster, defaultKkm) {
  if (!file) throw new HttpError(422, 'Pilih berkas Daftar Nilai (.xlsx) terlebih dahulu.', 'FILE_REQUIRED');
  if (!isZip(file.buffer) || !/\.xlsx$/i.test(String(file.originalname || ''))) {
    throw new HttpError(422, 'Format berkas harus Excel .xlsx. Berkas .xls lama perlu disimpan ulang sebagai .xlsx.', 'FILE_TYPE');
  }
  try { return formats.matchDaftarNilai(formats.parseDaftarNilai(file.buffer), roster, { defaultKkm }); }
  catch (err) { throw new HttpError(422, err.message, err.code || 'IMPORT_INVALID'); }
}

router.get('/template', requirePerm('grades.manage', 'erapor.verify'), asyncHandler(async (req, res) => {
  const periodId = Number(req.query.period_id); const assignmentId = Number(req.query.assignment_id);
  if (!periodId || !assignmentId) throw new HttpError(422, 'Periode dan penugasan wajib dipilih.', 'VALIDATION_ERROR');
  const period = await semesterPeriod(periodId);
  const assignment = await assignmentInfo(assignmentId);
  if (!assignment) throw new HttpError(404, 'Penugasan mengajar tidak ditemukan.', 'ASSIGNMENT_NOT_FOUND');
  if (!can(req.user, 'erapor.verify')) await assertOwner(assignment, req.user);
  const [roster, branding, settings, sheet] = await Promise.all([
    rosterOf(assignment.class_id), brandingRow(),
    one('SELECT principal_name FROM erapor_period_settings WHERE period_id=?', [periodId]),
    one('SELECT id, kktp, input_mode FROM erapor_sheets WHERE period_id=? AND teaching_assignment_id=?', [periodId, assignmentId]),
  ]);
  const values = new Map();
  if (sheet && sheet.input_mode === 'import') {
    (await query('SELECT * FROM erapor_results WHERE sheet_id=?', [sheet.id])).forEach((r) => values.set(Number(r.student_record_id), {
      kkm: Number(sheet.kktp), knowledge_score: r.knowledge_score, knowledge_predicate: r.knowledge_predicate, knowledge_desc: r.knowledge_desc,
      skill_score: r.skill_score, skill_predicate: r.skill_predicate, skill_desc: r.skill_desc,
    }));
  }
  const ws = formats.daftarNilaiSheet({
    schoolName: branding.short_name || branding.school_name, academicYear: period.academic_year, semester: period.semester,
    className: assignment.class_name, subjectName: assignment.subject_name, kktp: sheet ? Number(sheet.kktp) : 75,
    roster, values, teacherName: assignment.teacher_name, principalName: settings?.principal_name || '',
  });
  const base = safeFile(`daftar-nilai-${assignment.class_name}-${assignment.subject_code}-${period.academic_year}-S${period.semester}`);
  res.set('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  res.type(XLSX_MIME).send(buildXlsx([{ name: 'Daftar Nilai', ...ws }]));
}));

router.post('/import/preview', requirePerm('grades.manage'), asyncHandler(async (req, res) => {
  await runUpload(req, res);
  const { period, assignment } = await importTarget(req, Number(req.body?.period_id), Number(req.body?.teaching_assignment_id));
  const roster = await rosterOf(assignment.class_id);
  if (!roster.length) throw new HttpError(409, 'Kelas belum memiliki murid aktif.', 'EMPTY_ROSTER');
  const sheet = await one('SELECT id, status, kktp, input_mode FROM erapor_sheets WHERE period_id=? AND teaching_assignment_id=?', [period.id, assignment.teaching_assignment_id]);
  const result = readDaftarNilai(req.file, roster, sheet ? Number(sheet.kktp) : 75);
  const hints = [];
  const fileSubject = formats.normName(result.block.subject_label); const subject = formats.normName(assignment.subject_name);
  if (fileSubject && subject && !fileSubject.includes(subject) && !subject.includes(fileSubject)) hints.push(`Mata pelajaran pada berkas "${result.block.subject_label}" berbeda dengan penugasan ${assignment.subject_name}.`);
  if (result.blocks_found > 1) hints.push(`Berkas memuat ${result.blocks_found} tabel kelas; dipilih tabel "${result.block.class_label || `baris ${result.block.header_row}`}" yang paling cocok dengan roster ${assignment.class_name}.`);
  if (sheet && sheet.input_mode === 'editor') hints.push('Lembar ini sebelumnya diisi melalui editor TP. Menyimpan hasil impor akan memakai nilai Daftar Nilai sebagai nilai rapor.');
  res.json({ data: {
    ...result, file_name: String(req.file.originalname || ''), hints,
    sheet: sheet ? { id: Number(sheet.id), status: sheet.status, input_mode: sheet.input_mode } : null,
    editable: period.status === 'open' && (!sheet || ['draft', 'returned'].includes(sheet.status)),
  } });
}));

router.post('/import/commit', requirePerm('grades.manage'), asyncHandler(async (req, res) => {
  await runUpload(req, res);
  const { period, assignment } = await importTarget(req, Number(req.body?.period_id), Number(req.body?.teaching_assignment_id));
  if (period.status !== 'open') throw new HttpError(409, 'Periode rapor tidak sedang dibuka untuk input nilai.', 'PERIOD_CLOSED');
  const roster = await rosterOf(assignment.class_id);
  if (!roster.length) throw new HttpError(409, 'Kelas belum memiliki murid aktif.', 'EMPTY_ROSTER');
  const existing = await one('SELECT kktp FROM erapor_sheets WHERE period_id=? AND teaching_assignment_id=?', [period.id, assignment.teaching_assignment_id]);
  const result = readDaftarNilai(req.file, roster, existing ? Number(existing.kktp) : 75);
  if (result.summary.errors) {
    throw new HttpError(422, `Terdapat ${result.summary.errors} kesalahan pada berkas. Perbaiki lalu impor ulang.`, 'IMPORT_INVALID',
      { rows: result.rows.filter((r) => r.errors.length).slice(0, 50).map((r) => ({ excel_row: r.excel_row, name: r.name, errors: r.errors })) });
  }
  if (!result.summary.filled) throw new HttpError(422, 'Belum ada nilai yang terisi pada berkas Daftar Nilai.', 'IMPORT_EMPTY');
  const fileName = String(req.file.originalname || 'daftar-nilai.xlsx').slice(0, 200);
  const byStudent = new Map(result.rows.filter((r) => r.student_record_id && !r.errors.length).map((r) => [r.student_record_id, r]));
  const sheetId = await withTransaction(async (conn) => {
    let sheet = await one('SELECT * FROM erapor_sheets WHERE period_id=? AND teaching_assignment_id=? FOR UPDATE', [period.id, assignment.teaching_assignment_id], conn);
    if (sheet && !['draft', 'returned'].includes(sheet.status)) throw new HttpError(409, 'Lembar nilai sudah dikirim/diverifikasi. Minta Operator mengembalikan lembar bila perlu koreksi.', 'SHEET_LOCKED');
    const kktp = Math.min(100, Math.max(0, Number(result.kktp) || 75));
    if (!sheet) {
      let w1 = Number(period.task_weight); let w2 = Number(period.exam_weight);
      if (!(w1 >= 0 && w2 >= 0 && Math.round((w1 + w2) * 100) / 100 === 100)) { w1 = 50; w2 = 50; }
      const ins = await query(`INSERT INTO erapor_sheets (period_id, teaching_assignment_id, kktp, slm_weight, sas_weight, status, created_by, input_mode, import_file_name, imported_by, imported_at)
        VALUES (?,?,?,?,?,'draft',?,'import',?,?,NOW())`, [period.id, assignment.teaching_assignment_id, kktp, w1, w2, req.user.id, fileName, req.user.id], conn);
      sheet = { id: ins.insertId, status: 'draft' };
      await logSheet(sheet.id, 'created', req.user.id, null, conn);
    } else {
      await query(`UPDATE erapor_sheets SET kktp=?, input_mode='import', import_file_name=?, imported_by=?, imported_at=NOW(), status=IF(status='returned','draft',status) WHERE id=?`,
        [kktp, fileName, req.user.id, sheet.id], conn);
    }
    for (const st of roster) {
      const r = byStudent.get(Number(st.student_record_id));
      // Capaian kompetensi rapor: deskripsi pengetahuan lalu deskripsi keterampilan (teks dari guru, tidak diubah).
      const achieved = r ? (r.knowledge_desc || r.skill_desc || null) : null;
      const improve = r && r.knowledge_desc ? (r.skill_desc || null) : null;
      const v = (x) => (x === undefined ? null : x);
      await query(`INSERT INTO erapor_results (sheet_id, student_record_id, slm_average, sas_score, final_score, rapor_score, desc_achieved, desc_improve, desc_edited,
          knowledge_score, knowledge_predicate, knowledge_desc, skill_score, skill_predicate, skill_desc)
        VALUES (?,?,NULL,NULL,?,?,?,?,1,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE slm_average=NULL, sas_score=NULL, final_score=VALUES(final_score), rapor_score=VALUES(rapor_score),
          desc_achieved=VALUES(desc_achieved), desc_improve=VALUES(desc_improve), desc_edited=1, knowledge_score=VALUES(knowledge_score), knowledge_predicate=VALUES(knowledge_predicate),
          knowledge_desc=VALUES(knowledge_desc), skill_score=VALUES(skill_score), skill_predicate=VALUES(skill_predicate), skill_desc=VALUES(skill_desc)`,
      [sheet.id, st.student_record_id, v(r?.final_score), v(r?.rapor_score), achieved, improve,
        v(r?.knowledge_score), v(r?.knowledge_predicate), v(r?.knowledge_desc), v(r?.skill_score), v(r?.skill_predicate), v(r?.skill_desc)], conn);
    }
    await logSheet(sheet.id, 'imported', req.user.id, `${byStudent.size}/${roster.length} murid dari ${fileName}`, conn);
    await audit(req, 'erapor.daftar_nilai_imported', 'erapor_sheet', sheet.id, { class_id: assignment.class_id, subject_id: assignment.subject_id, matched: byStudent.size, roster: roster.length, file: fileName }, conn);
    return sheet.id;
  });
  res.json({ message: `Daftar Nilai diimpor: ${result.summary.filled} dari ${roster.length} murid bernilai. Periksa hasilnya lalu kirim ke Operator.`, data: await loadSheetBundle(sheetId) });
}));

// ----- Lampiran PDF Daftar Nilai (bukti bertanda tangan; tidak diparsing) -----
async function removeStored(rel) {
  if (!rel) return;
  const file = path.resolve(env.privateStorageDir, rel);
  if (!file.startsWith(path.resolve(env.privateStorageDir) + path.sep)) return;
  await fsp.unlink(file).catch(() => {});
}

router.post('/sheets/:id(\\d+)/attachment', requirePerm('grades.manage'), asyncHandler(async (req, res) => {
  await runUpload(req, res);
  const bundle = await loadSheetBundle(Number(req.params.id));
  await assertOwner(bundle.assignment, req.user);
  if (!['draft', 'returned'].includes(bundle.sheet.status)) throw new HttpError(409, 'Lampiran hanya dapat diganti selama lembar berstatus draf atau dikembalikan.', 'SHEET_LOCKED');
  const detected = checkFile(req.file, ['pdf'], 5000);
  const name = await saveFile(path.join(env.privateStorageDir, ATTACH_DIR), req.file.buffer, detected.type);
  const rel = `${ATTACH_DIR}/${name}`;
  const original = String(req.file.originalname || 'daftar-nilai.pdf').replace(/[\r\n"]/g, '').slice(0, 200);
  await query('UPDATE erapor_sheets SET attachment_path=?, attachment_name=? WHERE id=?', [rel, original, bundle.sheet.id]);
  await logSheet(bundle.sheet.id, 'attachment', req.user.id, original);
  await audit(req, 'erapor.attachment_uploaded', 'erapor_sheet', bundle.sheet.id, { name: original });
  await removeStored(bundle.sheet.attachment_path);
  res.json({ message: 'Lampiran PDF Daftar Nilai tersimpan.', data: { attachment_name: original } });
}));

router.get('/sheets/:id(\\d+)/attachment', asyncHandler(async (req, res) => {
  const bundle = await loadSheetBundle(Number(req.params.id));
  if (!(await canViewSheet(bundle, req.user))) throw new HttpError(403, 'Anda tidak berhak melihat lampiran ini.', 'FORBIDDEN');
  if (!bundle.sheet.attachment_path) throw new HttpError(404, 'Lembar ini belum memiliki lampiran PDF.', 'FILE_NOT_FOUND');
  const file = path.resolve(env.privateStorageDir, bundle.sheet.attachment_path);
  if (!file.startsWith(path.resolve(env.privateStorageDir) + path.sep)) throw new HttpError(403, 'Akses berkas ditolak.', 'FORBIDDEN');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `inline; filename="${safeFile(bundle.sheet.attachment_name || 'daftar-nilai')}.pdf"`);
  res.type('application/pdf'); res.sendFile(file);
}));

router.delete('/sheets/:id(\\d+)/attachment', requirePerm('grades.manage'), asyncHandler(async (req, res) => {
  const bundle = await loadSheetBundle(Number(req.params.id));
  await assertOwner(bundle.assignment, req.user);
  if (!['draft', 'returned'].includes(bundle.sheet.status)) throw new HttpError(409, 'Lampiran hanya dapat dihapus selama lembar berstatus draf atau dikembalikan.', 'SHEET_LOCKED');
  await query('UPDATE erapor_sheets SET attachment_path=NULL, attachment_name=NULL WHERE id=?', [bundle.sheet.id]);
  await logSheet(bundle.sheet.id, 'attachment_removed', req.user.id, null);
  await removeStored(bundle.sheet.attachment_path);
  res.json({ message: 'Lampiran PDF dihapus.' });
}));

// =====================================================================
// Revisi 2026-12 · Pengaturan rapor & metadata mapel (Operator)
// =====================================================================
router.get('/periods/:id(\\d+)/settings', asyncHandler(async (req, res) => {
  const period = await semesterPeriod(Number(req.params.id));
  const row = await one('SELECT period_id, report_place, report_date, principal_name, principal_nip, updated_at FROM erapor_period_settings WHERE period_id=?', [period.id]);
  res.json({ data: row || { period_id: Number(period.id), report_place: '', report_date: null, principal_name: '', principal_nip: '' } });
}));

const settingsSchema = z.object({
  report_place: z.string().trim().max(80).optional().default(''),
  report_date: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal rapor tidak valid.'), z.literal(''), z.null()]).optional().default(''),
  principal_name: z.string().trim().max(150).optional().default(''),
  principal_nip: z.string().trim().max(40).optional().default(''),
});
router.put('/periods/:id(\\d+)/settings', requirePerm('erapor.verify', 'academic.setup'), validate(settingsSchema), asyncHandler(async (req, res) => {
  const period = await semesterPeriod(Number(req.params.id));
  const v = req.valid;
  await query(`INSERT INTO erapor_period_settings (period_id, report_place, report_date, principal_name, principal_nip, updated_by) VALUES (?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE report_place=VALUES(report_place), report_date=VALUES(report_date), principal_name=VALUES(principal_name), principal_nip=VALUES(principal_nip), updated_by=VALUES(updated_by)`,
  [period.id, v.report_place || null, v.report_date || null, v.principal_name || null, v.principal_nip || null, req.user.id]);
  await audit(req, 'erapor.settings_saved', 'assessment_period', period.id, v);
  res.json({ message: 'Pengaturan rapor tersimpan.' });
}));

router.get('/subjects', requirePerm('erapor.verify', 'academic.setup'), asyncHandler(async (req, res) => {
  const classId = Number(req.query.class_id || 0);
  const rows = classId
    ? await query(`SELECT s.id, s.code, s.name, s.grade_level, ${SUBJECT_META_SQL} FROM subjects s WHERE s.id IN (SELECT subject_id FROM teaching_assignments WHERE class_id=?) ORDER BY ${SUBJECT_ORDER_SQL}`, [classId])
    : await query(`SELECT s.id, s.code, s.name, s.grade_level, ${SUBJECT_META_SQL} FROM subjects s WHERE s.is_active=1 ORDER BY ${SUBJECT_ORDER_SQL}`);
  res.json({ data: rows.map((r) => ({ ...r, auto_code: autoCode(r.name) })) });
}));

router.put('/subjects/:id(\\d+)/meta', requirePerm('erapor.verify', 'academic.setup'), validate(z.object({
  rapor_code: z.string().trim().max(20).regex(/^[A-Za-z0-9._-]*$/, 'Kode leger hanya huruf, angka, titik, garis bawah, atau minus.').optional().default(''),
  rapor_group: z.enum(['umum', 'kejuruan', 'muatan_lokal']),
  rapor_order: z.union([z.number().int().min(0).max(999), z.null()]).optional().default(null),
})), asyncHandler(async (req, res) => {
  const subject = await one('SELECT id, name FROM subjects WHERE id=?', [Number(req.params.id)]);
  if (!subject) throw new HttpError(404, 'Mata pelajaran tidak ditemukan.', 'SUBJECT_NOT_FOUND');
  const v = req.valid;
  // Master mapel milik academic-service: pemetaan leger disimpan lewat RPC internal.
  await callService('academic-service', 'subjects.setRaporMapping', { id: subject.id, raporCode: v.rapor_code, raporGroup: v.rapor_group, raporOrder: v.rapor_order });
  await audit(req, 'erapor.subject_meta_saved', 'subject', subject.id, v);
  res.json({ message: `Metadata rapor ${subject.name} tersimpan.` });
}));

// =====================================================================
// Revisi 2026-12 · Data rapor wali kelas (ketidakhadiran, ekstrakurikuler, kokurikuler, catatan)
// =====================================================================
const dayCount = z.union([z.number().int().min(0).max(366), z.null()]);
const semesterSchema = z.object({ students: z.array(z.object({
  student_record_id: z.coerce.number().int().positive(),
  sick_days: dayCount, permission_days: dayCount, absent_days: dayCount,
  extracurricular: z.array(z.object({
    name: z.string().trim().min(1).max(80),
    predicate: z.string().trim().max(4).optional().default(''),
    note: z.string().trim().max(500).optional().default(''),
  })).max(8).optional().default([]),
  cocurricular_text: z.string().trim().max(1500).optional().default(''),
  homeroom_note: z.string().trim().max(1500).optional().default(''),
})).min(1).max(200) });

router.put('/homeroom/:classId(\\d+)/:periodId(\\d+)/students', validate(semesterSchema), asyncHandler(async (req, res) => {
  const classId = Number(req.params.classId); const periodId = Number(req.params.periodId);
  const allowed = can(req.user, 'erapor.verify') || can(req.user, 'academic.setup') || (can(req.user, 'attendance.homeroom.manage') && await isHomeroomOf(classId, req.user));
  if (!allowed) throw new HttpError(403, 'Kelas ini bukan tanggung jawab wali kelas akun Anda.', 'HOMEROOM_FORBIDDEN');
  const period = await semesterPeriod(periodId);
  if (period.status === 'locked') throw new HttpError(409, 'Periode rapor sudah dikunci.', 'PERIOD_LOCKED');
  const cls = await one('SELECT id, academic_year_id FROM classes WHERE id=?', [classId]);
  if (!cls) throw new HttpError(404, 'Kelas tidak ditemukan.', 'CLASS_NOT_FOUND');
  if (Number(cls.academic_year_id) !== Number(period.academic_year_id)) throw new HttpError(409, 'Periode rapor dan tahun ajaran kelas tidak cocok.', 'ACADEMIC_YEAR_MISMATCH');
  const roster = new Set((await rosterOf(classId)).map((r) => Number(r.student_record_id)));
  const list = req.valid.students;
  if (list.some((s) => !roster.has(Number(s.student_record_id)))) throw new HttpError(422, 'Sebagian murid tidak termasuk roster aktif kelas ini.', 'STUDENT_NOT_IN_CLASS');
  await withTransaction(async (conn) => {
    for (const s of list) {
      await query(`INSERT INTO erapor_student_semester (student_record_id, period_id, class_id, sick_days, permission_days, absent_days, extracurricular_json, cocurricular_text, homeroom_note, updated_by)
        VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE class_id=VALUES(class_id), sick_days=VALUES(sick_days), permission_days=VALUES(permission_days), absent_days=VALUES(absent_days),
        extracurricular_json=VALUES(extracurricular_json), cocurricular_text=VALUES(cocurricular_text), homeroom_note=VALUES(homeroom_note), updated_by=VALUES(updated_by)`,
      [s.student_record_id, periodId, classId, s.sick_days, s.permission_days, s.absent_days, JSON.stringify(s.extracurricular || []), s.cocurricular_text || null, s.homeroom_note || null, req.user.id], conn);
    }
    await audit(req, 'erapor.homeroom_semester_saved', 'class', classId, { period_id: periodId, students: list.length }, conn);
  });
  res.json({ message: `Data rapor ${list.length} murid tersimpan.` });
}));

// ----- Leger resmi (format f_leger) -----
router.get('/leger/export', asyncHandler(async (req, res) => {
  const classId = Number(req.query.class_id); const periodId = Number(req.query.period_id);
  if (!classId || !periodId) throw new HttpError(422, 'Pilih kelas dan periode rapor.', 'VALIDATION_ERROR');
  if (!(await canAccessClass(req.user, classId))) throw new HttpError(403, 'Anda tidak berhak mengekspor leger kelas ini.', 'FORBIDDEN');
  const lg = await legerData(classId, periodId, { verifiedOnly: true });
  await audit(req, 'erapor.leger_export', 'class', classId, { period_id: periodId, unverified: lg.unverified });
  const base = safeFile(`leger-${lg.className}-${lg.academicYear}-S${lg.semester}`);
  res.set('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  res.type(XLSX_MIME).send(buildXlsx([{ name: 'Leger', ...formats.legerSheet(lg) }]));
}));

// =====================================================================
// Revisi 2026-12 · Rapor murid (tampilan seperti PDF resmi)
// =====================================================================
router.get('/me/report/:periodId(\\d+)', requirePerm('academic.self', 'grades.self'), asyncHandler(async (req, res) => {
  const student = await one(`SELECT st.id FROM student_accounts sa JOIN student_records st ON st.id=sa.student_record_id WHERE sa.user_id=? AND sa.status='active'`, [req.user.id]);
  if (!student) throw new HttpError(403, 'Akun belum terhubung ke data murid aktif.', 'STUDENT_PROFILE_REQUIRED');
  const period = await semesterPeriod(Number(req.params.periodId));
  if (period.status === 'draft') throw new HttpError(404, 'Rapor semester ini belum tersedia.', 'REPORT_NOT_READY');
  const report = await buildReport(student.id, period.id, { verifiedOnly: true });
  if (!report.groups.some((g) => g.subjects.length)) throw new HttpError(404, 'Belum ada nilai rapor terverifikasi pada semester ini.', 'REPORT_NOT_READY');
  res.json({ data: report });
}));

router.get('/report/:studentId(\\d+)/:periodId(\\d+)', asyncHandler(async (req, res) => {
  const report = await buildReport(Number(req.params.studentId), Number(req.params.periodId), { verifiedOnly: req.query.all !== '1' });
  if (!(await canAccessClass(req.user, report.class.id))) throw new HttpError(403, 'Anda tidak berhak melihat rapor murid ini.', 'FORBIDDEN');
  await audit(req, 'erapor.report_view', 'student_record', report.student.id, { period_id: report.period.id });
  res.json({ data: report });
}));

module.exports = router;
module.exports.computeResult = computeResult;
module.exports._internal = { legerData, buildReport, attendanceDays, semesterValue };
