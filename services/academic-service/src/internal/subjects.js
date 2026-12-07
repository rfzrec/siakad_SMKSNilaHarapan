// RPC internal academic-service: master mata pelajaran (subjects).
// assessment-service menyimpan pemetaan mapel ke format leger e-Rapor lewat metode ini.
const { query, one } = require('#core/config/db');
const { HttpError } = require('#core/utils/http');

module.exports = {
  // Simpan kode, kelompok, dan urutan mapel pada leger e-Rapor (dipanggil assessment-service).
  async 'subjects.setRaporMapping'({ id, raporCode, raporGroup, raporOrder }) {
    const r = await query('UPDATE subjects SET rapor_code=?, rapor_group=?, rapor_order=? WHERE id=?', [raporCode ? String(raporCode).toUpperCase() : null, raporGroup, raporOrder ?? null, id]);
    if (!r.affectedRows && !await one('SELECT id FROM subjects WHERE id=?', [id])) throw new HttpError(404, 'Mata pelajaran tidak ditemukan.', 'SUBJECT_NOT_FOUND');
    return { ok: true };
  },
};
