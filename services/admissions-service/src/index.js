// admissions-service
// SPMB (penerimaan murid baru): portal pendaftar, berkas & verifikasi, seleksi, integrasi ke data murid, laporan.
// Prefix API (diteruskan oleh infra/gateway/default.conf): /api/admissions/me, /api/admissions/applications, /api/admissions/selections, /api/admissions/integrations, /api/admissions/reports, /api/admissions
//
// Definisi layanan dibaca oleh ./server.js (container) dan tools/dev-server (all-in-one lokal/tes).
// Aturan batas: file di folder ini hanya boleh mengimpor folder ini sendiri, #core/*, #domain/*, dan paket npm.
const applicant = require('./routes/applicant.routes');
const applications = require('./routes/applications.routes');
const selections = require('./routes/selections.routes');
const operations = require('./routes/operations.routes');
const admissions = require('./routes/admissions.routes');

const internal = require('./internal');

function mount(app) {
  // Urutan penting: sub-prefix spesifik dipasang sebelum /api/admissions umum.
  app.use('/api/admissions/me', applicant);
  app.use('/api/admissions/applications', applications);
  app.use('/api/admissions/selections', selections);
  app.use('/api/admissions/integrations', operations.integrations);
  app.use('/api/admissions/reports', operations.reports);
  app.use('/api/admissions', admissions);
}

module.exports = {
  name: 'admissions-service',
  mount,
  // Metode RPC internal yang boleh dipanggil layanan lain (lihat src/internal/).
  internal,
};
