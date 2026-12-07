// Keuangan murid (SPP/iuran) — ruang kerja TU.
// Alur: TU membuat jenis biaya -> membuat tagihan massal per kelas & periode (tanpa duplikasi) ->
// mencatat pembayaran di loket (langsung terverifikasi, kuitansi bernomor) -> laporan tunggakan.
// Murid melihat tagihan & riwayat pembayarannya; Kepala Sekolah melihat ringkasan (baca-saja).
const express = require('express');
const { z } = require('zod');
const { query, one, withTransaction } = require('#core/config/db');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { validate } = require('#core/middleware/validate');
const { requireAuth, requirePerm } = require('#core/middleware/auth');
const { audit } = require('#core/utils/audit');
const { notifyStudentRecords, safeNotify } = require('#core/utils/notify');
const { sendTable, wantsExport } = require('#core/utils/tableExport');

const router = express.Router();
router.use(requireAuth);

const money = (v) => Math.round(Number(v || 0) * 100) / 100;
const rupiah = (v) => `Rp ${Number(v || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 })}`;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const STATUS_LABEL = { unpaid: 'Belum bayar', partially_paid: 'Dibayar sebagian', paid: 'Lunas', waived: 'Dibebaskan', cancelled: 'Dibatalkan' };
const METHOD_LABEL = { cash: 'Tunai', bank_transfer: 'Transfer bank', other: 'Lainnya' };

async function activeYear(conn) {
  return one('SELECT id, name FROM academic_years WHERE is_active=1 ORDER BY starts_on DESC LIMIT 1', [], conn);
}

// Status tagihan dihitung ulang dari pembayaran terverifikasi; tagihan dibebaskan/dibatalkan tidak diubah.
async function recomputeInvoice(invoiceId, conn) {
  const inv = await one('SELECT id, amount, status FROM student_invoices WHERE id=? FOR UPDATE', [invoiceId], conn);
  if (!inv) throw new HttpError(404, 'Tagihan tidak ditemukan.', 'INVOICE_NOT_FOUND');
  if (['waived', 'cancelled'].includes(inv.status)) return inv.status;
  const paid = money((await one("SELECT COALESCE(SUM(amount),0) AS s FROM payment_records WHERE invoice_id=? AND status='verified'", [invoiceId], conn)).s);
  const status = paid >= money(inv.amount) && money(inv.amount) > 0 ? 'paid' : paid > 0 ? 'partially_paid' : (money(inv.amount) === 0 ? 'paid' : 'unpaid');
  await query('UPDATE student_invoices SET status=? WHERE id=?', [status, invoiceId], conn);
  return status;
}

const INVOICE_SELECT = `SELECT i.id, i.student_record_id, st.student_number, st.full_name, i.class_id, c.name AS class_name, i.fee_type_id, ft.code AS fee_code, ft.name AS fee_name,
    i.academic_year_id, ay.name AS academic_year, i.description, i.period_key, i.amount, i.due_date, i.status, i.cancel_reason, i.created_at,
    COALESCE((SELECT SUM(pr.amount) FROM payment_records pr WHERE pr.invoice_id=i.id AND pr.status='verified'),0) AS paid_amount
  FROM student_invoices i JOIN student_records st ON st.id=i.student_record_id JOIN fee_types ft ON ft.id=i.fee_type_id
  LEFT JOIN classes c ON c.id=i.class_id LEFT JOIN academic_years ay ON ay.id=i.academic_year_id`;
const shapeInvoice = (r) => {
  const amount = money(r.amount); const paid = money(r.paid_amount);
  const outstanding = ['waived', 'cancelled'].includes(r.status) ? 0 : Math.max(0, money(amount - paid));
  return { ...r, amount, paid_amount: paid, outstanding, status_label: STATUS_LABEL[r.status] || r.status, overdue: outstanding > 0 && r.due_date && String(r.due_date).slice(0, 10) < today() };
};

// ===== Referensi =====
router.get('/options', requirePerm('finance.manage', 'finance.view'), asyncHandler(async (_req, res) => {
  const year = await activeYear();
  const [years, classes, feeTypes] = await Promise.all([
    query('SELECT id, name, is_active FROM academic_years ORDER BY starts_on DESC'),
    year ? query('SELECT id, name, grade_level, study_program FROM classes WHERE academic_year_id=? AND is_active=1 ORDER BY grade_level, name', [year.id]) : [],
    query('SELECT id, code, name, description, default_amount, billing_cycle, is_active FROM fee_types ORDER BY is_active DESC, name'),
  ]);
  res.json({ data: { active_year: year, years, classes, fee_types: feeTypes.map((f) => ({ ...f, default_amount: f.default_amount === null ? null : money(f.default_amount) })) } });
}));

const feeTypeSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,40}$/, 'Kode hanya huruf/angka/garis bawah, 2–40 karakter.'),
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().max(500).optional().default(''),
  default_amount: z.coerce.number().min(0).max(1e10).nullable().optional(),
  billing_cycle: z.enum(['monthly', 'semester', 'yearly', 'once']).default('monthly'),
  is_active: z.preprocess((v) => (v === undefined || v === null ? true : [true, 'true', 1, '1', 'on'].includes(v)), z.boolean()),
});
router.post('/fee-types', requirePerm('finance.manage'), validate(feeTypeSchema), asyncHandler(async (req, res) => {
  const v = req.valid;
  try {
    const r = await query('INSERT INTO fee_types (code, name, description, default_amount, billing_cycle, is_active) VALUES (?,?,?,?,?,?)',
      [v.code, v.name, v.description || null, v.default_amount ?? null, v.billing_cycle, v.is_active ? 1 : 0]);
    await audit(req, 'finance.fee_type_create', 'fee_type', r.insertId, { code: v.code });
    res.status(201).json({ message: 'Jenis biaya disimpan.', data: { id: r.insertId } });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Kode jenis biaya sudah dipakai.', 'FEE_CODE_DUPLICATE');
    throw e;
  }
}));
router.put('/fee-types/:id(\\d+)', requirePerm('finance.manage'), validate(feeTypeSchema), asyncHandler(async (req, res) => {
  const v = req.valid; const id = Number(req.params.id);
  const r = await query('UPDATE fee_types SET code=?, name=?, description=?, default_amount=?, billing_cycle=?, is_active=? WHERE id=?',
    [v.code, v.name, v.description || null, v.default_amount ?? null, v.billing_cycle, v.is_active ? 1 : 0, id]).catch((e) => {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Kode jenis biaya sudah dipakai.', 'FEE_CODE_DUPLICATE');
    throw e;
  });
  if (!r.affectedRows) throw new HttpError(404, 'Jenis biaya tidak ditemukan.', 'FEE_TYPE_NOT_FOUND');
  await audit(req, 'finance.fee_type_update', 'fee_type', id, { code: v.code });
  res.json({ message: 'Jenis biaya diperbarui.' });
}));

// ===== Tagihan massal =====
router.post('/invoices/generate', requirePerm('finance.manage'), validate(z.object({
  fee_type_id: z.coerce.number().int().positive(),
  class_ids: z.array(z.coerce.number().int().positive()).max(200).optional().default([]),
  period_key: z.string().trim().regex(/^[A-Za-z0-9/_-]{2,20}$/, 'Kode periode 2–20 karakter, contoh 2026-11 atau S1-2026.'),
  description: z.string().trim().min(3).max(200),
  amount: z.coerce.number().min(0).max(1e10),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).default(''),
})), asyncHandler(async (req, res) => {
  const v = req.valid;
  const result = await withTransaction(async (conn) => {
    const year = await activeYear(conn);
    if (!year) throw new HttpError(409, 'Belum ada tahun ajaran aktif.', 'NO_ACTIVE_YEAR');
    const fee = await one('SELECT id, name, is_active FROM fee_types WHERE id=?', [v.fee_type_id], conn);
    if (!fee || !Number(fee.is_active)) throw new HttpError(404, 'Jenis biaya tidak ditemukan atau nonaktif.', 'FEE_TYPE_NOT_FOUND');
    const classes = v.class_ids.length
      ? await query(`SELECT id FROM classes WHERE academic_year_id=? AND id IN (${v.class_ids.map(() => '?').join(',')})`, [year.id, ...v.class_ids], conn)
      : await query('SELECT id FROM classes WHERE academic_year_id=? AND is_active=1', [year.id], conn);
    if (!classes.length) throw new HttpError(422, 'Kelas tujuan tidak ditemukan pada tahun ajaran aktif.', 'CLASS_REQUIRED');
    const ids = classes.map((c) => Number(c.id));
    const students = await query(`SELECT e.student_record_id, e.class_id FROM student_class_enrollments e
      WHERE e.status='active' AND e.class_id IN (${ids.map(() => '?').join(',')})`, ids, conn);
    let created = 0; const createdStudents = [];
    for (const s of students) {
      const r = await query(`INSERT IGNORE INTO student_invoices (student_record_id, fee_type_id, academic_year_id, class_id, description, period_key, amount, due_date, status, created_by)
        VALUES (?,?,?,?,?,?,?,?, ?, ?)`, [s.student_record_id, v.fee_type_id, year.id, s.class_id, v.description, v.period_key, money(v.amount), v.due_date || null, money(v.amount) === 0 ? 'paid' : 'unpaid', req.user.id], conn);
      if (r.affectedRows) { created += 1; createdStudents.push(Number(s.student_record_id)); }
    }
    await audit(req, 'finance.invoices_generate', 'fee_type', v.fee_type_id, { period_key: v.period_key, classes: ids.length, created, skipped: students.length - created }, conn);
    return { created, skipped: students.length - created, students: students.length, createdStudents, fee };
  });
  if (result.createdStudents.length) {
    await safeNotify(() => notifyStudentRecords(result.createdStudents, 'finance_invoice_created', 'Tagihan baru', `${v.description} sebesar ${rupiah(v.amount)}${v.due_date ? `, jatuh tempo ${v.due_date}` : ''}.`, '/dashboard/tagihan', null, { category: 'keuangan', action: 'Lihat tagihan' }));
  }
  res.status(201).json({ message: `${result.created} tagihan dibuat${result.skipped ? `, ${result.skipped} dilewati karena sudah ada untuk periode ${v.period_key}` : ''}.`, data: { created: result.created, skipped: result.skipped, students: result.students } });
}));

// ===== Daftar & detail tagihan =====
function invoiceFilters(req) {
  const where = []; const params = [];
  const status = String(req.query.status || '');
  if (status === 'outstanding') where.push("i.status IN ('unpaid','partially_paid')");
  else if (STATUS_LABEL[status]) { where.push('i.status=?'); params.push(status); }
  if (Number(req.query.class_id)) { where.push('i.class_id=?'); params.push(Number(req.query.class_id)); }
  if (Number(req.query.fee_type_id)) { where.push('i.fee_type_id=?'); params.push(Number(req.query.fee_type_id)); }
  if (req.query.period_key) { where.push('i.period_key=?'); params.push(String(req.query.period_key).slice(0, 20)); }
  if (Number(req.query.academic_year_id)) { where.push('i.academic_year_id=?'); params.push(Number(req.query.academic_year_id)); }
  const q = String(req.query.q || '').trim();
  if (q) { where.push('(st.full_name LIKE ? OR st.student_number LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

router.get('/invoices', requirePerm('finance.manage', 'finance.view'), asyncHandler(async (req, res) => {
  const f = invoiceFilters(req);
  const rows = (await query(`${INVOICE_SELECT} ${f.sql} ORDER BY c.name, st.full_name, i.due_date, i.id LIMIT 2000`, f.params)).map(shapeInvoice);
  if (wantsExport(req)) {
    await audit(req, 'finance.invoices_export', 'student_invoice', null, { format: req.query.format, count: rows.length });
    return sendTable(res, {
      format: req.query.format, filename: `tagihan-murid-${today()}`, sheet: 'Tagihan',
      header: ['No', 'Nomor Induk', 'Nama Murid', 'Kelas', 'Jenis Biaya', 'Periode', 'Keterangan', 'Jatuh Tempo', 'Tagihan', 'Dibayar', 'Sisa', 'Status'],
      rows: rows.map((r, i) => [i + 1, r.student_number, r.full_name, r.class_name || '', r.fee_name, r.period_key || '', r.description, r.due_date || '', r.amount, r.paid_amount, r.outstanding, r.status_label]),
      widths: [5, 14, 28, 12, 18, 12, 28, 12, 12, 12, 12, 16],
    });
  }
  const totals = rows.reduce((t, r) => ({ amount: t.amount + r.amount, paid: t.paid + r.paid_amount, outstanding: t.outstanding + r.outstanding }), { amount: 0, paid: 0, outstanding: 0 });
  const periods = await query('SELECT DISTINCT period_key FROM student_invoices WHERE period_key IS NOT NULL ORDER BY period_key DESC LIMIT 36');
  res.json({ data: rows, meta: { totals: { amount: money(totals.amount), paid: money(totals.paid), outstanding: money(totals.outstanding) }, periods: periods.map((p) => p.period_key), truncated: rows.length >= 2000 } });
}));

async function invoiceDetail(id, conn) {
  const inv = await one(`${INVOICE_SELECT} WHERE i.id=?`, [id], conn);
  if (!inv) throw new HttpError(404, 'Tagihan tidak ditemukan.', 'INVOICE_NOT_FOUND');
  const payments = await query(`SELECT pr.id, pr.amount, pr.payment_method, pr.reference_number, pr.receipt_number, pr.paid_at, pr.status, pr.notes, pr.created_at, u.full_name AS recorded_by
    FROM payment_records pr LEFT JOIN users u ON u.id=pr.created_by WHERE pr.invoice_id=? ORDER BY pr.paid_at DESC, pr.id DESC`, [id], conn);
  return { ...shapeInvoice(inv), payments: payments.map((p) => ({ ...p, amount: money(p.amount), method_label: METHOD_LABEL[p.payment_method] || p.payment_method })) };
}

router.get('/invoices/:id(\\d+)', requirePerm('finance.manage', 'finance.view'), asyncHandler(async (req, res) => {
  res.json({ data: await invoiceDetail(Number(req.params.id)) });
}));

// ===== Pembayaran di loket TU =====
router.post('/invoices/:id(\\d+)/payments', requirePerm('finance.manage'), validate(z.object({
  amount: z.coerce.number().positive().max(1e10),
  payment_method: z.enum(['cash', 'bank_transfer', 'other']).default('cash'),
  reference_number: z.string().trim().max(100).optional().default(''),
  paid_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(500).optional().default(''),
})), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const v = req.valid;
  if (v.paid_on > today()) throw new HttpError(422, 'Tanggal bayar tidak boleh di masa depan.', 'PAID_ON_FUTURE');
  if (v.payment_method === 'bank_transfer' && !v.reference_number) throw new HttpError(422, 'Nomor referensi transfer wajib diisi.', 'REFERENCE_REQUIRED');
  const out = await withTransaction(async (conn) => {
    await recomputeInvoice(id, conn); // mengunci baris tagihan
    const inv = await invoiceDetail(id, conn);
    if (['waived', 'cancelled'].includes(inv.status)) throw new HttpError(409, 'Tagihan sudah dibebaskan/dibatalkan.', 'INVOICE_CLOSED');
    if (inv.outstanding <= 0) throw new HttpError(409, 'Tagihan sudah lunas.', 'INVOICE_PAID');
    if (money(v.amount) > inv.outstanding) throw new HttpError(422, `Nominal melebihi sisa tagihan (${rupiah(inv.outstanding)}).`, 'AMOUNT_EXCEEDS');
    const r = await query(`INSERT INTO payment_records (invoice_id, amount, payment_method, reference_number, paid_at, status, verified_by, verified_at, notes, created_by)
      VALUES (?,?,?,?,?, 'verified', ?, NOW(), ?, ?)`, [id, money(v.amount), v.payment_method, v.reference_number || null, `${v.paid_on} ${new Date().toTimeString().slice(0, 8)}`, req.user.id, v.notes || null, req.user.id], conn);
    const receipt = `KW-${v.paid_on.slice(0, 7).replace('-', '')}-${String(r.insertId).padStart(6, '0')}`;
    await query('UPDATE payment_records SET receipt_number=? WHERE id=?', [receipt, r.insertId], conn);
    const status = await recomputeInvoice(id, conn);
    await audit(req, 'finance.payment_record', 'student_invoice', id, { payment_id: r.insertId, amount: money(v.amount), method: v.payment_method, receipt }, conn);
    return { paymentId: r.insertId, receipt, status, inv };
  });
  await safeNotify(() => notifyStudentRecords([out.inv.student_record_id], 'finance_payment_received', 'Pembayaran diterima', `Pembayaran ${out.inv.fee_name} (${out.inv.description}) sebesar ${rupiah(v.amount)} telah dicatat. Kuitansi ${out.receipt}. Status: ${STATUS_LABEL[out.status]}.`, '/dashboard/tagihan', null, { category: 'keuangan', action: 'Lihat riwayat' }));
  res.status(201).json({ message: `Pembayaran dicatat. Kuitansi ${out.receipt}.`, data: { payment_id: out.paymentId, receipt_number: out.receipt, status: out.status } });
}));

router.post('/payments/:id(\\d+)/void', requirePerm('finance.manage'), validate(z.object({ reason: z.string().trim().min(5).max(300) })), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const out = await withTransaction(async (conn) => {
    const p = await one('SELECT id, invoice_id, amount, status, receipt_number, notes FROM payment_records WHERE id=? FOR UPDATE', [id], conn);
    if (!p) throw new HttpError(404, 'Pembayaran tidak ditemukan.', 'PAYMENT_NOT_FOUND');
    if (p.status !== 'verified') throw new HttpError(409, 'Pembayaran sudah dibatalkan.', 'PAYMENT_NOT_ACTIVE');
    await query("UPDATE payment_records SET status='rejected', notes=? WHERE id=?", [`[DIBATALKAN] ${req.valid.reason}${p.notes ? ` · ${p.notes}` : ''}`.slice(0, 500), id], conn);
    const status = await recomputeInvoice(p.invoice_id, conn);
    await audit(req, 'finance.payment_void', 'payment_record', id, { invoice_id: p.invoice_id, amount: money(p.amount), receipt: p.receipt_number, reason: req.valid.reason }, conn);
    return { status };
  });
  res.json({ message: 'Pembayaran dibatalkan dan status tagihan dihitung ulang.', data: out });
}));

router.post('/invoices/:id(\\d+)/close', requirePerm('finance.manage'), validate(z.object({ action: z.enum(['waive', 'cancel', 'reopen']), reason: z.string().trim().min(5).max(300) })), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const { action, reason } = req.valid;
  await withTransaction(async (conn) => {
    const inv = await invoiceDetail(id, conn);
    if (action === 'cancel' && inv.paid_amount > 0) throw new HttpError(409, 'Tagihan yang sudah dibayar tidak dapat dibatalkan. Batalkan pembayarannya terlebih dahulu atau gunakan pembebasan sisa tagihan.', 'INVOICE_HAS_PAYMENT');
    if (action !== 'reopen' && ['waived', 'cancelled'].includes(inv.status)) throw new HttpError(409, 'Tagihan sudah ditutup.', 'INVOICE_CLOSED');
    if (action === 'reopen') {
      if (!['waived', 'cancelled'].includes(inv.status)) throw new HttpError(409, 'Tagihan masih aktif.', 'INVOICE_ACTIVE');
      await query("UPDATE student_invoices SET status='unpaid', cancel_reason=NULL WHERE id=?", [id], conn);
      await recomputeInvoice(id, conn);
    } else {
      await query('UPDATE student_invoices SET status=?, cancel_reason=? WHERE id=?', [action === 'waive' ? 'waived' : 'cancelled', reason, id], conn);
    }
    await audit(req, `finance.invoice_${action}`, 'student_invoice', id, { reason, paid: inv.paid_amount, outstanding: inv.outstanding }, conn);
  });
  res.json({ message: { waive: 'Sisa tagihan dibebaskan.', cancel: 'Tagihan dibatalkan.', reopen: 'Tagihan dibuka kembali.' }[action] });
}));

router.get('/payments/:id(\\d+)/receipt', requirePerm('finance.manage'), asyncHandler(async (req, res) => {
  const p = await one(`SELECT pr.id, pr.invoice_id, pr.amount, pr.payment_method, pr.reference_number, pr.receipt_number, pr.paid_at, pr.status, pr.notes, u.full_name AS cashier
    FROM payment_records pr LEFT JOIN users u ON u.id=pr.created_by WHERE pr.id=?`, [Number(req.params.id)]);
  if (!p) throw new HttpError(404, 'Pembayaran tidak ditemukan.', 'PAYMENT_NOT_FOUND');
  const inv = await invoiceDetail(p.invoice_id);
  const branding = await one('SELECT school_name, address, phone FROM school_branding ORDER BY id LIMIT 1').catch(() => null);
  res.json({ data: { payment: { ...p, amount: money(p.amount), method_label: METHOD_LABEL[p.payment_method] }, invoice: { ...inv, payments: undefined }, school: branding } });
}));

// ===== Ringkasan & tunggakan =====
router.get('/summary', requirePerm('finance.manage', 'finance.view'), asyncHandler(async (req, res) => {
  const year = Number(req.query.academic_year_id) ? await one('SELECT id, name FROM academic_years WHERE id=?', [Number(req.query.academic_year_id)]) : await activeYear();
  if (!year) return res.json({ data: { year: null } });
  const invoices = (await query(`${INVOICE_SELECT} WHERE i.academic_year_id=?`, [year.id])).map(shapeInvoice);
  const active = invoices.filter((r) => !['cancelled'].includes(r.status));
  const sum = (list, k) => money(list.reduce((s, r) => s + Number(r[k] || 0), 0));
  const monthly = await query(`SELECT DATE_FORMAT(pr.paid_at,'%Y-%m') AS month, SUM(pr.amount) AS total, COUNT(*) AS n
    FROM payment_records pr JOIN student_invoices i ON i.id=pr.invoice_id WHERE pr.status='verified' AND i.academic_year_id=? GROUP BY month ORDER BY month`, [year.id]);
  const byClass = new Map();
  for (const r of active) {
    const k = r.class_name || 'Tanpa kelas';
    const c = byClass.get(k) || { class_name: k, billed: 0, paid: 0, outstanding: 0, students_in_arrears: new Set() };
    c.billed += r.status === 'waived' ? r.paid_amount : r.amount; c.paid += r.paid_amount; c.outstanding += r.outstanding;
    if (r.outstanding > 0) c.students_in_arrears.add(r.student_record_id);
    byClass.set(k, c);
  }
  const debtors = new Map();
  for (const r of active.filter((x) => x.outstanding > 0)) {
    const d = debtors.get(r.student_record_id) || { student_record_id: r.student_record_id, student_number: r.student_number, full_name: r.full_name, class_name: r.class_name, outstanding: 0, invoices: 0, overdue: 0 };
    d.outstanding += r.outstanding; d.invoices += 1; if (r.overdue) d.overdue += 1;
    debtors.set(r.student_record_id, d);
  }
  const waived = money(active.filter((r) => r.status === 'waived').reduce((s, r) => s + (r.amount - r.paid_amount), 0));
  res.json({ data: {
    year,
    totals: { billed: sum(active, 'amount'), paid: sum(active, 'paid_amount'), outstanding: sum(active, 'outstanding'), waived, invoices: active.length,
      overdue_invoices: active.filter((r) => r.overdue).length, students_in_arrears: debtors.size },
    collection_rate: sum(active, 'amount') - waived > 0 ? Math.round((sum(active, 'paid_amount') / (sum(active, 'amount') - waived)) * 1000) / 10 : null,
    monthly: monthly.map((m) => ({ month: m.month, total: money(m.total), count: Number(m.n) })),
    by_class: [...byClass.values()].map((c) => ({ ...c, billed: money(c.billed), paid: money(c.paid), outstanding: money(c.outstanding), students_in_arrears: c.students_in_arrears.size })).sort((a, b) => a.class_name.localeCompare(b.class_name, 'id')),
    top_arrears: [...debtors.values()].sort((a, b) => b.outstanding - a.outstanding).slice(0, 10).map((d) => ({ ...d, outstanding: money(d.outstanding) })),
  } });
}));

// ===== Murid: tagihan saya =====
router.get('/me', asyncHandler(async (req, res) => {
  const st = await one("SELECT st.id, st.full_name FROM student_accounts sa JOIN student_records st ON st.id=sa.student_record_id WHERE sa.user_id=? AND sa.status='active'", [req.user.id]);
  if (!st) throw new HttpError(403, 'Akun belum terhubung dengan data murid.', 'STUDENT_PROFILE_REQUIRED');
  const invoices = (await query(`${INVOICE_SELECT} WHERE i.student_record_id=? AND i.status<>'cancelled' ORDER BY i.due_date DESC, i.id DESC`, [st.id])).map(shapeInvoice);
  const payments = await query(`SELECT pr.id, pr.invoice_id, pr.amount, pr.payment_method, pr.receipt_number, pr.paid_at, i.description, ft.name AS fee_name
    FROM payment_records pr JOIN student_invoices i ON i.id=pr.invoice_id JOIN fee_types ft ON ft.id=i.fee_type_id
    WHERE i.student_record_id=? AND pr.status='verified' ORDER BY pr.paid_at DESC, pr.id DESC LIMIT 200`, [st.id]);
  const outstanding = money(invoices.reduce((s, r) => s + r.outstanding, 0));
  res.json({ data: { student: st, invoices, payments: payments.map((p) => ({ ...p, amount: money(p.amount), method_label: METHOD_LABEL[p.payment_method] })), totals: { outstanding, paid: money(payments.reduce((s, p) => s + Number(p.amount), 0)), overdue: invoices.filter((r) => r.overdue).length } } });
}));

module.exports = router;
