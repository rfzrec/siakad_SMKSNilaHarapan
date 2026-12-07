// RPC internal identity-service: akun login (users), peran (user_roles), dan sesi (sessions).
// Dipanggil layanan lain lewat callService('identity-service', '<metode>', payload).
// Setiap metode pengubah mengembalikan `previous` agar pemanggil dapat mengompensasi bila langkah
// lokalnya gagal.
const { query, one, withTransaction } = require('#core/config/db');
const { HttpError } = require('#core/utils/http');
const { hashPassword } = require('#domain/authService');

const pad6 = (n) => String(n).padStart(6, '0');
const placeholders = (arr) => arr.map(() => '?').join(',');

async function roleId(code, conn) {
  const role = await one('SELECT id FROM roles WHERE code=?', [code], conn);
  if (!role) throw new HttpError(422, 'Role tidak dikenal.', 'ROLE_UNKNOWN');
  return role.id;
}

// Mengakhiri semua sesi login milik satu pengguna (data sesi disimpan sebagai JSON di tabel sessions).
async function revokeSessions(userId, conn) {
  await query('DELETE FROM sessions WHERE data LIKE ? OR data LIKE ?', [`%"userId":${userId},%`, `%"userId":${userId}}%`], conn);
}

async function hashAll(passwords, concurrency = 4) {
  const out = new Array(passwords.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, passwords.length) }, async () => {
    while (next < passwords.length) { const i = next++; out[i] = await hashPassword(passwords[i]); }
  }));
  return out;
}

async function staffSnapshot(userId, conn) {
  const row = await one(`SELECT u.id,u.email,u.full_name,u.phone,u.position_code,u.position_name,u.employee_code,u.is_active,r.code AS role_code
    FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id LEFT JOIN roles r ON r.id=ur.role_id WHERE u.id=? FOR UPDATE`, [userId], conn);
  if (!row) throw new HttpError(404, 'Akun pengguna tidak ditemukan.', 'USER_NOT_FOUND');
  return row;
}

module.exports = {
  // Akun pegawai (guru/kepala sekolah) saat Superadmin menambah pegawai di academic-service.
  // Kode pegawai = `<prefix>-<id user 6 digit>`. Data guru (teacher_records) dibuat academic-service sendiri.
  async 'users.createStaff'({ email, fullName, phone, password, roleCode, positionCode, positionName, codePrefix }) {
    const hash = await hashPassword(password);
    return withTransaction(async (conn) => {
      const rid = await roleId(roleCode, conn);
      if (await one('SELECT id FROM users WHERE email=?', [email], conn)) throw new HttpError(409, 'Email sudah terdaftar.', 'EMAIL_TAKEN');
      const r = await query("INSERT INTO users (email,password_hash,full_name,phone,must_change_password,account_stage) VALUES (?,?,?,?,1,'staff')", [email, hash, fullName, phone || null], conn);
      const userId = r.insertId;
      await query('INSERT INTO user_roles (user_id,role_id) VALUES (?,?)', [userId, rid], conn);
      const employeeCode = `${codePrefix}-${pad6(userId)}`;
      await query('UPDATE users SET position_code=?,position_name=?,employee_code=? WHERE id=?', [positionCode, positionName, employeeCode, userId], conn);
      return { userId, employeeCode };
    });
  },

  // Akun murid hasil impor massal: semua dibuat atau tidak sama sekali.
  async 'users.createStudentsBatch'({ students }) {
    if (!Array.isArray(students) || !students.length) return { userIds: [] };
    const hashes = await hashAll(students.map((s) => s.password));
    return withTransaction(async (conn) => {
      const role = await one("SELECT id FROM roles WHERE code='siswa'", [], conn);
      if (!role) throw new HttpError(500, 'Role siswa tidak tersedia.', 'ROLE_UNKNOWN');
      const userIds = [];
      for (let i = 0; i < students.length; i += 1) {
        const s = students[i];
        if (await one('SELECT id FROM users WHERE email=?', [s.email], conn)) throw new HttpError(409, 'Email sudah terdaftar.', 'EMAIL_TAKEN', { email: s.email });
        const r = await query("INSERT INTO users (email,password_hash,full_name,phone,account_stage,must_change_password) VALUES (?,?,?,?,'student',1)", [s.email, hashes[i], s.fullName, s.phone || null], conn);
        await query('INSERT INTO user_roles (user_id,role_id) VALUES (?,?)', [r.insertId, role.id], conn);
        userIds.push(r.insertId);
      }
      return { userIds };
    });
  },

  // Kompensasi: hapus akun yang BARU dibuat oleh proses yang kemudian gagal. Dibatasi pada akun yang
  // belum pernah login dan dibuat dalam 1 hari terakhir agar tidak bisa dipakai menghapus akun lama.
  async 'users.deleteNew'({ userIds }) {
    const ids = (userIds || []).map(Number).filter(Boolean);
    if (!ids.length) return { deleted: 0 };
    return withTransaction(async (conn) => {
      const rows = await query(`SELECT id FROM users WHERE id IN (${placeholders(ids)}) AND last_login_at IS NULL AND created_at >= NOW() - INTERVAL 1 DAY`, ids, conn);
      const ok = rows.map((r) => r.id);
      if (!ok.length) return { deleted: 0 };
      await query(`DELETE FROM user_roles WHERE user_id IN (${placeholders(ok)})`, ok, conn);
      const r = await query(`DELETE FROM users WHERE id IN (${placeholders(ok)})`, ok, conn);
      return { deleted: r.affectedRows };
    });
  },

  // Ubah email, nama, kontak, jabatan, kode pegawai, dan peran akun pegawai.
  async 'users.updateStaff'({ userId, email, fullName, phone, positionCode, positionName, employeeCode, roleCode }) {
    return withTransaction(async (conn) => {
      const before = await staffSnapshot(userId, conn);
      if (await one('SELECT id FROM users WHERE email=? AND id<>?', [email, userId], conn)) throw new HttpError(409, 'Email sudah dipakai akun lain.', 'EMAIL_TAKEN');
      const rid = await roleId(roleCode, conn);
      await query('UPDATE users SET email=?,full_name=?,phone=?,position_code=?,position_name=?,employee_code=? WHERE id=?', [email, fullName, phone || null, positionCode, positionName, employeeCode, userId], conn);
      await query('UPDATE user_roles SET role_id=? WHERE user_id=?', [rid, userId], conn);
      return { previous: { userId, email: before.email, fullName: before.full_name, phone: before.phone, positionCode: before.position_code, positionName: before.position_name, employeeCode: before.employee_code, roleCode: before.role_code } };
    });
  },

  // Sinkron nama & kontak dari data induk murid/pegawai ke akun login.
  async 'users.updateProfile'({ userId, fullName, phone }) {
    return withTransaction(async (conn) => {
      const before = await one('SELECT full_name,phone FROM users WHERE id=? FOR UPDATE', [userId], conn);
      if (!before) throw new HttpError(404, 'Akun pengguna tidak ditemukan.', 'USER_NOT_FOUND');
      await query('UPDATE users SET full_name=?,phone=? WHERE id=?', [fullName, phone || null, userId], conn);
      return { previous: { userId, fullName: before.full_name, phone: before.phone } };
    });
  },

  // Sandi sementara: wajib diganti saat login berikutnya; semua sesi lama diakhiri.
  async 'users.resetPassword'({ userId, password }) {
    const hash = await hashPassword(password);
    return withTransaction(async (conn) => {
      const r = await query('UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?', [hash, userId], conn);
      if (!r.affectedRows) throw new HttpError(404, 'Akun pengguna tidak ditemukan.', 'USER_NOT_FOUND');
      await revokeSessions(userId, conn);
      return { ok: true };
    });
  },

  // Aktifkan/nonaktifkan akun; saat dinonaktifkan semua sesinya diakhiri.
  async 'users.setActive'({ userId, active }) {
    return withTransaction(async (conn) => {
      const before = await one('SELECT is_active FROM users WHERE id=? FOR UPDATE', [userId], conn);
      if (!before) throw new HttpError(404, 'Akun pengguna tidak ditemukan.', 'USER_NOT_FOUND');
      await query('UPDATE users SET is_active=? WHERE id=?', [active ? 1 : 0, userId], conn);
      if (!active) await revokeSessions(userId, conn);
      return { previous: { userId, active: !!Number(before.is_active) } };
    });
  },
};
