// Presensi guru (revisi 2026-12):
// - Presensi masuk/keluar sekali sehari: CompreFace + liveness + geofence, status otomatis tanpa Operator.
// - Foto kegiatan per pertemuan (foto diri + foto kegiatan, kamera langsung): diverifikasi Operator.
// - Operator dapat mengoreksi presensi harian bila sistem gagal mendeteksi (jaringan/perangkat/dinas).
// Lihat docs/REVISI_2026-12_PRESENSI_HONOR_TEMA_ERAPOR.md.
const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const env = require('#core/config/env');
const { query, one, withTransaction } = require('#core/config/db');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { requireAuth, requirePerm } = require('#core/middleware/auth');
const { runUpload, checkFile, saveFile } = require('#core/middleware/upload');
const { audit } = require('#core/utils/audit');
const face = require('../services/faceAttendanceService');
const honor = require('#domain/teacherHonorService');
const { z } = require('zod');
const { notifyAdmins, notifyTeacherRecord } = require('#core/utils/notify');
const { REVISION_WINDOW_DAYS, isWithinRevisionWindow, fmtDeadline } = require('../lib/attendancePolicy');

const router = express.Router();
router.use(requireAuth);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const isValidCoord = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const distanceMetres = (a, b, c, d) => { const rad = (v) => v * Math.PI / 180, x = rad(c - a), y = rad(d - b), h = Math.sin(x / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(y / 2) ** 2; return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)); };
const formatMetres = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m)} m`);
const hm = (t) => String(t || '').slice(0, 5);
const inList = (arr) => arr.map(() => '?').join(',');

// Pesan penolakan geofence yang menyebut syarat mana yang gagal beserta nilai terukurnya.
// Koordinat titik sekolah tidak pernah dikirim ke client; hanya jarak, akurasi, dan batas kebijakan.
const locationRejection = ({ distance, accuracy, radius, maxAccuracy, mock }) => {
  const reasons = [], hints = [];
  if (mock) { reasons.push('perangkat melaporkan lokasi palsu (mock location)'); hints.push('Matikan aplikasi pemalsu lokasi/opsi developer.'); }
  if (distance > radius) { reasons.push(`jarak Anda ${formatMetres(distance)} dari titik sekolah (batas radius ${formatMetres(radius)})`); hints.push('Pastikan berada di area sekolah.'); }
  if (accuracy > maxAccuracy) { reasons.push(`akurasi GPS ${formatMetres(accuracy)} (batas ${formatMetres(maxAccuracy)})`); hints.push('Aktifkan GPS/Lokasi Akurat atau pindah ke area terbuka agar akurasi membaik.'); }
  return new HttpError(422, `Validasi lokasi tidak memenuhi kebijakan sekolah: ${reasons.join('; ')}. ${hints.join(' ')}`, 'LOCATION_VALIDATION_FAILED', {
    distance_m: Math.round(distance), radius_m: radius, accuracy_m: Math.round(accuracy), max_accuracy_m: maxAccuracy,
    outside_radius: distance > radius, accuracy_too_low: accuracy > maxAccuracy, mock_location: !!mock,
  });
};

async function teacherForUser(userId) {
  return one("SELECT id,full_name,teacher_code FROM teacher_records WHERE user_id=? AND employment_status='active'", [userId]);
}
async function requireTeacherProfile(req) {
  const teacher = await teacherForUser(req.user.id);
  if (!teacher) throw new HttpError(404, 'Profil pegawai aktif belum terhubung.', 'TEACHER_PROFILE_NOT_FOUND');
  return teacher;
}
// Presensi biometrik hanya untuk Guru (Kepala Sekolah tidak melakukan presensi).
function requireTeacher(req, res, next) {
  if (req.user.role !== 'guru') return next(new HttpError(403, 'Fitur presensi biometrik hanya tersedia untuk Guru yang memiliki jadwal mengajar.', 'TEACHER_ONLY'));
  next();
}

function readLocation(body, { required = true } = {}) {
  const lat = Number(body.latitude), lon = Number(body.longitude), accuracy = Number(body.accuracy_m);
  const valid = isValidCoord(lat, -90, 90) && isValidCoord(lon, -180, 180) && Number.isFinite(accuracy) && accuracy > 0 && accuracy <= 5000;
  if (!valid) {
    if (required) throw new HttpError(422, 'Lokasi atau akurasi GPS tidak valid.', 'LOCATION_INVALID');
    return null;
  }
  const networkLat = Number(body.network_latitude), networkLon = Number(body.network_longitude), networkAccuracy = Number(body.network_accuracy_m), networkTimestamp = Number(body.network_timestamp);
  return {
    lat, lon, accuracy,
    mock: String(body.mock_location || 'unknown'),
    source: String(body.location_source || '') === 'capacitor' ? 'capacitor' : 'browser',
    network: isValidCoord(networkLat, -90, 90) && isValidCoord(networkLon, -180, 180) && Number.isFinite(networkTimestamp) && Math.abs(Date.now() - networkTimestamp) <= 120000
      ? { lat: networkLat, lon: networkLon, accuracy: networkAccuracy } : null,
  };
}

function geofenceOf(policy) {
  if (!policy || policy.latitude == null || policy.longitude == null) throw new HttpError(503, 'Titik lokasi sekolah belum dikonfigurasi oleh Operator.', 'SCHOOL_GEOFENCE_NOT_CONFIGURED');
  return { lat: Number(policy.latitude), lon: Number(policy.longitude), radius: Number(policy.radius_m), maxAccuracy: Number(policy.max_accuracy_m) };
}

// Penilaian lokasi presensi harian: wajib di dalam radius, akurasi memadai, dan bukan mock location.
async function assessStrictLocation(req, loc, policy, auditCtx) {
  const g = geofenceOf(policy);
  const distance = distanceMetres(loc.lat, loc.lon, g.lat, g.lon);
  const networkDistance = loc.network ? distanceMetres(loc.lat, loc.lon, loc.network.lat, loc.network.lon) : null;
  const networkConflict = !!loc.network && Number.isFinite(loc.network.accuracy) && networkDistance > Math.max(250, loc.accuracy + loc.network.accuracy);
  const risk = loc.mock === 'true' ? 'high' : (loc.mock === 'false' && loc.source === 'capacitor' && !networkConflict ? 'low' : 'medium');
  if (distance > g.radius || loc.accuracy > g.maxAccuracy || loc.mock === 'true') {
    await audit(req, 'attendance.location_validation_rejected', 'teacher_attendance_attempt', auditCtx.target, { event_type: auditCtx.eventType, mock_location: loc.mock, location_source: loc.source, distance_m: Math.round(distance), accuracy_m: Math.round(loc.accuracy), network_distance_m: networkDistance, network_conflict: networkConflict });
    throw locationRejection({ distance, accuracy: loc.accuracy, radius: g.radius, maxAccuracy: g.maxAccuracy, mock: loc.mock === 'true' });
  }
  return { distance, risk, signals: { mock_location: loc.mock, location_source: loc.source, accuracy_m: loc.accuracy, geofence_radius_m: g.radius, network_location_available: !!loc.network, network_distance_m: networkDistance, network_conflict: networkConflict } };
}

async function verifyFaceFor(req, teacher, file, detected, auditCtx) {
  const enrollment = await one("SELECT compreface_image_id FROM teacher_face_enrollments WHERE teacher_record_id=? AND status='active'", [teacher.id]);
  if (!enrollment) throw new HttpError(409, 'Wajah Anda belum terdaftar. Lakukan pendaftaran biometrik terlebih dahulu.', 'FACE_NOT_ENROLLED');
  const image = { ...file, mimetype: detected.mime };
  const live = await face.verifyLiveness(image);
  if (!live.isLive) {
    await audit(req, 'attendance.liveness_rejected', 'teacher_attendance_attempt', auditCtx.target, { event_type: auditCtx.eventType, liveness_score: live.score, model: live.model });
    throw new HttpError(422, 'Pemeriksaan liveness gagal. Gunakan wajah langsung, bukan foto atau layar.', 'LIVENESS_REJECTED');
  }
  const match = await face.verifyFace(enrollment.compreface_image_id, image);
  if (!match.verified) {
    await audit(req, 'attendance.face_mismatch', 'teacher_attendance_attempt', auditCtx.target, { event_type: auditCtx.eventType, face_similarity: match.similarity });
    throw new HttpError(422, 'Wajah tidak cocok dengan data guru terdaftar.', 'FACE_MISMATCH');
  }
  return { live, match };
}

async function saveEvidence(subdir, file, detected) {
  const filename = await saveFile(path.join(env.privateStorageDir, subdir), file.buffer, detected.type);
  return path.join(subdir, filename).replace(/\\/g, '/');
}
const removeEvidence = (rel) => (rel ? fs.unlink(path.join(env.privateStorageDir, rel)).catch(() => {}) : Promise.resolve());
const evidenceExpiry = () => new Date(Date.now() + env.attendanceEvidenceRetentionDays * 86400000);
function sendEvidence(res, rel) {
  if (!rel) throw new HttpError(410, 'Masa retensi bukti telah berakhir; metadata verifikasi tetap tersimpan.', 'EVIDENCE_EXPIRED');
  const file = path.resolve(env.privateStorageDir, rel);
  if (!file.startsWith(path.resolve(env.privateStorageDir) + path.sep)) throw new HttpError(403, 'Akses bukti ditolak.', 'EVIDENCE_FORBIDDEN');
  res.setHeader('Cache-Control', 'private, no-store'); res.type(path.extname(file)); res.sendFile(file);
}
const dailyOf = (teacherId, date, conn) => one('SELECT * FROM teacher_daily_attendance WHERE teacher_record_id=? AND attendance_date=?', [teacherId, date], conn);
const dailyAllowsWork = (d) => !!d && (!!d.check_in_at || d.source === 'operator') && ['present', 'late'].includes(d.status);
const publicPolicy = (p) => ({ check_in_opens_at: hm(p.check_in_opens_at), check_in_deadline: hm(p.check_in_deadline), jp_minutes: p.jp_minutes, late_deduction_jp: Number(p.late_deduction_jp), activity_photo_lead_minutes: p.activity_photo_lead_minutes, radius_m: Number(p.radius_m), max_accuracy_m: Number(p.max_accuracy_m), geofence_configured: p.latitude != null && p.longitude != null });

// =====================================================================
// GURU · Jadwal hari ini, presensi harian, foto kegiatan
// =====================================================================
router.get('/today', requireTeacher, asyncHandler(async (req, res) => {
  const teacher = await requireTeacherProfile(req);
  const now = honor.jakartaNow();
  const policy = await honor.getPolicy();
  const [lessons, daily, enrollment, todayHonor] = await Promise.all([
    honor.lessonsForDay(teacher.id, now.date), dailyOf(teacher.id, now.date),
    one("SELECT status,enrolled_at FROM teacher_face_enrollments WHERE teacher_record_id=? AND status='active'", [teacher.id]),
    one('SELECT approved_jp,pending_jp,deduction_jp,payable_jp,rate_per_jp,amount,status,rate_missing FROM teacher_daily_honor WHERE teacher_record_id=? AND honor_date=?', [teacher.id, now.date]),
  ]);
  const sessionIds = lessons.map((l) => Number(l.session_id)).filter(Boolean);
  const photos = sessionIds.length ? await query(`SELECT id,session_id,photo_kind,captured_at,location_flag,distance_m,camera_facing,(evidence_path IS NOT NULL) AS evidence_available
    FROM teacher_activity_photos WHERE teacher_record_id=? AND session_id IN (${inList(sessionIds)})`, [teacher.id, ...sessionIds]) : [];
  const events = daily ? await query('SELECT id,event_type,captured_at,location_risk,distance_m,accuracy_m,face_similarity,liveness_score FROM teacher_daily_events WHERE daily_attendance_id=?', [daily.id]) : [];
  const nowMin = honor.minutesOf(now.time);
  const schedules = lessons.map((l) => {
    const opensAt = honor.minutesOf(l.starts_at) - policy.activity_photo_lead_minutes;
    const own = photos.filter((p) => Number(p.session_id) === Number(l.session_id));
    const decided = ['approved', 'returned'].includes(l.review_status);
    let window = 'open';
    if (decided) window = 'decided';
    else if (daily?.check_out_at) window = 'locked';
    else if (!dailyAllowsWork(daily)) window = 'needs_check_in';
    else if (nowMin < opensAt) window = 'not_open';
    return { ...l, jp: honor.jpFor(l.starts_at, l.ends_at, policy.jp_minutes), photo_opens_at: `${String(Math.floor(Math.max(0, opensAt) / 60)).padStart(2, '0')}:${String(Math.max(0, opensAt) % 60).padStart(2, '0')}`, photo_window: window,
      photos: { teacher: own.find((p) => p.photo_kind === 'teacher') || null, activity: own.find((p) => p.photo_kind === 'activity') || null } };
  });
  res.json({ data: { teacher, enrollment: enrollment || null, date: now.date, server_time: now.datetime, policy: publicPolicy(policy), daily: daily ? { ...daily, original_json: undefined, events } : null, schedules, honor_today: todayHonor || null } });
}));

router.post('/sessions/ensure', requireTeacher, asyncHandler(async (req, res) => {
  const scheduleId = Number(req.body.schedule_id), date = String(req.body.date || '');
  if (!Number.isInteger(scheduleId) || scheduleId < 1 || !DATE_RE.test(date)) throw new HttpError(422, 'Jadwal dan tanggal tidak valid.', 'VALIDATION_ERROR');
  const teacher = await requireTeacherProfile(req);
  const schedule = await one(`SELECT cs.id,cs.starts_at,cs.ends_at,ta.id AS assignment_id,ta.teacher_record_id,ta.class_id
    FROM class_schedules cs JOIN weekly_roster_versions rv ON rv.id=cs.roster_version_id AND rv.status='published'
    JOIN teaching_assignments ta ON ta.id=cs.teaching_assignment_id JOIN classes c ON c.id=ta.class_id
    WHERE cs.id=? AND ta.teacher_record_id=? AND c.is_active=1 AND cs.day_of_week=WEEKDAY(?) + 1`, [scheduleId, teacher.id, date]);
  if (!schedule) throw new HttpError(403, 'Jadwal tidak ditemukan atau bukan penugasan Anda.', 'ASSIGNMENT_FORBIDDEN');
  const session = await withTransaction(async (conn) => {
    await one('SELECT id FROM class_schedules WHERE id=? FOR UPDATE', [scheduleId], conn);
    let current = await one("SELECT id FROM attendance_sessions WHERE attendance_type='student' AND teaching_assignment_id=? AND DATE(starts_at)=? AND TIME(starts_at)=? ORDER BY id DESC LIMIT 1 FOR UPDATE", [schedule.assignment_id, date, schedule.starts_at], conn);
    if (!current) {
      const inserted = await query(`INSERT INTO attendance_sessions (attendance_type,teaching_assignment_id,teacher_record_id,class_id,starts_at,ends_at,created_by)
        VALUES ('student',?,?,?,?,?,?)`, [schedule.assignment_id, teacher.id, schedule.class_id, `${date} ${schedule.starts_at}`, `${date} ${schedule.ends_at}`, req.user.id], conn);
      current = { id: inserted.insertId };
    }
    return current;
  });
  res.json({ data: session });
}));

// Presensi harian masuk/keluar (sekali sehari).
router.post('/daily/:type(check-in|check-out)', requireTeacher, asyncHandler(async (req, res) => {
  await runUpload(req, res);
  const file = req.file; const detected = checkFile(file, ['jpg', 'png', 'webp'], 4000);
  const eventType = req.params.type === 'check-in' ? 'check_in' : 'check_out';
  const loc = readLocation(req.body);
  const teacher = await requireTeacherProfile(req);
  const now = honor.jakartaNow();
  const policy = await honor.getPolicy();
  geofenceOf(policy);
  const current = await dailyOf(teacher.id, now.date);
  if (eventType === 'check_in') {
    if (current?.check_in_at) throw new HttpError(409, `Presensi masuk hari ini sudah tercatat pukul ${String(current.check_in_at).slice(11, 16)} WIB.`, 'DAILY_CHECK_IN_EXISTS');
    if (current?.source === 'operator') throw new HttpError(409, 'Presensi hari ini sudah ditetapkan Operator. Hubungi Operator bila perlu perubahan.', 'DAILY_SET_BY_OPERATOR');
    if (honor.minutesOf(now.time) < honor.minutesOf(policy.check_in_opens_at)) throw new HttpError(409, `Presensi masuk dibuka pukul ${hm(policy.check_in_opens_at)} WIB.`, 'DAILY_CHECK_IN_NOT_OPEN');
  } else {
    if (!current || (!current.check_in_at && current.source !== 'operator')) throw new HttpError(409, 'Lakukan presensi masuk terlebih dahulu.', 'CHECK_IN_REQUIRED');
    if (!['present', 'late'].includes(current.status)) throw new HttpError(409, 'Status hari ini bukan hadir, presensi keluar tidak diperlukan.', 'DAILY_NOT_PRESENT');
    if (current.check_out_at) throw new HttpError(409, `Presensi keluar hari ini sudah tercatat pukul ${String(current.check_out_at).slice(11, 16)} WIB.`, 'DAILY_CHECK_OUT_EXISTS');
  }
  const auditCtx = { eventType: `daily_${eventType}`, target: teacher.id };
  const located = await assessStrictLocation(req, loc, policy, auditCtx);
  const { live, match } = await verifyFaceFor(req, teacher, file, detected, auditCtx);
  const evidencePath = await saveEvidence('teacher-daily', file, detected);
  let outcome;
  try {
    outcome = await withTransaction(async (conn) => {
      let row = await one('SELECT * FROM teacher_daily_attendance WHERE teacher_record_id=? AND attendance_date=? FOR UPDATE', [teacher.id, now.date], conn);
      let result = {};
      if (eventType === 'check_in') {
        if (row?.check_in_at) throw new HttpError(409, 'Presensi masuk hari ini sudah tercatat.', 'DAILY_CHECK_IN_EXISTS');
        const arrival = honor.arrivalStatus(now.time, policy);
        if (row) await query('UPDATE teacher_daily_attendance SET check_in_at=?,status=?,late_minutes=? WHERE id=?', [now.datetime, arrival.status, arrival.late_minutes, row.id], conn);
        else {
          const ins = await query("INSERT INTO teacher_daily_attendance (teacher_record_id,attendance_date,check_in_at,status,late_minutes,source) VALUES (?,?,?,?,?,'biometric')", [teacher.id, now.date, now.datetime, arrival.status, arrival.late_minutes], conn);
          row = { id: ins.insertId };
        }
        result = { status: arrival.status, late_minutes: arrival.late_minutes };
      } else {
        if (row.check_out_at) throw new HttpError(409, 'Presensi keluar hari ini sudah tercatat.', 'DAILY_CHECK_OUT_EXISTS');
        const lessons = await honor.lessonsForDay(teacher.id, now.date, conn);
        const lastEnd = lessons.reduce((m, l) => Math.max(m, honor.minutesOf(l.ends_at)), 0);
        const early = lessons.length && honor.minutesOf(now.time) < lastEnd ? 1 : 0;
        await query('UPDATE teacher_daily_attendance SET check_out_at=?,early_checkout=? WHERE id=?', [now.datetime, early, row.id], conn);
        result = { early_checkout: !!early, status: row.status };
      }
      await query(`INSERT INTO teacher_daily_events (daily_attendance_id,teacher_record_id,event_type,face_similarity,liveness_score,latitude,longitude,accuracy_m,distance_m,location_risk,location_signals_json,evidence_path,evidence_expires_at,captured_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [row.id, teacher.id, eventType, match.similarity ?? null, live.score ?? null, loc.lat, loc.lon, loc.accuracy, located.distance, located.risk, JSON.stringify(located.signals), evidencePath, evidenceExpiry(), now.datetime], conn);
      await audit(req, `attendance.teacher_daily_${eventType}`, 'teacher_daily_attendance', row.id, { date: now.date, time: now.time, ...result, location_risk: located.risk, distance_m: Math.round(located.distance), accuracy_m: Math.round(loc.accuracy), face_similarity: match.similarity, liveness_score: live.score }, conn);
      return result;
    });
  } catch (err) { await removeEvidence(evidencePath); throw err; }
  await honor.safeRecalc(teacher.id, now.date);
  let message;
  if (eventType === 'check_in') message = outcome.status === 'late'
    ? `Presensi masuk berhasil pukul ${hm(now.time)} WIB. Status: terlambat ${outcome.late_minutes} menit (batas ${hm(policy.check_in_deadline)}); honor dipotong ${Number(policy.late_deduction_jp)} JP.`
    : `Presensi masuk berhasil pukul ${hm(now.time)} WIB. Status: tepat waktu.`;
  else message = `Presensi keluar berhasil pukul ${hm(now.time)} WIB.${outcome.early_checkout ? ' Tercatat pulang sebelum jadwal terakhir berakhir.' : ''} Terima kasih atas tugas hari ini.`;
  res.status(201).json({ message, data: { event_type: eventType, date: now.date, time: now.time, location_risk: located.risk, ...outcome } });
}));

// Foto kegiatan per pertemuan: foto diri guru saat mengajar ("teacher") dan foto kegiatan ("activity").
router.post('/:sessionId(\\d+)/activity-photo', requireTeacher, asyncHandler(async (req, res) => {
  await runUpload(req, res);
  const file = req.file; const detected = checkFile(file, ['jpg', 'png', 'webp'], 4000);
  const kind = String(req.body.photo_kind || '');
  if (!['teacher', 'activity'].includes(kind)) throw new HttpError(422, 'Jenis foto kegiatan tidak valid.', 'PHOTO_KIND_INVALID');
  if (String(req.body.capture_source || '') !== 'live_camera') throw new HttpError(422, 'Foto kegiatan wajib diambil langsung dari kamera, bukan dari galeri.', 'LIVE_CAMERA_REQUIRED');
  const teacher = await requireTeacherProfile(req);
  const sessionId = Number(req.params.sessionId);
  const session = await one(`SELECT ats.id,ats.starts_at,ats.ends_at,DATE_FORMAT(ats.starts_at,'%Y-%m-%d') AS session_date,TIME(ats.starts_at) AS start_time,ta.teacher_record_id,c.name AS class_name,sub.name AS subject_name
    FROM attendance_sessions ats JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id LEFT JOIN classes c ON c.id=ats.class_id LEFT JOIN subjects sub ON sub.id=ta.subject_id
    WHERE ats.id=? AND ats.attendance_type='student'`, [sessionId]);
  if (!session || Number(session.teacher_record_id) !== Number(teacher.id)) throw new HttpError(403, 'Pertemuan ini bukan jadwal mengajar Anda.', 'ASSIGNMENT_FORBIDDEN');
  const now = honor.jakartaNow();
  const policy = await honor.getPolicy();
  if (session.session_date !== now.date) throw new HttpError(409, 'Foto kegiatan hanya dapat dikirim pada hari pertemuan berlangsung.', 'ACTIVITY_PHOTO_DATE');
  const opensAt = honor.minutesOf(session.start_time) - policy.activity_photo_lead_minutes;
  if (honor.minutesOf(now.time) < opensAt) throw new HttpError(409, `Foto kegiatan dibuka ${policy.activity_photo_lead_minutes} menit sebelum jam pelajaran (${hm(session.start_time)} WIB).`, 'ACTIVITY_PHOTO_NOT_OPEN');
  const daily = await dailyOf(teacher.id, now.date);
  if (!dailyAllowsWork(daily)) throw new HttpError(409, 'Lakukan presensi masuk harian terlebih dahulu.', 'CHECK_IN_REQUIRED');
  if (daily.check_out_at) throw new HttpError(409, 'Presensi keluar sudah tercatat; foto kegiatan hari ini terkunci. Hubungi Operator bila ada pertemuan yang terlewat.', 'DAILY_CLOSED');
  const clientAt = new Date(String(req.body.client_captured_at || ''));
  if (Number.isNaN(clientAt.getTime()) || Math.abs(Date.now() - clientAt.getTime()) > 15 * 60000) throw new HttpError(422, 'Waktu pengambilan foto tidak valid atau berbeda lebih dari 15 menit dari waktu server. Periksa jam perangkat lalu ambil ulang foto.', 'CAPTURE_TIME_INVALID');
  const loc = readLocation(req.body, { required: false });
  let flag = 'unavailable', distance = null;
  if (loc) {
    if (policy.latitude != null && policy.longitude != null) distance = distanceMetres(loc.lat, loc.lon, Number(policy.latitude), Number(policy.longitude));
    if (loc.mock === 'true') flag = 'mock';
    else if (loc.accuracy > Number(policy.max_accuracy_m)) flag = 'low_accuracy';
    else if (distance != null && distance > Number(policy.radius_m)) flag = 'outside';
    else flag = 'inside';
  }
  const facing = ['user', 'environment'].includes(req.body.camera_facing) ? req.body.camera_facing : 'unknown';
  const stamp = String(req.body.stamp_text || '').replace(/\s+/g, ' ').trim().slice(0, 400) || null;
  const evidencePath = await saveEvidence('teacher-activity', file, detected);
  let replaced = null, out;
  try {
    out = await withTransaction(async (conn) => {
      await one('SELECT id FROM attendance_sessions WHERE id=? FOR UPDATE', [sessionId], conn);
      const tsa = await one('SELECT id,review_status FROM teacher_session_attendance WHERE session_id=? AND teacher_record_id=? FOR UPDATE', [sessionId, teacher.id], conn);
      if (tsa && tsa.review_status !== 'pending') throw new HttpError(409, 'Pertemuan ini sudah diputuskan Operator. Ajukan revisi presensi bila ada kekeliruan.', 'ALREADY_REVIEWED');
      const prev = await one('SELECT id,evidence_path FROM teacher_activity_photos WHERE session_id=? AND teacher_record_id=? AND photo_kind=? FOR UPDATE', [sessionId, teacher.id, kind], conn);
      const values = [evidencePath, evidenceExpiry(), clientAt, now.datetime, facing, loc?.lat ?? null, loc?.lon ?? null, loc?.accuracy ?? null, distance, loc?.source ?? null, flag, stamp];
      if (prev) {
        replaced = prev.evidence_path;
        await query(`UPDATE teacher_activity_photos SET evidence_path=?,evidence_expires_at=?,client_captured_at=?,captured_at=?,camera_facing=?,latitude=?,longitude=?,accuracy_m=?,distance_m=?,location_source=?,location_flag=?,stamp_text=? WHERE id=?`, [...values, prev.id], conn);
      } else {
        await query(`INSERT INTO teacher_activity_photos (evidence_path,evidence_expires_at,client_captured_at,captured_at,camera_facing,latitude,longitude,accuracy_m,distance_m,location_source,location_flag,stamp_text,session_id,teacher_record_id,photo_kind)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [...values, sessionId, teacher.id, kind], conn);
      }
      const count = await one('SELECT COUNT(*) AS n FROM teacher_activity_photos WHERE session_id=? AND teacher_record_id=?', [sessionId, teacher.id], conn);
      const complete = Number(count.n) >= 2;
      let created = false;
      if (complete && !tsa) {
        await query(`INSERT INTO teacher_session_attendance (session_id,teacher_record_id,status,source,notes,recorded_by,review_status)
          VALUES (?,?,'present','activity_photo','Foto diri dan foto kegiatan mengajar terkirim.',?,'pending')`, [sessionId, teacher.id, req.user.id], conn);
        created = true;
      }
      await audit(req, prev ? 'attendance.activity_photo_replaced' : 'attendance.activity_photo_uploaded', 'teacher_activity_photo', sessionId, { photo_kind: kind, location_flag: flag, distance_m: distance == null ? null : Math.round(distance), camera_facing: facing }, conn);
      return { complete, created };
    });
  } catch (err) { await removeEvidence(evidencePath); throw err; }
  if (replaced) await removeEvidence(replaced);
  if (out.created) {
    try {
      await notifyAdmins('operator', 'attendance_teacher_submitted', 'Foto kegiatan mengajar menunggu verifikasi',
        `${teacher.full_name} mengirim foto kegiatan ${session.subject_name || 'mengajar'} ${session.class_name || ''} (${String(session.starts_at).slice(0, 16)}).${flag !== 'inside' ? ' Lokasi foto perlu diperiksa.' : ''}`,
        `/dashboard/verifikasi-presensi-guru?session=${sessionId}`, null, { action: 'Verifikasi foto' });
    } catch (err) { console.error('[notify] foto kegiatan:', err.message); }
  }
  await honor.safeRecalc(teacher.id, now.date);
  const label = kind === 'teacher' ? 'foto diri' : 'foto kegiatan';
  res.status(201).json({ message: out.complete ? 'Kedua foto tersimpan dan dikirim ke Operator untuk verifikasi.' : `${label[0].toUpperCase()}${label.slice(1)} tersimpan. Lengkapi ${kind === 'teacher' ? 'foto kegiatan' : 'foto diri'} untuk mengirim ke Operator.`, data: { photo_kind: kind, location_flag: flag, complete: out.complete } });
}));

router.get('/activity-photo/:id(\\d+)', asyncHandler(async (req, res) => {
  const row = await one('SELECT p.evidence_path,p.teacher_record_id,t.user_id FROM teacher_activity_photos p JOIN teacher_records t ON t.id=p.teacher_record_id WHERE p.id=?', [Number(req.params.id)]);
  if (!row) throw new HttpError(404, 'Foto kegiatan tidak ditemukan.', 'EVIDENCE_NOT_FOUND');
  if (Number(row.user_id) !== Number(req.user.id) && !req.user.permissions.includes('attendance.view')) throw new HttpError(403, 'Akses foto ditolak.', 'EVIDENCE_FORBIDDEN');
  sendEvidence(res, row.evidence_path);
}));

router.get('/daily-evidence/:id(\\d+)', asyncHandler(async (req, res) => {
  const row = await one('SELECT e.evidence_path,t.user_id FROM teacher_daily_events e JOIN teacher_records t ON t.id=e.teacher_record_id WHERE e.id=?', [Number(req.params.id)]);
  if (!row) throw new HttpError(404, 'Bukti presensi tidak ditemukan.', 'EVIDENCE_NOT_FOUND');
  if (Number(row.user_id) !== Number(req.user.id) && !req.user.permissions.includes('attendance.view')) throw new HttpError(403, 'Akses bukti ditolak.', 'EVIDENCE_FORBIDDEN');
  sendEvidence(res, row.evidence_path);
}));

// Alur lama (presensi wajah per pertemuan) sudah diganti presensi harian + foto kegiatan.
router.post('/:sessionId(\\d+)/event', requireTeacher, (req, res, next) => next(new HttpError(410, 'Alur presensi telah diperbarui: lakukan presensi masuk/keluar harian dan kirim foto kegiatan per pertemuan. Muat ulang halaman.', 'ATTENDANCE_FLOW_UPDATED')));

// =====================================================================
// Pendaftaran wajah
// =====================================================================
router.post('/face-enrollment', requireTeacher, requirePerm('attendance.face.enroll'), asyncHandler(async (req, res) => {
  await runUpload(req, res); const file = req.file; const detected = checkFile(file, ['jpg', 'png', 'webp'], 4000);
  if (String(req.body.biometric_consent || '') !== 'true') throw new HttpError(422, 'Persetujuan pemrosesan data biometrik wajib diberikan sebelum pendaftaran.', 'BIOMETRIC_CONSENT_REQUIRED');
  const teacher = await teacherForUser(req.user.id); if (!teacher) throw new HttpError(404, 'Profil guru aktif tidak ditemukan.', 'TEACHER_PROFILE_NOT_FOUND');
  const live = await face.verifyLiveness(file);
  if (!live.isLive) { await audit(req, 'attendance.face_enrollment_liveness_rejected', 'teacher_face_enrollment_attempt', teacher.id, { liveness_score: live.score, model: live.model }); throw new HttpError(422, 'Wajah terindikasi foto, layar, atau media tiruan. Pendaftaran dibatalkan.', 'LIVENESS_REJECTED'); }
  const subject = `teacher-${teacher.id}`;
  const previous = await one("SELECT compreface_image_id FROM teacher_face_enrollments WHERE teacher_record_id=? AND status='active'", [teacher.id]);
  const registered = await face.enrollFace(subject, { ...file, mimetype: detected.mime });
  if (!registered.image_id) throw new HttpError(502, 'CompreFace tidak mengembalikan image_id.', 'FACE_ENROLLMENT_FAILED');
  await withTransaction(async (conn) => {
    await query(`INSERT INTO teacher_face_enrollments (teacher_record_id,compreface_subject,compreface_image_id,status,consent_recorded_at,enrolled_by)
      VALUES (?,?,?,'active',NOW(),?) ON DUPLICATE KEY UPDATE compreface_subject=VALUES(compreface_subject),compreface_image_id=VALUES(compreface_image_id),status='active',consent_recorded_at=NOW(),enrolled_by=VALUES(enrolled_by),enrolled_at=NOW(),revoked_at=NULL`, [teacher.id, subject, registered.image_id, req.user.id], conn);
    await audit(req, 'attendance.face_enrolled', 'teacher_face_enrollment', teacher.id, { subject, model: live.model, liveness_score: live.score }, conn);
  });
  if (previous?.compreface_image_id && previous.compreface_image_id !== registered.image_id) { try { await face.deleteFace(previous.compreface_image_id); } catch (err) { await audit(req, 'attendance.face_old_template_cleanup_failed', 'teacher_face_enrollment', teacher.id, { reason: err.code || 'UPSTREAM_ERROR' }); } }
  res.status(201).json({ message: 'Pendaftaran wajah berhasil. Simpan perangkat pribadi dan jangan membagikan akses akun.', data: { teacher_record_id: teacher.id, liveness_score: live.score } });
}));

router.delete('/face-enrollment', requireTeacher, requirePerm('attendance.face.enroll'), asyncHandler(async (req, res) => {
  const teacher = await teacherForUser(req.user.id); if (!teacher) throw new HttpError(404, 'Profil guru aktif tidak ditemukan.', 'TEACHER_PROFILE_NOT_FOUND');
  const enrollment = await one("SELECT id,compreface_image_id FROM teacher_face_enrollments WHERE teacher_record_id=? AND status='active'", [teacher.id]);
  if (!enrollment) throw new HttpError(404, 'Pendaftaran wajah aktif tidak ditemukan.', 'FACE_ENROLLMENT_NOT_FOUND');
  await face.deleteFace(enrollment.compreface_image_id);
  await query("UPDATE teacher_face_enrollments SET status='revoked',revoked_at=NOW() WHERE id=?", [enrollment.id]);
  await audit(req, 'attendance.face_enrollment_revoked', 'teacher_face_enrollment', enrollment.id, { teacher_record_id: teacher.id });
  res.json({ message: 'Pendaftaran wajah telah dicabut. Presensi biometrik memerlukan pendaftaran ulang.' });
}));

router.get('/enrollments', requirePerm('attendance.face.manage'), asyncHandler(async (req, res) => {
  const rows = await query(`SELECT t.id AS teacher_record_id,t.teacher_code,t.full_name,e.status,e.enrolled_at,e.revoked_at
    FROM teacher_records t LEFT JOIN teacher_face_enrollments e ON e.teacher_record_id=t.id
    WHERE t.employment_status='active' ORDER BY t.full_name`);
  res.json({ data: rows });
}));

router.delete('/enrollments/:teacherRecordId(\\d+)', requirePerm('attendance.face.manage'), asyncHandler(async (req, res) => {
  const teacherId = Number(req.params.teacherRecordId);
  const enrollment = await one("SELECT id,compreface_image_id FROM teacher_face_enrollments WHERE teacher_record_id=? AND status='active'", [teacherId]);
  if (!enrollment) throw new HttpError(404, 'Pendaftaran biometrik aktif tidak ditemukan.', 'FACE_ENROLLMENT_NOT_FOUND');
  await face.deleteFace(enrollment.compreface_image_id);
  await query("UPDATE teacher_face_enrollments SET status='revoked',revoked_at=NOW() WHERE id=?", [enrollment.id]);
  await audit(req, 'attendance.face_enrollment_revoked_by_admin', 'teacher_face_enrollment', enrollment.id, { teacher_record_id: teacherId });
  res.json({ message: 'Template biometrik guru berhasil dicabut.' });
}));

// =====================================================================
// GURU · Kalender riwayat & validasi
// =====================================================================
async function historyFor(teacherId, from, to) {
  const dailies = await query(`SELECT d.id,DATE_FORMAT(d.attendance_date,'%Y-%m-%d') AS date,d.check_in_at,d.check_out_at,d.late_minutes,d.early_checkout,d.status,d.source,
      d.correction_category,d.correction_reason,d.corrected_at,corrector.full_name AS corrector_name,d.original_json,d.teacher_acknowledged_at,d.teacher_acknowledgement_notes
    FROM teacher_daily_attendance d LEFT JOIN users corrector ON corrector.id=d.corrected_by
    WHERE d.teacher_record_id=? AND d.attendance_date BETWEEN ? AND ?`, [teacherId, from, to]);
  const dailyIds = dailies.map((d) => Number(d.id));
  const events = dailyIds.length ? await query(`SELECT id,daily_attendance_id,event_type,captured_at,location_risk,distance_m,accuracy_m,face_similarity,liveness_score,location_signals_json,
      (evidence_path IS NOT NULL) AS evidence_available FROM teacher_daily_events WHERE daily_attendance_id IN (${inList(dailyIds)})`, dailyIds) : [];
  const sessions = await query(`SELECT ats.id AS session_id,DATE_FORMAT(ats.starts_at,'%Y-%m-%d') AS date,ats.starts_at,ats.ends_at,c.name AS class_name,sub.name AS subject_name,
      tsa.id AS tsa_id,tsa.status AS teacher_status,tsa.source,COALESCE(tsa.review_status,'none') AS review_status,tsa.review_notes,tsa.reviewed_at,reviewer.full_name AS reviewer_name,
      tsa.teacher_acknowledged_at
    FROM attendance_sessions ats JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id
    LEFT JOIN classes c ON c.id=ats.class_id LEFT JOIN subjects sub ON sub.id=ta.subject_id
    LEFT JOIN teacher_session_attendance tsa ON tsa.session_id=ats.id AND tsa.teacher_record_id=ta.teacher_record_id
    LEFT JOIN users reviewer ON reviewer.id=tsa.reviewed_by
    WHERE ats.attendance_type='student' AND ta.teacher_record_id=? AND DATE(ats.starts_at) BETWEEN ? AND ?
    ORDER BY ats.starts_at`, [teacherId, from, to]);
  const sessionIds = sessions.map((s) => Number(s.session_id));
  const [photos, revisions, honorRows, rosterDays] = await Promise.all([
    sessionIds.length ? query(`SELECT id,session_id,photo_kind,captured_at,location_flag,distance_m,camera_facing,(evidence_path IS NOT NULL) AS evidence_available
      FROM teacher_activity_photos WHERE teacher_record_id=? AND session_id IN (${inList(sessionIds)})`, [teacherId, ...sessionIds]) : [],
    sessionIds.length ? query(`SELECT session_id,status,requested_status,created_at,decision_notes FROM attendance_revision_requests
      WHERE target_type='teacher_session' AND teacher_record_id=? AND session_id IN (${inList(sessionIds)}) ORDER BY id DESC`, [teacherId, ...sessionIds]) : [],
    query(`SELECT DATE_FORMAT(honor_date,'%Y-%m-%d') AS date,approved_jp,pending_jp,deduction_jp,payable_jp,rate_per_jp,amount,status,rate_missing FROM teacher_daily_honor
      WHERE teacher_record_id=? AND honor_date BETWEEN ? AND ?`, [teacherId, from, to]),
    query(`SELECT DISTINCT cs.day_of_week FROM class_schedules cs JOIN weekly_roster_versions rv ON rv.id=cs.roster_version_id AND rv.status='published'
      JOIN teaching_assignments ta ON ta.id=cs.teaching_assignment_id JOIN classes c ON c.id=ta.class_id AND c.is_active=1 WHERE ta.teacher_record_id=?`, [teacherId]),
  ]);
  const weekdays = new Set(rosterDays.map((r) => Number(r.day_of_week)));
  const today = honor.jakartaNow().date;
  const days = new Map();
  const dayOf = (date) => { if (!days.has(date)) days.set(date, { date, daily: null, sessions: [], honor: null, derived: null }); return days.get(date); };
  for (const d of dailies) {
    const day = dayOf(d.date);
    day.daily = { ...d, original_json: typeof d.original_json === 'string' ? JSON.parse(d.original_json) : d.original_json, events: events.filter((e) => Number(e.daily_attendance_id) === Number(d.id)) };
  }
  for (const s of sessions) {
    const released = ['approved', 'returned'].includes(s.review_status) && !!s.reviewed_at;
    const rev = revisions.find((x) => Number(x.session_id) === Number(s.session_id));
    dayOf(s.date).sessions.push({ ...s, released, teacher_status: released ? s.teacher_status : null,
      photos: photos.filter((p) => Number(p.session_id) === Number(s.session_id)),
      revision_deadline: released ? fmtDeadline(s.reviewed_at) : null,
      can_request_revision: released && isWithinRevisionWindow(s.reviewed_at) && !(rev && rev.status === 'pending'),
      revision: rev ? { status: rev.status, requested_status: rev.requested_status, created_at: rev.created_at, decision_notes: rev.decision_notes } : null });
  }
  for (const h of honorRows) dayOf(h.date).honor = h;
  // Hari berjadwal yang sudah lewat tanpa catatan presensi harian.
  let cursor = from; let guard = 0;
  while (cursor <= to && cursor < today && guard < 400) {
    const wd = new Date(`${cursor}T00:00:00Z`).getUTCDay() || 7;
    if (weekdays.has(wd) && !days.get(cursor)?.daily) dayOf(cursor).derived = 'no_record';
    cursor = honor.addDays(cursor, 1); guard += 1;
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

router.get('/history', requireTeacher, asyncHandler(async (req, res) => {
  const teacher = await requireTeacherProfile(req);
  const today = honor.jakartaNow().date;
  const from = String(req.query.from || `${today.slice(0, 7)}-01`); const to = String(req.query.to || today);
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to || (new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000 > 92) throw new HttpError(422, 'Rentang tanggal riwayat presensi tidak valid (maksimal 3 bulan).', 'DATE_RANGE_INVALID');
  const policy = await honor.getPolicy();
  res.json({ data: await historyFor(teacher.id, from, to), meta: { from, to, today, revision_window_days: REVISION_WINDOW_DAYS, policy: publicPolicy(policy) } });
}));

// Validasi guru per hari: presensi harian + pertemuan yang sudah disetujui Operator.
router.post('/daily/:date/acknowledge', requireTeacher, asyncHandler(async (req, res) => {
  const date = String(req.params.date || '');
  if (!DATE_RE.test(date)) throw new HttpError(422, 'Tanggal tidak valid.', 'VALIDATION_ERROR');
  const teacher = await requireTeacherProfile(req);
  const notes = String(req.body.notes || '').trim().slice(0, 500) || null;
  const result = await withTransaction(async (conn) => {
    const daily = await one('SELECT * FROM teacher_daily_attendance WHERE teacher_record_id=? AND attendance_date=? FOR UPDATE', [teacher.id, date], conn);
    if (!daily) throw new HttpError(404, 'Tidak ada presensi harian pada tanggal tersebut.', 'DAILY_NOT_FOUND');
    if (daily.teacher_acknowledged_at) throw new HttpError(409, 'Riwayat hari ini sudah divalidasi.', 'ATTENDANCE_ALREADY_ACKNOWLEDGED');
    const closed = !!daily.check_out_at || daily.source === 'operator' || date < honor.jakartaNow().date;
    if (!closed) throw new HttpError(409, 'Validasi tersedia setelah presensi keluar tercatat.', 'DAILY_NOT_CLOSED');
    const pending = await one(`SELECT COUNT(*) AS n FROM teacher_session_attendance tsa JOIN attendance_sessions ats ON ats.id=tsa.session_id
      WHERE tsa.teacher_record_id=? AND DATE(ats.starts_at)=? AND tsa.review_status='pending'`, [teacher.id, date], conn);
    if (Number(pending.n)) throw new HttpError(409, `Masih ada ${pending.n} pertemuan yang menunggu verifikasi Operator.`, 'SESSIONS_PENDING');
    await query('UPDATE teacher_daily_attendance SET teacher_acknowledged_at=NOW(),teacher_acknowledgement_notes=? WHERE id=?', [notes, daily.id], conn);
    const acked = await query(`UPDATE teacher_session_attendance tsa JOIN attendance_sessions ats ON ats.id=tsa.session_id
      SET tsa.teacher_acknowledged_at=NOW(),tsa.teacher_acknowledgement_notes=?
      WHERE tsa.teacher_record_id=? AND DATE(ats.starts_at)=? AND tsa.review_status='approved' AND tsa.teacher_acknowledged_at IS NULL`, [notes, teacher.id, date], conn);
    await audit(req, 'attendance.teacher_day_acknowledged', 'teacher_daily_attendance', daily.id, { date, sessions_acknowledged: acked.affectedRows }, conn);
    return { sessions: acked.affectedRows };
  });
  res.json({ message: `Riwayat presensi ${date} berhasil divalidasi${result.sessions ? ` (${result.sessions} pertemuan)` : ''}.`, data: result });
}));

// Kompatibilitas: validasi per pertemuan.
router.post('/:sessionId(\\d+)/acknowledge', requireTeacher, asyncHandler(async (req, res) => {
  const sessionId = Number(req.params.sessionId); const teacher = await requireTeacherProfile(req);
  const row = await one('SELECT id,review_status,teacher_acknowledged_at FROM teacher_session_attendance WHERE session_id=? AND teacher_record_id=?', [sessionId, teacher.id]);
  if (!row || row.review_status !== 'approved') throw new HttpError(409, 'Riwayat hanya dapat divalidasi setelah Operator menyetujuinya.', 'ATTENDANCE_NOT_APPROVED');
  if (row.teacher_acknowledged_at) throw new HttpError(409, 'Riwayat pertemuan ini sudah divalidasi.', 'ATTENDANCE_ALREADY_ACKNOWLEDGED');
  await query('UPDATE teacher_session_attendance SET teacher_acknowledged_at=NOW(),teacher_acknowledgement_notes=? WHERE id=?', [String(req.body.notes || '').trim().slice(0, 500) || null, row.id]);
  await audit(req, 'attendance.teacher_acknowledged', 'teacher_session_attendance', row.id, { session_id: sessionId });
  res.json({ message: 'Riwayat presensi pertemuan berhasil divalidasi.' });
}));

// =====================================================================
// OPERATOR · Kebijakan, monitor harian, koreksi, verifikasi foto kegiatan
// =====================================================================
const timeField = z.string().regex(TIME_RE, 'Format jam HH:MM').transform((v) => (v.length === 5 ? `${v}:00` : v));
const locationPolicySchema = z.object({
  latitude: z.coerce.number().min(-90).max(90), longitude: z.coerce.number().min(-180).max(180),
  radius_m: z.coerce.number().int().min(20).max(1000).default(100), max_accuracy_m: z.coerce.number().int().min(5).max(250).default(50),
  check_in_opens_at: timeField.default('05:00:00'), check_in_deadline: timeField.default('07:30:00'),
  jp_minutes: z.coerce.number().int().min(20).max(90).default(45), late_deduction_jp: z.coerce.number().min(0).max(8).default(1),
  activity_photo_lead_minutes: z.coerce.number().int().min(0).max(120).default(15),
}).refine((v) => v.check_in_opens_at < v.check_in_deadline, { message: 'Jam buka presensi harus sebelum batas tepat waktu.', path: ['check_in_deadline'] });

router.get('/policy', requirePerm('attendance.view'), asyncHandler(async (req, res) => {
  const policy = await one('SELECT latitude,longitude,radius_m,max_accuracy_m,check_in_opens_at,check_in_deadline,jp_minutes,late_deduction_jp,activity_photo_lead_minutes,updated_at FROM school_attendance_policy WHERE id=1');
  res.json({ data: policy || null });
}));
router.put('/policy', requirePerm('attendance.view'), asyncHandler(async (req, res) => {
  const parsed = locationPolicySchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, 'Pengaturan presensi tidak valid. Periksa koordinat, radius, akurasi, dan jam.', 'VALIDATION_ERROR', parsed.error.flatten());
  const v = parsed.data;
  await query(`INSERT INTO school_attendance_policy (id,latitude,longitude,radius_m,max_accuracy_m,check_in_opens_at,check_in_deadline,jp_minutes,late_deduction_jp,activity_photo_lead_minutes,updated_by)
    VALUES (1,?,?,?,?,?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE latitude=VALUES(latitude),longitude=VALUES(longitude),radius_m=VALUES(radius_m),max_accuracy_m=VALUES(max_accuracy_m),check_in_opens_at=VALUES(check_in_opens_at),
      check_in_deadline=VALUES(check_in_deadline),jp_minutes=VALUES(jp_minutes),late_deduction_jp=VALUES(late_deduction_jp),activity_photo_lead_minutes=VALUES(activity_photo_lead_minutes),updated_by=VALUES(updated_by)`,
  [v.latitude, v.longitude, v.radius_m, v.max_accuracy_m, v.check_in_opens_at, v.check_in_deadline, v.jp_minutes, v.late_deduction_jp, v.activity_photo_lead_minutes, req.user.id]);
  await audit(req, 'attendance.location_policy_updated', 'school_attendance_policy', 1, { radius_m: v.radius_m, max_accuracy_m: v.max_accuracy_m, check_in_deadline: v.check_in_deadline, jp_minutes: v.jp_minutes, late_deduction_jp: v.late_deduction_jp });
  res.json({ message: 'Kebijakan presensi berhasil disimpan. Perubahan berlaku untuk presensi berikutnya.' });
}));

// Rekap presensi harian semua guru pada satu tanggal.
router.get('/daily/monitor', requirePerm('attendance.view'), asyncHandler(async (req, res) => {
  const today = honor.jakartaNow().date;
  const date = DATE_RE.test(String(req.query.date || '')) ? String(req.query.date) : today;
  const policy = await honor.getPolicy();
  const teachers = await query(`SELECT DISTINCT t.id,t.full_name,t.teacher_code FROM teacher_records t JOIN user_roles ur ON ur.user_id=t.user_id JOIN roles r ON r.id=ur.role_id
    WHERE t.employment_status='active' AND r.code='guru' ORDER BY t.full_name`);
  const [dailies, lessons, sessions, photoCounts, honorRows] = await Promise.all([
    query(`SELECT d.*,corrector.full_name AS corrector_name FROM teacher_daily_attendance d LEFT JOIN users corrector ON corrector.id=d.corrected_by WHERE d.attendance_date=?`, [date]),
    query(`SELECT ta.teacher_record_id,COUNT(*) AS lessons,MIN(cs.starts_at) AS first_start,MAX(cs.ends_at) AS last_end,SUM(GREATEST(1,ROUND(TIME_TO_SEC(TIMEDIFF(cs.ends_at,cs.starts_at))/60/?))) AS jp
      FROM class_schedules cs JOIN weekly_roster_versions rv ON rv.id=cs.roster_version_id AND rv.status='published'
      JOIN teaching_assignments ta ON ta.id=cs.teaching_assignment_id JOIN classes c ON c.id=ta.class_id AND c.is_active=1
      WHERE cs.day_of_week=WEEKDAY(?)+1 GROUP BY ta.teacher_record_id`, [policy.jp_minutes, date]),
    query(`SELECT ta.teacher_record_id,SUM(tsa.review_status='pending') AS pending,SUM(tsa.review_status='approved') AS approved,SUM(tsa.review_status='returned') AS returned
      FROM attendance_sessions ats JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id
      JOIN teacher_session_attendance tsa ON tsa.session_id=ats.id AND tsa.teacher_record_id=ta.teacher_record_id
      WHERE ats.attendance_type='student' AND DATE(ats.starts_at)=? GROUP BY ta.teacher_record_id`, [date]),
    query(`SELECT p.teacher_record_id,COUNT(DISTINCT p.session_id) AS sessions_with_photos FROM teacher_activity_photos p JOIN attendance_sessions ats ON ats.id=p.session_id
      WHERE DATE(ats.starts_at)=? GROUP BY p.teacher_record_id`, [date]),
    query('SELECT teacher_record_id,payable_jp,deduction_jp,amount,status FROM teacher_daily_honor WHERE honor_date=?', [date]),
  ]);
  const dailyIds = dailies.map((d) => Number(d.id));
  const events = dailyIds.length ? await query(`SELECT id,daily_attendance_id,event_type,captured_at,location_risk,distance_m,accuracy_m,face_similarity,liveness_score,(evidence_path IS NOT NULL) AS evidence_available
    FROM teacher_daily_events WHERE daily_attendance_id IN (${inList(dailyIds)})`, dailyIds) : [];
  const by = (rows, id) => rows.find((r) => Number(r.teacher_record_id) === Number(id)) || null;
  const extraIds = dailies.map((d) => Number(d.teacher_record_id)).filter((id) => !teachers.some((t) => Number(t.id) === id));
  const extra = extraIds.length ? await query(`SELECT id,full_name,teacher_code FROM teacher_records WHERE id IN (${inList(extraIds)})`, extraIds) : [];
  const rows = [...teachers, ...extra].map((t) => {
    const daily = by(dailies, t.id); const lesson = by(lessons, t.id);
    let state = 'off';
    if (daily) state = daily.source === 'operator' ? 'corrected' : (['present', 'late'].includes(daily.status) && !daily.check_out_at ? (date < today ? 'no_checkout' : 'working') : daily.status);
    else if (lesson) state = date < today ? 'no_record' : 'not_yet';
    return { teacher_record_id: t.id, full_name: t.full_name, teacher_code: t.teacher_code, state,
      daily: daily ? { ...daily, original_json: typeof daily.original_json === 'string' ? JSON.parse(daily.original_json) : daily.original_json, events: events.filter((e) => Number(e.daily_attendance_id) === Number(daily.id)) } : null,
      lessons: lesson ? { count: Number(lesson.lessons), jp: Number(lesson.jp), first_start: hm(lesson.first_start), last_end: hm(lesson.last_end) } : null,
      sessions: by(sessions, t.id) ? { pending: Number(by(sessions, t.id).pending || 0), approved: Number(by(sessions, t.id).approved || 0), returned: Number(by(sessions, t.id).returned || 0) } : { pending: 0, approved: 0, returned: 0 },
      sessions_with_photos: Number(by(photoCounts, t.id)?.sessions_with_photos || 0), honor: by(honorRows, t.id) };
  }).filter((r) => r.state !== 'off' || r.daily);
  const count = (s) => rows.filter((r) => r.state === s).length;
  res.json({ data: rows, meta: { date, today, policy: publicPolicy(policy), counts: { present: count('present') + count('working'), late: count('late'), no_checkout: count('no_checkout'), no_record: count('no_record') + count('not_yet'), corrected: count('corrected'), leave: count('permission') + count('sick') + count('duty') + count('absent') } } });
}));

const correctionSchema = z.object({
  teacher_record_id: z.coerce.number().int().positive(), date: z.string().regex(DATE_RE),
  status: z.enum(['present', 'late', 'permission', 'sick', 'duty', 'absent']),
  check_in_time: z.string().regex(TIME_RE).optional().or(z.literal('')), check_out_time: z.string().regex(TIME_RE).optional().or(z.literal('')),
  category: z.enum(['network_failure', 'device_failure', 'system_error', 'official_duty', 'permission', 'sick', 'other']),
  reason: z.string().trim().min(10, 'Alasan koreksi minimal 10 karakter.').max(500),
});
const CATEGORY_LABEL = { network_failure: 'gangguan jaringan', device_failure: 'gangguan perangkat', system_error: 'kesalahan sistem', official_duty: 'tugas dinas', permission: 'izin', sick: 'sakit', other: 'lainnya' };

router.post('/daily/correction', requirePerm('attendance.view'), asyncHandler(async (req, res) => {
  const parsed = correctionSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Data koreksi tidak valid.', 'VALIDATION_ERROR', parsed.error.flatten());
  const v = parsed.data;
  const today = honor.jakartaNow().date;
  if (v.date > today) throw new HttpError(422, 'Koreksi hanya untuk hari ini atau tanggal yang sudah lewat.', 'DATE_IN_FUTURE');
  const teacher = await one("SELECT id,full_name FROM teacher_records WHERE id=?", [v.teacher_record_id]);
  if (!teacher) throw new HttpError(404, 'Data guru tidak ditemukan.', 'TEACHER_NOT_FOUND');
  const locked = await one(`SELECT p.name FROM teacher_daily_honor h JOIN teacher_payroll_periods p ON p.id=h.payroll_period_id
    WHERE h.teacher_record_id=? AND h.honor_date=? AND p.status IN ('pending_approval','approved','paid')`, [v.teacher_record_id, v.date]);
  if (locked) throw new HttpError(409, `Honor tanggal ini sudah masuk periode "${locked.name}" yang diajukan/dibayar. Kembalikan periode ke draft sebelum mengoreksi.`, 'PAYROLL_LOCKED');
  const policy = await honor.getPolicy();
  const toTime = (t) => (t ? (t.length === 5 ? `${t}:00` : t) : null);
  const inTime = toTime(v.check_in_time); const outTime = toTime(v.check_out_time);
  if (inTime && outTime && outTime < inTime) throw new HttpError(422, 'Jam keluar tidak boleh sebelum jam masuk.', 'VALIDATION_ERROR');
  const out = await withTransaction(async (conn) => {
    const row = await one('SELECT * FROM teacher_daily_attendance WHERE teacher_record_id=? AND attendance_date=? FOR UPDATE', [v.teacher_record_id, v.date], conn);
    const working = ['present', 'late'].includes(v.status);
    const checkIn = working ? (inTime ? `${v.date} ${inTime}` : row?.check_in_at || null) : null;
    const checkOut = working ? (outTime ? `${v.date} ${outTime}` : row?.check_out_at || null) : null;
    let late = 0;
    if (v.status === 'late') late = checkIn ? Math.max(1, honor.minutesOf(checkIn.slice(11)) - honor.minutesOf(policy.check_in_deadline)) : Number(row?.late_minutes || 1);
    const keepOriginal = row?.original_json ? (typeof row.original_json === 'string' ? row.original_json : JSON.stringify(row.original_json)) : null;
    const original = row ? (keepOriginal || JSON.stringify({ status: row.status, check_in_at: row.check_in_at, check_out_at: row.check_out_at, late_minutes: row.late_minutes, source: row.source })) : JSON.stringify({ status: null, note: 'Tidak ada catatan sistem' });
    if (row) {
      await query(`UPDATE teacher_daily_attendance SET status=?,check_in_at=?,check_out_at=?,late_minutes=?,source='operator',correction_category=?,correction_reason=?,corrected_by=?,corrected_at=NOW(),
        original_json=?,teacher_acknowledged_at=NULL,teacher_acknowledgement_notes=NULL WHERE id=?`, [v.status, checkIn, checkOut, late, v.category, v.reason, req.user.id, original, row.id], conn);
    } else {
      await query(`INSERT INTO teacher_daily_attendance (teacher_record_id,attendance_date,check_in_at,check_out_at,late_minutes,status,source,correction_category,correction_reason,corrected_by,corrected_at,original_json)
        VALUES (?,?,?,?,?,?,'operator',?,?,?,NOW(),?)`, [v.teacher_record_id, v.date, checkIn, checkOut, late, v.status, v.category, v.reason, req.user.id, original], conn);
    }
    await audit(req, 'attendance.teacher_daily_corrected', 'teacher_daily_attendance', v.teacher_record_id, { date: v.date, status: v.status, category: v.category, reason: v.reason, previous: row ? { status: row.status, source: row.source } : null }, conn);
    return { late };
  });
  const label = { present: 'Hadir tepat waktu', late: `Terlambat ${out.late} menit`, permission: 'Izin', sick: 'Sakit', duty: 'Dinas luar', absent: 'Tidak hadir' }[v.status];
  try {
    await notifyTeacherRecord(v.teacher_record_id, 'attendance_teacher_daily_corrected', 'Presensi harian dikoreksi Operator',
      `Presensi ${v.date} ditetapkan "${label}" karena ${CATEGORY_LABEL[v.category]}: ${v.reason}`, '/dashboard/checkin', null, { action: 'Buka kalender presensi' });
  } catch (err) { console.error('[notify] koreksi harian:', err.message); }
  await honor.safeRecalc(v.teacher_record_id, v.date);
  res.json({ message: `Presensi ${teacher.full_name} tanggal ${v.date} dikoreksi menjadi "${label}" dan tampil di kalender guru.` });
}));

router.get('/monitor', requirePerm('leadership.school.view', 'leadership.foundation.view'), asyncHandler(async (req, res) => {
  const to = String(req.query.to || honor.jakartaNow().date);
  const from = String(req.query.from || honor.addDays(honor.jakartaNow().date, -29));
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) throw new HttpError(422, 'Rentang tanggal monitoring tidak valid.', 'DATE_RANGE_INVALID');
  const rows = await query(`SELECT ats.id AS session_id,ats.starts_at,ats.ends_at,c.name AS class_name,sub.name AS subject_name,t.full_name AS teacher_name,
      tsa.status AS teacher_status,tsa.review_status AS teacher_review_status,tsa.teacher_acknowledged_at,
      COUNT(DISTINCT ar.student_record_id) AS marked_students,
      COUNT(DISTINCT CASE WHEN ar.status='present' THEN ar.student_record_id END) AS present_students,
      COUNT(DISTINCT CASE WHEN ar.status='late' THEN ar.student_record_id END) AS late_students,
      COUNT(DISTINCT CASE WHEN ar.status='sick' THEN ar.student_record_id END) AS sick_students,
      COUNT(DISTINCT CASE WHEN ar.status='permission' THEN ar.student_record_id END) AS permission_students,
      COUNT(DISTINCT CASE WHEN ar.status='absent' THEN ar.student_record_id END) AS absent_students,
      (SELECT COUNT(*) FROM student_class_enrollments e WHERE e.class_id=ats.class_id AND e.status='active') AS roster_students,
      ats.review_status AS student_review_status
    FROM attendance_sessions ats JOIN classes c ON c.id=ats.class_id LEFT JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id
    LEFT JOIN subjects sub ON sub.id=ta.subject_id LEFT JOIN teacher_records t ON t.id=ta.teacher_record_id
    LEFT JOIN teacher_session_attendance tsa ON tsa.session_id=ats.id AND tsa.teacher_record_id=ta.teacher_record_id
    LEFT JOIN attendance_records ar ON ar.session_id=ats.id AND ar.person_type='student'
    WHERE ats.attendance_type='student' AND DATE(ats.starts_at) BETWEEN ? AND ?
    GROUP BY ats.id,ats.starts_at,ats.ends_at,c.name,sub.name,t.full_name,tsa.status,tsa.review_status,tsa.teacher_acknowledged_at,ats.class_id,ats.review_status
    ORDER BY ats.starts_at DESC LIMIT 500`, [from, to]);
  const num = ['marked_students', 'roster_students', 'present_students', 'late_students', 'sick_students', 'permission_students', 'absent_students'];
  res.json({ data: rows.map((r) => ({ ...r, ...Object.fromEntries(num.map((k) => [k, Number(r[k])])) })), period: { from, to } });
}));

router.get('/review-queue', requirePerm('attendance.view'), asyncHandler(async (req, res) => {
  const rows = await query(`SELECT ev.id,ev.session_id,ev.teacher_record_id,ev.event_type,ev.event_status,ev.face_verified,ev.face_similarity,ev.liveness_status,ev.liveness_score,ev.distance_m,ev.accuracy_m,ev.location_risk,ev.evidence_path IS NOT NULL AS evidence_available,ev.captured_at,t.full_name AS teacher_name,c.name AS class_name,sub.name AS subject_name,tsa.review_status
    FROM teacher_attendance_events ev JOIN teacher_records t ON t.id=ev.teacher_record_id JOIN attendance_sessions ats ON ats.id=ev.session_id LEFT JOIN classes c ON c.id=ats.class_id LEFT JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id LEFT JOIN subjects sub ON sub.id=ta.subject_id LEFT JOIN teacher_session_attendance tsa ON tsa.session_id=ev.session_id AND tsa.teacher_record_id=ev.teacher_record_id
    WHERE tsa.id IS NULL OR tsa.review_status IN ('pending','returned') ORDER BY ev.captured_at DESC LIMIT 250`);
  res.json({ data: rows });
}));

// Bukti presensi wajah per pertemuan (data lama sebelum revisi 2026-12).
router.get('/evidence/:eventId(\\d+)', requirePerm('attendance.view'), asyncHandler(async (req, res) => {
  const row = await one('SELECT evidence_path FROM teacher_attendance_events WHERE id=?', [Number(req.params.eventId)]);
  if (!row) throw new HttpError(404, 'Bukti presensi tidak ditemukan.', 'EVIDENCE_NOT_FOUND');
  sendEvidence(res, row.evidence_path);
}));

// Antrean verifikasi foto kegiatan per pertemuan.
router.get('/verification', requirePerm('attendance.view'), asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'pending');
  const today = honor.jakartaNow().date;
  const to = DATE_RE.test(String(req.query.to || '')) ? String(req.query.to) : today;
  const from = DATE_RE.test(String(req.query.from || '')) ? String(req.query.from) : honor.addDays(today, -30);
  if (from > to) throw new HttpError(422, 'Rentang tanggal tidak valid.', 'DATE_RANGE_INVALID');
  const filter = { pending: "tsa.review_status='pending'", returned: "tsa.review_status='returned'", approved: "tsa.review_status='approved'", incomplete: 'tsa.id IS NULL', all: '1=1' }[status] || "tsa.review_status='pending'";
  const sessions = await query(`SELECT ats.id AS session_id,ats.starts_at,ats.ends_at,DATE_FORMAT(ats.starts_at,'%Y-%m-%d') AS date,t.id AS teacher_record_id,t.full_name AS teacher_name,t.teacher_code,
      c.name AS class_name,sub.name AS subject_name,tsa.id AS tsa_id,tsa.status AS teacher_status,tsa.source,tsa.review_status,tsa.review_notes,tsa.reviewed_at,reviewer.full_name AS reviewer_name
    FROM attendance_sessions ats JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id JOIN teacher_records t ON t.id=ta.teacher_record_id
    LEFT JOIN classes c ON c.id=ats.class_id LEFT JOIN subjects sub ON sub.id=ta.subject_id
    LEFT JOIN teacher_session_attendance tsa ON tsa.session_id=ats.id AND tsa.teacher_record_id=t.id
    LEFT JOIN users reviewer ON reviewer.id=tsa.reviewed_by
    WHERE ats.attendance_type='student' AND DATE(ats.starts_at) BETWEEN ? AND ? AND ${filter}
    ORDER BY ats.starts_at DESC LIMIT 300`, [from, to]);
  const ids = sessions.map((x) => Number(x.session_id));
  const [photos, legacy, dailies] = ids.length ? await Promise.all([
    query(`SELECT id,session_id,teacher_record_id,photo_kind,captured_at,client_captured_at,camera_facing,distance_m,accuracy_m,location_flag,stamp_text,(evidence_path IS NOT NULL) AS evidence_available
      FROM teacher_activity_photos WHERE session_id IN (${inList(ids)})`, ids),
    query(`SELECT id,session_id,teacher_record_id,event_type,event_status,face_similarity,liveness_score,distance_m,location_risk,captured_at,(evidence_path IS NOT NULL) AS evidence_available
      FROM teacher_attendance_events WHERE session_id IN (${inList(ids)})`, ids),
    query(`SELECT teacher_record_id,DATE_FORMAT(attendance_date,'%Y-%m-%d') AS date,check_in_at,check_out_at,status,late_minutes,source FROM teacher_daily_attendance
      WHERE attendance_date BETWEEN ? AND ?`, [from, to]),
  ]) : [[], [], []];
  // Pertemuan tanpa keputusan (foto belum lengkap) ikut dihitung agar Operator dapat menetapkan status bila perlu.
  const counts = await one(`SELECT SUM(tsa.review_status='pending') AS pending,SUM(tsa.review_status='returned') AS returned,SUM(tsa.review_status='approved') AS approved,SUM(tsa.id IS NULL) AS incomplete
    FROM attendance_sessions ats JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id
    LEFT JOIN teacher_session_attendance tsa ON tsa.session_id=ats.id AND tsa.teacher_record_id=ta.teacher_record_id
    WHERE ats.attendance_type='student' AND DATE(ats.starts_at) BETWEEN ? AND ?`, [from, to]);
  const mine = (rows, x) => rows.filter((e) => Number(e.session_id) === Number(x.session_id) && Number(e.teacher_record_id) === Number(x.teacher_record_id));
  res.json({ data: sessions.map((x) => ({ ...x, photos: mine(photos, x), legacy_events: mine(legacy, x), daily: dailies.find((d) => Number(d.teacher_record_id) === Number(x.teacher_record_id) && d.date === x.date) || null, complete: !!x.tsa_id })),
    meta: { from, to, status, counts: { pending: Number(counts?.pending || 0), returned: Number(counts?.returned || 0), approved: Number(counts?.approved || 0), incomplete: Number(counts?.incomplete || 0) } } });
}));

router.post('/verification/:sessionId(\\d+)/decision', requirePerm('attendance.view'), asyncHandler(async (req, res) => {
  const sessionId = Number(req.params.sessionId);
  const decision = String(req.body.decision || ''); const notes = String(req.body.notes || '').trim().slice(0, 500);
  const manualStatus = String(req.body.status || '');
  if (!['approved', 'returned'].includes(decision)) throw new HttpError(422, 'Keputusan verifikasi tidak valid.', 'VALIDATION_ERROR');
  if (decision === 'returned' && notes.length < 5) throw new HttpError(422, 'Alasan penolakan minimal 5 karakter agar guru mengetahui temuan audit.', 'REVIEW_NOTE_REQUIRED');
  const outcome = await withTransaction(async (conn) => {
    const session = await one(`SELECT ats.id,ats.starts_at,ta.teacher_record_id,c.name AS class_name,sub.name AS subject_name FROM attendance_sessions ats
      JOIN teaching_assignments ta ON ta.id=ats.teaching_assignment_id LEFT JOIN classes c ON c.id=ats.class_id LEFT JOIN subjects sub ON sub.id=ta.subject_id
      WHERE ats.id=? AND ats.attendance_type='student' FOR UPDATE`, [sessionId], conn);
    if (!session) throw new HttpError(404, 'Pertemuan tidak ditemukan.', 'ATTENDANCE_SESSION_NOT_FOUND');
    const locked = await one(`SELECT p.name FROM teacher_daily_honor h JOIN teacher_payroll_periods p ON p.id=h.payroll_period_id
      WHERE h.teacher_record_id=? AND h.honor_date=DATE(?) AND p.status IN ('pending_approval','approved','paid')`, [session.teacher_record_id, session.starts_at], conn);
    if (locked) throw new HttpError(409, `Honor tanggal ini sudah masuk periode "${locked.name}". Kembalikan periode ke draft terlebih dahulu.`, 'PAYROLL_LOCKED');
    let tsa = await one('SELECT id,review_status,status FROM teacher_session_attendance WHERE session_id=? AND teacher_record_id=? FOR UPDATE', [sessionId, session.teacher_record_id], conn);
    if (!tsa) {
      // Foto kegiatan belum lengkap: Operator menetapkan status berdasarkan bukti yang tersedia.
      if (!['present', 'absent', 'permission', 'sick'].includes(manualStatus)) throw new HttpError(422, 'Foto kegiatan belum lengkap. Pilih status kehadiran berdasarkan bukti yang tersedia.', 'MANUAL_STATUS_REQUIRED');
      if (notes.length < 5) throw new HttpError(422, 'Catatan audit wajib diisi untuk pertemuan yang foto kegiatannya tidak lengkap.', 'REVIEW_NOTE_REQUIRED');
      const ins = await query(`INSERT INTO teacher_session_attendance (session_id,teacher_record_id,status,source,notes,recorded_by,review_status,reviewed_by,reviewed_at,review_notes)
        VALUES (?,?,?,'manual_admin',?,?,?,?,NOW(),?)`, [sessionId, session.teacher_record_id, manualStatus, 'Ditetapkan Operator karena foto kegiatan tidak lengkap.', req.user.id, decision, req.user.id, notes], conn);
      tsa = { id: ins.insertId, status: manualStatus };
    } else {
      if (tsa.review_status !== 'pending') throw new HttpError(409, 'Presensi ini sudah diputuskan. Gunakan alur revisi presensi (maksimal 7 hari) untuk perubahan.', 'ALREADY_REVIEWED');
      if (decision === 'approved' && notes.length < 5) {
        const ph = await one('SELECT COUNT(DISTINCT photo_kind) AS n FROM teacher_activity_photos WHERE session_id=? AND teacher_record_id=?', [sessionId, session.teacher_record_id], conn);
        if (Number(ph?.n || 0) < 2) throw new HttpError(422, 'Foto kegiatan pertemuan ini tidak lengkap. Tulis dasar keputusan (minimal 5 karakter) sebelum menyetujui.', 'REVIEW_NOTE_REQUIRED');
      }
      await query('UPDATE teacher_session_attendance SET review_status=?,reviewed_by=?,reviewed_at=NOW(),review_notes=? WHERE id=?', [decision, req.user.id, notes || null, tsa.id], conn);
    }
    await audit(req, `attendance.teacher_session.${decision}`, 'teacher_session_attendance', tsa.id, { session_id: sessionId, decision, notes, manual_status: manualStatus || null }, conn);
    await notifyTeacherRecord(session.teacher_record_id, decision === 'approved' ? 'attendance_teacher_approved' : 'attendance_teacher_returned',
      decision === 'approved' ? 'Foto kegiatan mengajar disetujui' : 'Foto kegiatan mengajar ditolak',
      `${session.subject_name || 'Pertemuan'} ${session.class_name || ''} (${String(session.starts_at).slice(0, 16)}): ${decision === 'approved' ? 'foto kegiatan lolos verifikasi Operator dan dihitung dalam honor.' : `hasil verifikasi Operator — ${notes}`} Revisi dapat diajukan paling lambat ${REVISION_WINDOW_DAYS} hari.`,
      '/dashboard/checkin', conn, { action: 'Buka kalender presensi' });
    return { tsa_id: tsa.id, decision, teacher_record_id: session.teacher_record_id, date: String(session.starts_at).slice(0, 10) };
  });
  await honor.safeRecalc(outcome.teacher_record_id, outcome.date);
  res.json({ message: decision === 'approved' ? 'Pertemuan disetujui, dirilis ke kalender guru, dan dihitung dalam honor harian.' : 'Pertemuan ditolak dengan catatan; status tampil sebagai Ditolak di kalender guru.', data: { tsa_id: outcome.tsa_id, decision } });
}));

module.exports = router;
