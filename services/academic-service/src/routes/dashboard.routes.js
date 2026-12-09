const express = require('express');
const { query, one } = require('#core/config/db');
const { asyncHandler } = require('#core/utils/http');
const { requireAuth } = require('#core/middleware/auth');

// Penghitung antrean modul tambahan. Bila migrasi 029 belum dijalankan, nilai 0 dikembalikan (bukan galat 500).
async function safeCounts(map) {
  const out = {};
  await Promise.all(Object.entries(map).map(async ([k, sql]) => {
    try { const [r] = await query(sql); out[k] = Number(r?.n || 0); } catch (e) { if (e.code !== 'ER_NO_SUCH_TABLE' && e.code !== 'ER_BAD_FIELD_ERROR') throw e; out[k] = 0; }
  }));
  return out;
}

// Seri data visual (agregat, baca-saja) untuk dashboard eksekutif Kepala Sekolah dan Admin Sekolah.
// Setiap kueri berdiri sendiri; tabel modul yang belum dimigrasi menghasilkan seri kosong, bukan galat.
async function safeRows(sql, params = []) {
  try { return await query(sql, params); } catch (e) { if (e.code !== 'ER_NO_SUCH_TABLE' && e.code !== 'ER_BAD_FIELD_ERROR') throw e; return []; }
}
async function schoolInsights() {
  const [teacherDaily, studentDaily, byProgram, byGrade, [spmb], [financeMonth], finance6] = await Promise.all([
    safeRows(`SELECT DATE_FORMAT(attendance_date,'%Y-%m-%d') AS d, SUM(status IN ('present','late')) AS present, SUM(status='late') AS late,
        SUM(status IN ('permission','sick','duty')) AS excused, SUM(status='absent') AS absent, COUNT(*) AS n
      FROM teacher_daily_attendance WHERE attendance_date BETWEEN DATE_SUB(CURDATE(), INTERVAL 13 DAY) AND CURDATE() GROUP BY attendance_date ORDER BY attendance_date`),
    safeRows(`SELECT DATE_FORMAT(ats.starts_at,'%Y-%m-%d') AS d, SUM(ar.status IN ('present','late')) AS present, SUM(ar.status IN ('sick','permission')) AS excused,
        SUM(ar.status='absent') AS absent, COUNT(ar.id) AS n
      FROM attendance_sessions ats JOIN attendance_records ar ON ar.session_id=ats.id AND ar.person_type='student'
      WHERE ats.attendance_type='student' AND ats.review_status='approved' AND ats.starts_at >= DATE_SUB(CURDATE(), INTERVAL 13 DAY) GROUP BY d ORDER BY d`),
    safeRows(`SELECT COALESCE(NULLIF(c.study_program,''),'Tanpa program') AS label, COUNT(DISTINCT e.student_record_id) AS n
      FROM student_class_enrollments e JOIN classes c ON c.id=e.class_id AND c.is_active=1 WHERE e.status='active' GROUP BY label ORDER BY n DESC`),
    safeRows(`SELECT c.grade_level AS label, COUNT(DISTINCT e.student_record_id) AS n
      FROM student_class_enrollments e JOIN classes c ON c.id=e.class_id AND c.is_active=1 WHERE e.status='active' GROUP BY c.grade_level ORDER BY c.grade_level`),
    safeRows(`SELECT COUNT(*) AS submitted, COALESCE(SUM(submission_status='complete'),0) AS verified, COALESCE(SUM(selection_status='accepted'),0) AS accepted,
        COALESCE(SUM(re_registration_status='completed'),0) AS reregistered
      FROM applications WHERE submission_status NOT IN ('draft','cancelled')`),
    safeRows(`SELECT COALESCE(SUM(amount),0) AS n FROM payment_records WHERE status='verified' AND paid_at >= DATE_FORMAT(CURDATE(),'%Y-%m-01')`),
    safeRows(`SELECT DATE_FORMAT(paid_at,'%Y-%m') AS m, COALESCE(SUM(amount),0) AS amount FROM payment_records
      WHERE status='verified' AND paid_at >= DATE_SUB(DATE_FORMAT(CURDATE(),'%Y-%m-01'), INTERVAL 5 MONTH) GROUP BY m ORDER BY m`),
  ]);
  const n = (v) => Number(v || 0);
  return {
    teacher_daily_14d: teacherDaily.map((r) => ({ date: r.d, present: n(r.present), late: n(r.late), excused: n(r.excused), absent: n(r.absent), total: n(r.n) })),
    student_daily_14d: studentDaily.map((r) => ({ date: r.d, present: n(r.present), excused: n(r.excused), absent: n(r.absent), total: n(r.n) })),
    students_by_program: byProgram.map((r) => ({ label: r.label, value: n(r.n) })),
    students_by_grade: byGrade.map((r) => ({ label: r.label == null ? '—' : String(r.label), value: n(r.n) })),
    spmb_funnel: { submitted: n(spmb?.submitted), verified: n(spmb?.verified), accepted: n(spmb?.accepted), reregistered: n(spmb?.reregistered) },
    finance_collected_month: n(financeMonth?.n),
    finance_6m: finance6.map((r) => ({ month: r.m, amount: n(r.amount) })),
  };
}

const router = express.Router();
router.use(requireAuth);

router.get('/', asyncHandler(async (req, res) => {
  const u = req.user;
  const notifications = await query('SELECT id,title,message,link,is_read,created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 5',[u.id]);
  let data = {};
  if (u.role === 'admin') {
    const [[students],[teachers],[classes],[programs],[applications],[pending],[accepted],[pendingAttendance],[pendingErapor],[pendingTeacher],[pendingVisits],[pendingRevisions],[pendingRealizations]] = await Promise.all([
      query('SELECT COUNT(*) AS n FROM student_records'),
      query("SELECT COUNT(*) AS n FROM teacher_records WHERE employment_status='active'"),
      query('SELECT COUNT(*) AS n FROM classes WHERE is_active=1'),
      query('SELECT COUNT(*) AS n FROM school_programs WHERE is_active=1'),
      query("SELECT COUNT(*) AS n FROM applications WHERE submission_status<>'draft'"),
      query("SELECT COUNT(*) AS n FROM applications WHERE submission_status IN ('submitted','needs_revision')"),
      query("SELECT COUNT(*) AS n FROM applications WHERE selection_status='accepted'"),
      query("SELECT COUNT(*) AS n FROM attendance_sessions WHERE attendance_type='student' AND closed_at IS NOT NULL AND review_status='pending'"),
      query("SELECT COUNT(*) AS n FROM erapor_sheets WHERE status='submitted'"),
      query("SELECT COUNT(*) AS n FROM teacher_session_attendance WHERE review_status='pending'"),
      query("SELECT COUNT(*) AS n FROM pkl_visits WHERE status='submitted'"),
      query("SELECT COUNT(*) AS n FROM attendance_revision_requests WHERE status='pending' AND target_type='teacher_session'"),
      query("SELECT (SELECT COUNT(*) FROM employee_pay_rates WHERE status='draft') + (SELECT COUNT(*) FROM teacher_payroll_periods WHERE status='pending_approval') AS n"),
    ]);
    data = { overview: { students:Number(students.n), teachers:Number(teachers.n), classes:Number(classes.n), programs:Number(programs.n), applications:Number(applications.n), pending_applications:Number(pending.n), accepted_applications:Number(accepted.n),
      pending_attendance:Number(pendingAttendance.n), pending_erapor:Number(pendingErapor.n), pending_teacher_attendance:Number(pendingTeacher.n), pending_pkl_visits:Number(pendingVisits.n), pending_revisions:Number(pendingRevisions.n), pending_realizations:Number(pendingRealizations.n), payroll_attention:Number(pendingRealizations.n) } };
    // Antrean Tata Usaha untuk modul administrasi (keuangan, sarpras, surat, rapat).
    const tuQueues = await safeCounts({
      maintenance_open: "SELECT COUNT(*) AS n FROM inventory_maintenance WHERE status IN ('reported','in_progress')",
      loans_overdue: "SELECT COUNT(*) AS n FROM inventory_loans WHERE status='borrowed' AND due_on < CURDATE()",
      letters_disposed: "SELECT COUNT(*) AS n FROM letters WHERE status='disposed'",
      letters_approved_unsent: "SELECT COUNT(*) AS n FROM letters WHERE status IN ('approved','returned')",
      invoices_overdue: "SELECT COUNT(*) AS n FROM student_invoices WHERE status IN ('unpaid','partially_paid') AND due_date < CURDATE()",
      meeting_actions_overdue: "SELECT COUNT(*) AS n FROM meeting_actions WHERE status='open' AND due_on < CURDATE()",
    });
    Object.assign(data.overview, tuQueues);
    data.overview.insights = await schoolInsights();
  } else if (u.role === 'applicant' && u.account_stage === 'applicant') {
    const applicant = await one('SELECT id FROM applicants WHERE user_id=?', [u.id]);
    const application = applicant ? await one("SELECT id, submission_status, selection_status, re_registration_status FROM applications WHERE applicant_id=? ORDER BY id DESC LIMIT 1", [applicant.id]) : null;
    data = { overview: { has_applicant_record: !!applicant, application_status: application || null } };
  } else if (u.role === 'guru') {
    const teacher = await one("SELECT id FROM teacher_records WHERE user_id=? AND employment_status='active'",[u.id]);
    if (teacher) {
      const [[assignments],[realizations],[pendingRealizations],[paid],[homeroom]] = await Promise.all([
        query('SELECT COUNT(*) AS n FROM teaching_assignments WHERE teacher_record_id=?',[teacher.id]),
        query('SELECT COUNT(*) AS n FROM teacher_teaching_realizations WHERE teacher_record_id=?',[teacher.id]),
        query("SELECT COUNT(*) AS n FROM teacher_teaching_realizations WHERE teacher_record_id=? AND status='pending'",[teacher.id]),
        query("SELECT COUNT(*) AS n FROM teacher_payroll_details d JOIN teacher_payroll_periods p ON p.id=d.period_id WHERE d.teacher_record_id=? AND p.status='paid'",[teacher.id]),
        query('SELECT COUNT(*) AS n FROM class_homeroom_assignments WHERE teacher_record_id=? AND starts_on<=CURDATE() AND (ends_on IS NULL OR ends_on>=CURDATE())',[teacher.id])
      ]);
      const [[erapor],[revisions],[presensi],[pkl]] = await Promise.all([
        query(`SELECT SUM(sh.status='returned') AS returned, SUM(sh.status='submitted') AS submitted, SUM(sh.status='verified') AS verified, SUM(sh.status='draft') AS draft
          FROM erapor_sheets sh JOIN teaching_assignments ta ON ta.id=sh.teaching_assignment_id WHERE ta.teacher_record_id=?`,[teacher.id]),
        query(`SELECT COUNT(*) AS n FROM attendance_revision_requests r JOIN attendance_sessions ats ON ats.id=r.session_id JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id
          WHERE r.status='pending' AND r.target_type='student_record' AND ta.teacher_record_id=?`,[teacher.id]),
        query(`SELECT SUM(review_status='pending') AS pending, SUM(review_status='approved' AND reviewed_at>=DATE_SUB(NOW(),INTERVAL 30 DAY)) AS approved_30d, SUM(review_status='returned' AND reviewed_at>=DATE_SUB(NOW(),INTERVAL 30 DAY)) AS returned_30d
          FROM teacher_session_attendance WHERE teacher_record_id=?`,[teacher.id]),
        query("SELECT COUNT(*) AS n FROM pkl_placements WHERE supervising_teacher_id=? AND status='active'",[teacher.id]),
      ]);
      // Presensi harian hari ini dan honor bulan berjalan (revisi 2026-12).
      const [[dailyToday],[honorMonth]] = await Promise.all([
        query("SELECT status,check_in_at,check_out_at,late_minutes,source FROM teacher_daily_attendance WHERE teacher_record_id=? AND attendance_date=CURDATE()",[teacher.id]),
        query(`SELECT COALESCE(SUM(amount),0) AS amount,COALESCE(SUM(payable_jp),0) AS jp,COALESCE(SUM(status='provisional'),0) AS provisional_days,COALESCE(SUM(deduction_jp>0),0) AS late_days
          FROM teacher_daily_honor WHERE teacher_record_id=? AND honor_date BETWEEN DATE_FORMAT(CURDATE(),'%Y-%m-01') AND CURDATE()`,[teacher.id]),
      ]);
      data = { overview:{linked:true,assignments:Number(assignments.n),realizations:Number(realizations.n),pending_realizations:Number(pendingRealizations.n),paid_periods:Number(paid.n),homeroom_classes:Number(homeroom.n),
        erapor_returned:Number(erapor.returned||0),erapor_submitted:Number(erapor.submitted||0),erapor_verified:Number(erapor.verified||0),erapor_draft:Number(erapor.draft||0),
        pending_student_revisions:Number(revisions.n),presensi_pending:Number(presensi.pending||0),presensi_approved_30d:Number(presensi.approved_30d||0),presensi_returned_30d:Number(presensi.returned_30d||0),pkl_active:Number(pkl.n),
        daily_today:dailyToday||null,honor_month_amount:Number(honorMonth?.amount||0),honor_month_jp:Number(honorMonth?.jp||0),honor_month_provisional_days:Number(honorMonth?.provisional_days||0),honor_month_late_days:Number(honorMonth?.late_days||0)} };
    } else data = { overview:{linked:false,assignments:0,realizations:0,pending_realizations:0,paid_periods:0,homeroom_classes:0} };
  } else if (u.role === 'school_leader') {
    // Ringkasan pimpinan mengikuti ruang lingkup BAB I: SPMB, presensi guru/siswa,
    // akademik, dan honor. Hanya agregat yang ditampilkan; perubahan operasional tetap
    // dilakukan Admin Sekolah/Guru sesuai kewenangan masing-masing.
    const [[students],[teachers],[classes],[applications],[accepted],[pending],
      [attendance],[reports],[payroll]] = await Promise.all([
      query('SELECT COUNT(*) AS n FROM student_records'),
      query("SELECT COUNT(*) AS n FROM teacher_records WHERE employment_status='active'"),
      query('SELECT COUNT(*) AS n FROM classes WHERE is_active=1'),
      query("SELECT COUNT(*) AS n FROM applications WHERE submission_status <> 'draft'"),
      query("SELECT COUNT(*) AS n FROM applications WHERE selection_status='accepted'"),
      query("SELECT COUNT(*) AS n FROM applications WHERE submission_status IN ('submitted','needs_revision')"),
      query(`SELECT COUNT(DISTINCT ats.id) AS sessions,
        COUNT(DISTINCT CASE WHEN ats.closed_at IS NOT NULL THEN ats.id END) AS closed_sessions,
        COUNT(DISTINCT ar.id) AS marked_students
        FROM attendance_sessions ats LEFT JOIN attendance_records ar ON ar.session_id=ats.id AND ar.person_type='student'
        WHERE ats.attendance_type='student' AND ats.starts_at >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`),
      query("SELECT COUNT(*) AS total, SUM(status='verified') AS published, SUM(status='submitted') AS pending FROM erapor_sheets"),
      query(`SELECT COUNT(*) AS periods,
        SUM(status='paid') AS paid_periods,
        COALESCE(SUM(CASE WHEN p.status IN ('approved','paid') THEN d.gross_amount ELSE 0 END),0) AS approved_gross
        FROM teacher_payroll_periods p LEFT JOIN teacher_payroll_details d ON d.period_id=p.id`),
    ]);
    data = { overview: {
      students:Number(students.n), teachers:Number(teachers.n), classes:Number(classes.n),
      applications:Number(applications.n), accepted_applications:Number(accepted.n), pending_applications:Number(pending.n),
      attendance_sessions_30d:Number(attendance.sessions||0), attendance_closed_30d:Number(attendance.closed_sessions||0),
      student_attendance_marks_30d:Number(attendance.marked_students||0),
      report_packages:Number(reports.total||0), published_reports:Number(reports.published||0), pending_reports:Number(reports.pending||0),
      payroll_periods:Number(payroll.periods||0), paid_payroll_periods:Number(payroll.paid_periods||0), approved_honor_total:Number(payroll.approved_gross||0),
    } };
    Object.assign(data.overview, await safeCounts({
      letters_awaiting_disposition: "SELECT COUNT(*) AS n FROM letters WHERE status='awaiting_disposition'",
      letters_awaiting_approval: "SELECT COUNT(*) AS n FROM letters WHERE status='awaiting_approval'",
      counseling_active: "SELECT COUNT(*) AS n FROM counseling_cases WHERE status IN ('open','in_progress')",
      maintenance_open: "SELECT COUNT(*) AS n FROM inventory_maintenance WHERE status IN ('reported','in_progress')",
      finance_outstanding: "SELECT COALESCE(SUM(i.amount - COALESCE((SELECT SUM(pr.amount) FROM payment_records pr WHERE pr.invoice_id=i.id AND pr.status='verified'),0)),0) AS n FROM student_invoices i WHERE i.status IN ('unpaid','partially_paid')",
      invoices_overdue: "SELECT COUNT(*) AS n FROM student_invoices WHERE status IN ('unpaid','partially_paid') AND due_date < CURDATE()",
      program_items: "SELECT COUNT(*) AS n FROM principal_work_programs",
      program_items_done: "SELECT COUNT(DISTINCT program_id) AS n FROM principal_work_program_logs WHERE status='done'",
    }));
    data.overview.insights = await schoolInsights();
  } else if ((u.role === 'siswa' || u.role === 'applicant') && u.account_stage === 'student') {
    const student = await one("SELECT sr.id,sr.student_number,sr.full_name,e.class_id,c.name AS class_name,p.title AS program_title FROM student_accounts sa JOIN student_records sr ON sr.id=sa.student_record_id LEFT JOIN student_class_enrollments e ON e.student_record_id=sr.id AND e.status='active' LEFT JOIN classes c ON c.id=e.class_id LEFT JOIN school_programs p ON p.id=sr.program_id WHERE sa.user_id=? AND sa.status='active' ORDER BY e.id DESC LIMIT 1",[u.id]);
    data = { overview:{linked:!!student,student:student||null} };
  } else if (u.role === 'superadmin') {
    const [[programs],[teachers],[admins]] = await Promise.all([
      query('SELECT COUNT(*) AS n FROM school_programs WHERE is_active=1'),
      query("SELECT COUNT(*) AS n FROM teacher_records WHERE employment_status='active'"),
      query("SELECT COUNT(*) AS n FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN users a ON a.id=ur.user_id WHERE r.code='admin' AND a.is_active=1 AND a.deleted_at IS NULL")
    ]);
    data = { overview:{active_programs:Number(programs.n),active_teachers:Number(teachers.n),active_admins:Number(admins.n)} };
  }
  res.json({data:{role:u.role,account_stage:u.account_stage,notifications,...data}});
}));
module.exports = router;
