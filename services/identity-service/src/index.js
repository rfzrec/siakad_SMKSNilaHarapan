// identity-service
// Autentikasi & sesi, akun dan peran pengguna, ruang kerja Admin Sekolah, pengaturan sistem, log audit, notifikasi.
// Prefix API (diteruskan oleh infra/gateway/default.conf): /api/auth, /api/admin-workspaces, /api/users, /api/system, /api/audit-logs, /api/notifications
//
// Definisi layanan dibaca oleh ./server.js (container) dan tools/dev-server (all-in-one lokal/tes).
// Aturan batas: file di folder ini hanya boleh mengimpor folder ini sendiri, #core/*, #domain/*, dan paket npm.
const path = require('path');
const env = require('#core/config/env');

const NODE_MODULES = path.join(env.rootDir, 'node_modules');

const auth = require('./routes/auth.routes');
const admin = require('./routes/admin.routes');
const adminWorkspaces = require('./routes/admin-workspaces.routes');

const internal = require('./internal');

function mount(app) {
  app.use('/api/auth', auth.router);
  app.use('/api/admin-workspaces', adminWorkspaces);
  app.use('/api/users', admin.users);
  app.use('/api/system', admin.system);
  app.use('/api/audit-logs', admin.auditLogs);
  app.use('/api/notifications', admin.notifications);
}

function publicRoutes(app) {
  // Aset vendor dari node_modules (gateway meneruskan /vendor/* ke layanan ini).
  app.use('/vendor/lucide.min.js', (req, res) => res.sendFile(path.join(NODE_MODULES, 'lucide/dist/umd/lucide.min.js')));
  app.use('/vendor/chart.umd.min.js', (req, res) => res.sendFile(path.join(NODE_MODULES, 'chart.js/dist/chart.umd.min.js')));
}

module.exports = {
  name: 'identity-service',
  mount,
  // Metode RPC internal yang boleh dipanggil layanan lain (lihat src/internal/).
  internal,
  publicRoutes,
  // Satu-satunya layanan yang membersihkan sesi kedaluwarsa di tabel `sessions`.
  clearExpiredSessions: true,
};
