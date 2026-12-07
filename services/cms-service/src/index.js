// cms-service
// Website publik & branding sekolah (CMS): halaman, berita, pengumuman, galeri, unggahan media, API publik.
// Prefix API (diteruskan oleh infra/gateway/default.conf): /api/public, /api/cms
//
// Definisi layanan dibaca oleh ./server.js (container) dan tools/dev-server (all-in-one lokal/tes).
// Aturan batas: file di folder ini hanya boleh mengimpor folder ini sendiri, #core/*, #domain/*, dan paket npm.
const cms = require('./routes/cms.routes');

const internal = require('./internal');

function mount(app) {
  app.use('/api/public', cms.publicRouter);
  app.use('/api/cms', cms.cms);
}

module.exports = {
  name: 'cms-service',
  mount,
  // Metode RPC internal yang boleh dipanggil layanan lain (lihat src/internal/).
  internal,
};
