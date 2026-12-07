// notification-worker
// Job latar: publikasi terjadwal hasil seleksi SPMB, antrean email notifikasi, retensi bukti presensi.
// Tidak membuka API bisnis; hanya /api/health untuk healthcheck container.
//
// Definisi layanan dibaca oleh ./server.js (container) dan tools/dev-server (all-in-one lokal/tes).
// Aturan batas: file di folder ini hanya boleh mengimpor folder ini sendiri, #core/*, #domain/*, dan paket npm.
const { startJobs } = require('./jobs/scheduler');

function mount(_app) {
  // Sengaja kosong: worker hanya memproses antrean/job.
}

module.exports = {
  name: 'notification-worker',
  mount,
  // Dijalankan bila ENABLE_SCHEDULER=true (diset di docker-compose.yml).
  jobs: startJobs,
};
