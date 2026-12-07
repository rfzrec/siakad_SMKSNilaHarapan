// Kebijakan presensi harian guru dan perhitungan honor harian.
// Dipakai bersama oleh academic-service (presensi) dan payroll-service (honor/slip).
const { query, one } = require('#core/config/db');

const POLICY_DEFAULTS = { check_in_opens_at: '05:00:00', check_in_deadline: '07:30:00', jp_minutes: 45, late_deduction_jp: 1, activity_photo_lead_minutes: 15 };
const DAILY_STATUS_LABEL = { present: 'Tepat waktu', late: 'Terlambat', permission: 'Izin', sick: 'Sakit', duty: 'Dinas luar', absent: 'Tidak hadir' };
const LOCKED_PERIOD_STATUSES = ['pending_approval', 'approved', 'paid'];

const pad = (n) => String(n).padStart(2, '0');
// Waktu Asia/Jakarta sebagai string agar tidak bergantung pada TZ proses.
function jakartaNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  const d = `${parts.year}-${parts.month}-${parts.day}`;
  const t = `${parts.hour}:${parts.minute}:${parts.second}`;
  return { date: d, time: t, datetime: `${d} ${t}` };
}
const minutesOf = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const jpFor = (start, end, jpMinutes) => {
  const minutes = minutesOf(end) - minutesOf(start);
  return minutes > 0 ? Math.max(1, Math.round(minutes / Number(jpMinutes || 45))) : 0;
};
const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const addDays = (ymd, n) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function getPolicy(conn) {
  const row = await one('SELECT * FROM school_attendance_policy WHERE id=1', [], conn);
  const p = { ...POLICY_DEFAULTS, ...(row || {}) };
  return { ...p, jp_minutes: Number(p.jp_minutes) || 45, late_deduction_jp: Number(p.late_deduction_jp ?? 1), activity_photo_lead_minutes: Number(p.activity_photo_lead_minutes ?? 15) };
}

// Status keterlambatan dihitung dari jam masuk (HH:MM:SS) terhadap batas kebijakan.
function arrivalStatus(checkInTime, policy) {
  const late = Math.max(0, minutesOf(checkInTime) - minutesOf(policy.check_in_deadline));
  return { status: late > 0 ? 'late' : 'present', late_minutes: late };
}

// Pelajaran terjadwal (roster terbit) pada tanggal tertentu beserta sesi dan keputusan Operator.
async function lessonsForDay(teacherId, date, conn) {
  return query(`SELECT cs.id AS schedule_id, cs.starts_at, cs.ends_at, cs.room, ta.id AS assignment_id, c.name AS class_name, sub.name AS subject_name,
      ats.id AS session_id, tsa.id AS tsa_id, tsa.status AS tsa_status, tsa.review_status, tsa.source AS tsa_source
    FROM class_schedules cs JOIN weekly_roster_versions rv ON rv.id=cs.roster_version_id AND rv.status='published'
    JOIN teaching_assignments ta ON ta.id=cs.teaching_assignment_id JOIN classes c ON c.id=ta.class_id AND c.is_active=1
    JOIN subjects sub ON sub.id=ta.subject_id
    LEFT JOIN attendance_sessions ats ON ats.teaching_assignment_id=ta.id AND ats.attendance_type='student' AND DATE(ats.starts_at)=? AND TIME(ats.starts_at)=cs.starts_at
    LEFT JOIN teacher_session_attendance tsa ON tsa.session_id=ats.id AND tsa.teacher_record_id=ta.teacher_record_id
    WHERE ta.teacher_record_id=? AND cs.day_of_week=WEEKDAY(?)+1
    ORDER BY cs.starts_at`, [date, teacherId, date], conn);
}

// Sesi yang benar-benar tercatat pada tanggal itu (termasuk sesi dari versi roster lama).
async function sessionsForDay(teacherId, date, conn) {
  return query(`SELECT ats.id AS session_id, TIME(ats.starts_at) AS starts_at, TIME(ats.ends_at) AS ends_at, c.name AS class_name, sub.name AS subject_name,
      tsa.id AS tsa_id, tsa.status AS tsa_status, tsa.review_status
    FROM attendance_sessions ats JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id
    LEFT JOIN classes c ON c.id=ats.class_id LEFT JOIN subjects sub ON sub.id=ta.subject_id
    LEFT JOIN teacher_session_attendance tsa ON tsa.session_id=ats.id AND tsa.teacher_record_id=ta.teacher_record_id
    WHERE ats.attendance_type='student' AND ta.teacher_record_id=? AND DATE(ats.starts_at)=?
    ORDER BY ats.starts_at`, [teacherId, date], conn);
}

async function activeRate(teacherId, componentCode, date, conn) {
  return one(`SELECT r.id, r.amount FROM employee_pay_rates r JOIN payroll_components c ON c.id=r.component_id
    WHERE r.teacher_record_id=? AND c.code=? AND r.status='active' AND r.effective_from<=? AND (r.effective_to IS NULL OR r.effective_to>=?)
    ORDER BY r.effective_from DESC, r.id DESC LIMIT 1`, [teacherId, componentCode, date, date], conn);
}

// Hitung ulang honor harian satu guru. Baris yang sudah masuk periode terkunci tidak diubah.
async function recalcDailyHonor(teacherId, date, conn) {
  const existing = await one(`SELECT h.id, h.payroll_period_id, p.status AS period_status FROM teacher_daily_honor h
    LEFT JOIN teacher_payroll_periods p ON p.id=h.payroll_period_id WHERE h.teacher_record_id=? AND h.honor_date=?`, [teacherId, date], conn);
  if (existing?.payroll_period_id && LOCKED_PERIOD_STATUSES.includes(existing.period_status)) return { locked: true };
  const policy = await getPolicy(conn);
  const [lessons, sessions, daily] = await Promise.all([
    lessonsForDay(teacherId, date, conn), sessionsForDay(teacherId, date, conn),
    one('SELECT * FROM teacher_daily_attendance WHERE teacher_record_id=? AND attendance_date=?', [teacherId, date], conn),
  ]);
  if (!lessons.length && !sessions.length && !daily) {
    if (existing) await query('DELETE FROM teacher_daily_honor WHERE id=?', [existing.id], conn);
    return null;
  }
  const items = new Map();
  for (const l of lessons) items.set(l.session_id ? `s${l.session_id}` : `c${l.schedule_id}`, { session_id: l.session_id || null, class_name: l.class_name, subject_name: l.subject_name, starts_at: l.starts_at, ends_at: l.ends_at, review_status: l.review_status || null, tsa_status: l.tsa_status || null, scheduled: true });
  for (const s of sessions) if (!items.has(`s${s.session_id}`)) items.set(`s${s.session_id}`, { session_id: s.session_id, class_name: s.class_name, subject_name: s.subject_name, starts_at: s.starts_at, ends_at: s.ends_at, review_status: s.review_status || null, tsa_status: s.tsa_status || null, scheduled: false });
  let scheduledJp = 0, approvedJp = 0, pendingJp = 0;
  const breakdown = [];
  for (const it of items.values()) {
    const jp = jpFor(it.starts_at, it.ends_at, policy.jp_minutes);
    if (it.scheduled) scheduledJp += jp;
    let state = 'missing';
    if (it.review_status === 'approved') state = it.tsa_status === 'present' ? 'approved' : 'approved_absent';
    else if (it.review_status === 'returned') state = 'returned';
    else if (it.review_status === 'pending') state = 'pending';
    if (state === 'approved') approvedJp += jp;
    if (state === 'pending') pendingJp += jp;
    breakdown.push({ session_id: it.session_id, class_name: it.class_name, subject_name: it.subject_name, starts_at: String(it.starts_at).slice(0, 5), ends_at: String(it.ends_at).slice(0, 5), jp, state });
  }
  const isLate = daily?.status === 'late';
  const deductionJp = isLate ? Math.min(approvedJp, Number(policy.late_deduction_jp) || 0) : 0;
  const payableJp = Math.max(0, approvedJp - deductionJp);
  const rate = await activeRate(teacherId, 'HONOR_JP', date, conn);
  const today = jakartaNow().date;
  const dailyClosed = !!daily && (!!daily.check_out_at || daily.source === 'operator' || ['permission', 'sick', 'duty', 'absent'].includes(daily.status));
  const status = (dailyClosed || date < today) && pendingJp === 0 ? 'final' : 'provisional';
  const amount = rate ? round2(payableJp * Number(rate.amount)) : 0;
  const json = JSON.stringify({ lessons: breakdown, daily: daily ? { status: daily.status, check_in_at: daily.check_in_at, check_out_at: daily.check_out_at, late_minutes: daily.late_minutes, source: daily.source } : null, jp_minutes: policy.jp_minutes, late_deduction_jp: Number(policy.late_deduction_jp) });
  await query(`INSERT INTO teacher_daily_honor (teacher_record_id, honor_date, scheduled_jp, approved_jp, pending_jp, deduction_jp, payable_jp, rate_per_jp, amount, status, rate_missing, breakdown_json)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE scheduled_jp=VALUES(scheduled_jp), approved_jp=VALUES(approved_jp), pending_jp=VALUES(pending_jp), deduction_jp=VALUES(deduction_jp),
      payable_jp=VALUES(payable_jp), rate_per_jp=VALUES(rate_per_jp), amount=VALUES(amount), status=VALUES(status), rate_missing=VALUES(rate_missing),
      breakdown_json=VALUES(breakdown_json), calculated_at=NOW()`,
  [teacherId, date, scheduledJp, approvedJp, pendingJp, deductionJp, payableJp, rate ? Number(rate.amount) : null, amount, status, rate ? 0 : 1, json], conn);
  return { teacher_record_id: teacherId, date, scheduled_jp: scheduledJp, approved_jp: approvedJp, pending_jp: pendingJp, deduction_jp: deductionJp, payable_jp: payableJp, amount, status };
}

// Hitung ulang rentang tanggal (maks. 400 hari). teacherId opsional = semua guru aktif.
async function recalcRange(from, to, teacherId, conn) {
  const ids = teacherId ? [Number(teacherId)] : (await query("SELECT id FROM teacher_records WHERE employment_status='active'", [], conn)).map((r) => Number(r.id));
  let day = from; let guard = 0;
  const end = to > jakartaNow().date ? jakartaNow().date : to;
  while (day <= end && guard < 400) {
    for (const id of ids) await recalcDailyHonor(id, day, conn);
    day = addDays(day, 1); guard += 1;
  }
}

// Pemanggilan aman: kegagalan hitung honor tidak boleh menggagalkan presensi.
async function safeRecalc(teacherId, date) {
  try { return await recalcDailyHonor(teacherId, String(date).slice(0, 10)); } catch (err) { console.error('[honor] hitung ulang gagal:', err.message); return null; }
}

module.exports = { POLICY_DEFAULTS, DAILY_STATUS_LABEL, jakartaNow, minutesOf, jpFor, addDays, round2, getPolicy, arrivalStatus, lessonsForDay, activeRate, recalcDailyHonor, recalcRange, safeRecalc };
