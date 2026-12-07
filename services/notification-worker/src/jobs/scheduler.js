const { publishDue } = require('#domain/selectionService');
const { processEmailQueue } = require('#core/mail/emailService');
const { cleanupAttendanceEvidence } = require('./attendanceEvidenceRetention');

// Publikasi terjadwal hasil seleksi yang sudah disetujui.
function startJobs() {
  const timer = setInterval(() => {
    publishDue()
      .then((n) => { if (n) console.log(`[job] ${n} batch hasil seleksi dipublikasikan sesuai jadwal`); })
      .catch((err) => console.error('[job] publikasi terjadwal gagal:', err.message));
  }, 60 * 1000);
  timer.unref();

  let busy = false;
  const emailTimer = setInterval(() => {
    if (busy) return;
    busy = true;
    processEmailQueue()
      .then((n) => { if (n) console.log(`[job] ${n} email notifikasi terkirim`); })
      .catch((err) => console.error('[job] antrean email gagal:', err.message))
      .finally(() => { busy = false; });
  }, 10 * 1000);
  emailTimer.unref();

  let evidenceBusy = false;
  const evidenceTimer = setInterval(() => {
    if (evidenceBusy) return;
    evidenceBusy = true;
    cleanupAttendanceEvidence()
      .then((n) => { if (n) console.log(`[job] ${n} bukti presensi kedaluwarsa dihapus`); })
      .catch((err) => console.error('[job] retensi bukti presensi gagal:', err.message))
      .finally(() => { evidenceBusy = false; });
  }, 60 * 60 * 1000);
  evidenceTimer.unref();
}

module.exports = { startJobs };
