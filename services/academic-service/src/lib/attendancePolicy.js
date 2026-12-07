// Kebijakan bersama presensi guru dan murid.
// Status presensi dianggap "dirilis" (ditampilkan ke guru/murid) setelah Operator memverifikasi.
// Sejak saat rilis, status masih dapat direvisi paling lama REVISION_WINDOW_DAYS hari.
const REVISION_WINDOW_DAYS = 7;
const DAY_MS = 86400000;

function parseDbDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  // Kolom DATETIME dibaca sebagai string (dateStrings=true) dalam zona waktu server (Asia/Jakarta).
  const d = new Date(String(value).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
}

function revisionDeadline(releasedAt) {
  const d = parseDbDate(releasedAt);
  return d ? new Date(d.getTime() + REVISION_WINDOW_DAYS * DAY_MS) : null;
}

function isWithinRevisionWindow(releasedAt, now = new Date()) {
  const deadline = revisionDeadline(releasedAt);
  return !!deadline && now.getTime() <= deadline.getTime();
}

function fmtDeadline(releasedAt) {
  const d = revisionDeadline(releasedAt);
  if (!d) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const STUDENT_STATUSES = ['present', 'late', 'sick', 'permission', 'absent'];
const TEACHER_STATUSES = ['present', 'absent', 'permission', 'sick'];
const STATUS_LABEL = { present: 'Hadir', late: 'Terlambat', sick: 'Sakit', permission: 'Izin', absent: 'Alpa', pending: 'Menunggu' };

module.exports = { REVISION_WINDOW_DAYS, revisionDeadline, isWithinRevisionWindow, fmtDeadline, STUDENT_STATUSES, TEACHER_STATUSES, STATUS_LABEL };
