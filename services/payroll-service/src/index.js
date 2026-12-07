// payroll-service
// Honor guru & tenaga kependidikan: komponen honor, perhitungan dari presensi, slip, rekap.
// Prefix API (diteruskan oleh infra/gateway/default.conf): /api/payroll
//
// Definisi layanan dibaca oleh ./server.js (container) dan tools/dev-server (all-in-one lokal/tes).
// Aturan batas: file di folder ini hanya boleh mengimpor folder ini sendiri, #core/*, #domain/*, dan paket npm.
const payroll = require('./routes/payroll.routes');

function mount(app) {
  app.use('/api/payroll', payroll);
}

module.exports = {
  name: 'payroll-service',
  mount,
};
