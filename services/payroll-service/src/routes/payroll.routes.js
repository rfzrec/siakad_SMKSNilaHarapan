// Honor & gaji pegawai (revisi 2026-12).
// Alur: Operator/TU menyusun komponen & tarif (draf) -> menerbitkan -> honor harian guru dihitung otomatis
// dari presensi harian + foto kegiatan yang disetujui -> periode bulanan dihitung -> disetujui Admin -> dibayar.
// Guru/pegawai hanya melihat (read-only) honor harian, komponen, dan slip miliknya.
const express = require('express');
const { query, one, withTransaction } = require('#core/config/db');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { requireAuth, requirePerm } = require('#core/middleware/auth');
const { audit } = require('#core/utils/audit');
const { notifyAdmins, notifyTeacherRecord, notifyMany, safeNotify } = require('#core/utils/notify');
const honor = require('#domain/teacherHonorService');

const router = express.Router();
router.use(requireAuth);
const bad = (message, code = 'VALIDATION_ERROR', details) => { throw new HttpError(422, message, code, details); };
const num = (v) => Number(v || 0);
const r2 = honor.round2;
const LOCKED = ['pending_approval', 'approved', 'paid'];
const dateOk = (v) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ''))) return false; const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; };
const monthOk = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''));
const monthRange = (m) => { const [y, mo] = m.split('-').map(Number); const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); return { from: `${m}-01`, to: `${m}-${String(last).padStart(2, '0')}` }; };
const has = (req, p) => req.user.permissions.includes(p);
const parseJson = (v, fallback) => { if (v == null) return fallback; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return fallback; } };

async function ownEmployee(userId, conn) {
  return one(`SELECT t.id, t.full_name, t.employee_number, t.teacher_code, t.nip, t.nuptk, t.employment_type, t.bank_name, t.bank_account_name, t.bank_account_number,
      u.position_name, u.employee_code,
      EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=t.user_id AND r.code='guru') AS is_teacher,
      EXISTS (SELECT 1 FROM teaching_assignments ta WHERE ta.teacher_record_id=t.id) AS has_assignments
    FROM teacher_records t JOIN users u ON u.id=t.user_id WHERE t.user_id=? AND t.employment_status='active'`, [userId], conn);
}
// Slip milik pegawai terlihat sejak periode dihitung TU. Hanya periode disetujui/dibayar yang resmi; draf dan
// menunggu persetujuan ditampilkan sebagai pratinjau (angka masih dapat berubah) dan dicetak bertanda air.
const SELF_SLIP_STATUSES = ['draft', 'pending_approval', 'approved', 'paid'];
const SELF_SLIP_SQL = SELF_SLIP_STATUSES.map((v) => `'${v}'`).join(','); // konstanta tetap, aman disisipkan
const isFinalSlip = (status) => status === 'approved' || status === 'paid';
const selfEmployee = (me) => ({ ...me, is_teacher: !!Number(me.is_teacher), has_assignments: !!Number(me.has_assignments),
  bank_account_number: me.bank_account_number ? `••••${String(me.bank_account_number).slice(-4)}` : null });
async function getPeriod(id, conn) {
  const period = await one('SELECT * FROM teacher_payroll_periods WHERE id=?', [id], conn);
  if (!period) throw new HttpError(404, 'Periode penggajian tidak ditemukan.', 'PAYROLL_PERIOD_NOT_FOUND');
  return period;
}
// Periode terkunci (diajukan/disetujui/dibayar) yang beririsan dengan rentang tanggal pegawai.
async function lockedPeriodOverlap(teacherId, from, to, conn) {
  return one(`SELECT p.id, p.name, p.status FROM teacher_payroll_periods p JOIN teacher_payroll_details d ON d.period_id=p.id
    WHERE d.teacher_record_id=? AND p.status IN ('pending_approval','approved','paid') AND p.starts_on<=COALESCE(?, '9999-12-31') AND p.ends_on>=? LIMIT 1`, [teacherId, to, from], conn);
}

// =====================================================================
// Komponen gaji
// =====================================================================
router.get('/components', requirePerm('honor.view'), asyncHandler(async (req, res) => {
  res.json({ data: await query('SELECT * FROM payroll_components ORDER BY sort_order, id') });
}));

router.post('/components', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase();
  const name = String(req.body.name || '').trim();
  const kind = String(req.body.kind || '');
  const description = String(req.body.description || '').trim().slice(0, 300) || null;
  if (!/^[A-Z][A-Z0-9_]{2,29}$/.test(code)) bad('Kode komponen 3–30 karakter: huruf kapital, angka, atau garis bawah.');
  if (name.length < 3 || name.length > 100) bad('Nama komponen 3–100 karakter.');
  if (!['earning', 'deduction'].includes(kind)) bad('Jenis komponen harus pendapatan atau potongan.');
  if (await one('SELECT id FROM payroll_components WHERE code=?', [code])) throw new HttpError(409, 'Kode komponen sudah digunakan.', 'COMPONENT_EXISTS');
  const order = await one('SELECT COALESCE(MAX(sort_order),0)+10 AS n FROM payroll_components');
  const r = await query("INSERT INTO payroll_components (code,name,kind,basis,description,is_system,is_active,sort_order) VALUES (?,?,?,'monthly',?,0,1,?)", [code, name, kind, description, Number(order.n)]);
  await audit(req, 'payroll.component.created', 'payroll_component', r.insertId, { code, name, kind });
  res.status(201).json({ message: 'Komponen gaji ditambahkan.', data: { id: r.insertId } });
}));

router.patch('/components/:id(\\d+)', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const c = await one('SELECT * FROM payroll_components WHERE id=?', [Number(req.params.id)]);
  if (!c) throw new HttpError(404, 'Komponen tidak ditemukan.', 'COMPONENT_NOT_FOUND');
  const name = req.body.name === undefined ? c.name : String(req.body.name).trim();
  const description = req.body.description === undefined ? c.description : (String(req.body.description).trim().slice(0, 300) || null);
  const active = req.body.is_active === undefined ? Number(c.is_active) : (req.body.is_active ? 1 : 0);
  if (name.length < 3 || name.length > 100) bad('Nama komponen 3–100 karakter.');
  if (c.is_system && !active) bad('Komponen sistem (honor per JP) tidak dapat dinonaktifkan.');
  await query('UPDATE payroll_components SET name=?, description=?, is_active=? WHERE id=?', [name, description, active, c.id]);
  await audit(req, 'payroll.component.updated', 'payroll_component', c.id, { name, is_active: active });
  res.json({ message: 'Komponen gaji diperbarui.' });
}));

// =====================================================================
// Pegawai & tarif (draf -> terbit)
// =====================================================================
router.get('/employees', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const today = honor.jakartaNow().date;
  const [employees, rates, drafts] = await Promise.all([
    query(`SELECT t.id, t.full_name, t.employee_number, t.teacher_code, t.nip, t.employment_type, u.position_name,
        EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=t.user_id AND r.code='guru') AS is_teacher,
        EXISTS (SELECT 1 FROM teaching_assignments ta WHERE ta.teacher_record_id=t.id) AS has_assignments
      FROM teacher_records t JOIN users u ON u.id=t.user_id WHERE t.employment_status='active' ORDER BY t.full_name`),
    query(`SELECT r.teacher_record_id, c.code, r.amount, r.effective_from FROM employee_pay_rates r JOIN payroll_components c ON c.id=r.component_id
      WHERE r.status='active' AND r.effective_from<=? AND (r.effective_to IS NULL OR r.effective_to>=?) ORDER BY r.effective_from`, [today, today]),
    query("SELECT teacher_record_id, COUNT(*) AS n FROM employee_pay_rates WHERE status='draft' GROUP BY teacher_record_id"),
  ]);
  res.json({ data: employees.map((e) => {
    const current = {};
    for (const r of rates.filter((x) => Number(x.teacher_record_id) === Number(e.id))) current[r.code] = { amount: num(r.amount), effective_from: r.effective_from };
    return { ...e, is_teacher: !!Number(e.is_teacher), has_assignments: !!Number(e.has_assignments), current, drafts: Number(drafts.find((d) => Number(d.teacher_record_id) === Number(e.id))?.n || 0) };
  }) });
}));
// Kompatibilitas: daftar pegawai ringkas.
router.get('/teachers', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  res.json({ data: await query("SELECT id, full_name, employee_number FROM teacher_records WHERE employment_status='active' ORDER BY full_name") });
}));

router.get('/rates', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const status = String(req.query.status || '');
  const teacherId = Number(req.query.teacher_record_id || 0);
  const where = []; const params = [];
  if (['draft', 'active', 'cancelled'].includes(status)) { where.push('r.status=?'); params.push(status); }
  if (teacherId) { where.push('r.teacher_record_id=?'); params.push(teacherId); }
  const rows = await query(`SELECT r.*, c.code AS component_code, c.name AS component_name, c.kind, c.basis, t.full_name, t.employee_number,
      creator.full_name AS creator_name, launcher.full_name AS launcher_name
    FROM employee_pay_rates r JOIN payroll_components c ON c.id=r.component_id JOIN teacher_records t ON t.id=r.teacher_record_id
    JOIN users creator ON creator.id=r.created_by LEFT JOIN users launcher ON launcher.id=r.launched_by
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY FIELD(r.status,'draft','active','cancelled'), t.full_name, c.sort_order, r.effective_from DESC LIMIT 1000`, params);
  res.json({ data: rows });
}));

function readRate(body) {
  const componentId = Number(body.component_id);
  const amount = Number(body.amount);
  const from = String(body.effective_from || '');
  const to = body.effective_to ? String(body.effective_to) : null;
  const basis = String(body.basis_reference || '').trim().slice(0, 200) || null;
  const notes = String(body.notes || '').trim().slice(0, 300) || null;
  if (!Number.isInteger(componentId) || componentId < 1) bad('Komponen gaji wajib dipilih.');
  if (!Number.isFinite(amount) || amount < 0 || amount > 1e11) bad('Nominal harus angka nonnegatif.');
  if (!dateOk(from) || (to && !dateOk(to)) || (to && to < from)) bad('Tanggal berlaku tidak valid.');
  return { componentId, amount: r2(amount), from, to, basis, notes };
}

router.post('/rates', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body.teacher_record_ids) ? req.body.teacher_record_ids.map(Number) : [Number(req.body.teacher_record_id)];
  const v = readRate(req.body);
  if (!ids.length || ids.some((x) => !Number.isInteger(x) || x < 1) || ids.length > 300) bad('Pilih minimal satu pegawai (maks. 300).');
  const comp = await one('SELECT * FROM payroll_components WHERE id=? AND is_active=1', [v.componentId]);
  if (!comp) throw new HttpError(404, 'Komponen gaji tidak ditemukan atau nonaktif.', 'COMPONENT_NOT_FOUND');
  const found = await query(`SELECT id FROM teacher_records WHERE employment_status='active' AND id IN (${ids.map(() => '?').join(',')})`, ids);
  if (found.length !== new Set(ids).size) throw new HttpError(404, 'Sebagian pegawai tidak ditemukan atau tidak aktif.', 'EMPLOYEE_NOT_FOUND');
  const created = await withTransaction(async (conn) => {
    const out = [];
    for (const id of new Set(ids)) {
      const r = await query(`INSERT INTO employee_pay_rates (teacher_record_id, component_id, amount, effective_from, effective_to, status, basis_reference, notes, created_by)
        VALUES (?,?,?,?,?,'draft',?,?,?)`, [id, comp.id, v.amount, v.from, v.to, v.basis, v.notes, req.user.id], conn);
      out.push(r.insertId);
    }
    await audit(req, 'payroll.rate.drafted', 'employee_pay_rate', out[0], { component: comp.code, amount: v.amount, effective_from: v.from, employees: out.length }, conn);
    return out;
  });
  res.status(201).json({ message: `${created.length} draf ${comp.name} disimpan. Periksa lalu terbitkan agar berlaku.`, data: { ids: created } });
}));

router.patch('/rates/:id(\\d+)', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const rate = await one('SELECT * FROM employee_pay_rates WHERE id=?', [Number(req.params.id)]);
  if (!rate) throw new HttpError(404, 'Tarif tidak ditemukan.', 'RATE_NOT_FOUND');
  if (rate.status !== 'draft') throw new HttpError(409, 'Hanya draf yang dapat diubah. Tarif terbit dibatalkan lalu dibuat draf baru.', 'RATE_NOT_DRAFT');
  const v = readRate({ component_id: rate.component_id, amount: req.body.amount ?? rate.amount, effective_from: req.body.effective_from ?? rate.effective_from, effective_to: req.body.effective_to === undefined ? rate.effective_to : req.body.effective_to, basis_reference: req.body.basis_reference ?? rate.basis_reference, notes: req.body.notes ?? rate.notes });
  await query('UPDATE employee_pay_rates SET amount=?, effective_from=?, effective_to=?, basis_reference=?, notes=? WHERE id=? AND status=\'draft\'', [v.amount, v.from, v.to, v.basis, v.notes, rate.id]);
  await audit(req, 'payroll.rate.draft_updated', 'employee_pay_rate', rate.id, { amount: v.amount, effective_from: v.from });
  res.json({ message: 'Draf tarif diperbarui.' });
}));

router.delete('/rates/:id(\\d+)', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const rate = await one('SELECT * FROM employee_pay_rates WHERE id=?', [Number(req.params.id)]);
  if (!rate) throw new HttpError(404, 'Tarif tidak ditemukan.', 'RATE_NOT_FOUND');
  if (rate.status !== 'draft') throw new HttpError(409, 'Hanya draf yang dapat dihapus.', 'RATE_NOT_DRAFT');
  await query("DELETE FROM employee_pay_rates WHERE id=? AND status='draft'", [rate.id]);
  await audit(req, 'payroll.rate.draft_deleted', 'employee_pay_rate', rate.id, {});
  res.json({ message: 'Draf tarif dihapus.' });
}));

// Terbitkan draf: tarif terbuka sebelumnya ditutup sehari sebelum tanggal berlaku; tabrakan lain ditolak.
router.post('/rates/launch', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter((x) => Number.isInteger(x) && x > 0);
  if (!ids.length || ids.length > 500) bad('Pilih draf yang akan diterbitkan.');
  const recalc = [];
  const launched = await withTransaction(async (conn) => {
    const drafts = await query(`SELECT r.*, c.code, c.name AS component_name, t.full_name FROM employee_pay_rates r JOIN payroll_components c ON c.id=r.component_id
      JOIN teacher_records t ON t.id=r.teacher_record_id WHERE r.id IN (${ids.map(() => '?').join(',')}) AND r.status='draft' ORDER BY r.effective_from FOR UPDATE`, ids, conn);
    if (drafts.length !== ids.length) throw new HttpError(409, 'Sebagian draf sudah diterbitkan/dihapus. Muat ulang halaman.', 'RATE_STATE_CHANGED');
    const problems = [];
    for (const d of drafts) {
      const locked = await lockedPeriodOverlap(d.teacher_record_id, d.effective_from, d.effective_to, conn);
      if (locked) { problems.push(`${d.full_name} · ${d.component_name}: periode "${locked.name}" sudah diajukan/disetujui`); continue; }
      const priorOpen = await one(`SELECT id FROM employee_pay_rates WHERE teacher_record_id=? AND component_id=? AND status='active' AND effective_to IS NULL AND effective_from<? ORDER BY effective_from DESC LIMIT 1`,
        [d.teacher_record_id, d.component_id, d.effective_from], conn);
      const overlap = await one(`SELECT id FROM employee_pay_rates WHERE teacher_record_id=? AND component_id=? AND status='active' AND (? IS NULL OR id<>?)
        AND effective_from<=COALESCE(?, '9999-12-31') AND COALESCE(effective_to, '9999-12-31')>=? LIMIT 1`,
      [d.teacher_record_id, d.component_id, priorOpen?.id || null, priorOpen?.id || null, d.effective_to, d.effective_from], conn);
      if (overlap) { problems.push(`${d.full_name} · ${d.component_name}: bertabrakan dengan tarif terbit lain`); continue; }
      if (priorOpen) await query('UPDATE employee_pay_rates SET effective_to=? WHERE id=?', [honor.addDays(d.effective_from, -1), priorOpen.id], conn);
      await query("UPDATE employee_pay_rates SET status='active', launched_by=?, launched_at=NOW() WHERE id=?", [req.user.id, d.id], conn);
      if (d.code === 'HONOR_JP') recalc.push({ teacher: Number(d.teacher_record_id), from: d.effective_from, to: d.effective_to });
    }
    if (problems.length) throw new HttpError(409, `Penerbitan dibatalkan: ${problems.length} draf bermasalah.`, 'RATE_LAUNCH_CONFLICT', { problems });
    await audit(req, 'payroll.rate.launched', 'employee_pay_rate', drafts[0].id, { ids, count: drafts.length }, conn);
    return drafts;
  });
  // Honor harian dihitung ulang setelah transaksi (maks. 400 hari ke belakang per tarif).
  const today = honor.jakartaNow().date;
  for (const x of recalc) {
    const from = x.from < honor.addDays(today, -400) ? honor.addDays(today, -400) : x.from;
    try { await honor.recalcRange(from, x.to && x.to < today ? x.to : today, x.teacher); } catch (err) { console.error('[payroll] hitung ulang honor gagal:', err.message); }
  }
  const byTeacher = new Map(); for (const d of launched) byTeacher.set(Number(d.teacher_record_id), [...(byTeacher.get(Number(d.teacher_record_id)) || []), d.component_name]);
  for (const [id, names] of byTeacher) await safeNotify(() => notifyTeacherRecord(id, 'payroll_rate_launched', 'Komponen honor/gaji diterbitkan', `Operator menerbitkan ${names.join(', ')} untuk Anda.`, '/dashboard/honor', null, { action: 'Lihat honor' }));
  res.json({ message: `${launched.length} tarif diterbitkan dan berlaku sesuai tanggal efektif.${recalc.length ? ' Honor harian terkait dihitung ulang.' : ''}` });
}));

router.post('/rates/:id(\\d+)/cancel', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const reason = String(req.body.reason || '').trim();
  if (reason.length < 5) bad('Alasan pembatalan minimal 5 karakter.');
  const rate = await one('SELECT r.*, c.code FROM employee_pay_rates r JOIN payroll_components c ON c.id=r.component_id WHERE r.id=?', [Number(req.params.id)]);
  if (!rate) throw new HttpError(404, 'Tarif tidak ditemukan.', 'RATE_NOT_FOUND');
  if (rate.status !== 'active') throw new HttpError(409, 'Hanya tarif terbit yang dapat dibatalkan.', 'RATE_NOT_ACTIVE');
  const locked = await lockedPeriodOverlap(rate.teacher_record_id, rate.effective_from, rate.effective_to);
  if (locked) throw new HttpError(409, `Tarif sudah dipakai pada periode "${locked.name}" yang diajukan/disetujui. Batalkan atau kembalikan periode terlebih dahulu.`, 'RATE_IN_LOCKED_PERIOD');
  await query("UPDATE employee_pay_rates SET status='cancelled', notes=CONCAT(COALESCE(notes,''), ?) WHERE id=?", [` [Dibatalkan: ${reason.slice(0, 200)}]`, rate.id]);
  await audit(req, 'payroll.rate.cancelled', 'employee_pay_rate', rate.id, { reason });
  if (rate.code === 'HONOR_JP') {
    const today = honor.jakartaNow().date;
    const from = rate.effective_from < honor.addDays(today, -400) ? honor.addDays(today, -400) : rate.effective_from;
    try { await honor.recalcRange(from, rate.effective_to && rate.effective_to < today ? rate.effective_to : today, rate.teacher_record_id); } catch (err) { console.error('[payroll] hitung ulang honor gagal:', err.message); }
  }
  res.json({ message: 'Tarif dibatalkan.' });
}));

// =====================================================================
// Honor harian (otomatis dari presensi)
// =====================================================================
router.get('/daily-honor', requirePerm('honor.view'), asyncHandler(async (req, res) => {
  const month = monthOk(req.query.month) ? String(req.query.month) : honor.jakartaNow().date.slice(0, 7);
  const { from, to } = monthRange(month);
  const teacherId = Number(req.query.teacher_record_id || 0);
  const rows = await query(`SELECT h.*, DATE_FORMAT(h.honor_date,'%Y-%m-%d') AS honor_date, t.full_name, t.employee_number, p.name AS period_name, p.status AS period_status
    FROM teacher_daily_honor h JOIN teacher_records t ON t.id=h.teacher_record_id LEFT JOIN teacher_payroll_periods p ON p.id=h.payroll_period_id
    WHERE h.honor_date BETWEEN ? AND ? ${teacherId ? 'AND h.teacher_record_id=?' : ''} ORDER BY t.full_name, h.honor_date`, teacherId ? [from, to, teacherId] : [from, to]);
  const summary = new Map();
  for (const h of rows) {
    const s = summary.get(h.teacher_record_id) || { teacher_record_id: h.teacher_record_id, full_name: h.full_name, employee_number: h.employee_number, days: 0, final_days: 0, provisional_days: 0, scheduled_jp: 0, approved_jp: 0, pending_jp: 0, deduction_jp: 0, payable_jp: 0, amount: 0, late_days: 0, rate_missing_days: 0 };
    s.days += 1; s[h.status === 'final' ? 'final_days' : 'provisional_days'] += 1;
    for (const k of ['scheduled_jp', 'approved_jp', 'pending_jp', 'deduction_jp', 'payable_jp', 'amount']) s[k] = r2(s[k] + num(h[k]));
    if (num(h.deduction_jp) > 0) s.late_days += 1;
    if (Number(h.rate_missing) && num(h.payable_jp) > 0) s.rate_missing_days += 1;
    summary.set(h.teacher_record_id, s);
  }
  res.json({ data: rows.map((h) => ({ ...h, breakdown_json: parseJson(h.breakdown_json, null) })), summary: [...summary.values()], meta: { month, from, to } });
}));

router.post('/daily-honor/recalculate', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const month = monthOk(req.body.month) ? String(req.body.month) : honor.jakartaNow().date.slice(0, 7);
  const { from, to } = monthRange(month);
  const teacherId = Number(req.body.teacher_record_id || 0) || null;
  await honor.recalcRange(from, to, teacherId);
  await audit(req, 'payroll.daily_honor.recalculated', 'teacher_daily_honor', null, { month, teacher_record_id: teacherId });
  res.json({ message: `Honor harian ${month} dihitung ulang dari presensi dan tarif terbaru. Hari yang sudah masuk periode terkunci tidak berubah.` });
}));

// =====================================================================
// Periode penggajian
// =====================================================================
router.get('/periods', asyncHandler(async (req, res) => {
  if (has(req, 'honor.manage') || has(req, 'honor.approve') || has(req, 'honor.view')) {
    const rows = await query(`SELECT p.*, u.full_name AS creator_name, approver.full_name AS approver_name, payer.full_name AS payer_name,
      (SELECT COUNT(*) FROM teacher_payroll_details d WHERE d.period_id=p.id) AS teacher_count,
      (SELECT COALESCE(SUM(d.net_amount),0) FROM teacher_payroll_details d WHERE d.period_id=p.id) AS total_amount,
      (SELECT COALESCE(SUM(d.teaching_amount),0) FROM teacher_payroll_details d WHERE d.period_id=p.id) AS teaching_total,
      (SELECT COALESCE(SUM(d.allowance_amount),0) FROM teacher_payroll_details d WHERE d.period_id=p.id) AS allowance_total,
      (SELECT COALESCE(SUM(d.deduction_amount),0) FROM teacher_payroll_details d WHERE d.period_id=p.id) AS deduction_total
      FROM teacher_payroll_periods p JOIN users u ON u.id=p.created_by LEFT JOIN users approver ON approver.id=p.admin_approved_by LEFT JOIN users payer ON payer.id=p.paid_by
      ORDER BY p.starts_on DESC`);
    return res.json({ data: rows });
  }
  const me = await ownEmployee(req.user.id);
  if (!me) throw new HttpError(403, 'Akses data honor ditolak.', 'FORBIDDEN');
  const own = await query(`SELECT p.id AS period_id, p.name, p.starts_on, p.ends_on, p.status, d.net_amount, d.gross_amount
    FROM teacher_payroll_periods p JOIN teacher_payroll_details d ON d.period_id=p.id WHERE d.teacher_record_id=? AND p.status IN (${SELF_SLIP_SQL}) ORDER BY p.starts_on DESC`, [me.id]);
  res.json({ data: own.map((r) => ({ ...r, is_final: isFinalSlip(r.status) })) });
}));

router.post('/periods', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const month = String(req.body.month || '');
  let { name, starts_on: starts, ends_on: ends } = req.body;
  if (monthOk(month)) { const r = monthRange(month); starts = starts || r.from; ends = ends || r.to; }
  name = String(name || '').trim();
  if (!name || name.length > 100 || !dateOk(starts) || !dateOk(ends) || ends < starts) bad('Nama dan rentang periode yang valid wajib diisi.');
  const conflict = await one('SELECT name FROM teacher_payroll_periods WHERE starts_on<=? AND ends_on>=? LIMIT 1', [ends, starts]);
  if (conflict) throw new HttpError(409, `Periode bertabrakan dengan "${conflict.name}".`, 'PERIOD_OVERLAP');
  const result = await query('INSERT INTO teacher_payroll_periods (name, starts_on, ends_on, created_by) VALUES (?,?,?,?)', [name, starts, ends, req.user.id]);
  await audit(req, 'payroll.period.created', 'teacher_payroll_period', result.insertId, { name, starts_on: starts, ends_on: ends });
  res.status(201).json({ message: 'Periode penggajian dibuat.', data: { id: result.insertId } });
}));

router.delete('/periods/:id(\\d+)', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const period = await getPeriod(id);
  if (period.status !== 'draft') throw new HttpError(409, 'Hanya periode draf yang dapat dihapus.', 'PERIOD_NOT_DRAFT');
  await withTransaction(async (conn) => {
    await query('UPDATE teacher_daily_honor SET payroll_period_id=NULL WHERE payroll_period_id=?', [id], conn);
    await query('DELETE FROM teacher_payroll_details WHERE period_id=?', [id], conn);
    await query("DELETE FROM teacher_payroll_periods WHERE id=? AND status='draft'", [id], conn);
    await audit(req, 'payroll.period.deleted', 'teacher_payroll_period', id, { name: period.name }, conn);
  });
  res.json({ message: 'Periode draf dihapus.' });
}));

// Hitung periode: honor mengajar (honor harian final) + komponen bulanan terbit - potongan.
async function computePeriod(period) {
  const today = honor.jakartaNow().date;
  await honor.recalcRange(period.starts_on, period.ends_on < today ? period.ends_on : today);
  const daily = await query(`SELECT h.teacher_record_id, DATE_FORMAT(h.honor_date,'%Y-%m-%d') AS honor_date, h.status, h.payable_jp, h.deduction_jp, h.amount, h.rate_missing, h.rate_per_jp, t.full_name
    FROM teacher_daily_honor h JOIN teacher_records t ON t.id=h.teacher_record_id WHERE h.honor_date BETWEEN ? AND ?`, [period.starts_on, period.ends_on]);
  const provisional = daily.filter((h) => h.status !== 'final');
  const rateMissing = daily.filter((h) => Number(h.rate_missing) && num(h.payable_jp) > 0);
  const issues = [];
  if (provisional.length) issues.push(...[...new Set(provisional.map((h) => h.full_name))].slice(0, 20).map((n) => `${n}: ${provisional.filter((h) => h.full_name === n).length} hari masih sementara (foto kegiatan menunggu verifikasi atau hari belum selesai)`));
  if (rateMissing.length) issues.push(...[...new Set(rateMissing.map((h) => h.full_name))].slice(0, 20).map((n) => `${n}: tarif honor per JP belum diterbitkan`));
  // Komponen bulanan yang berlaku di dalam periode; bila ada beberapa, dipakai yang terbaru.
  const monthly = await query(`SELECT r.teacher_record_id, r.amount, r.effective_from, r.basis_reference, c.id AS component_id, c.code, c.name, c.kind, c.sort_order
    FROM employee_pay_rates r JOIN payroll_components c ON c.id=r.component_id JOIN teacher_records t ON t.id=r.teacher_record_id AND t.employment_status='active'
    WHERE r.status='active' AND c.basis='monthly' AND c.is_active=1 AND r.effective_from<=? AND (r.effective_to IS NULL OR r.effective_to>=?)
    ORDER BY r.teacher_record_id, c.sort_order, r.effective_from DESC`, [period.ends_on, period.starts_on]);
  const people = new Map();
  const get = (id) => { if (!people.has(id)) people.set(id, { teacher_record_id: id, jp: 0, deduction_jp: 0, late_days: 0, teaching: 0, allowance: 0, deduction: 0, components: [], seen: new Set(), days: 0 }); return people.get(id); };
  for (const h of daily) {
    const p = get(Number(h.teacher_record_id));
    p.jp = r2(p.jp + num(h.payable_jp)); p.deduction_jp = r2(p.deduction_jp + num(h.deduction_jp)); p.teaching = r2(p.teaching + num(h.amount));
    if (num(h.deduction_jp) > 0) p.late_days += 1;
    if (num(h.payable_jp) > 0) p.days += 1;
  }
  for (const m of monthly) {
    const p = get(Number(m.teacher_record_id));
    if (p.seen.has(m.component_id)) continue; p.seen.add(m.component_id);
    const amount = num(m.amount);
    if (m.kind === 'earning') p.allowance = r2(p.allowance + amount); else p.deduction = r2(p.deduction + amount);
    p.components.push({ code: m.code, name: m.name, kind: m.kind, basis: 'monthly', quantity: 1, rate: amount, amount, reference: m.basis_reference || null });
  }
  const rows = [];
  for (const p of people.values()) {
    if (!p.jp && !p.teaching && !p.components.length) continue;
    const honorLine = { code: 'HONOR_JP', name: 'Honor mengajar', kind: 'earning', basis: 'per_jp', quantity: p.jp, rate: p.jp ? r2(p.teaching / p.jp) : 0, amount: p.teaching, days: p.days, deduction_jp: p.deduction_jp, late_days: p.late_days };
    const gross = r2(p.teaching + p.allowance);
    rows.push({ ...p, components: [honorLine, ...p.components], gross, net: r2(Math.max(0, gross - p.deduction)) });
  }
  return { rows, issues };
}

router.post('/periods/:id(\\d+)/calculate', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const submit = !!req.body.submit;
  const period = await getPeriod(id);
  if (period.status !== 'draft') throw new HttpError(409, 'Perhitungan hanya dapat dilakukan saat periode berstatus draf.', 'PERIOD_NOT_DRAFT');
  const { rows, issues } = await computePeriod(period);
  if (submit && issues.length) bad('Periode belum dapat diajukan. Selesaikan verifikasi presensi dan penerbitan tarif terlebih dahulu.', 'PAYROLL_NOT_READY', { issues });
  if (!rows.length) bad('Tidak ada honor harian maupun komponen gaji terbit pada periode ini.', 'PAYROLL_EMPTY');
  const total = r2(rows.reduce((a, x) => a + x.net, 0));
  await withTransaction(async (conn) => {
    const fresh = await one('SELECT status FROM teacher_payroll_periods WHERE id=? FOR UPDATE', [id], conn);
    if (fresh.status !== 'draft') throw new HttpError(409, 'Status periode berubah. Muat ulang halaman.', 'PERIOD_STATE_CHANGED');
    await query('UPDATE teacher_daily_honor SET payroll_period_id=NULL WHERE payroll_period_id=?', [id], conn);
    await query('DELETE FROM teacher_payroll_details WHERE period_id=?', [id], conn);
    for (const x of rows) {
      await query(`INSERT INTO teacher_payroll_details (period_id, teacher_record_id, actual_hours, hourly_rate_snapshot, gross_amount, realization_ids_json,
          teaching_jp, deduction_jp, late_days, teaching_amount, allowance_amount, deduction_amount, net_amount, components_json)
        VALUES (?,?,?,?,?, '[]', ?,?,?,?,?,?,?,?)`,
      [id, x.teacher_record_id, x.jp, x.jp ? r2(x.teaching / x.jp) : 0, x.gross, x.jp, x.deduction_jp, x.late_days, x.teaching, x.allowance, x.deduction, x.net, JSON.stringify(x.components)], conn);
    }
    await query('UPDATE teacher_daily_honor SET payroll_period_id=? WHERE honor_date BETWEEN ? AND ? AND payroll_period_id IS NULL', [id, period.starts_on, period.ends_on], conn);
    if (submit) await query("UPDATE teacher_payroll_periods SET status='pending_approval', admin_approved_by=NULL, admin_approved_at=NULL, payment_notes=NULL WHERE id=?", [id], conn);
    await audit(req, submit ? 'payroll.period.submitted' : 'payroll.period.calculated', 'teacher_payroll_period', id, { employees: rows.length, total }, conn);
  });
  if (submit) await safeNotify(() => notifyAdmins('tu', 'payroll_submitted', 'Periode honor menunggu persetujuan', `Periode ${period.name} (${rows.length} pegawai, total Rp${Math.round(total).toLocaleString('id-ID')}) diajukan untuk disetujui.`, '/dashboard/honor', null, { action: 'Periksa periode' }));
  res.json({ message: submit ? 'Periode dihitung ulang dan diajukan untuk persetujuan Admin. Honor harian pada periode ini kini terkunci.' : `Pratinjau dihitung: ${rows.length} pegawai, total Rp${Math.round(total).toLocaleString('id-ID')}.${issues.length ? ` ${issues.length} catatan perlu diselesaikan sebelum diajukan.` : ''}`, data: { employees: rows.length, total, issues } });
}));

router.get('/periods/:id(\\d+)/details', asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const period = await getPeriod(id);
  const manager = has(req, 'honor.manage') || has(req, 'honor.approve') || has(req, 'honor.view');
  let teacherFilter = null;
  if (!manager) {
    const me = await ownEmployee(req.user.id);
    if (!me || !SELF_SLIP_STATUSES.includes(period.status)) throw new HttpError(403, 'Rincian honor belum tersedia untuk akun ini.', 'FORBIDDEN');
    teacherFilter = me.id;
  }
  const rows = await query(`SELECT d.*, t.full_name, t.employee_number, t.nip, t.teacher_code, t.employment_type, t.bank_name, t.bank_account_name, t.bank_account_number, u.position_name
    FROM teacher_payroll_details d JOIN teacher_records t ON t.id=d.teacher_record_id JOIN users u ON u.id=t.user_id
    WHERE d.period_id=? ${teacherFilter ? 'AND d.teacher_record_id=?' : ''} ORDER BY t.full_name`, teacherFilter ? [id, teacherFilter] : [id]);
  res.json({ data: rows.map((d) => ({ ...d, components_json: parseJson(d.components_json, []) })), period });
}));

router.post('/periods/:id(\\d+)/approve', requirePerm('honor.approve'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const decision = req.body.decision;
  const note = String(req.body.note || '').trim().slice(0, 500);
  const period = await getPeriod(id);
  if (period.status !== 'pending_approval') throw new HttpError(409, 'Periode belum menunggu persetujuan.', 'PERIOD_NOT_PENDING');
  if (!['approve', 'reject'].includes(decision)) bad('Keputusan tidak valid.');
  if (decision === 'reject' && note.length < 5) bad('Alasan pengembalian minimal 5 karakter.');
  if (decision === 'reject') {
    await query("UPDATE teacher_payroll_periods SET status='draft', admin_approved_by=NULL, admin_approved_at=NULL, payment_notes=? WHERE id=? AND status='pending_approval'", [`Dikembalikan: ${note}`, id]);
    await audit(req, 'payroll.period.returned', 'teacher_payroll_period', id, { note });
    return res.json({ message: 'Periode dikembalikan ke draf. Honor harian kembali dapat dihitung ulang; perbaiki lalu ajukan kembali.' });
  }
  const result = await query("UPDATE teacher_payroll_periods SET status='approved', admin_approved_by=?, admin_approved_at=NOW() WHERE id=? AND status='pending_approval'", [req.user.id, id]);
  if (!result.affectedRows) throw new HttpError(409, 'Status periode berubah. Muat ulang lalu periksa kembali.', 'PERIOD_STATE_CHANGED');
  await audit(req, 'payroll.period.approved', 'teacher_payroll_period', id, { status: 'approved' });
  await safeNotify(async () => { const rows = await query('SELECT DISTINCT t.user_id FROM teacher_payroll_details d JOIN teacher_records t ON t.id=d.teacher_record_id WHERE d.period_id=?', [id]); await notifyMany(rows.map((r) => r.user_id), 'payroll_approved', 'Slip honor/gaji tersedia', `Perhitungan periode ${period.name} telah disetujui. Slip dapat dilihat pada menu Honor & Slip Gaji.`, '/dashboard/honor', null, { action: 'Lihat slip' }); });
  res.json({ message: 'Periode disetujui. Slip tersedia bagi pegawai; pembayaran dapat dicatat.' });
}));

router.post('/periods/:id(\\d+)/pay', requirePerm('honor.manage'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const period = await getPeriod(id);
  if (period.status !== 'approved' || !period.admin_approved_by) throw new HttpError(409, 'Pembayaran hanya dapat dicatat setelah periode disetujui.', 'PERIOD_NOT_APPROVED');
  const reference = String(req.body.payment_reference || '').trim();
  const notes = String(req.body.payment_notes || '').trim();
  if (reference.length > 100 || notes.length > 500) bad('Referensi atau catatan pembayaran terlalu panjang.');
  await query("UPDATE teacher_payroll_periods SET status='paid', paid_by=?, paid_at=NOW(), payment_reference=?, payment_notes=? WHERE id=? AND status='approved'", [req.user.id, reference || null, notes || null, id]);
  await audit(req, 'payroll.period.paid', 'teacher_payroll_period', id, { payment_reference: reference || null });
  await safeNotify(async () => { const rows = await query('SELECT DISTINCT t.user_id FROM teacher_payroll_details d JOIN teacher_records t ON t.id=d.teacher_record_id WHERE d.period_id=?', [id]); await notifyMany(rows.map((r) => r.user_id), 'payroll_paid', 'Honor/gaji telah dibayarkan', `Pembayaran periode ${period.name} telah dicatat.`, '/dashboard/honor', null, { action: 'Lihat slip' }); });
  res.json({ message: 'Pembayaran dicatat. Periode yang sudah dibayar tidak dapat dihitung ulang.' });
}));

// =====================================================================
// Pegawai · dashboard honor milik sendiri (read-only)
// =====================================================================
router.get('/me/overview', requirePerm('honor.self'), asyncHandler(async (req, res) => {
  const me = await ownEmployee(req.user.id);
  if (!me) throw new HttpError(403, 'Akun ini belum terhubung ke data pegawai aktif.', 'EMPLOYEE_NOT_LINKED');
  const now = honor.jakartaNow();
  const month = monthOk(req.query.month) ? String(req.query.month) : now.date.slice(0, 7);
  const { from, to } = monthRange(month);
  const [rates, daily, trend, slips] = await Promise.all([
    query(`SELECT c.code, c.name, c.kind, c.basis, r.amount, r.effective_from, r.effective_to, r.basis_reference FROM employee_pay_rates r JOIN payroll_components c ON c.id=r.component_id
      WHERE r.teacher_record_id=? AND r.status='active' AND r.effective_from<=? AND (r.effective_to IS NULL OR r.effective_to>=?) ORDER BY c.sort_order, r.effective_from DESC`, [me.id, to, from]),
    query(`SELECT DATE_FORMAT(h.honor_date,'%Y-%m-%d') AS honor_date, h.scheduled_jp, h.approved_jp, h.pending_jp, h.deduction_jp, h.payable_jp, h.rate_per_jp, h.amount, h.status, h.rate_missing, h.breakdown_json, p.name AS period_name, p.status AS period_status
      FROM teacher_daily_honor h LEFT JOIN teacher_payroll_periods p ON p.id=h.payroll_period_id WHERE h.teacher_record_id=? AND h.honor_date BETWEEN ? AND ? ORDER BY h.honor_date`, [me.id, from, to]),
    query(`SELECT DATE_FORMAT(honor_date,'%Y-%m') AS month, SUM(amount) AS amount, SUM(payable_jp) AS jp, SUM(deduction_jp) AS deduction_jp FROM teacher_daily_honor
      WHERE teacher_record_id=? AND honor_date>=DATE_SUB(?, INTERVAL 5 MONTH) AND honor_date<=? GROUP BY DATE_FORMAT(honor_date,'%Y-%m') ORDER BY month`, [me.id, from, to]),
    query(`SELECT p.id AS period_id, p.name, p.starts_on, p.ends_on, p.status, p.paid_at, d.net_amount, d.gross_amount, d.teaching_amount, d.allowance_amount, d.deduction_amount
      FROM teacher_payroll_periods p JOIN teacher_payroll_details d ON d.period_id=p.id WHERE d.teacher_record_id=? AND p.status IN (${SELF_SLIP_SQL}) ORDER BY p.starts_on DESC LIMIT 24`, [me.id]),
  ]);
  const seen = new Set(); const current = rates.filter((r) => { if (seen.has(r.code)) return false; seen.add(r.code); return true; });
  const sum = (k, f = () => true) => r2(daily.filter(f).reduce((a, h) => a + num(h[k]), 0));
  const monthlyEarn = r2(current.filter((c) => c.basis === 'monthly' && c.kind === 'earning').reduce((a, c) => a + num(c.amount), 0));
  const monthlyDeduct = r2(current.filter((c) => c.basis === 'monthly' && c.kind === 'deduction').reduce((a, c) => a + num(c.amount), 0));
  const teaching = sum('amount');
  // Mode gaji saja (mis. kepala sekolah): tidak memiliki tarif honor per JP dan tidak memiliki penugasan mengajar.
  const employee = selfEmployee(me);
  const hasJpRate = !!(await one(`SELECT 1 AS ok FROM employee_pay_rates r JOIN payroll_components c ON c.id=r.component_id WHERE r.teacher_record_id=? AND c.code='HONOR_JP' AND r.status='active' LIMIT 1`, [me.id]));
  employee.salary_only = !hasJpRate && !employee.has_assignments && !daily.some((h) => num(h.payable_jp) > 0 || num(h.scheduled_jp) > 0);
  res.json({ data: {
    employee,
    month, from, to, today: now.date,
    rates: current,
    daily: daily.map((h) => ({ ...h, breakdown_json: parseJson(h.breakdown_json, null) })),
    totals: { teaching_amount: teaching, final_amount: sum('amount', (h) => h.status === 'final'), provisional_amount: sum('amount', (h) => h.status !== 'final'), payable_jp: sum('payable_jp'), approved_jp: sum('approved_jp'), pending_jp: sum('pending_jp'), deduction_jp: sum('deduction_jp'), scheduled_jp: sum('scheduled_jp'),
      late_days: daily.filter((h) => num(h.deduction_jp) > 0).length, teaching_days: daily.filter((h) => num(h.payable_jp) > 0).length, rate_missing: daily.some((h) => Number(h.rate_missing) && num(h.approved_jp) > 0),
      monthly_earnings: monthlyEarn, monthly_deductions: monthlyDeduct, estimated_net: r2(Math.max(0, teaching + monthlyEarn - monthlyDeduct)) },
    trend: trend.map((t) => ({ month: t.month, amount: num(t.amount), jp: num(t.jp), deduction_jp: num(t.deduction_jp) })),
    slips: slips.map((r) => ({ ...r, is_final: isFinalSlip(r.status) })),
  } });
}));

router.get('/me/payslips', requirePerm('honor.self'), asyncHandler(async (req, res) => {
  const me = await ownEmployee(req.user.id);
  if (!me) throw new HttpError(403, 'Akun ini belum terhubung ke data pegawai aktif.', 'EMPLOYEE_NOT_LINKED');
  const rows = await query(`SELECT p.id AS period_id, p.name, p.starts_on, p.ends_on, p.status, p.paid_at, p.payment_reference,
      d.teaching_jp, d.deduction_jp, d.late_days, d.teaching_amount, d.allowance_amount, d.deduction_amount, d.gross_amount, d.net_amount, d.components_json
    FROM teacher_payroll_periods p JOIN teacher_payroll_details d ON d.period_id=p.id
    WHERE d.teacher_record_id=? AND p.status IN (${SELF_SLIP_SQL}) ORDER BY p.starts_on DESC`, [me.id]);
  res.json({ data: rows.map((r) => ({ ...r, is_final: isFinalSlip(r.status), components_json: parseJson(r.components_json, []) })) });
}));

router.get('/me/payslips/:periodId(\\d+)', requirePerm('honor.self'), asyncHandler(async (req, res) => {
  const me = await ownEmployee(req.user.id);
  if (!me) throw new HttpError(403, 'Akun ini belum terhubung ke data pegawai aktif.', 'EMPLOYEE_NOT_LINKED');
  const period = await getPeriod(Number(req.params.periodId));
  if (!SELF_SLIP_STATUSES.includes(period.status)) throw new HttpError(403, 'Slip belum tersedia.', 'PAYSLIP_NOT_READY');
  const detail = await one('SELECT * FROM teacher_payroll_details WHERE period_id=? AND teacher_record_id=?', [period.id, me.id]);
  if (!detail) throw new HttpError(404, 'Anda tidak tercantum pada periode ini.', 'PAYSLIP_NOT_FOUND');
  const daily = await query(`SELECT DATE_FORMAT(honor_date,'%Y-%m-%d') AS honor_date, approved_jp, deduction_jp, payable_jp, rate_per_jp, amount FROM teacher_daily_honor
    WHERE teacher_record_id=? AND payroll_period_id=? ORDER BY honor_date`, [me.id, period.id]);
  res.json({ data: { period: { id: period.id, name: period.name, starts_on: period.starts_on, ends_on: period.ends_on, status: period.status, paid_at: period.paid_at, payment_reference: period.payment_reference, admin_approved_at: period.admin_approved_at, is_final: isFinalSlip(period.status) },
    employee: selfEmployee(me),
    detail: { ...detail, components_json: parseJson(detail.components_json, []) }, daily } });
}));

// =====================================================================
// Kompatibilitas alur lama
// =====================================================================
router.get('/attendance-summary', requirePerm('honor.view'), asyncHandler(async (req, res) => {
  const today = honor.jakartaNow().date;
  const from = String(req.query.from || `${today.slice(0, 7)}-01`);
  const to = String(req.query.to || today);
  if (!dateOk(from) || !dateOk(to) || from > to) bad('Periode tanggal rekap tidak valid.');
  const rows = await query(`SELECT h.teacher_record_id, t.full_name, t.employee_number, SUM(h.scheduled_jp) AS scheduled_jp, SUM(h.approved_jp) AS approved_jp, SUM(h.pending_jp) AS pending_jp,
      SUM(h.deduction_jp) AS deduction_jp, SUM(h.payable_jp) AS payable_jp, SUM(h.amount) AS amount
    FROM teacher_daily_honor h JOIN teacher_records t ON t.id=h.teacher_record_id WHERE h.honor_date BETWEEN ? AND ? GROUP BY h.teacher_record_id, t.full_name, t.employee_number ORDER BY t.full_name`, [from, to]);
  res.json({ data: rows.map((r) => ({ ...r, scheduled_jp: num(r.scheduled_jp), approved_jp: num(r.approved_jp), pending_jp: num(r.pending_jp), deduction_jp: num(r.deduction_jp), payable_jp: num(r.payable_jp), amount: num(r.amount) })), period: { from, to } });
}));
const gone = (req, res) => res.status(410).json({ error: { code: 'PAYROLL_FLOW_UPDATED', message: 'Realisasi mengajar manual tidak digunakan lagi. Honor dihitung otomatis dari presensi harian dan foto kegiatan yang disetujui.' } });
router.post('/realizations', gone);
router.post('/realizations/:id/verify', gone);
router.get('/realizations', requirePerm('honor.view'), asyncHandler(async (req, res) => {
  res.json({ data: await query(`SELECT r.*, t.full_name FROM teacher_teaching_realizations r JOIN teacher_records t ON t.id=r.teacher_record_id ORDER BY r.teaching_date DESC LIMIT 200`), legacy: true });
}));

module.exports = router;
