// assessment-service
// Penilaian & e-Rapor: input nilai, rekap, deskripsi capaian, cetak rapor.
// Prefix API (diteruskan oleh infra/gateway/default.conf): /api/assessments, /api/erapor
//
// Definisi layanan dibaca oleh ./server.js (container) dan tools/dev-server (all-in-one lokal/tes).
// Aturan batas: file di folder ini hanya boleh mengimpor folder ini sendiri, #core/*, #domain/*, dan paket npm.
const assessments = require('./routes/assessments.routes');
const erapor = require('./routes/erapor.routes');

function mount(app) {
  app.use('/api/assessments', assessments);
  app.use('/api/erapor', erapor);
}

module.exports = {
  name: 'assessment-service',
  mount,
};
