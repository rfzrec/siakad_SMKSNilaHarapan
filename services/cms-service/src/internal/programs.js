// RPC internal cms-service: master program keahlian (school_programs).
// academic-service (menu Master Jurusan, Superadmin) membuat/mengubah identitas jurusan lewat metode ini;
// konten halaman publiknya tetap dikelola lewat CMS.
const { query, one, withTransaction } = require('#core/config/db');
const { HttpError } = require('#core/utils/http');

module.exports = {
  // Jurusan baru selalu aktif sebagai master dan berstatus draf sebagai halaman publik.
  async 'programs.create'({ title, slug, summary, body, code, actorId }) {
    const r = await query(`INSERT INTO school_programs (title,slug,summary,body,status,code,is_active,author_id,editor_id)
      VALUES (?,?,?,?,'draft',?,1,?,?)`, [title, slug, summary, body, code, actorId, actorId]);
    return { id: r.insertId };
  },

  // Mengubah identitas master jurusan. Mengembalikan nilai lama untuk kompensasi.
  async 'programs.update'({ id, code, title, summary, slug, isActive, actorId }) {
    return withTransaction(async (conn) => {
      const before = await one('SELECT code,title,summary,slug,is_active,editor_id FROM school_programs WHERE id=? FOR UPDATE', [id], conn);
      if (!before) throw new HttpError(404, 'Jurusan tidak ditemukan.', 'PROGRAM_NOT_FOUND');
      await query('UPDATE school_programs SET code=?,title=?,summary=?,slug=?,is_active=?,editor_id=? WHERE id=?', [code, title, summary || null, slug, isActive ? 1 : 0, actorId, id], conn);
      return { previous: { id, code: before.code, title: before.title, summary: before.summary, slug: before.slug, isActive: !!Number(before.is_active), actorId: before.editor_id } };
    });
  },
};
