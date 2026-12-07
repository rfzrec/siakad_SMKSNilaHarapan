// Inventaris & fasilitas operasional — ruang kerja TU.
// Berbeda dari data "Fasilitas" pada Company Profile (konten publik): modul ini mencatat aset internal,
// kondisi, peminjaman/pengembalian, serta laporan kerusakan dan pemeliharaan.
// Guru dapat melaporkan kerusakan; TU menindaklanjuti; Kepala Sekolah melihat ringkasan.
const express = require('express');
const { z } = require('zod');
const { query, one, withTransaction } = require('#core/config/db');
const { asyncHandler, HttpError } = require('#core/utils/http');
const { validate } = require('#core/middleware/validate');
const { requireAuth, requirePerm, can } = require('#core/middleware/auth');
const { audit } = require('#core/utils/audit');
const { notify, notifyAdmins, safeNotify } = require('#core/utils/notify');
const { sendTable, wantsExport } = require('#core/utils/tableExport');

const router = express.Router();
router.use(requireAuth);

const CONDITIONS = ['baik', 'rusak_ringan', 'rusak_berat', 'hilang'];
const CONDITION_LABEL = { baik: 'Baik', rusak_ringan: 'Rusak ringan', rusak_berat: 'Rusak berat', hilang: 'Hilang' };
const MAINT_LABEL = { reported: 'Dilaporkan', in_progress: 'Dalam penanganan', done: 'Selesai', cannot_fix: 'Tidak dapat diperbaiki' };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD.');
const optDate = dateStr.optional().or(z.literal('')).default('');
const num = (v) => (v === null || v === undefined ? null : Math.round(Number(v) * 100) / 100);

// ===== Aset =====
const itemSchema = z.object({
  item_code: z.string().trim().toUpperCase().max(40).optional().default(''),
  name: z.string().trim().min(2).max(200),
  category: z.string().trim().min(2).max(80),
  location: z.string().trim().max(120).optional().default(''),
  quantity: z.coerce.number().int().min(0).max(100000).default(1),
  unit: z.string().trim().min(1).max(30).default('unit'),
  item_condition: z.enum(CONDITIONS).default('baik'),
  funding_source: z.string().trim().max(80).optional().default(''),
  acquired_on: optDate,
  unit_price: z.union([z.coerce.number().min(0).max(1e12), z.literal('')]).optional().default(''),
  is_loanable: z.preprocess((v) => (v === undefined || v === null ? true : [true, 'true', 1, '1', 'on'].includes(v)), z.boolean()),
  notes: z.string().trim().max(1000).optional().default(''),
});

async function nextItemCode(category, conn) {
  const prefix = `INV-${new Date().getFullYear()}-`;
  const last = await one('SELECT item_code FROM inventory_items WHERE item_code LIKE ? ORDER BY id DESC LIMIT 1', [`${prefix}%`], conn);
  const n = last ? Number(String(last.item_code).slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(Number.isFinite(n) ? n : 1).padStart(4, '0')}`;
}

router.get('/items', requirePerm('inventory.manage', 'inventory.view'), asyncHandler(async (req, res) => {
  const where = ['i.is_active=1']; const params = [];
  if (CONDITIONS.includes(req.query.condition)) { where.push('i.item_condition=?'); params.push(req.query.condition); }
  if (req.query.category) { where.push('i.category=?'); params.push(String(req.query.category).slice(0, 80)); }
  const q = String(req.query.q || '').trim();
  if (q) { where.push('(i.name LIKE ? OR i.item_code LIKE ? OR i.location LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const rows = await query(`SELECT i.*, COALESCE((SELECT SUM(l.quantity) FROM inventory_loans l WHERE l.item_id=i.id AND l.status='borrowed'),0) AS on_loan,
      (SELECT COUNT(*) FROM inventory_maintenance m WHERE m.item_id=i.id AND m.status IN ('reported','in_progress')) AS open_issues
    FROM inventory_items i WHERE ${where.join(' AND ')} ORDER BY i.category, i.name LIMIT 3000`, params);
  const data = rows.map((r) => ({ ...r, unit_price: num(r.unit_price), on_loan: Number(r.on_loan), open_issues: Number(r.open_issues), available: Math.max(0, Number(r.quantity) - Number(r.on_loan)), condition_label: CONDITION_LABEL[r.item_condition] }));
  if (wantsExport(req)) {
    await audit(req, 'inventory.export', 'inventory_item', null, { format: req.query.format, count: data.length });
    return sendTable(res, { format: req.query.format, filename: `inventaris-${today()}`, sheet: 'Inventaris',
      header: ['No', 'Kode', 'Nama Barang', 'Kategori', 'Lokasi', 'Jumlah', 'Satuan', 'Kondisi', 'Dipinjam', 'Sumber Dana', 'Tanggal Perolehan', 'Harga Satuan', 'Nilai Total', 'Catatan'],
      rows: data.map((r, i) => [i + 1, r.item_code, r.name, r.category, r.location || '', r.quantity, r.unit, r.condition_label, r.on_loan, r.funding_source || '', r.acquired_on || '', r.unit_price ?? '', r.unit_price === null ? '' : num(r.unit_price * r.quantity), r.notes || '']),
      widths: [5, 16, 28, 16, 16, 8, 8, 12, 9, 14, 13, 13, 14, 30] });
  }
  const categories = await query('SELECT DISTINCT category FROM inventory_items WHERE is_active=1 ORDER BY category');
  res.json({ data, meta: { categories: categories.map((c) => c.category) } });
}));

router.post('/items', requirePerm('inventory.manage'), validate(itemSchema), asyncHandler(async (req, res) => {
  const v = req.valid;
  const id = await withTransaction(async (conn) => {
    const code = v.item_code || await nextItemCode(v.category, conn);
    const r = await query(`INSERT INTO inventory_items (item_code, name, category, location, quantity, unit, item_condition, funding_source, acquired_on, unit_price, is_loanable, notes, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [code, v.name, v.category, v.location || null, v.quantity, v.unit, v.item_condition, v.funding_source || null, v.acquired_on || null,
      v.unit_price === '' ? null : v.unit_price, v.is_loanable ? 1 : 0, v.notes || null, req.user.id], conn).catch((e) => {
      if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Kode inventaris sudah dipakai.', 'ITEM_CODE_DUPLICATE');
      throw e;
    });
    await audit(req, 'inventory.item_create', 'inventory_item', r.insertId, { code, name: v.name }, conn);
    return r.insertId;
  });
  res.status(201).json({ message: 'Barang inventaris disimpan.', data: { id } });
}));

router.put('/items/:id(\\d+)', requirePerm('inventory.manage'), validate(itemSchema), asyncHandler(async (req, res) => {
  const v = req.valid; const id = Number(req.params.id);
  const before = await one('SELECT item_code, item_condition, quantity FROM inventory_items WHERE id=? AND is_active=1', [id]);
  if (!before) throw new HttpError(404, 'Barang tidak ditemukan.', 'ITEM_NOT_FOUND');
  const onLoan = Number((await one("SELECT COALESCE(SUM(quantity),0) AS s FROM inventory_loans WHERE item_id=? AND status='borrowed'", [id])).s);
  if (v.quantity < onLoan) throw new HttpError(422, `Jumlah tidak boleh kurang dari barang yang sedang dipinjam (${onLoan}).`, 'QUANTITY_BELOW_LOAN');
  await query(`UPDATE inventory_items SET item_code=?, name=?, category=?, location=?, quantity=?, unit=?, item_condition=?, funding_source=?, acquired_on=?, unit_price=?, is_loanable=?, notes=? WHERE id=?`,
    [v.item_code || before.item_code, v.name, v.category, v.location || null, v.quantity, v.unit, v.item_condition, v.funding_source || null, v.acquired_on || null,
      v.unit_price === '' ? null : v.unit_price, v.is_loanable ? 1 : 0, v.notes || null, id]).catch((e) => {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'Kode inventaris sudah dipakai.', 'ITEM_CODE_DUPLICATE');
    throw e;
  });
  await audit(req, 'inventory.item_update', 'inventory_item', id, { condition: [before.item_condition, v.item_condition], quantity: [Number(before.quantity), v.quantity] });
  res.json({ message: 'Data barang diperbarui.' });
}));

router.post('/items/:id(\\d+)/archive', requirePerm('inventory.manage'), validate(z.object({ reason: z.string().trim().min(5).max(300) })), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const onLoan = Number((await one("SELECT COUNT(*) AS n FROM inventory_loans WHERE item_id=? AND status='borrowed'", [id])).n);
  if (onLoan) throw new HttpError(409, 'Barang masih dipinjam. Selesaikan pengembalian terlebih dahulu.', 'ITEM_ON_LOAN');
  const r = await query('UPDATE inventory_items SET is_active=0, notes=CONCAT(COALESCE(notes,\'\'), ?) WHERE id=? AND is_active=1', [`\n[Dihapus dari daftar aktif ${today()}] ${req.valid.reason}`, id]);
  if (!r.affectedRows) throw new HttpError(404, 'Barang tidak ditemukan.', 'ITEM_NOT_FOUND');
  await audit(req, 'inventory.item_archive', 'inventory_item', id, { reason: req.valid.reason });
  res.json({ message: 'Barang dipindahkan ke arsip (penghapusan dari daftar aktif, riwayat tetap tersimpan).' });
}));

// Pilihan barang/lokasi untuk formulir laporan kerusakan oleh guru (data minimal).
router.get('/options', requirePerm('inventory.manage', 'inventory.view', 'inventory.report'), asyncHandler(async (_req, res) => {
  const items = await query('SELECT id, item_code, name, location FROM inventory_items WHERE is_active=1 ORDER BY name LIMIT 3000');
  res.json({ data: { items } });
}));

// ===== Peminjaman =====
router.get('/loans', requirePerm('inventory.manage', 'inventory.view'), asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'borrowed');
  const where = []; const params = [];
  if (status === 'overdue') { where.push("l.status='borrowed' AND l.due_on < ?"); params.push(today()); }
  else if (['borrowed', 'returned'].includes(status)) { where.push('l.status=?'); params.push(status); }
  const rows = await query(`SELECT l.*, i.item_code, i.name AS item_name, i.unit, u.full_name AS recorded_by FROM inventory_loans l JOIN inventory_items i ON i.id=l.item_id
    LEFT JOIN users u ON u.id=l.created_by ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY l.status, l.due_on, l.id DESC LIMIT 1000`, params);
  res.json({ data: rows.map((r) => ({ ...r, overdue: r.status === 'borrowed' && String(r.due_on).slice(0, 10) < today() })) });
}));

router.post('/items/:id(\\d+)/loans', requirePerm('inventory.manage'), validate(z.object({
  borrower_name: z.string().trim().min(3).max(150), borrower_user_id: z.union([z.coerce.number().int().positive(), z.literal('')]).optional().default(''),
  quantity: z.coerce.number().int().min(1).max(100000), purpose: z.string().trim().max(300).optional().default(''),
  loaned_on: dateStr, due_on: dateStr,
})), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const v = req.valid;
  if (v.due_on < v.loaned_on) throw new HttpError(422, 'Tanggal kembali tidak boleh sebelum tanggal pinjam.', 'DUE_BEFORE_LOAN');
  const loanId = await withTransaction(async (conn) => {
    const item = await one('SELECT id, name, quantity, is_loanable, item_condition FROM inventory_items WHERE id=? AND is_active=1 FOR UPDATE', [id], conn);
    if (!item) throw new HttpError(404, 'Barang tidak ditemukan.', 'ITEM_NOT_FOUND');
    if (!Number(item.is_loanable)) throw new HttpError(409, 'Barang ini tidak untuk dipinjamkan.', 'ITEM_NOT_LOANABLE');
    if (['rusak_berat', 'hilang'].includes(item.item_condition)) throw new HttpError(409, 'Barang rusak berat/hilang tidak dapat dipinjamkan.', 'ITEM_UNAVAILABLE');
    const onLoan = Number((await one("SELECT COALESCE(SUM(quantity),0) AS s FROM inventory_loans WHERE item_id=? AND status='borrowed'", [id], conn)).s);
    if (v.quantity > Number(item.quantity) - onLoan) throw new HttpError(409, `Stok tersedia hanya ${Number(item.quantity) - onLoan}.`, 'STOCK_INSUFFICIENT');
    const r = await query(`INSERT INTO inventory_loans (item_id, borrower_name, borrower_user_id, quantity, purpose, loaned_on, due_on, created_by) VALUES (?,?,?,?,?,?,?,?)`,
      [id, v.borrower_name, v.borrower_user_id || null, v.quantity, v.purpose || null, v.loaned_on, v.due_on, req.user.id], conn);
    await audit(req, 'inventory.loan_create', 'inventory_item', id, { loan_id: r.insertId, quantity: v.quantity, borrower: v.borrower_name }, conn);
    return r.insertId;
  });
  res.status(201).json({ message: 'Peminjaman dicatat.', data: { id: loanId } });
}));

router.post('/loans/:id(\\d+)/return', requirePerm('inventory.manage'), validate(z.object({
  returned_on: dateStr, return_condition: z.enum(CONDITIONS), return_notes: z.string().trim().max(500).optional().default(''),
})), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const v = req.valid;
  await withTransaction(async (conn) => {
    const loan = await one('SELECT id, item_id, loaned_on, status FROM inventory_loans WHERE id=? FOR UPDATE', [id], conn);
    if (!loan) throw new HttpError(404, 'Peminjaman tidak ditemukan.', 'LOAN_NOT_FOUND');
    if (loan.status !== 'borrowed') throw new HttpError(409, 'Barang sudah dikembalikan.', 'LOAN_CLOSED');
    if (v.returned_on < String(loan.loaned_on).slice(0, 10)) throw new HttpError(422, 'Tanggal kembali tidak valid.', 'RETURN_DATE_INVALID');
    await query("UPDATE inventory_loans SET status='returned', returned_on=?, return_condition=?, return_notes=? WHERE id=?", [v.returned_on, v.return_condition, v.return_notes || null, id], conn);
    if (v.return_condition !== 'baik') {
      await query(`INSERT INTO inventory_maintenance (item_id, issue, priority, reported_by) VALUES (?,?,?,?)`,
        [loan.item_id, `Dikembalikan dalam kondisi ${CONDITION_LABEL[v.return_condition].toLowerCase()} (peminjaman #${id}). ${v.return_notes}`.trim().slice(0, 1000), v.return_condition === 'rusak_ringan' ? 'sedang' : 'tinggi', req.user.id], conn);
    }
    await audit(req, 'inventory.loan_return', 'inventory_loan', id, { condition: v.return_condition }, conn);
  });
  res.json({ message: v.return_condition === 'baik' ? 'Pengembalian dicatat.' : 'Pengembalian dicatat dan laporan pemeliharaan dibuat otomatis.' });
}));

// ===== Pemeliharaan & laporan kerusakan =====
router.get('/maintenance', requirePerm('inventory.manage', 'inventory.view', 'inventory.report'), asyncHandler(async (req, res) => {
  const where = []; const params = [];
  const manager = can(req.user, 'inventory.manage') || can(req.user, 'inventory.view');
  if (!manager) { where.push('m.reported_by=?'); params.push(req.user.id); }
  const status = String(req.query.status || '');
  if (status === 'open') where.push("m.status IN ('reported','in_progress')");
  else if (MAINT_LABEL[status]) { where.push('m.status=?'); params.push(status); }
  const rows = await query(`SELECT m.*, i.item_code, i.name AS item_name, i.location AS item_location, r.full_name AS reporter_name, h.full_name AS handler_name
    FROM inventory_maintenance m LEFT JOIN inventory_items i ON i.id=m.item_id LEFT JOIN users r ON r.id=m.reported_by LEFT JOIN users h ON h.id=m.handled_by
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY FIELD(m.status,'reported','in_progress','done','cannot_fix'), FIELD(m.priority,'tinggi','sedang','rendah'), m.id DESC LIMIT 1000`, params);
  res.json({ data: rows.map((r) => ({ ...r, cost: num(r.cost), status_label: MAINT_LABEL[r.status] })) });
}));

router.post('/maintenance', requirePerm('inventory.manage', 'inventory.report'), validate(z.object({
  item_id: z.union([z.coerce.number().int().positive(), z.literal('')]).optional().default(''),
  location_text: z.string().trim().max(200).optional().default(''),
  issue: z.string().trim().min(10, 'Uraikan kerusakan minimal 10 karakter.').max(1000),
  priority: z.enum(['rendah', 'sedang', 'tinggi']).default('sedang'),
})), asyncHandler(async (req, res) => {
  const v = req.valid;
  if (!v.item_id && !v.location_text) throw new HttpError(422, 'Pilih barang atau tuliskan lokasi kerusakan.', 'LOCATION_REQUIRED');
  if (v.item_id && !(await one('SELECT id FROM inventory_items WHERE id=? AND is_active=1', [v.item_id]))) throw new HttpError(404, 'Barang tidak ditemukan.', 'ITEM_NOT_FOUND');
  const r = await query('INSERT INTO inventory_maintenance (item_id, location_text, issue, priority, reported_by) VALUES (?,?,?,?,?)', [v.item_id || null, v.location_text || null, v.issue, v.priority, req.user.id]);
  await audit(req, 'inventory.damage_report', 'inventory_maintenance', r.insertId, { item_id: v.item_id || null, priority: v.priority });
  if (!can(req.user, 'inventory.manage')) {
    await safeNotify(() => notifyAdmins('tu', 'inventory_damage_reported', 'Laporan kerusakan sarana', `${req.user.full_name} melaporkan kerusakan${v.location_text ? ` di ${v.location_text}` : ''} (prioritas ${v.priority}).`, '/dashboard/pemeliharaan', null, { category: 'sarpras', action: 'Tindak lanjuti' }));
  }
  res.status(201).json({ message: 'Laporan kerusakan dikirim ke TU.', data: { id: r.insertId } });
}));

router.put('/maintenance/:id(\\d+)', requirePerm('inventory.manage'), validate(z.object({
  status: z.enum(['reported', 'in_progress', 'done', 'cannot_fix']), action_taken: z.string().trim().max(1000).optional().default(''),
  cost: z.union([z.coerce.number().min(0).max(1e12), z.literal('')]).optional().default(''), completed_on: optDate,
  update_item_condition: z.enum(['', ...CONDITIONS]).optional().default(''),
})), asyncHandler(async (req, res) => {
  const id = Number(req.params.id); const v = req.valid;
  if (['done', 'cannot_fix'].includes(v.status) && !v.action_taken) throw new HttpError(422, 'Tindakan yang dilakukan wajib diisi saat menutup laporan.', 'ACTION_REQUIRED');
  const m = await withTransaction(async (conn) => {
    const row = await one('SELECT id, item_id, reported_by, status FROM inventory_maintenance WHERE id=? FOR UPDATE', [id], conn);
    if (!row) throw new HttpError(404, 'Laporan tidak ditemukan.', 'MAINTENANCE_NOT_FOUND');
    await query('UPDATE inventory_maintenance SET status=?, action_taken=?, cost=?, completed_on=?, handled_by=? WHERE id=?',
      [v.status, v.action_taken || null, v.cost === '' ? null : v.cost, ['done', 'cannot_fix'].includes(v.status) ? (v.completed_on || today()) : null, req.user.id, id], conn);
    if (row.item_id && v.update_item_condition) await query('UPDATE inventory_items SET item_condition=? WHERE id=?', [v.update_item_condition, row.item_id], conn);
    await audit(req, 'inventory.maintenance_update', 'inventory_maintenance', id, { status: [row.status, v.status], item_condition: v.update_item_condition || null }, conn);
    return row;
  });
  if (Number(m.reported_by) !== Number(req.user.id) && v.status !== m.status) {
    await safeNotify(() => notify(m.reported_by, 'inventory_damage_update', 'Tindak lanjut laporan kerusakan', `Status laporan Anda: ${MAINT_LABEL[v.status]}.${v.action_taken ? ` ${v.action_taken}` : ''}`, '/dashboard/lapor-kerusakan', null, { category: 'sarpras' }));
  }
  res.json({ message: 'Status pemeliharaan diperbarui.' });
}));

// ===== Ringkasan =====
router.get('/summary', requirePerm('inventory.manage', 'inventory.view'), asyncHandler(async (_req, res) => {
  const [cond, loans, maint, value, cats] = await Promise.all([
    query('SELECT item_condition, COUNT(*) AS items, SUM(quantity) AS qty FROM inventory_items WHERE is_active=1 GROUP BY item_condition'),
    one("SELECT SUM(status='borrowed') AS active, SUM(status='borrowed' AND due_on < ?) AS overdue FROM inventory_loans", [today()]),
    one("SELECT SUM(status='reported') AS reported, SUM(status='in_progress') AS in_progress, SUM(status='done' AND completed_on >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)) AS done_30d, SUM(CASE WHEN status='done' THEN COALESCE(cost,0) ELSE 0 END) AS cost_total FROM inventory_maintenance"),
    one('SELECT SUM(COALESCE(unit_price,0) * quantity) AS total FROM inventory_items WHERE is_active=1'),
    query('SELECT category, COUNT(*) AS items, SUM(quantity) AS qty, SUM(item_condition<>\'baik\') AS not_good FROM inventory_items WHERE is_active=1 GROUP BY category ORDER BY category'),
  ]);
  const byCondition = Object.fromEntries(CONDITIONS.map((c) => [c, { items: 0, qty: 0 }]));
  cond.forEach((r) => { byCondition[r.item_condition] = { items: Number(r.items), qty: Number(r.qty || 0) }; });
  res.json({ data: {
    by_condition: byCondition, condition_labels: CONDITION_LABEL,
    items_total: Object.values(byCondition).reduce((s, x) => s + x.items, 0),
    loans: { active: Number(loans?.active || 0), overdue: Number(loans?.overdue || 0) },
    maintenance: { reported: Number(maint?.reported || 0), in_progress: Number(maint?.in_progress || 0), done_30d: Number(maint?.done_30d || 0), cost_total: num(maint?.cost_total || 0) },
    asset_value: num(value?.total || 0),
    by_category: cats.map((c) => ({ category: c.category, items: Number(c.items), qty: Number(c.qty || 0), not_good: Number(c.not_good || 0) })),
  } });
}));

module.exports = router;
