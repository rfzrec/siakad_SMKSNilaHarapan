// academic-service
// Akademik: dasbor, data master, kelas & jadwal, presensi murid/guru (wajah + liveness), revisi presensi, PKL, buku induk, BK.
// Prefix API (diteruskan oleh infra/gateway/default.conf): /api/dashboard, /api/academics, /api/teacher-attendance, /api/masters, /api/attendance-revisions, /api/pkl, /api/records, /api/counseling
//
// Definisi layanan dibaca oleh ./server.js (container) dan tools/dev-server (all-in-one lokal/tes).
// Aturan batas: file di folder ini hanya boleh mengimpor folder ini sendiri, #core/*, #domain/*, dan paket npm.
const dashboard = require('./routes/dashboard.routes');
const academics = require('./routes/academics.routes');
const teacherAttendance = require('./routes/teacher-attendance.routes');
const masters = require('./routes/masters.routes');
const attendanceRevisions = require('./routes/attendance-revisions.routes');
const pkl = require('./routes/pkl.routes');
const records = require('./routes/records.routes');
const counseling = require('./routes/counseling.routes');

const internal = require('./internal');

function mount(app) {
  app.use('/api/dashboard', dashboard);
  app.use('/api/academics', academics);
  app.use('/api/teacher-attendance', teacherAttendance);
  app.use('/api/masters', masters);
  app.use('/api/attendance-revisions', attendanceRevisions);
  app.use('/api/pkl', pkl);
  app.use('/api/records', records);
  app.use('/api/counseling', counseling);
}

module.exports = {
  name: 'academic-service',
  mount,
  // Metode RPC internal yang boleh dipanggil layanan lain (lihat src/internal/).
  internal,
};
