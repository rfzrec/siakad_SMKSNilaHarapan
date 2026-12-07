// Administrasi surat & rapat — TU mengelola, Kepala Sekolah memberi disposisi/persetujuan.
// Surat masuk : TU mencatat (nomor agenda otomatis) -> Kepala Sekolah disposisi -> penerima disposisi diberi tahu -> TU arsipkan.
// Surat keluar: TU menyusun -> ajukan persetujuan -> Kepala Sekolah setujui/kembalikan -> TU tandai terkirim.
// Rapat       : TU mencatat agenda, daftar hadir, notulen, dan tindak lanjut (penanggung jawab + tenggat).
const express = require('express');
const path = require('path');
const { z } = require('zod');
const { query, one, withTransaction } = require('#core/config/db');
const env = require('#core/config/env');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { validate } = require('#core/middleware/validate');
const { requireAuth, requirePerm, can } = require('#core/middleware/auth');
const { audit } = require('#core/utils/audit');
const { runUpload, checkFile, saveFile } = require('#core/middleware/upload');
const { notify, notifyMany, notifyAdmins, notifyLeaders, safeNotify } = require('#core/utils/notify');

const router = express.Router();
router.use(requireAuth);

const STATUS_LABEL = {
  registered: 'Tercatat', awaiting_disposition: 'Menunggu disposisi', disposed: 'Sudah didisposisi', draft: 'Draf',
  awaiting_approval: 'Menunggu persetujuan', approved: 'Disetujui', returned: 'Dikembalikan', sent: 'Terkirim', archived: 'Diarsipkan',
};
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const manager = (u) => can(u, 'correspondence.manage');
const decider = (u) => can(u, 'correspondence.decide');

async function nextAgenda(direction, conn) {
  const prefix = `${direction === 'in' ? 'SM' : 'SK'}-${new Date().getFullYear()}-`;
  const last = await one('SELECT agenda_number FROM letters WHERE agenda_number LIKE ? ORDER BY id DESC LIMIT 1 FOR UPDATE', [`${prefix}%`], conn);
  const n = last ? Number(String(last.agenda_number).slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(Number.isFinite(n) ? n : 1).padStart(4, '0')}`;
}

async function storeLetterFile(req) {
  if (!req.file) return null;
  const detected = checkFile(req.file, ['pdf', 'jpg', 'png'], 5000);
  const name = await saveFile(path.join(env.privateStorageDir, 'letters'), req.file.buffer, detected.type);
  return path.join('letters', name).replace(/\\/g, '/');
}

function letterPayload(body) {
  const v = {
    direction: body.direction === 'out' ? 'out' : 'in',
    letter_number: String(body.letter_number || '').trim().slice(0, 120),
    letter_date: String(body.letter_date || ''),
    received_on: String(body.received_on || ''),
    counterpart: String(body.counterpart || '').trim().slice(0, 200),
    subject: String(body.subject || '').trim().slice(0, 300),
    classification: ['biasa', 'penting', 'segera', 'rahasia'].includes(body.classification) ? body.classification : 'biasa',
    summary: String(body.summary || '').trim().slice(0, 2000),
    needs_disposition: [true, 'true', '1', 1, 'on'].includes(body.needs_disposition),
    submit: [true, 'true', '1', 1, 'on'].includes(body.submit),
  };
  if (!isDate(v.letter_date)) throw new HttpError(422, 'Tanggal surat wajib diisi.', 'VALIDATION_ERROR');
  if (v.received_on && !isDate(v.received_on)) throw new HttpError(422, 'Tanggal diterima tidak valid.', 'VALIDATION_ERROR');
  if (v.counterpart.length < 3) throw new HttpError(422, v.direction === 'in' ? 'Asal surat wajib diisi.' : 'Tujuan surat wajib diisi.', 'VALIDATION_ERROR');
  if (v.subject.length < 3) throw new HttpError(422, 'Perihal surat wajib diisi.', 'VALIDATION_ERROR');
  return v;
}

const LETTER_SELECT = `SELECT l.*, cu.full_name AS created_by_name, du.full_name AS decided_by_name, tu.full_name AS disposition_user_name
  FROM letters l LEFT JOIN users cu ON cu.id=l.created_by LEFT JOIN users du ON du.id=l.decided_by LEFT JOIN users tu ON tu.id=l.disposition_user_id`;
const shapeLetter = (r) => ({ ...r, has_file: !!r.file_path, file_path: undefined, status_label: STATUS_LABEL[r.status] || r.status });

async function letterFor(user, id, conn) {
  const l = await one(`${LETTER_SELECT} WHERE l.id=?`, [id], conn);
  if (!l) throw new HttpError(404, 'Surat tidak ditemukan.', 'LETTER_NOT_FOUND');
  if (!manager(user) && !decider(user) && Number(l.disposition_user_id) !== Number(user.id)) throw new HttpError(403, 'Anda tidak memiliki akses ke surat ini.', 'FORBIDDEN');
  return l;
}

router.get('/options', requirePerm('correspondence.manage', 'correspondence.decide'), asyncHandler(async (_req, res) => {
  const users = await query(`SELECT u.id, u.full_name, r.code AS role, r.name AS role_name FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
    WHERE r.code IN ('guru','admin','school_leader') AND u.is_active=1 AND u.deleted_at IS NULL ORDER BY r.code, u.full_name`);
  res.json({ data: { users } });
}));

router.get('/letters', requirePerm('correspondence.manage', 'correspondence.decide'), asyncHandler(async (req, res) => {
  const where = []; const params = [];
  if (['in', 'out'].includes(req.query.direction)) { where.push('l.direction=?'); params.push(req.query.direction); }
  if (req.query.status === 'pending') where.push("l.status IN ('awaiting_disposition','awaiting_approval')");
  else if (STATUS_LABEL[req.query.status]) { where.push('l.status=?'); params.push(req.query.status); }
  const q = String(req.query.q || '').trim();
  if (q) { where.push('(l.subject LIKE ? OR l.counterpart LIKE ? OR l.agenda_number LIKE ? OR l.letter_number LIKE ?)'); params.push(...Array(4).fill(`%${q}%`)); }
  if (/^\d{4}$/.test(String(req.query.year || ''))) { where.push('YEAR(l.letter_date)=?'); params.push(Number(req.query.year)); }
  const rows = await query(`${LETTER_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY l.id DESC LIMIT 1000`, params);
  res.json({ data: rows.map(shapeLetter) });
}));

// Surat yang didisposisikan kepada pengguna (mis. guru) — hanya baca.
router.get('/letters/mine', asyncHandler(async (req, res) => {
  const rows = await query(`${LETTER_SELECT} WHERE l.disposition_user_id=? ORDER BY l.decided_at DESC LIMIT 200`, [req.user.id]);
  res.json({ data: rows.map(shapeLetter) });
}));

router.get('/letters/:id(\\d+)', asyncHandler(async (req, res) => {
  res.json({ data: shapeLetter(await letterFor(req.user, Number(req.params.id))) });
}));

router.get('/letters/:id(\\d+)/file', asyncHandler(async (req, res) => {
  const l = await letterFor(req.user, Number(req.params.id));
  if (!l.file_path) throw new HttpError(404, 'Berkas surat tidak tersedia.', 'FILE_NOT_FOUND');
  const file = path.resolve(env.privateStorageDir, l.file_path);
  if (!file.startsWith(path.resolve(env.privateStorageDir) + path.sep)) throw new HttpError(403, 'Akses berkas ditolak.', 'FORBIDDEN');
  await audit(req, 'correspondence.file_view', 'letter', l.id, {});
  res.setHeader('Cache-Control', 'private, no-store'); res.type(path.extname(file)); res.sendFile(file);
}));

router.post('/letters', requirePerm('correspondence.manage'), asyncHandler(async (req, res) => {
  await runUpload(req, res);
  const v = letterPayload(req.body);
  const filePath = await storeLetterFile(req);
  const status = v.direction === 'in' ? (v.needs_disposition ? 'awaiting_disposition' : 'registered') : (v.submit ? 'awaiting_approval' : 'draft');
  const created = await withTransaction(async (conn) => {
    const agenda = await nextAgenda(v.direction, conn);
    const r = await query(`INSERT INTO letters (direction, agenda_number, letter_number, letter_date, received_on, counterpart, subject, classification, summary, file_path, status, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [v.direction, agenda, v.letter_number || null, v.letter_date, v.direction === 'in' ? (v.received_on || today()) : null, v.counterpart, v.subject, v.classification, v.summary || null, filePath, status, req.user.id], conn);
    await audit(req, 'correspondence.letter_create', 'letter', r.insertId, { direction: v.direction, agenda, status }, conn);
    return { id: r.insertId, agenda };
  });
  if (status === 'awaiting_disposition') await safeNotify(() => notifyLeaders('letter_awaiting_disposition', 'Surat masuk menunggu disposisi', `${created.agenda} · ${v.subject} (dari ${v.counterpart})${v.classification !== 'biasa' ? ` · ${v.classification.toUpperCase()}` : ''}.`, `/dashboard/surat?letter=${created.id}`, null, { category: 'administrasi', action: 'Beri disposisi' }));
  if (status === 'awaiting_approval') await safeNotify(() => notifyLeaders('letter_awaiting_approval', 'Surat keluar menunggu persetujuan', `${created.agenda} · ${v.subject} (kepada ${v.counterpart}).`, `/dashboard/surat?letter=${created.id}`, null, { category: 'administrasi', action: 'Tinjau surat' }));
  res.status(201).json({ message: `Surat dicatat dengan nomor agenda ${created.agenda}.`, data: created });
}));

router.put('/letters/:id(\\d+)', requirePerm('correspondence.manage'), asyncHandler(async (req, res) => {
  await runUpload(req, res);
  const id = Number(req.params.id);
  const before = await one('SELECT id, direction, status, file_path FROM letters WHERE id=?', [id]);
  if (!before) throw new HttpError(404, 'Surat tidak ditemukan.', 'LETTER_NOT_FOUND');
  const v = letterPayload({ ...req.body, direction: before.direction });
  const editable = before.direction === 'in' ? ['registered', 'awaiting_disposition'] : ['draft', 'returned'];
  if (!editable.includes(before.status)) throw new HttpError(409, `Surat berstatus "${STATUS_LABEL[before.status]}" tidak dapat diubah.`, 'LETTER_LOCKED');
  const filePath = (await storeLetterFile(req)) || before.file_path;
  const status = before.direction === 'out' && v.submit ? 'awaiting_approval' : before.status;
  await query('UPDATE letters SET letter_number=?, letter_date=?, received_on=?, counterpart=?, subject=?, classification=?, summary=?, file_path=?, status=? WHERE id=?',
    [v.letter_number || null, v.letter_date, before.direction === 'in' ? (v.received_on || today()) : null, v.counterpart, v.subject, v.classification, v.summary || null, filePath, status, id]);
  await audit(req, 'correspondence.letter_update', 'letter', id, { status: [before.status, status] });
  if (status === 'awaiting_approval' && before.status !== 'awaiting_approval') await safeNotify(() => notifyLeaders('letter_awaiting_approval', 'Surat keluar menunggu persetujuan', `${v.subject} (kepada ${v.counterpart}).`, `/dashboard/surat?letter=${id}`, null, { category: 'administrasi', action: 'Tinjau surat' }));
  res.json({ message: status === 'awaiting_approval' && before.status !== 'awaiting_approval' ? 'Surat diajukan ke Kepala Sekolah.' : 'Surat diperbarui.' });
}));

router.post('/letters/:id(\\d+)/disposition', requirePerm('correspondence.decide'), validate(z.object({
  disposition_to: z.string().trim().min(2).max(200),
  disposition_user_id: z.union([z.coerce.number().int().positive(), z.literal('')]).optional().default(''),
  disposition_note: z.string().trim().min(3).max(1000),
  disposition_due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).default(''),
})), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const v = req.valid;
  const l = await withTransaction(async (conn) => {
    const row = await one('SELECT id, direction, status, agenda_number, subject FROM letters WHERE id=? FOR UPDATE', [id], conn);
    if (!row) throw new HttpError(404, 'Surat tidak ditemukan.', 'LETTER_NOT_FOUND');
    if (row.direction !== 'in' || !['awaiting_disposition', 'registered', 'disposed'].includes(row.status)) throw new HttpError(409, 'Surat ini tidak dapat didisposisi.', 'LETTER_NOT_DISPOSABLE');
    await query("UPDATE letters SET status='disposed', disposition_to=?, disposition_user_id=?, disposition_note=?, disposition_due_on=?, decided_by=?, decided_at=NOW() WHERE id=?",
      [v.disposition_to, v.disposition_user_id || null, v.disposition_note, v.disposition_due_on || null, req.user.id, id], conn);
    await audit(req, 'correspondence.disposition', 'letter', id, { to: v.disposition_to, user: v.disposition_user_id || null }, conn);
    return row;
  });
  await safeNotify(async () => {
    await notifyAdmins('tu', 'letter_disposed', 'Disposisi surat masuk', `${l.agenda_number} · ${l.subject} → ${v.disposition_to}: ${v.disposition_note}`, `/dashboard/surat?letter=${id}`, null, { category: 'administrasi', action: 'Lihat disposisi' });
    if (v.disposition_user_id) await notify(v.disposition_user_id, 'letter_disposition_assigned', 'Anda menerima disposisi surat', `${l.subject}: ${v.disposition_note}${v.disposition_due_on ? ` (tenggat ${v.disposition_due_on})` : ''}`, `/dashboard/disposisi`, null, { category: 'administrasi', action: 'Baca surat' });
  });
  res.json({ message: 'Disposisi disimpan dan diteruskan.' });
}));

router.post('/letters/:id(\\d+)/approval', requirePerm('correspondence.decide'), validate(z.object({ decision: z.enum(['approve', 'return']), note: z.string().trim().max(1000).optional().default('') })), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const { decision, note } = req.valid;
  if (decision === 'return' && note.length < 5) throw new HttpError(422, 'Catatan perbaikan minimal 5 karakter.', 'NOTE_REQUIRED');
  const l = await withTransaction(async (conn) => {
    const row = await one('SELECT id, direction, status, agenda_number, subject FROM letters WHERE id=? FOR UPDATE', [id], conn);
    if (!row) throw new HttpError(404, 'Surat tidak ditemukan.', 'LETTER_NOT_FOUND');
    if (row.direction !== 'out' || row.status !== 'awaiting_approval') throw new HttpError(409, 'Surat tidak sedang menunggu persetujuan.', 'LETTER_NOT_PENDING');
    await query('UPDATE letters SET status=?, disposition_note=?, decided_by=?, decided_at=NOW() WHERE id=?', [decision === 'approve' ? 'approved' : 'returned', note || null, req.user.id, id], conn);
    await audit(req, `correspondence.letter_${decision}`, 'letter', id, { note }, conn);
    return row;
  });
  await safeNotify(() => notifyAdmins('tu', decision === 'approve' ? 'letter_approved' : 'letter_returned', decision === 'approve' ? 'Surat keluar disetujui' : 'Surat keluar dikembalikan', `${l.agenda_number} · ${l.subject}${note ? ` — ${note}` : ''}`, `/dashboard/surat?letter=${id}`, null, { category: 'administrasi', action: decision === 'approve' ? 'Kirim surat' : 'Perbaiki surat' }));
  res.json({ message: decision === 'approve' ? 'Surat disetujui.' : 'Surat dikembalikan ke TU untuk diperbaiki.' });
}));

router.post('/letters/:id(\\d+)/sent', requirePerm('correspondence.manage'), validate(z.object({ sent_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), letter_number: z.string().trim().min(3).max(120) })), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const r = await query("UPDATE letters SET status='sent', sent_on=?, letter_number=? WHERE id=? AND direction='out' AND status='approved'", [req.valid.sent_on, req.valid.letter_number, id]);
  if (!r.affectedRows) throw new HttpError(409, 'Hanya surat keluar yang sudah disetujui yang dapat ditandai terkirim.', 'LETTER_NOT_APPROVED');
  await audit(req, 'correspondence.letter_sent', 'letter', id, { letter_number: req.valid.letter_number });
  res.json({ message: 'Surat ditandai terkirim.' });
}));

router.post('/letters/:id(\\d+)/archive', requirePerm('correspondence.manage'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const r = await query("UPDATE letters SET status='archived' WHERE id=? AND status IN ('registered','disposed','sent')", [id]);
  if (!r.affectedRows) throw new HttpError(409, 'Surat belum dapat diarsipkan (masih menunggu disposisi/persetujuan).', 'LETTER_NOT_ARCHIVABLE');
  await audit(req, 'correspondence.letter_archive', 'letter', id, {});
  res.json({ message: 'Surat diarsipkan.' });
}));

// ===== Rapat & notulen =====
const meetingSchema = z.object({
  title: z.string().trim().min(3).max(200),
  meeting_type: z.enum(['dewan_guru', 'komite', 'yayasan', 'koordinasi', 'lainnya']).default('dewan_guru'),
  held_at: z.string().regex(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/, 'Tanggal & jam rapat wajib diisi.'),
  place: z.string().trim().max(150).optional().default(''),
  chair_name: z.string().trim().max(150).optional().default(''),
  secretary_name: z.string().trim().max(150).optional().default(''),
  attendees: z.string().trim().max(5000).optional().default(''),
  agenda: z.string().trim().max(5000).optional().default(''),
  minutes: z.string().trim().max(60000).optional().default(''),
  share_with_teachers: z.preprocess((v) => [true, 'true', 1, '1', 'on'].includes(v), z.boolean()),
  actions: z.array(z.object({
    id: z.union([z.coerce.number().int().positive(), z.literal('')]).optional().default(''),
    action_text: z.string().trim().min(3).max(500), pic_name: z.string().trim().max(150).optional().default(''),
    due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).default(''),
  })).max(50).optional().default([]),
});
const MEETING_TYPE = { dewan_guru: 'Rapat dewan guru', komite: 'Rapat komite', yayasan: 'Rapat yayasan', koordinasi: 'Rapat koordinasi', lainnya: 'Rapat lainnya' };

async function canSeeMeeting(user, m) {
  if (manager(user) || decider(user)) return true;
  return Number(m.share_with_teachers) === 1 && user.role === 'guru';
}

router.get('/meetings', asyncHandler(async (req, res) => {
  const full = manager(req.user) || decider(req.user);
  if (!full && req.user.role !== 'guru') throw new HttpError(403, 'Akses ditolak.', 'FORBIDDEN');
  const rows = await query(`SELECT m.id, m.title, m.meeting_type, m.held_at, m.place, m.chair_name, m.share_with_teachers, m.created_at,
      (SELECT COUNT(*) FROM meeting_actions a WHERE a.meeting_id=m.id) AS actions_total,
      (SELECT COUNT(*) FROM meeting_actions a WHERE a.meeting_id=m.id AND a.status='open') AS actions_open,
      (SELECT COUNT(*) FROM meeting_actions a WHERE a.meeting_id=m.id AND a.status='open' AND a.due_on < ?) AS actions_overdue
    FROM meetings m ${full ? '' : 'WHERE m.share_with_teachers=1'} ORDER BY m.held_at DESC LIMIT 500`, [today()]);
  res.json({ data: rows.map((r) => ({ ...r, type_label: MEETING_TYPE[r.meeting_type], actions_total: Number(r.actions_total), actions_open: Number(r.actions_open), actions_overdue: Number(r.actions_overdue) })) });
}));

router.get('/meetings/:id(\\d+)', asyncHandler(async (req, res) => {
  const m = await one('SELECT m.*, u.full_name AS created_by_name FROM meetings m LEFT JOIN users u ON u.id=m.created_by WHERE m.id=?', [Number(req.params.id)]);
  if (!m || !(await canSeeMeeting(req.user, m))) throw new HttpError(404, 'Rapat tidak ditemukan.', 'MEETING_NOT_FOUND');
  const actions = await query('SELECT * FROM meeting_actions WHERE meeting_id=? ORDER BY id', [m.id]);
  res.json({ data: { ...m, type_label: MEETING_TYPE[m.meeting_type], actions: actions.map((a) => ({ ...a, overdue: a.status === 'open' && a.due_on && String(a.due_on).slice(0, 10) < today() })) } });
}));

async function saveMeeting(req, id) {
  const v = req.valid;
  return withTransaction(async (conn) => {
    let meetingId = id;
    const heldAt = v.held_at.replace('T', ' ').slice(0, 16);
    const params = [v.title, v.meeting_type, heldAt, v.place || null, v.chair_name || null, v.secretary_name || null, v.attendees || null, v.agenda || null, v.minutes || null, v.share_with_teachers ? 1 : 0];
    let wasShared = false;
    if (id) {
      const before = await one('SELECT id, share_with_teachers FROM meetings WHERE id=? FOR UPDATE', [id], conn);
      if (!before) throw new HttpError(404, 'Rapat tidak ditemukan.', 'MEETING_NOT_FOUND');
      wasShared = Number(before.share_with_teachers) === 1;
      await query('UPDATE meetings SET title=?, meeting_type=?, held_at=?, place=?, chair_name=?, secretary_name=?, attendees=?, agenda=?, minutes=?, share_with_teachers=? WHERE id=?', [...params, id], conn);
    } else {
      const r = await query('INSERT INTO meetings (title, meeting_type, held_at, place, chair_name, secretary_name, attendees, agenda, minutes, share_with_teachers, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [...params, req.user.id], conn);
      meetingId = r.insertId;
    }
    const existing = await query('SELECT id FROM meeting_actions WHERE meeting_id=?', [meetingId], conn);
    const keep = new Set(v.actions.filter((a) => a.id).map((a) => Number(a.id)));
    for (const e of existing) if (!keep.has(Number(e.id))) await query('DELETE FROM meeting_actions WHERE id=?', [e.id], conn);
    for (const a of v.actions) {
      if (a.id && existing.some((e) => Number(e.id) === Number(a.id))) await query('UPDATE meeting_actions SET action_text=?, pic_name=?, due_on=? WHERE id=? AND meeting_id=?', [a.action_text, a.pic_name || null, a.due_on || null, a.id, meetingId], conn);
      else await query('INSERT INTO meeting_actions (meeting_id, action_text, pic_name, due_on) VALUES (?,?,?,?)', [meetingId, a.action_text, a.pic_name || null, a.due_on || null], conn);
    }
    await audit(req, id ? 'correspondence.meeting_update' : 'correspondence.meeting_create', 'meeting', meetingId, { actions: v.actions.length, shared: v.share_with_teachers }, conn);
    return { meetingId, newlyShared: v.share_with_teachers && !wasShared };
  });
}

async function announceToTeachers(meetingId, title) {
  const teachers = await query(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE r.code='guru' AND u.is_active=1 AND u.deleted_at IS NULL`);
  await notifyMany(teachers.map((t) => t.id), 'meeting_minutes_shared', 'Notulen rapat tersedia', `${title}. Baca hasil rapat dan tindak lanjut yang menjadi tanggung jawab Anda.`, `/dashboard/notulen?meeting=${meetingId}`, null, { category: 'administrasi', action: 'Baca notulen' });
}

router.post('/meetings', requirePerm('correspondence.manage'), validate(meetingSchema), asyncHandler(async (req, res) => {
  const out = await saveMeeting(req, null);
  if (out.newlyShared) await safeNotify(() => announceToTeachers(out.meetingId, req.valid.title));
  res.status(201).json({ message: 'Rapat dan notulen disimpan.', data: { id: out.meetingId } });
}));
router.put('/meetings/:id(\\d+)', requirePerm('correspondence.manage'), validate(meetingSchema), asyncHandler(async (req, res) => {
  const out = await saveMeeting(req, Number(req.params.id));
  if (out.newlyShared) await safeNotify(() => announceToTeachers(out.meetingId, req.valid.title));
  res.json({ message: 'Rapat dan notulen diperbarui.' });
}));

router.post('/meeting-actions/:id(\\d+)/status', requirePerm('correspondence.manage', 'correspondence.decide'), validate(z.object({ status: z.enum(['open', 'done']), done_note: z.string().trim().max(500).optional().default('') })), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const v = req.valid;
  const r = await query('UPDATE meeting_actions SET status=?, done_on=?, done_note=? WHERE id=?', [v.status, v.status === 'done' ? today() : null, v.status === 'done' ? (v.done_note || null) : null, id]);
  if (!r.affectedRows) throw new HttpError(404, 'Tindak lanjut tidak ditemukan.', 'ACTION_NOT_FOUND');
  await audit(req, 'correspondence.meeting_action_status', 'meeting_action', id, { status: v.status });
  res.json({ message: v.status === 'done' ? 'Tindak lanjut ditandai selesai.' : 'Tindak lanjut dibuka kembali.' });
}));

router.get('/summary', requirePerm('correspondence.manage', 'correspondence.decide'), asyncHandler(async (_req, res) => {
  const ym = today().slice(0, 7);
  const [l, a] = await Promise.all([
    one(`SELECT SUM(status='awaiting_disposition') AS awaiting_disposition, SUM(status='awaiting_approval') AS awaiting_approval,
        SUM(direction='in' AND DATE_FORMAT(letter_date,'%Y-%m')=?) AS in_month, SUM(direction='out' AND DATE_FORMAT(letter_date,'%Y-%m')=?) AS out_month,
        SUM(status='approved') AS approved_unsent FROM letters`, [ym, ym]),
    one("SELECT SUM(status='open') AS open, SUM(status='open' AND due_on < ?) AS overdue FROM meeting_actions", [today()]),
  ]);
  const n = (x) => Number(x || 0);
  res.json({ data: { awaiting_disposition: n(l?.awaiting_disposition), awaiting_approval: n(l?.awaiting_approval), in_month: n(l?.in_month), out_month: n(l?.out_month), approved_unsent: n(l?.approved_unsent), actions_open: n(a?.open), actions_overdue: n(a?.overdue) } });
}));

module.exports = router;
