// RPC internal admissions-service: data diri pendaftar (applicants).
// Dipanggil academic-service saat mengimpor murid dan saat memperbarui data induk murid yang berasal dari SPMB.
const { query, one, withTransaction } = require('#core/config/db');
const { HttpError } = require('#core/utils/http');

const placeholders = (arr) => arr.map(() => '?').join(',');

module.exports = {
  // Profil pendaftar untuk murid hasil impor massal (urutan hasil = urutan masukan). Semua atau tidak sama sekali.
  async 'applicants.createBatch'({ applicants }) {
    if (!Array.isArray(applicants) || !applicants.length) return { ids: [] };
    return withTransaction(async (conn) => {
      const ids = [];
      for (const a of applicants) {
        if (await one('SELECT id FROM applicants WHERE nik=?', [a.nik], conn)) throw new HttpError(409, 'NIK sudah digunakan pada data pendaftar lain.', 'APPLICANT_NIK_DUPLICATE', { nik: a.nik });
        const r = await query('INSERT INTO applicants (user_id,full_name,nik,gender,birth_date,phone) VALUES (?,?,?,?,?,?)', [a.userId, a.fullName, a.nik, a.gender, a.birthDate, a.phone || null], conn);
        ids.push(r.insertId);
      }
      return { ids };
    });
  },

  // Kompensasi: hapus profil pendaftar yang baru dibuat oleh proses yang gagal (hanya yang belum punya pengajuan).
  async 'applicants.deleteNew'({ ids }) {
    const list = (ids || []).map(Number).filter(Boolean);
    if (!list.length) return { deleted: 0 };
    const r = await query(`DELETE FROM applicants WHERE id IN (${placeholders(list)}) AND created_at >= NOW() - INTERVAL 1 DAY
      AND NOT EXISTS (SELECT 1 FROM applications ap WHERE ap.applicant_id=applicants.id)`, list);
    return { deleted: r.affectedRows };
  },

  // Menyelaraskan data diri pendaftar dengan data induk murid. Mengembalikan nilai lama untuk kompensasi.
  async 'applicants.updateProfile'({ id, fullName, nik, nisn, gender, birthPlace, birthDate, religion, address, phone }) {
    return withTransaction(async (conn) => {
      const before = await one('SELECT full_name,nik,nisn,gender,birth_place,birth_date,religion,address,phone FROM applicants WHERE id=? FOR UPDATE', [id], conn);
      if (!before) throw new HttpError(404, 'Data pendaftar tidak ditemukan.', 'APPLICANT_NOT_FOUND');
      if (await one('SELECT id FROM applicants WHERE nik=? AND id<>? LIMIT 1', [nik, id], conn)) throw new HttpError(409, 'NIK sudah digunakan pada data pendaftar lain.', 'APPLICANT_NIK_DUPLICATE');
      if (nisn && await one('SELECT id FROM applicants WHERE nisn=? AND id<>? LIMIT 1', [nisn, id], conn)) throw new HttpError(409, 'NISN sudah digunakan pada data pendaftar lain.', 'STUDENT_NISN_DUPLICATE');
      await query('UPDATE applicants SET full_name=?,nik=?,nisn=?,gender=?,birth_place=?,birth_date=?,religion=?,address=?,phone=? WHERE id=?',
        [fullName, nik, nisn || null, gender, birthPlace || null, birthDate, religion || null, address, phone || null, id], conn);
      return { previous: { id, fullName: before.full_name, nik: before.nik, nisn: before.nisn, gender: before.gender, birthPlace: before.birth_place, birthDate: before.birth_date, religion: before.religion, address: before.address, phone: before.phone } };
    });
  },
};
