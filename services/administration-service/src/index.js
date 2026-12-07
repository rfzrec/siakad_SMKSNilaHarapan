// administration-service
// Tata usaha: administrasi umum, keuangan murid (SPP), inventaris, surat-menyurat & rapat.
// Prefix API (diteruskan oleh infra/gateway/default.conf): /api/administration, /api/finance, /api/inventory, /api/correspondence
//
// Definisi layanan dibaca oleh ./server.js (container) dan tools/dev-server (all-in-one lokal/tes).
// Aturan batas: file di folder ini hanya boleh mengimpor folder ini sendiri, #core/*, #domain/*, dan paket npm.
const administration = require('./routes/administration.routes');
const finance = require('./routes/finance.routes');
const inventory = require('./routes/inventory.routes');
const correspondence = require('./routes/correspondence.routes');

function mount(app) {
  app.use('/api/administration', administration);
  app.use('/api/finance', finance);
  app.use('/api/inventory', inventory);
  app.use('/api/correspondence', correspondence);
}

module.exports = {
  name: 'administration-service',
  mount,
};
