const fs = require('fs/promises');
const path = require('path');
const env = require('#core/config/env');
const { query } = require('#core/config/db');

// Bukti foto presensi dihapus setelah masa retensi; metadata verifikasi tetap tersimpan.
const TABLES = ['teacher_attendance_events', 'teacher_daily_events', 'teacher_activity_photos'];

async function cleanupTable(table) {
  const rows = await query(`SELECT id,evidence_path FROM ${table}
    WHERE evidence_path IS NOT NULL AND evidence_expires_at IS NOT NULL AND evidence_expires_at<=NOW()
    ORDER BY evidence_expires_at LIMIT 500`);
  let removed = 0;
  for (const row of rows) {
    const file = path.resolve(env.privateStorageDir, row.evidence_path);
    if (!file.startsWith(path.resolve(env.privateStorageDir) + path.sep)) continue;
    await fs.unlink(file).catch((err) => { if (err.code !== 'ENOENT') throw err; });
    await query(`UPDATE ${table} SET evidence_path=NULL WHERE id=? AND evidence_path=?`, [row.id, row.evidence_path]);
    removed += 1;
  }
  return removed;
}

async function cleanupAttendanceEvidence() {
  let removed = 0;
  for (const table of TABLES) {
    try { removed += await cleanupTable(table); } catch (err) {
      // Tabel baru belum ada bila migration 031 belum dijalankan; jangan hentikan pembersihan tabel lain.
      if (err.code !== 'ER_NO_SUCH_TABLE') throw err;
    }
  }
  return removed;
}
module.exports = { cleanupAttendanceEvidence };
