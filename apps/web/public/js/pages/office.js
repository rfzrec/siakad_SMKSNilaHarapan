// Modul administrasi sekolah hasil audit kesenjangan:
// Keuangan murid (SPP), Inventaris & pemeliharaan, Surat & disposisi, Rapat & notulen,
// Pembinaan siswa, serta Monitoring & Evaluasi Akademik untuk Kepala Sekolah.
import { api, state } from '../api.js';
import { esc, icon, icons, $, $$, toast, empty, withLoading, confirmDialog, fmtDate, fmtDateTime, pageHead, kpi, chip, openModal, todayJakarta, formDialog, showErrors, renderChart, printDocument } from '../ui.js';

const can = (p) => (state.user?.permissions || []).includes(p);
const rp = (n) => `Rp ${Number(n || 0).toLocaleString('id-ID', { maximumFractionDigits: 0 })}`;
const pct = (n) => (n === null || n === undefined ? '—' : `${String(n).replace('.', ',')}%`);
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const monthLabel = (ym) => { const [y, m] = String(ym || '').split('-'); return m ? `${MONTHS[Number(m) - 1].slice(0, 3)} ${y}` : ym; };
const brandColor = () => getComputedStyle(document.documentElement).getPropertyValue('--g700').trim() || '#1D5FA7';
const goldColor = () => getComputedStyle(document.documentElement).getPropertyValue('--emerald').trim() || '#D9A514';
const segmented = (id, items, active) => `<div class="segmented mb" id="${id}" role="tablist">${items.map(([k, l, ic]) => `<button type="button" role="tab" aria-selected="${k === active}" class="${k === active ? 'active' : ''}" data-tab="${esc(k)}">${ic ? icon(ic) : ''}${esc(l)}</button>`).join('')}</div>`;
const exportLinks = (base) => `<div class="export-group"><a class="btn btn-outline btn-sm" href="${base}format=xlsx" download>${icon('file-spreadsheet')} Excel</a><a class="btn btn-outline btn-sm" href="${base}format=csv" download>${icon('file-text')} CSV</a></div>`;
const qs = (obj) => Object.entries(obj).filter(([, v]) => v !== '' && v !== undefined && v !== null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
const tone = { unpaid: 'warn', partially_paid: 'info', paid: 'ok', waived: 'neutral', cancelled: 'neutral' };

function printHtml(title, html) { return printDocument(title, html); }

// =====================================================================
// KEUANGAN MURID (TU) + ringkasan Kepala Sekolah + tagihan murid
// =====================================================================
function financeSummaryHtml(s) {
  if (!s.year) return `<div class="card">${empty('Belum ada tahun ajaran aktif.', 'calendar-x')}</div>`;
  const t = s.totals;
  return `<div class="kpi-grid mb">${kpi('receipt', 'Total tagihan', rp(t.billed), `${t.invoices} tagihan · ${s.year.name}`)}${kpi('wallet', 'Pembayaran diterima', rp(t.paid), s.collection_rate === null ? '' : `Tingkat penagihan ${pct(s.collection_rate)}`, 'ok')}
    ${kpi('alert-triangle', 'Tunggakan', rp(t.outstanding), `${t.students_in_arrears} murid · ${t.overdue_invoices} lewat jatuh tempo`, t.outstanding > 0 ? 'warn' : '')}${kpi('hand-heart', 'Dibebaskan', rp(t.waived), 'Keringanan yang disetujui')}</div>
    <div class="grid g-2 mb"><section class="card chart-card"><h3>Penerimaan per bulan</h3><p class="subtle">Pembayaran terverifikasi pada tahun ajaran ${esc(s.year.name)}.</p>${s.monthly.length ? '<div class="chart-box"><canvas id="fin-monthly" aria-label="Grafik penerimaan per bulan" role="img"></canvas></div>' : empty('Belum ada pembayaran.', 'wallet')}</section>
    <section class="card"><h3>Tunggakan terbesar</h3>${s.top_arrears.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Murid</th><th>Kelas</th><th>Tagihan</th><th class="num">Sisa</th></tr></thead><tbody>${s.top_arrears.map((d) => `<tr><td><strong>${esc(d.full_name)}</strong><div class="subtle mono">${esc(d.student_number)}</div></td><td>${esc(d.class_name || '—')}</td><td>${d.invoices}${d.overdue ? ` ${chip(`${d.overdue} lewat tempo`, 'bad')}` : ''}</td><td class="num mono">${rp(d.outstanding)}</td></tr>`).join('')}</tbody></table></div>` : empty('Tidak ada tunggakan.', 'check-circle-2')}</section></div>
    <section class="card mb"><h3>Rekap per kelas</h3>${s.by_class.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Kelas</th><th class="num">Tagihan</th><th class="num">Diterima</th><th class="num">Tunggakan</th><th class="num">Murid menunggak</th></tr></thead><tbody>${s.by_class.map((c) => `<tr><td>${esc(c.class_name)}</td><td class="num mono">${rp(c.billed)}</td><td class="num mono">${rp(c.paid)}</td><td class="num mono">${rp(c.outstanding)}</td><td class="num">${c.students_in_arrears}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada tagihan pada tahun ajaran ini.', 'receipt')}</section>`;
}
function drawFinanceChart(el, s) {
  if (!s.monthly?.length) return;
  renderChart($('#fin-monthly', el), { type: 'bar', data: { labels: s.monthly.map((m) => monthLabel(m.month)), datasets: [{ label: 'Penerimaan', data: s.monthly.map((m) => m.total), backgroundColor: brandColor(), borderRadius: 4, maxBarThickness: 34 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => rp(c.raw) } } }, scales: { y: { beginAtZero: true, ticks: { callback: (v) => `${Number(v / 1e6).toLocaleString('id-ID')} jt` }, grid: { color: 'rgba(148,163,184,.25)' } }, x: { grid: { display: false } } } } });
}

export async function leaderFinancePage(el) {
  const s = (await api('/finance/summary')).data;
  el.innerHTML = `${pageHead('Monitoring Keuangan', 'Ringkasan tagihan SPP/iuran, penerimaan, dan tunggakan murid. Data dikelola TU; tampilan ini baca-saja.', '', 'Kepala Sekolah')}${financeSummaryHtml(s)}`;
  drawFinanceChart(el, s); icons();
}

export async function financePage(el, params = {}) {
  const opts = (await api('/finance/options')).data;
  let tab = new URLSearchParams(location.search).get('tab') || params.tab || 'tagihan';
  const filters = { status: 'outstanding', class_id: '', period_key: '', q: '' };
  const feeOpts = opts.fee_types.filter((f) => Number(f.is_active));
  const render = async () => {
    el.innerHTML = `${pageHead('Keuangan Murid', 'Tagihan SPP/iuran, pencatatan pembayaran di loket TU (kuitansi bernomor), keringanan, dan laporan tunggakan.', `<button class="btn btn-primary" id="fin-generate">${icon('file-plus-2')} Buat tagihan</button>`, 'Tata Usaha')}
      ${segmented('fin-tabs', [['tagihan', 'Tagihan & pembayaran', 'receipt'], ['ringkasan', 'Ringkasan', 'bar-chart-3'], ['jenis', 'Jenis biaya', 'tags']], tab)}<div id="fin-body"><div class="skeleton"></div></div>`;
    $$('#fin-tabs [data-tab]', el).forEach((b) => { b.onclick = () => { tab = b.dataset.tab; render(); }; });
    $('#fin-generate', el).onclick = () => generateDialog();
    const body = $('#fin-body', el);
    if (tab === 'ringkasan') { const s = (await api('/finance/summary')).data; body.innerHTML = financeSummaryHtml(s); drawFinanceChart(body, s); }
    else if (tab === 'jenis') renderFeeTypes(body);
    else await renderInvoices(body);
    icons();
  };

  const renderFeeTypes = (body) => {
    const cyc = { monthly: 'Bulanan', semester: 'Per semester', yearly: 'Tahunan', once: 'Sekali bayar' };
    body.innerHTML = `<div class="card"><div class="row between wrap mb"><h3>Jenis biaya</h3><button class="btn btn-outline btn-sm" id="fee-new">${icon('plus')} Jenis biaya</button></div>
      ${opts.fee_types.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Kode</th><th>Nama</th><th>Siklus</th><th class="num">Nominal standar</th><th>Status</th><th></th></tr></thead><tbody>${opts.fee_types.map((f) => `<tr><td class="mono">${esc(f.code)}</td><td><strong>${esc(f.name)}</strong>${f.description ? `<div class="subtle">${esc(f.description)}</div>` : ''}</td><td>${cyc[f.billing_cycle] || '—'}</td><td class="num mono">${f.default_amount === null ? '—' : rp(f.default_amount)}</td><td>${Number(f.is_active) ? chip('Aktif', 'ok') : chip('Nonaktif', 'neutral')}</td><td><button class="btn btn-outline btn-sm" data-fee="${f.id}">${icon('pencil')} Ubah</button></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada jenis biaya.', 'tags')}</div>`;
    const fields = [{ name: 'code', label: 'Kode', required: true, help: 'Contoh: SPP, PRAKTIK, UJIAN' }, { name: 'name', label: 'Nama biaya', required: true }, { name: 'billing_cycle', label: 'Siklus', type: 'select', placeholder: false, options: Object.entries(cyc).map(([value, label]) => ({ value, label })) },
      { name: 'default_amount', label: 'Nominal standar (Rp)', type: 'number', min: 0 }, { name: 'description', label: 'Keterangan', type: 'textarea', rows: 2 }, { name: 'is_active', label: 'Aktif', type: 'checkbox', default: true }];
    const open = (f) => formDialog({ title: f ? `Ubah ${f.name}` : 'Jenis biaya baru', fields, values: f ? { ...f, is_active: !!Number(f.is_active), default_amount: f.default_amount ?? '' } : { billing_cycle: 'monthly', is_active: true },
      onSubmit: async (v) => { const body2 = { ...v, default_amount: v.default_amount === '' ? null : Number(v.default_amount) }; const r = await api(f ? `/finance/fee-types/${f.id}` : '/finance/fee-types', { method: f ? 'PUT' : 'POST', body: body2 }); toast(r.message); opts.fee_types = (await api('/finance/options')).data.fee_types; renderFeeTypes(body); icons(); } });
    $('#fee-new', body).onclick = () => open(null);
    $$('[data-fee]', body).forEach((b) => { b.onclick = () => open(opts.fee_types.find((x) => Number(x.id) === Number(b.dataset.fee))); });
  };

  const renderInvoices = async (body) => {
    const r = await api(`/finance/invoices?${qs(filters)}`);
    const t = r.meta.totals;
    body.innerHTML = `<div class="card mb"><div class="toolbar">
        <label class="field"><span>Status</span><select class="input" id="fi-status">${[['outstanding', 'Belum lunas'], ['', 'Semua'], ['paid', 'Lunas'], ['waived', 'Dibebaskan'], ['cancelled', 'Dibatalkan']].map(([v, l]) => `<option value="${v}" ${filters.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field"><span>Kelas</span><select class="input" id="fi-class"><option value="">Semua kelas</option>${opts.classes.map((c) => `<option value="${c.id}" ${String(filters.class_id) === String(c.id) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Periode</span><select class="input" id="fi-period"><option value="">Semua periode</option>${r.meta.periods.map((p) => `<option ${filters.period_key === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
        <label class="field"><span>Cari murid</span><input class="input" id="fi-q" value="${esc(filters.q)}" placeholder="Nama atau nomor induk"></label>
        <div class="field"><span>Ekspor</span>${exportLinks(`/api/finance/invoices?${qs(filters)}&`)}</div></div></div>
      <div class="kpi-grid mb">${kpi('receipt', 'Tagihan (filter)', rp(t.amount), `${r.data.length} baris`)}${kpi('wallet', 'Dibayar', rp(t.paid), '', 'ok')}${kpi('alert-triangle', 'Sisa', rp(t.outstanding), '', t.outstanding > 0 ? 'warn' : '')}</div>
      <div class="table-wrap"><table class="data"><thead><tr><th>Murid</th><th>Kelas</th><th>Tagihan</th><th>Jatuh tempo</th><th class="num">Nominal</th><th class="num">Sisa</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead><tbody>
      ${r.data.length ? r.data.map((i) => `<tr><td><strong>${esc(i.full_name)}</strong><div class="subtle mono">${esc(i.student_number)}</div></td><td>${esc(i.class_name || '—')}</td><td>${esc(i.fee_name)}<div class="subtle">${esc(i.description)}${i.period_key ? ` · ${esc(i.period_key)}` : ''}</div></td>
        <td>${i.due_date ? fmtDate(i.due_date) : '—'}${i.overdue ? `<div>${chip('Lewat tempo', 'bad', 'clock-alert')}</div>` : ''}</td><td class="num mono">${rp(i.amount)}</td><td class="num mono">${rp(i.outstanding)}</td><td>${chip(i.status_label, tone[i.status])}</td>
        <td><div class="row nowrap">${i.outstanding > 0 ? `<button class="btn btn-primary btn-sm" data-pay="${i.id}">${icon('banknote')} Bayar</button>` : ''}<button class="btn btn-outline btn-sm" data-inv="${i.id}" aria-label="Detail tagihan">${icon('eye')}</button></div></td></tr>`).join('') : `<tr><td colspan="8">${empty('Tidak ada tagihan sesuai filter.', 'receipt')}</td></tr>`}
      </tbody></table></div>${r.meta.truncated ? '<p class="subtle mt">Menampilkan 2.000 baris pertama. Persempit filter atau gunakan ekspor.</p>' : ''}`;
    const reload = () => renderInvoices(body).then(icons);
    $('#fi-status', body).onchange = (e) => { filters.status = e.target.value; reload(); };
    $('#fi-class', body).onchange = (e) => { filters.class_id = e.target.value; reload(); };
    $('#fi-period', body).onchange = (e) => { filters.period_key = e.target.value; reload(); };
    let timer; $('#fi-q', body).oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { filters.q = e.target.value.trim(); reload(); }, 350); };
    $$('[data-pay]', body).forEach((b) => { b.onclick = () => payDialog(Number(b.dataset.pay), reload); });
    $$('[data-inv]', body).forEach((b) => { b.onclick = () => invoiceDialog(Number(b.dataset.inv), reload); });
  };

  const generateDialog = () => {
    if (!feeOpts.length) { toast('Tambahkan jenis biaya aktif terlebih dahulu.', 'error'); tab = 'jenis'; render(); return; }
    const now = todayJakarta(); const ym = now.slice(0, 7); const [y, m] = ym.split('-');
    const d = openModal('Buat tagihan massal', `<form id="gen-form" novalidate><p class="subtle">Tagihan dibuat untuk setiap murid aktif di kelas terpilih. Murid yang sudah memiliki tagihan jenis & periode yang sama dilewati otomatis.</p>
      <div class="form-grid"><label class="field"><span>Jenis biaya <span class="req">*</span></span><select class="input" name="fee_type_id">${feeOpts.map((f) => `<option value="${f.id}" data-amount="${f.default_amount ?? ''}">${esc(f.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Kode periode <span class="req">*</span></span><input class="input" name="period_key" value="${ym}" required><span class="help">Bulanan: YYYY-MM. Semester: S1-2026.</span></label>
      <label class="field full"><span>Keterangan <span class="req">*</span></span><input class="input" name="description" value="SPP ${MONTHS[Number(m) - 1]} ${y}" required></label>
      <label class="field"><span>Nominal per murid (Rp) <span class="req">*</span></span><input class="input" type="number" min="0" name="amount" value="${feeOpts[0].default_amount ?? ''}" required></label>
      <label class="field"><span>Jatuh tempo</span><input class="input" type="date" name="due_date" value="${y}-${m}-10"></label>
      <div class="field full"><span>Kelas</span><div class="checks">${opts.classes.map((c) => `<label class="check"><input type="checkbox" name="class_ids" value="${c.id}" checked> ${esc(c.name)}</label>`).join('')}</div><span class="help">Kosongkan semua centang untuk seluruh kelas aktif.</span></div></div>
      <div class="form-actions"><button type="button" class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" type="submit">${icon('file-plus-2')} Buat tagihan</button></div></form>`);
    const f = $('#gen-form', d);
    f.fee_type_id.onchange = () => { const a = f.fee_type_id.selectedOptions[0].dataset.amount; if (a) f.amount.value = a; };
    $('[data-x]', d).onclick = () => d.close();
    f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => {
      try {
        const r = await api('/finance/invoices/generate', { method: 'POST', body: { fee_type_id: Number(f.fee_type_id.value), period_key: f.period_key.value.trim(), description: f.description.value.trim(), amount: Number(f.amount.value), due_date: f.due_date.value, class_ids: $$('[name=class_ids]:checked', f).map((x) => Number(x.value)) } });
        d.close(); toast(r.message); filters.period_key = f.period_key.value.trim(); tab = 'tagihan'; render();
      } catch (err) { showErrors(f, err); }
    }); };
    icons();
  };
  await render();
}

async function payDialog(invoiceId, done) {
  const inv = (await api(`/finance/invoices/${invoiceId}`)).data;
  const d = openModal(`Catat pembayaran · ${inv.full_name}`, `<dl class="kv mb"><dt>Tagihan</dt><dd>${esc(inv.fee_name)} · ${esc(inv.description)}</dd><dt>Nominal</dt><dd class="mono">${rp(inv.amount)}</dd><dt>Sudah dibayar</dt><dd class="mono">${rp(inv.paid_amount)}</dd><dt>Sisa</dt><dd class="mono"><strong>${rp(inv.outstanding)}</strong></dd></dl>
    <form id="pay-form" novalidate><div class="form-grid"><label class="field"><span>Nominal dibayar (Rp) <span class="req">*</span></span><input class="input" type="number" min="1" max="${inv.outstanding}" name="amount" value="${inv.outstanding}" required></label>
    <label class="field"><span>Tanggal bayar <span class="req">*</span></span><input class="input" type="date" name="paid_on" value="${todayJakarta()}" max="${todayJakarta()}" required></label>
    <label class="field"><span>Metode</span><select class="input" name="payment_method"><option value="cash">Tunai</option><option value="bank_transfer">Transfer bank</option><option value="other">Lainnya</option></select></label>
    <label class="field"><span>No. referensi</span><input class="input" name="reference_number" placeholder="Wajib untuk transfer"></label>
    <label class="field full"><span>Catatan</span><input class="input" name="notes"></label></div>
    <div class="form-actions"><button type="button" class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" type="submit">${icon('banknote')} Simpan & buat kuitansi</button></div></form>`);
  const f = $('#pay-form', d); $('[data-x]', d).onclick = () => d.close();
  f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => {
    try {
      const r = await api(`/finance/invoices/${invoiceId}/payments`, { method: 'POST', body: { amount: Number(f.amount.value), paid_on: f.paid_on.value, payment_method: f.payment_method.value, reference_number: f.reference_number.value.trim(), notes: f.notes.value.trim() } });
      d.close(); toast(r.message); await done();
      if (await confirmDialog({ title: 'Cetak kuitansi?', message: `Kuitansi ${r.data.receipt_number} siap dicetak.`, confirmText: 'Cetak' })) printReceipt(r.data.payment_id);
    } catch (err) { showErrors(f, err); }
  }); };
  icons();
}

async function printReceipt(paymentId) {
  const { payment: p, invoice: i, school } = (await api(`/finance/payments/${paymentId}/receipt`)).data;
  printHtml(`Kuitansi ${p.receipt_number}`, `<div class="receipt"><header class="receipt-head"><img src="/assets/logo-sekolah.jpeg" alt="" width="56" height="56"><div><strong>${esc(school?.school_name || 'SMK SWASTA NILA HARAPAN')}</strong><div>${esc(school?.address || '')}${school?.phone ? ` · Telp. ${esc(school.phone)}` : ''}</div></div></header>
    <h2>KUITANSI PEMBAYARAN</h2><p class="mono">No. ${esc(p.receipt_number)}</p>
    <table class="data compact"><tbody><tr><th>Telah diterima dari</th><td>${esc(i.full_name)} (${esc(i.student_number)}) · ${esc(i.class_name || '—')}</td></tr><tr><th>Untuk pembayaran</th><td>${esc(i.fee_name)} · ${esc(i.description)}${i.period_key ? ` (${esc(i.period_key)})` : ''}</td></tr>
    <tr><th>Jumlah</th><td><strong>${rp(p.amount)}</strong></td></tr><tr><th>Metode</th><td>${esc(p.method_label)}${p.reference_number ? ` · Ref ${esc(p.reference_number)}` : ''}</td></tr><tr><th>Tanggal</th><td>${fmtDateTime(p.paid_at)}</td></tr>
    <tr><th>Sisa tagihan</th><td>${rp(i.outstanding)} · ${esc(i.status_label)}</td></tr></tbody></table>
    <div class="receipt-sign"><div>Petugas TU<br><br><br><strong>${esc(p.cashier || '')}</strong></div></div><p class="subtle">Dokumen dicetak dari SIAKAD. Simpan kuitansi ini sebagai bukti pembayaran yang sah.</p></div>`);
}

async function invoiceDialog(id, done) {
  const i = (await api(`/finance/invoices/${id}`)).data;
  const manage = can('finance.manage');
  const d = openModal(`Tagihan · ${i.full_name}`, `<dl class="kv mb"><dt>Kelas</dt><dd>${esc(i.class_name || '—')}</dd><dt>Tagihan</dt><dd>${esc(i.fee_name)} · ${esc(i.description)}${i.period_key ? ` · ${esc(i.period_key)}` : ''}</dd><dt>Nominal</dt><dd class="mono">${rp(i.amount)}</dd><dt>Dibayar</dt><dd class="mono">${rp(i.paid_amount)}</dd><dt>Sisa</dt><dd class="mono">${rp(i.outstanding)}</dd><dt>Status</dt><dd>${chip(i.status_label, tone[i.status])}${i.cancel_reason ? `<div class="subtle">${esc(i.cancel_reason)}</div>` : ''}</dd></dl>
    <h4>Riwayat pembayaran</h4>${i.payments.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Kuitansi</th><th>Tanggal</th><th>Metode</th><th class="num">Nominal</th><th>Status</th><th></th></tr></thead><tbody>${i.payments.map((p) => `<tr><td class="mono">${esc(p.receipt_number || '—')}</td><td>${fmtDateTime(p.paid_at)}</td><td>${esc(p.method_label)}</td><td class="num mono">${rp(p.amount)}</td><td>${p.status === 'verified' ? chip('Sah', 'ok') : chip('Dibatalkan', 'neutral')}${p.notes ? `<div class="subtle">${esc(p.notes)}</div>` : ''}</td>
      <td>${p.status === 'verified' && manage ? `<div class="row nowrap"><button class="btn btn-outline btn-sm" data-print="${p.id}" aria-label="Cetak kuitansi">${icon('printer')}</button><button class="btn btn-ghost btn-sm" data-void="${p.id}">Batalkan</button></div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="subtle">Belum ada pembayaran.</p>'}
    ${manage ? `<div class="form-actions">${['waived', 'cancelled'].includes(i.status) ? '<button class="btn btn-outline" data-close-act="reopen">Buka kembali</button>' : `${i.paid_amount === 0 ? '<button class="btn btn-ghost" data-close-act="cancel">Batalkan tagihan</button>' : ''}${i.outstanding > 0 ? '<button class="btn btn-outline" data-close-act="waive">Bebaskan sisa tagihan</button>' : ''}`}</div>` : ''}`);
  $$('[data-print]', d).forEach((b) => { b.onclick = () => printReceipt(Number(b.dataset.print)); });
  $$('[data-void]', d).forEach((b) => { b.onclick = async () => {
    const c = await confirmDialog({ title: 'Batalkan pembayaran?', message: 'Pembayaran tetap tercatat di riwayat dengan status dibatalkan, lalu status tagihan dihitung ulang.', danger: true, confirmText: 'Batalkan pembayaran', notes: 'Alasan pembatalan', notesRequired: true });
    if (!c) return; try { const r = await api(`/finance/payments/${b.dataset.void}/void`, { method: 'POST', body: { reason: c.notes } }); toast(r.message); await done(); } catch (e) { toast(e.message, 'error'); }
  }; });
  $$('[data-close-act]', d).forEach((b) => { b.onclick = async () => {
    const act = b.dataset.closeAct; const label = { waive: 'Bebaskan sisa tagihan', cancel: 'Batalkan tagihan', reopen: 'Buka kembali tagihan' }[act];
    const c = await confirmDialog({ title: `${label}?`, message: act === 'waive' ? 'Sisa tagihan tidak lagi dihitung sebagai tunggakan (misalnya keringanan yayasan).' : act === 'cancel' ? 'Tagihan dibatalkan karena salah input. Riwayat tetap tersimpan.' : 'Tagihan kembali aktif dan dihitung sebagai tunggakan bila belum lunas.', danger: act !== 'reopen', confirmText: label, notes: 'Alasan', notesRequired: true });
    if (!c) return; try { const r = await api(`/finance/invoices/${id}/close`, { method: 'POST', body: { action: act, reason: c.notes } }); toast(r.message); await done(); } catch (e) { toast(e.message, 'error'); }
  }; });
  icons();
}

export async function studentInvoicesPage(el) {
  const d = (await api('/finance/me')).data;
  el.innerHTML = `${pageHead('Tagihan & Pembayaran', 'Tagihan SPP/iuran sekolah dan riwayat pembayaran yang dicatat TU. Hubungi TU bila terdapat ketidaksesuaian.', '', 'Layanan')}
    <div class="kpi-grid mb">${kpi('receipt', 'Sisa tagihan', rp(d.totals.outstanding), d.totals.outstanding ? 'Belum lunas' : 'Semua tagihan lunas', d.totals.outstanding ? 'warn' : 'ok')}${kpi('clock-alert', 'Lewat jatuh tempo', d.totals.overdue, 'tagihan', d.totals.overdue ? 'bad' : '')}${kpi('wallet', 'Total dibayar', rp(d.totals.paid), `${d.payments.length} transaksi`)}</div>
    <section class="card mb"><h3>Tagihan</h3>${d.invoices.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Tagihan</th><th>Jatuh tempo</th><th class="num">Nominal</th><th class="num">Sisa</th><th>Status</th></tr></thead><tbody>${d.invoices.map((i) => `<tr><td><strong>${esc(i.fee_name)}</strong><div class="subtle">${esc(i.description)}</div></td><td>${i.due_date ? fmtDate(i.due_date) : '—'}${i.overdue ? ` ${chip('Lewat tempo', 'bad')}` : ''}</td><td class="num mono">${rp(i.amount)}</td><td class="num mono">${rp(i.outstanding)}</td><td>${chip(i.status_label, tone[i.status])}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada tagihan.', 'receipt')}</section>
    <section class="card"><h3>Riwayat pembayaran</h3>${d.payments.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Tanggal</th><th>Kuitansi</th><th>Untuk</th><th>Metode</th><th class="num">Nominal</th></tr></thead><tbody>${d.payments.map((p) => `<tr><td>${fmtDateTime(p.paid_at)}</td><td class="mono">${esc(p.receipt_number || '—')}</td><td>${esc(p.fee_name)} · ${esc(p.description)}</td><td>${esc(p.method_label)}</td><td class="num mono">${rp(p.amount)}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada pembayaran.', 'wallet')}</section>`;
  icons();
}

// =====================================================================
// INVENTARIS & PEMELIHARAAN
// =====================================================================
const COND = { baik: ['Baik', 'ok'], rusak_ringan: ['Rusak ringan', 'warn'], rusak_berat: ['Rusak berat', 'bad'], hilang: ['Hilang', 'neutral'] };
const MAINT = { reported: ['Dilaporkan', 'warn'], in_progress: ['Dalam penanganan', 'info'], done: ['Selesai', 'ok'], cannot_fix: ['Tidak dapat diperbaiki', 'neutral'] };
const PRIO = { tinggi: ['Tinggi', 'bad'], sedang: ['Sedang', 'warn'], rendah: ['Rendah', 'neutral'] };

function inventorySummaryHtml(s) {
  return `<div class="kpi-grid mb">${kpi('package', 'Jenis barang', s.items_total, `Nilai aset tercatat ${rp(s.asset_value)}`)}${kpi('alert-octagon', 'Rusak / hilang', s.by_condition.rusak_ringan.items + s.by_condition.rusak_berat.items + s.by_condition.hilang.items, `${s.by_condition.rusak_berat.items} rusak berat`, (s.by_condition.rusak_berat.items ? 'warn' : ''))}
    ${kpi('arrow-right-left', 'Sedang dipinjam', s.loans.active, s.loans.overdue ? `${s.loans.overdue} lewat tenggat` : 'Tidak ada yang terlambat', s.loans.overdue ? 'bad' : '')}${kpi('wrench', 'Laporan kerusakan terbuka', s.maintenance.reported + s.maintenance.in_progress, `${s.maintenance.done_30d} selesai 30 hari terakhir`)}</div>`;
}

export async function inventoryPage(el, params = {}) {
  const manage = can('inventory.manage');
  let tab = new URLSearchParams(location.search).get('tab') || params.tab || 'aset';
  const filters = { q: '', condition: '', category: '' };
  const render = async () => {
    const s = (await api('/inventory/summary')).data;
    el.innerHTML = `${pageHead(manage ? 'Inventaris & Pemeliharaan' : 'Monitoring Sarana & Prasarana', manage ? 'Aset internal sekolah (berbeda dari konten Fasilitas di website), peminjaman, dan tindak lanjut laporan kerusakan.' : 'Ringkasan kondisi aset, peminjaman, dan pemeliharaan. Data dikelola TU; tampilan ini baca-saja.', manage ? `<button class="btn btn-primary" id="inv-new">${icon('plus')} Barang</button>` : '', manage ? 'Tata Usaha' : 'Kepala Sekolah')}
      ${inventorySummaryHtml(s)}${segmented('inv-tabs', [['aset', 'Aset', 'package'], ['pinjam', 'Peminjaman', 'arrow-right-left'], ['pemeliharaan', 'Pemeliharaan', 'wrench'], ['kategori', 'Per kategori', 'layers']], tab)}<div id="inv-body"><div class="skeleton"></div></div>`;
    $$('#inv-tabs [data-tab]', el).forEach((b) => { b.onclick = () => { tab = b.dataset.tab; render(); }; });
    if ($('#inv-new', el)) $('#inv-new', el).onclick = () => itemDialog(null);
    const body = $('#inv-body', el);
    if (tab === 'pinjam') await renderLoans(body);
    else if (tab === 'pemeliharaan') await renderMaint(body);
    else if (tab === 'kategori') body.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>Kategori</th><th class="num">Jenis barang</th><th class="num">Jumlah unit</th><th class="num">Tidak baik</th></tr></thead><tbody>${s.by_category.length ? s.by_category.map((c) => `<tr><td>${esc(c.category)}</td><td class="num">${c.items}</td><td class="num">${c.qty}</td><td class="num">${c.not_good ? chip(String(c.not_good), 'warn') : '0'}</td></tr>`).join('') : `<tr><td colspan="4">${empty('Belum ada data inventaris.', 'package')}</td></tr>`}</tbody></table></div>`;
    else await renderItems(body);
    icons();
  };
  const itemFields = (cats) => [{ name: 'name', label: 'Nama barang', required: true }, { name: 'category', label: 'Kategori', required: true, help: cats.length ? `Contoh: ${cats.slice(0, 4).join(', ')}` : 'Contoh: Komputer, Mebel, Alat praktik' }, { name: 'item_code', label: 'Kode inventaris', help: 'Kosongkan untuk dibuat otomatis (INV-tahun-nomor).' },
    { name: 'location', label: 'Lokasi/ruang' }, { name: 'quantity', label: 'Jumlah', type: 'number', min: 0, required: true }, { name: 'unit', label: 'Satuan', default: 'unit' },
    { name: 'item_condition', label: 'Kondisi', type: 'select', placeholder: false, options: Object.entries(COND).map(([value, [label]]) => ({ value, label })) }, { name: 'funding_source', label: 'Sumber dana', help: 'Mis. BOS, Yayasan, Hibah' },
    { name: 'acquired_on', label: 'Tanggal perolehan', type: 'date' }, { name: 'unit_price', label: 'Harga satuan (Rp)', type: 'number', min: 0 }, { name: 'is_loanable', label: 'Dapat dipinjamkan', type: 'checkbox', default: true }, { name: 'notes', label: 'Catatan', type: 'textarea', rows: 2 }];
  let cats = [];
  const itemDialog = (it) => formDialog({ title: it ? `Ubah ${it.name}` : 'Barang inventaris baru', fields: itemFields(cats), values: it ? { ...it, is_loanable: !!Number(it.is_loanable), acquired_on: it.acquired_on ? String(it.acquired_on).slice(0, 10) : '', unit_price: it.unit_price ?? '' } : { quantity: 1, unit: 'unit', item_condition: 'baik', is_loanable: true },
    onSubmit: async (v) => { const r = await api(it ? `/inventory/items/${it.id}` : '/inventory/items', { method: it ? 'PUT' : 'POST', body: v }); toast(r.message); tab = 'aset'; render(); } });

  const renderItems = async (body) => {
    const r = await api(`/inventory/items?${qs(filters)}`); cats = r.meta.categories;
    body.innerHTML = `<div class="card mb"><div class="toolbar"><label class="field"><span>Cari</span><input class="input" id="it-q" value="${esc(filters.q)}" placeholder="Nama, kode, lokasi"></label>
      <label class="field"><span>Kategori</span><select class="input" id="it-cat"><option value="">Semua</option>${cats.map((c) => `<option ${filters.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <label class="field"><span>Kondisi</span><select class="input" id="it-cond"><option value="">Semua</option>${Object.entries(COND).map(([k, [l]]) => `<option value="${k}" ${filters.condition === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="field"><span>Ekspor</span>${exportLinks(`/api/inventory/items?${qs(filters)}&`)}</div></div></div>
      <div class="table-wrap"><table class="data"><thead><tr><th>Kode</th><th>Barang</th><th>Lokasi</th><th class="num">Jumlah</th><th class="num">Tersedia</th><th>Kondisi</th>${manage ? '<th><span class="sr-only">Aksi</span></th>' : ''}</tr></thead><tbody>
      ${r.data.length ? r.data.map((i) => `<tr><td class="mono">${esc(i.item_code)}</td><td><strong>${esc(i.name)}</strong><div class="subtle">${esc(i.category)}${i.funding_source ? ` · ${esc(i.funding_source)}` : ''}</div></td><td>${esc(i.location || '—')}</td><td class="num">${i.quantity} ${esc(i.unit)}</td><td class="num">${i.available}${i.on_loan ? `<div class="subtle">${i.on_loan} dipinjam</div>` : ''}</td>
        <td>${chip(COND[i.item_condition][0], COND[i.item_condition][1])}${i.open_issues ? `<div>${chip(`${i.open_issues} laporan`, 'warn', 'wrench')}</div>` : ''}</td>
        ${manage ? `<td><div class="row nowrap"><button class="btn btn-outline btn-sm" data-edit="${i.id}" aria-label="Ubah barang">${icon('pencil')}</button>${Number(i.is_loanable) && i.available > 0 && !['rusak_berat', 'hilang'].includes(i.item_condition) ? `<button class="btn btn-outline btn-sm" data-loan="${i.id}">${icon('arrow-right-left')} Pinjamkan</button>` : ''}<button class="btn btn-ghost btn-sm" data-archive="${i.id}" aria-label="Arsipkan barang">${icon('archive')}</button></div></td>` : ''}</tr>`).join('') : `<tr><td colspan="7">${empty('Belum ada barang sesuai filter.', 'package')}</td></tr>`}</tbody></table></div>`;
    const reload = () => renderItems(body).then(icons);
    let timer; $('#it-q', body).oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { filters.q = e.target.value.trim(); reload(); }, 350); };
    $('#it-cat', body).onchange = (e) => { filters.category = e.target.value; reload(); };
    $('#it-cond', body).onchange = (e) => { filters.condition = e.target.value; reload(); };
    $$('[data-edit]', body).forEach((b) => { b.onclick = () => itemDialog(r.data.find((x) => Number(x.id) === Number(b.dataset.edit))); });
    $$('[data-loan]', body).forEach((b) => { b.onclick = () => { const it = r.data.find((x) => Number(x.id) === Number(b.dataset.loan)); const due = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
      formDialog({ title: `Pinjamkan ${it.name}`, intro: `<p class="subtle">Tersedia ${it.available} ${esc(it.unit)}.</p>`, fields: [{ name: 'borrower_name', label: 'Nama peminjam', required: true }, { name: 'quantity', label: 'Jumlah', type: 'number', min: 1, max: it.available, required: true }, { name: 'loaned_on', label: 'Tanggal pinjam', type: 'date', required: true }, { name: 'due_on', label: 'Tenggat kembali', type: 'date', required: true }, { name: 'purpose', label: 'Keperluan', type: 'textarea', rows: 2 }],
        values: { quantity: 1, loaned_on: todayJakarta(), due_on: due }, onSubmit: async (v) => { const x = await api(`/inventory/items/${it.id}/loans`, { method: 'POST', body: v }); toast(x.message); reload(); } }); }; });
    $$('[data-archive]', body).forEach((b) => { b.onclick = async () => { const c = await confirmDialog({ title: 'Arsipkan barang?', message: 'Barang dihapus dari daftar aktif (mis. dihapusbukukan). Riwayat peminjaman dan pemeliharaan tetap tersimpan.', danger: true, confirmText: 'Arsipkan', notes: 'Alasan', notesRequired: true });
      if (!c) return; try { const x = await api(`/inventory/items/${b.dataset.archive}/archive`, { method: 'POST', body: { reason: c.notes } }); toast(x.message); render(); } catch (e) { toast(e.message, 'error'); } }; });
  };

  const renderLoans = async (body) => {
    let status = 'borrowed';
    const draw = async () => {
      const r = await api(`/inventory/loans?status=${status}`);
      body.innerHTML = `${segmented('loan-st', [['borrowed', 'Sedang dipinjam'], ['overdue', 'Terlambat'], ['returned', 'Sudah kembali']], status)}
        <div class="table-wrap"><table class="data"><thead><tr><th>Barang</th><th>Peminjam</th><th class="num">Jumlah</th><th>Pinjam</th><th>Tenggat</th><th>Status</th>${manage ? '<th></th>' : ''}</tr></thead><tbody>${r.data.length ? r.data.map((l) => `<tr><td><strong>${esc(l.item_name)}</strong><div class="subtle mono">${esc(l.item_code)}</div></td><td>${esc(l.borrower_name)}${l.purpose ? `<div class="subtle">${esc(l.purpose)}</div>` : ''}</td><td class="num">${l.quantity} ${esc(l.unit)}</td><td>${fmtDate(l.loaned_on)}</td><td>${fmtDate(l.due_on)}</td>
          <td>${l.status === 'returned' ? `${chip('Kembali', 'ok')}<div class="subtle">${fmtDate(l.returned_on)} · ${esc(COND[l.return_condition]?.[0] || '')}</div>` : l.overdue ? chip('Terlambat', 'bad', 'clock-alert') : chip('Dipinjam', 'info')}</td>
          ${manage ? `<td>${l.status === 'borrowed' ? `<button class="btn btn-primary btn-sm" data-ret="${l.id}">${icon('undo-2')} Kembalikan</button>` : ''}</td>` : ''}</tr>`).join('') : `<tr><td colspan="7">${empty('Tidak ada data peminjaman.', 'arrow-right-left')}</td></tr>`}</tbody></table></div>`;
      $$('#loan-st [data-tab]', body).forEach((b) => { b.onclick = () => { status = b.dataset.tab; draw(); }; });
      $$('[data-ret]', body).forEach((b) => { b.onclick = () => formDialog({ title: 'Catat pengembalian', fields: [{ name: 'returned_on', label: 'Tanggal kembali', type: 'date', required: true }, { name: 'return_condition', label: 'Kondisi saat kembali', type: 'select', placeholder: false, options: Object.entries(COND).map(([value, [label]]) => ({ value, label })) }, { name: 'return_notes', label: 'Catatan', type: 'textarea', rows: 2 }],
        values: { returned_on: todayJakarta(), return_condition: 'baik' }, intro: '<p class="subtle">Bila kondisi tidak baik, laporan pemeliharaan dibuat otomatis.</p>', onSubmit: async (v) => { const x = await api(`/inventory/loans/${b.dataset.ret}/return`, { method: 'POST', body: v }); toast(x.message); render(); } }); });
      icons();
    };
    await draw();
  };

  const renderMaint = async (body) => {
    let status = 'open';
    const draw = async () => {
      const r = await api(`/inventory/maintenance?status=${status}`);
      body.innerHTML = `${segmented('mt-st', [['open', 'Terbuka'], ['done', 'Selesai'], ['cannot_fix', 'Tidak dapat diperbaiki'], ['', 'Semua']], status)}
        <div class="table-wrap"><table class="data"><thead><tr><th>Barang/lokasi</th><th>Kerusakan</th><th>Prioritas</th><th>Pelapor</th><th>Status</th>${manage ? '<th></th>' : ''}</tr></thead><tbody>${r.data.length ? r.data.map((m) => `<tr><td><strong>${esc(m.item_name || m.location_text || '—')}</strong>${m.item_code ? `<div class="subtle mono">${esc(m.item_code)}</div>` : ''}</td><td>${esc(m.issue)}${m.action_taken ? `<div class="subtle">Tindakan: ${esc(m.action_taken)}${m.cost ? ` · ${rp(m.cost)}` : ''}</div>` : ''}</td>
          <td>${chip(PRIO[m.priority][0], PRIO[m.priority][1])}</td><td>${esc(m.reporter_name || '—')}<div class="subtle">${fmtDateTime(m.reported_at)}</div></td><td>${chip(MAINT[m.status][0], MAINT[m.status][1])}${m.completed_on ? `<div class="subtle">${fmtDate(m.completed_on)}</div>` : ''}</td>
          ${manage ? `<td><button class="btn btn-outline btn-sm" data-mt="${m.id}">${icon('wrench')} Tindak lanjut</button></td>` : ''}</tr>`).join('') : `<tr><td colspan="6">${empty('Tidak ada laporan.', 'wrench')}</td></tr>`}</tbody></table></div>`;
      $$('#mt-st [data-tab]', body).forEach((b) => { b.onclick = () => { status = b.dataset.tab; draw(); }; });
      $$('[data-mt]', body).forEach((b) => { b.onclick = () => { const m = r.data.find((x) => Number(x.id) === Number(b.dataset.mt));
        formDialog({ title: 'Tindak lanjut pemeliharaan', intro: `<p><strong>${esc(m.item_name || m.location_text || '')}</strong> — ${esc(m.issue)}</p>`, fields: [{ name: 'status', label: 'Status', type: 'select', placeholder: false, options: Object.entries(MAINT).map(([value, [label]]) => ({ value, label })) }, { name: 'action_taken', label: 'Tindakan yang dilakukan', type: 'textarea', rows: 3 }, { name: 'cost', label: 'Biaya (Rp)', type: 'number', min: 0 }, { name: 'completed_on', label: 'Tanggal selesai', type: 'date' },
          ...(m.item_id ? [{ name: 'update_item_condition', label: 'Perbarui kondisi barang', type: 'select', placeholder: 'Tidak diubah', options: Object.entries(COND).map(([value, [label]]) => ({ value, label })) }] : [])],
          values: { status: m.status === 'reported' ? 'in_progress' : m.status, action_taken: m.action_taken || '', cost: m.cost ?? '', completed_on: m.completed_on ? String(m.completed_on).slice(0, 10) : '' },
          onSubmit: async (v) => { const x = await api(`/inventory/maintenance/${m.id}`, { method: 'PUT', body: { update_item_condition: '', ...v } }); toast(x.message); render(); } }); }; });
      icons();
    };
    await draw();
  };
  await render();
}

export async function damageReportPage(el) {
  const [opts, mine] = await Promise.all([api('/inventory/options'), api('/inventory/maintenance')]);
  el.innerHTML = `${pageHead('Lapor Kerusakan Sarana', 'Laporkan kerusakan alat, ruang, atau fasilitas. TU menerima notifikasi dan menindaklanjuti; status laporan tampil di bawah.', '', 'Layanan')}
    <form class="card mb" id="dmg-form" novalidate><div class="form-grid"><label class="field"><span>Barang (bila tercatat)</span><select class="input" name="item_id"><option value="">— Tidak ada / tidak tahu —</option>${opts.data.items.map((i) => `<option value="${i.id}">${esc(i.name)} · ${esc(i.item_code)}${i.location ? ` · ${esc(i.location)}` : ''}</option>`).join('')}</select></label>
    <label class="field"><span>Lokasi</span><input class="input" name="location_text" placeholder="Mis. Lab TKJ 1, toilet guru"></label>
    <label class="field full"><span>Uraian kerusakan <span class="req">*</span></span><textarea class="input" name="issue" rows="3" required></textarea></label>
    <label class="field"><span>Prioritas</span><select class="input" name="priority"><option value="sedang">Sedang</option><option value="tinggi">Tinggi (mengganggu KBM/keselamatan)</option><option value="rendah">Rendah</option></select></label></div>
    <div class="form-actions"><button class="btn btn-primary" type="submit">${icon('send')} Kirim laporan</button></div></form>
    <section class="card"><h3>Laporan saya</h3>${mine.data.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Tanggal</th><th>Barang/lokasi</th><th>Kerusakan</th><th>Status</th></tr></thead><tbody>${mine.data.map((m) => `<tr><td>${fmtDateTime(m.reported_at)}</td><td>${esc(m.item_name || m.location_text || '—')}</td><td>${esc(m.issue)}${m.action_taken ? `<div class="subtle">Tindakan TU: ${esc(m.action_taken)}</div>` : ''}</td><td>${chip(MAINT[m.status][0], MAINT[m.status][1])}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada laporan.', 'wrench')}</section>`;
  const f = $('#dmg-form', el);
  f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => {
    try { const r = await api('/inventory/maintenance', { method: 'POST', body: { item_id: f.item_id.value, location_text: f.location_text.value.trim(), issue: f.issue.value.trim(), priority: f.priority.value } }); toast(r.message); damageReportPage(el); } catch (err) { showErrors(f, err); }
  }); };
  icons();
}

// =====================================================================
// SURAT MASUK/KELUAR & DISPOSISI
// =====================================================================
const LETTER_TONE = { registered: 'neutral', awaiting_disposition: 'warn', disposed: 'ok', draft: 'neutral', awaiting_approval: 'warn', approved: 'info', returned: 'bad', sent: 'ok', archived: 'neutral' };
const CLASS_TONE = { biasa: 'neutral', penting: 'info', segera: 'warn', rahasia: 'bad' };

export async function lettersPage(el) {
  const manage = can('correspondence.manage'); const decide = can('correspondence.decide');
  const params = new URLSearchParams(location.search);
  let direction = params.get('direction') || (decide && !manage ? 'pending' : 'in');
  let q = '';
  const [summary, opts] = await Promise.all([api('/correspondence/summary'), api('/correspondence/options')]);
  const s = summary.data;
  const draw = async () => {
    const query = direction === 'pending' ? 'status=pending' : `direction=${direction}`;
    const r = await api(`/correspondence/letters?${query}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
    el.innerHTML = `${pageHead('Surat Masuk & Keluar', manage ? 'Pencatatan surat dengan nomor agenda otomatis, disposisi Kepala Sekolah, persetujuan surat keluar, dan arsip digital.' : 'Beri disposisi surat masuk dan persetujuan surat keluar yang diajukan TU.', manage ? `<button class="btn btn-primary" id="lt-new-in">${icon('mail-plus')} Surat masuk</button><button class="btn btn-outline" id="lt-new-out">${icon('send')} Surat keluar</button>` : '', manage ? 'Tata Usaha' : 'Kepala Sekolah')}
      <div class="kpi-grid mb">${kpi('mail-question', 'Menunggu disposisi', s.awaiting_disposition, '', s.awaiting_disposition ? 'warn' : '')}${kpi('file-signature', 'Menunggu persetujuan', s.awaiting_approval, '', s.awaiting_approval ? 'warn' : '')}${kpi('inbox', 'Surat masuk bulan ini', s.in_month)}${kpi('send', 'Surat keluar bulan ini', s.out_month, s.approved_unsent ? `${s.approved_unsent} disetujui belum dikirim` : '')}</div>
      <div class="row between wrap mb">${segmented('lt-tabs', [['pending', 'Perlu tindakan', 'bell-ring'], ['in', 'Surat masuk', 'inbox'], ['out', 'Surat keluar', 'send']], direction)}<input class="input" id="lt-q" style="max-width:280px" placeholder="Cari perihal, asal/tujuan, nomor" value="${esc(q)}"></div>
      <div class="table-wrap"><table class="data"><thead><tr><th>Agenda</th><th>Tanggal</th><th>${direction === 'out' ? 'Tujuan' : 'Asal / tujuan'}</th><th>Perihal</th><th>Status</th><th></th></tr></thead><tbody>
      ${r.data.length ? r.data.map((l) => `<tr><td class="mono"><strong>${esc(l.agenda_number)}</strong>${l.letter_number ? `<div class="subtle">${esc(l.letter_number)}</div>` : ''}</td><td>${fmtDate(l.letter_date)}</td><td>${esc(l.counterpart)}</td><td>${esc(l.subject)} ${l.classification !== 'biasa' ? chip(l.classification, CLASS_TONE[l.classification]) : ''}${l.disposition_to ? `<div class="subtle">Disposisi: ${esc(l.disposition_to)}</div>` : ''}</td>
        <td>${chip(l.status_label, LETTER_TONE[l.status])}</td><td><button class="btn btn-outline btn-sm" data-open="${l.id}">${icon('eye')} Buka</button></td></tr>`).join('') : `<tr><td colspan="6">${empty(direction === 'pending' ? 'Tidak ada surat yang menunggu tindakan.' : 'Belum ada surat.', 'mail')}</td></tr>`}</tbody></table></div>`;
    $$('#lt-tabs [data-tab]', el).forEach((b) => { b.onclick = () => { direction = b.dataset.tab; draw(); }; });
    let timer; $('#lt-q', el).oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { q = e.target.value.trim(); draw().then(() => { const i = $('#lt-q', el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 400); };
    if ($('#lt-new-in', el)) { $('#lt-new-in', el).onclick = () => letterForm('in'); $('#lt-new-out', el).onclick = () => letterForm('out'); }
    $$('[data-open]', el).forEach((b) => { b.onclick = () => letterDetail(Number(b.dataset.open)); });
    icons();
  };
  const refresh = async () => { Object.assign(s, (await api('/correspondence/summary')).data); await draw(); };

  const letterForm = (dir, l = null) => {
    const d = openModal(l ? `Ubah surat ${l.agenda_number}` : dir === 'in' ? 'Catat surat masuk' : 'Susun surat keluar', `<form id="lt-form" novalidate><div class="form-grid">
      <label class="field"><span>Nomor surat${dir === 'out' ? ' (bila sudah ada)' : ''}</span><input class="input" name="letter_number" value="${esc(l?.letter_number || '')}"></label>
      <label class="field"><span>Tanggal surat <span class="req">*</span></span><input class="input" type="date" name="letter_date" value="${esc(l ? String(l.letter_date).slice(0, 10) : todayJakarta())}" required></label>
      ${dir === 'in' ? `<label class="field"><span>Tanggal diterima</span><input class="input" type="date" name="received_on" value="${esc(l?.received_on ? String(l.received_on).slice(0, 10) : todayJakarta())}"></label>` : ''}
      <label class="field"><span>${dir === 'in' ? 'Asal surat' : 'Tujuan surat'} <span class="req">*</span></span><input class="input" name="counterpart" value="${esc(l?.counterpart || '')}" required></label>
      <label class="field full"><span>Perihal <span class="req">*</span></span><input class="input" name="subject" value="${esc(l?.subject || '')}" required></label>
      <label class="field"><span>Sifat</span><select class="input" name="classification">${['biasa', 'penting', 'segera', 'rahasia'].map((c) => `<option value="${c}" ${l?.classification === c ? 'selected' : ''}>${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}</select></label>
      <label class="field"><span>Pindaian surat (PDF/JPG/PNG ≤ 5 MB)</span><input class="input" type="file" name="file" accept="application/pdf,image/jpeg,image/png"></label>
      <label class="field full"><span>Ringkasan isi</span><textarea class="input" name="summary" rows="3">${esc(l?.summary || '')}</textarea></label>
      ${dir === 'in' && !l ? '<label class="check full"><input type="checkbox" name="needs_disposition" checked> Teruskan ke Kepala Sekolah untuk disposisi</label>' : ''}
      ${dir === 'out' ? '<label class="check full"><input type="checkbox" name="submit"> Ajukan ke Kepala Sekolah untuk persetujuan</label>' : ''}</div>
      <div class="form-actions"><button type="button" class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" type="submit">Simpan</button></div></form>`);
    const f = $('#lt-form', d); $('[data-x]', d).onclick = () => d.close();
    f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => {
      const fd = new FormData(f); fd.set('direction', dir);
      ['needs_disposition', 'submit'].forEach((k) => { if (f[k]) fd.set(k, f[k].checked ? '1' : '0'); });
      if (!f.file.files.length) fd.delete('file');
      try { const r = await api(l ? `/correspondence/letters/${l.id}` : '/correspondence/letters', { method: l ? 'PUT' : 'POST', form: fd }); d.close(); toast(r.message); await refresh(); } catch (err) { showErrors(f, err); }
    }); };
    icons();
  };

  const letterDetail = async (id) => {
    const l = (await api(`/correspondence/letters/${id}`)).data;
    const actions = [];
    if (manage && ((l.direction === 'in' && ['registered', 'awaiting_disposition'].includes(l.status)) || (l.direction === 'out' && ['draft', 'returned'].includes(l.status)))) actions.push(`<button class="btn btn-outline" data-act="edit">${icon('pencil')} Ubah${l.direction === 'out' ? ' / ajukan' : ''}</button>`);
    if (manage && l.status === 'approved') actions.push(`<button class="btn btn-primary" data-act="sent">${icon('send')} Tandai terkirim</button>`);
    if (manage && ['registered', 'disposed', 'sent'].includes(l.status)) actions.push(`<button class="btn btn-ghost" data-act="archive">${icon('archive')} Arsipkan</button>`);
    if (decide && l.direction === 'in' && ['awaiting_disposition', 'registered', 'disposed'].includes(l.status)) actions.push(`<button class="btn btn-primary" data-act="dispose">${icon('corner-down-right')} ${l.status === 'disposed' ? 'Ubah disposisi' : 'Beri disposisi'}</button>`);
    if (decide && l.status === 'awaiting_approval') actions.push(`<button class="btn btn-outline" data-act="return">${icon('undo-2')} Kembalikan</button><button class="btn btn-primary" data-act="approve">${icon('check')} Setujui</button>`);
    const d = openModal(`${l.direction === 'in' ? 'Surat masuk' : 'Surat keluar'} · ${l.agenda_number}`, `<dl class="kv mb"><dt>Perihal</dt><dd><strong>${esc(l.subject)}</strong> ${chip(l.classification, CLASS_TONE[l.classification])}</dd><dt>${l.direction === 'in' ? 'Asal' : 'Tujuan'}</dt><dd>${esc(l.counterpart)}</dd><dt>Nomor surat</dt><dd>${esc(l.letter_number || '—')}</dd><dt>Tanggal surat</dt><dd>${fmtDate(l.letter_date)}${l.received_on ? ` · diterima ${fmtDate(l.received_on)}` : ''}${l.sent_on ? ` · dikirim ${fmtDate(l.sent_on)}` : ''}</dd>
      <dt>Status</dt><dd>${chip(l.status_label, LETTER_TONE[l.status])}</dd><dt>Dicatat oleh</dt><dd>${esc(l.created_by_name || '—')}</dd></dl>
      ${l.summary ? `<div class="prose mb"><p>${esc(l.summary)}</p></div>` : ''}
      ${l.disposition_note ? `<div class="notice ${l.status === 'returned' ? 'warn' : ''} mb">${icon('corner-down-right')}<span><strong>${l.direction === 'in' ? `Disposisi kepada ${esc(l.disposition_to || '')}` : 'Catatan Kepala Sekolah'}</strong>${l.disposition_user_name ? ` (${esc(l.disposition_user_name)})` : ''}: ${esc(l.disposition_note)}${l.disposition_due_on ? ` · tenggat ${fmtDate(l.disposition_due_on)}` : ''}<br><span class="subtle">${esc(l.decided_by_name || '')} · ${fmtDateTime(l.decided_at)}</span></span></div>` : ''}
      ${l.has_file ? `<p><a class="btn btn-outline btn-sm" href="/api/correspondence/letters/${l.id}/file" target="_blank" rel="noopener">${icon('paperclip')} Lihat pindaian surat</a></p>` : ''}
      ${actions.length ? `<div class="form-actions">${actions.join('')}</div>` : ''}`);
    const act = async (name) => {
      if (name === 'edit') { d.close(); letterForm(l.direction, l); return; }
      if (name === 'archive') { try { const r = await api(`/correspondence/letters/${id}/archive`, { method: 'POST', body: {} }); d.close(); toast(r.message); await refresh(); } catch (e) { toast(e.message, 'error'); } return; }
      if (name === 'sent') { formDialog({ title: 'Tandai surat terkirim', fields: [{ name: 'letter_number', label: 'Nomor surat', required: true }, { name: 'sent_on', label: 'Tanggal kirim', type: 'date', required: true }], values: { letter_number: l.letter_number || '', sent_on: todayJakarta() }, onSubmit: async (v) => { const r = await api(`/correspondence/letters/${id}/sent`, { method: 'POST', body: v }); toast(r.message); await refresh(); } }); return; }
      if (name === 'dispose') {
        formDialog({ title: `Disposisi · ${l.agenda_number}`, intro: `<p class="subtle">${esc(l.subject)} — dari ${esc(l.counterpart)}</p>`, fields: [{ name: 'disposition_to', label: 'Diteruskan kepada', required: true, help: 'Mis. Wakasek Kurikulum, Operator, Wali kelas XII TKJ 1' },
          { name: 'disposition_user_id', label: 'Akun penerima (opsional, untuk notifikasi)', type: 'select', placeholder: '— Tanpa akun —', options: opts.data.users.map((u) => ({ value: u.id, label: `${u.full_name} · ${u.role_name}` })) },
          { name: 'disposition_note', label: 'Instruksi', type: 'textarea', rows: 3, required: true }, { name: 'disposition_due_on', label: 'Tenggat tindak lanjut', type: 'date' }],
          values: { disposition_to: l.disposition_to || '', disposition_user_id: l.disposition_user_id || '', disposition_note: l.disposition_note || '', disposition_due_on: l.disposition_due_on ? String(l.disposition_due_on).slice(0, 10) : '' },
          onSubmit: async (v) => { const r = await api(`/correspondence/letters/${id}/disposition`, { method: 'POST', body: v }); toast(r.message); await refresh(); } });
        return;
      }
      if (name === 'approve' || name === 'return') {
        const c = await confirmDialog({ title: name === 'approve' ? 'Setujui surat keluar?' : 'Kembalikan surat ke TU?', message: l.subject, confirmText: name === 'approve' ? 'Setujui' : 'Kembalikan', notes: name === 'approve' ? 'Catatan (opsional)' : 'Catatan perbaikan', notesRequired: name === 'return' });
        if (!c) return; try { const r = await api(`/correspondence/letters/${id}/approval`, { method: 'POST', body: { decision: name, note: c.notes } }); toast(r.message); await refresh(); } catch (e) { toast(e.message, 'error'); }
      }
    };
    $$('[data-act]', d).forEach((b) => { b.onclick = () => act(b.dataset.act); });
    icons();
  };
  await draw();
  const pre = Number(params.get('letter')); if (pre) letterDetail(pre).catch((e) => toast(e.message, 'error'));
}

export async function dispositionsPage(el) {
  const r = await api('/correspondence/letters/mine');
  el.innerHTML = `${pageHead('Disposisi Surat', 'Surat yang didisposisikan Kepala Sekolah kepada Anda beserta instruksi tindak lanjutnya.', '', 'Layanan')}
    ${r.data.length ? `<div class="stack">${r.data.map((l) => `<article class="card"><div class="row between wrap"><div><div class="eyebrow">${esc(l.agenda_number)} · ${fmtDate(l.letter_date)}</div><h3>${esc(l.subject)}</h3><p class="subtle">Dari ${esc(l.counterpart)}</p></div>${chip(l.classification, CLASS_TONE[l.classification])}</div>
      <div class="notice mt">${icon('corner-down-right')}<span><strong>Instruksi:</strong> ${esc(l.disposition_note || '')}${l.disposition_due_on ? ` · tenggat ${fmtDate(l.disposition_due_on)}` : ''}<br><span class="subtle">${esc(l.decided_by_name || '')} · ${fmtDateTime(l.decided_at)}</span></span></div>
      ${l.has_file ? `<p class="mt"><a class="btn btn-outline btn-sm" href="/api/correspondence/letters/${l.id}/file" target="_blank" rel="noopener">${icon('paperclip')} Lihat surat</a></p>` : ''}</article>`).join('')}</div>` : `<div class="card">${empty('Belum ada disposisi untuk Anda.', 'mail-check')}</div>`}`;
  icons();
}

// =====================================================================
// RAPAT & NOTULEN
// =====================================================================
const MEETING_TYPES = { dewan_guru: 'Rapat dewan guru', komite: 'Rapat komite', yayasan: 'Rapat yayasan', koordinasi: 'Rapat koordinasi', lainnya: 'Lainnya' };

export async function meetingsPage(el) {
  const manage = can('correspondence.manage'); const decide = can('correspondence.decide');
  const r = await api('/correspondence/meetings');
  el.innerHTML = `${pageHead(manage || decide ? 'Rapat & Notulen' : 'Notulen Rapat', manage ? 'Agenda, daftar hadir, notulen, dan tindak lanjut rapat dengan penanggung jawab serta tenggat.' : decide ? 'Pantau hasil rapat dan tindak lanjut yang belum selesai.' : 'Notulen rapat yang dibagikan kepada guru.', manage ? `<button class="btn btn-primary" id="mt-new">${icon('plus')} Rapat</button>` : '', manage ? 'Tata Usaha' : 'Administrasi')}
    ${r.data.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Tanggal</th><th>Rapat</th><th>Tempat</th><th>Tindak lanjut</th><th></th></tr></thead><tbody>${r.data.map((m) => `<tr><td>${fmtDateTime(m.held_at)}</td><td><strong>${esc(m.title)}</strong><div class="subtle">${esc(m.type_label)}${Number(m.share_with_teachers) ? ' · dibagikan ke guru' : ''}</div></td><td>${esc(m.place || '—')}</td>
      <td>${m.actions_total ? `${m.actions_total - m.actions_open}/${m.actions_total} selesai${m.actions_overdue ? ` ${chip(`${m.actions_overdue} lewat tenggat`, 'bad')}` : ''}` : '—'}</td><td><button class="btn btn-outline btn-sm" data-m="${m.id}">${icon('eye')} Buka</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="card">${empty('Belum ada rapat tercatat.', 'users')}</div>`}`;
  if ($('#mt-new', el)) $('#mt-new', el).onclick = () => meetingForm(null);
  $$('[data-m]', el).forEach((b) => { b.onclick = () => meetingDetail(Number(b.dataset.m)); });
  icons();

  async function meetingDetail(id) {
    const m = (await api(`/correspondence/meetings/${id}`)).data;
    const d = openModal(m.title, `<dl class="kv mb"><dt>Jenis</dt><dd>${esc(m.type_label)}</dd><dt>Waktu</dt><dd>${fmtDateTime(m.held_at)}</dd><dt>Tempat</dt><dd>${esc(m.place || '—')}</dd><dt>Pimpinan rapat</dt><dd>${esc(m.chair_name || '—')}</dd><dt>Notulis</dt><dd>${esc(m.secretary_name || '—')}</dd></dl>
      ${m.agenda ? `<h4>Agenda</h4><div class="prose mb"><p>${esc(m.agenda).replace(/\n/g, '<br>')}</p></div>` : ''}${m.attendees ? `<h4>Peserta</h4><p class="mb">${esc(m.attendees).replace(/\n/g, '<br>')}</p>` : ''}
      <h4>Notulen</h4><div class="prose mb"><p>${m.minutes ? esc(m.minutes).replace(/\n/g, '<br>') : '<span class="subtle">Belum diisi.</span>'}</p></div>
      <h4>Tindak lanjut</h4>${m.actions.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Tindakan</th><th>Penanggung jawab</th><th>Tenggat</th><th>Status</th>${manage || decide ? '<th></th>' : ''}</tr></thead><tbody>${m.actions.map((a) => `<tr><td>${esc(a.action_text)}${a.done_note ? `<div class="subtle">${esc(a.done_note)}</div>` : ''}</td><td>${esc(a.pic_name || '—')}</td><td>${a.due_on ? fmtDate(a.due_on) : '—'}</td><td>${a.status === 'done' ? chip(`Selesai ${a.done_on ? fmtDate(a.done_on) : ''}`, 'ok') : a.overdue ? chip('Lewat tenggat', 'bad') : chip('Terbuka', 'warn')}</td>
        ${manage || decide ? `<td><button class="btn btn-outline btn-sm" data-act-id="${a.id}" data-to="${a.status === 'done' ? 'open' : 'done'}">${a.status === 'done' ? 'Buka lagi' : 'Selesai'}</button></td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p class="subtle">Tidak ada tindak lanjut.</p>'}
      <div class="form-actions"><button class="btn btn-outline" data-print>${icon('printer')} Cetak notulen</button>${manage ? `<button class="btn btn-primary" data-edit>${icon('pencil')} Ubah</button>` : ''}</div>`);
    $$('[data-act-id]', d).forEach((b) => { b.onclick = async () => {
      let note = '';
      if (b.dataset.to === 'done') { const c = await confirmDialog({ title: 'Tandai tindak lanjut selesai?', message: 'Catat hasil singkat bila perlu.', confirmText: 'Tandai selesai', notes: 'Catatan hasil (opsional)' }); if (!c) return; note = c.notes; }
      try { const x = await api(`/correspondence/meeting-actions/${b.dataset.actId}/status`, { method: 'POST', body: { status: b.dataset.to, done_note: note } }); toast(x.message); meetingsPage(el); } catch (e) { toast(e.message, 'error'); }
    }; });
    $('[data-print]', d).onclick = () => printHtml(m.title, `<h2>NOTULEN ${esc(m.type_label.toUpperCase())}</h2><table class="data compact"><tbody><tr><th>Perihal</th><td>${esc(m.title)}</td></tr><tr><th>Waktu</th><td>${fmtDateTime(m.held_at)}</td></tr><tr><th>Tempat</th><td>${esc(m.place || '—')}</td></tr><tr><th>Pimpinan rapat</th><td>${esc(m.chair_name || '—')}</td></tr><tr><th>Notulis</th><td>${esc(m.secretary_name || '—')}</td></tr></tbody></table>
      <h3>Agenda</h3><p>${esc(m.agenda || '—').replace(/\n/g, '<br>')}</p><h3>Peserta</h3><p>${esc(m.attendees || '—').replace(/\n/g, '<br>')}</p><h3>Hasil rapat</h3><p>${esc(m.minutes || '—').replace(/\n/g, '<br>')}</p>
      <h3>Tindak lanjut</h3><table class="data compact"><thead><tr><th>No</th><th>Tindakan</th><th>Penanggung jawab</th><th>Tenggat</th></tr></thead><tbody>${m.actions.map((a, i) => `<tr><td>${i + 1}</td><td>${esc(a.action_text)}</td><td>${esc(a.pic_name || '—')}</td><td>${a.due_on ? fmtDate(a.due_on) : '—'}</td></tr>`).join('') || '<tr><td colspan="4">—</td></tr>'}</tbody></table>
      <div class="receipt-sign two"><div>Pimpinan rapat<br><br><br><strong>${esc(m.chair_name || '')}</strong></div><div>Notulis<br><br><br><strong>${esc(m.secretary_name || '')}</strong></div></div>`);
    if ($('[data-edit]', d)) $('[data-edit]', d).onclick = () => { d.close(); meetingForm(m); };
    icons();
  }

  function meetingForm(m) {
    const actionRow = (a = {}) => `<div class="action-row" data-row><input type="hidden" name="a_id" value="${esc(a.id || '')}"><input class="input" name="a_text" placeholder="Tindakan" value="${esc(a.action_text || '')}"><input class="input" name="a_pic" placeholder="Penanggung jawab" value="${esc(a.pic_name || '')}"><input class="input" type="date" name="a_due" value="${esc(a.due_on ? String(a.due_on).slice(0, 10) : '')}"><button type="button" class="btn btn-ghost btn-sm" data-del aria-label="Hapus baris">${icon('x')}</button></div>`;
    const d = openModal(m ? 'Ubah rapat' : 'Catat rapat', `<form id="mt-form" novalidate><div class="form-grid">
      <label class="field full"><span>Perihal rapat <span class="req">*</span></span><input class="input" name="title" value="${esc(m?.title || '')}" required></label>
      <label class="field"><span>Jenis</span><select class="input" name="meeting_type">${Object.entries(MEETING_TYPES).map(([k, v]) => `<option value="${k}" ${m?.meeting_type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field"><span>Tanggal & jam <span class="req">*</span></span><input class="input" type="datetime-local" name="held_at" value="${esc(m ? String(m.held_at).replace(' ', 'T').slice(0, 16) : `${todayJakarta()}T13:00`)}" required></label>
      <label class="field"><span>Tempat</span><input class="input" name="place" value="${esc(m?.place || '')}"></label>
      <label class="field"><span>Pimpinan rapat</span><input class="input" name="chair_name" value="${esc(m?.chair_name || '')}"></label>
      <label class="field"><span>Notulis</span><input class="input" name="secretary_name" value="${esc(m?.secretary_name || '')}"></label>
      <label class="field full"><span>Agenda</span><textarea class="input" name="agenda" rows="3">${esc(m?.agenda || '')}</textarea></label>
      <label class="field full"><span>Peserta</span><textarea class="input" name="attendees" rows="2" placeholder="Satu nama per baris atau dipisah koma">${esc(m?.attendees || '')}</textarea></label>
      <label class="field full"><span>Notulen / hasil rapat</span><textarea class="input" name="minutes" rows="6">${esc(m?.minutes || '')}</textarea></label>
      <div class="field full"><span>Tindak lanjut</span><div id="mt-actions">${(m?.actions || []).map(actionRow).join('')}</div><button type="button" class="btn btn-outline btn-sm mt" id="mt-add-act">${icon('plus')} Baris tindak lanjut</button></div>
      <label class="check full"><input type="checkbox" name="share_with_teachers" ${Number(m?.share_with_teachers) ? 'checked' : ''}> Bagikan notulen kepada seluruh guru (guru menerima notifikasi)</label></div>
      <div class="form-actions"><button type="button" class="btn btn-outline" data-x>Batal</button><button class="btn btn-primary" type="submit">Simpan</button></div></form>`);
    const f = $('#mt-form', d); $('[data-x]', d).onclick = () => d.close();
    const bindDel = () => $$('[data-del]', f).forEach((b) => { b.onclick = () => b.closest('[data-row]').remove(); });
    $('#mt-add-act', f).onclick = () => { $('#mt-actions', f).insertAdjacentHTML('beforeend', actionRow()); bindDel(); icons(); };
    bindDel();
    f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => {
      const actions = $$('[data-row]', f).map((r) => ({ id: r.querySelector('[name=a_id]').value, action_text: r.querySelector('[name=a_text]').value.trim(), pic_name: r.querySelector('[name=a_pic]').value.trim(), due_on: r.querySelector('[name=a_due]').value })).filter((a) => a.action_text);
      const body = { title: f.title.value.trim(), meeting_type: f.meeting_type.value, held_at: f.held_at.value, place: f.place.value.trim(), chair_name: f.chair_name.value.trim(), secretary_name: f.secretary_name.value.trim(), agenda: f.agenda.value.trim(), attendees: f.attendees.value.trim(), minutes: f.minutes.value.trim(), share_with_teachers: f.share_with_teachers.checked, actions };
      try { const r = await api(m ? `/correspondence/meetings/${m.id}` : '/correspondence/meetings', { method: m ? 'PUT' : 'POST', body }); d.close(); toast(r.message); meetingsPage(el); } catch (err) { showErrors(f, err); }
    }); };
    icons();
  }
  const pre = Number(new URLSearchParams(location.search).get('meeting')); if (pre) meetingDetail(pre).catch((e) => toast(e.message, 'error'));
}

// =====================================================================
// PEMBINAAN SISWA (Guru & Kepala Sekolah)
// =====================================================================
const CC = { akademik: 'Akademik', kehadiran: 'Kehadiran', perilaku: 'Perilaku', pribadi: 'Pribadi/sosial', karier: 'Karier', lainnya: 'Lainnya' };
const CS = { open: ['Terbuka', 'warn'], in_progress: ['Dalam pembinaan', 'info'], resolved: ['Selesai', 'ok'] };

export async function counselingPage(el) {
  const leader = state.user?.role === 'school_leader';
  const filters = { status: 'active', category: '' };
  const students = (await api('/counseling/students')).data;
  const draw = async () => {
    const [r, sum] = await Promise.all([api(`/counseling/cases?${qs(filters)}`), leader ? api('/counseling/summary') : Promise.resolve(null)]);
    el.innerHTML = `${pageHead('Pembinaan Siswa', leader ? 'Seluruh catatan pembinaan (termasuk yang bersifat rahasia). Setiap pembukaan catatan rahasia tercatat di audit log.' : 'Catatan pembinaan untuk murid di kelas yang Anda ajar atau walikan. Catatan "normal" dapat dibaca wali kelas dan Kepala Sekolah; "rahasia" hanya Anda dan Kepala Sekolah.', `<button class="btn btn-primary" id="cs-new">${icon('plus')} Catatan pembinaan</button>`, leader ? 'Kepala Sekolah' : 'Wali kelas & guru')}
      ${sum ? `<section class="card chart-card mb"><h3>Kasus 12 bulan terakhir per kategori</h3><div class="chart-box"><canvas id="cs-chart" role="img" aria-label="Jumlah kasus pembinaan per kategori"></canvas></div></section>` : ''}
      <div class="card mb"><div class="toolbar"><label class="field"><span>Status</span><select class="input" id="cs-status">${[['active', 'Aktif (terbuka & dalam pembinaan)'], ['', 'Semua'], ['resolved', 'Selesai']].map(([v, l]) => `<option value="${v}" ${filters.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Kategori</span><select class="input" id="cs-cat"><option value="">Semua</option>${Object.entries(CC).map(([k, v]) => `<option value="${k}" ${filters.category === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div></div>
      ${r.data.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Tanggal</th><th>Murid</th><th>Catatan</th><th>Status</th><th></th></tr></thead><tbody>${r.data.map((c) => `<tr><td>${fmtDate(c.occurred_on)}</td><td><strong>${esc(c.student_name)}</strong><div class="subtle">${esc(c.class_name || '—')}</div></td><td>${esc(c.title)}<div class="subtle">${esc(c.category_label)}${c.confidentiality === 'rahasia' ? ` · ${chip('Rahasia', 'bad', 'lock')}` : ''} · ${c.note_count} tindak lanjut${c.next_follow_up_on ? ` · berikutnya ${fmtDate(c.next_follow_up_on)}` : ''}</div></td>
        <td>${chip(CS[c.status][0], CS[c.status][1])}</td><td><button class="btn btn-outline btn-sm" data-case="${c.id}">${icon('eye')} Buka</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="card">${empty('Belum ada catatan pembinaan sesuai filter.', 'heart-handshake')}</div>`}`;
    if (sum) {
      const cats = Object.keys(CC); const by = sum.data.by_category;
      const anyCase = cats.some((k) => (by[k]?.open || 0) + (by[k]?.in_progress || 0) + (by[k]?.resolved || 0) > 0);
      // Tanpa kasus 12 bulan terakhir: keadaan kosong, bukan grafik bersumbu 0–1 tanpa batang.
      if (!anyCase) { $('#cs-chart', el)?.closest('.chart-box')?.replaceWith(Object.assign(document.createElement('div'), { innerHTML: empty('Tidak ada kasus pembinaan dalam 12 bulan terakhir.', 'heart-handshake') })); icons(); }
      else renderChart($('#cs-chart', el), { type: 'bar', data: { labels: cats.map((k) => CC[k]), datasets: [{ label: 'Aktif', data: cats.map((k) => by[k].open + by[k].in_progress), backgroundColor: goldColor(), borderRadius: 4, maxBarThickness: 30 }, { label: 'Selesai', data: cats.map((k) => by[k].resolved), backgroundColor: brandColor(), borderRadius: 4, maxBarThickness: 30 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: 'rgba(148,163,184,.25)' } }, x: { grid: { display: false } } } } });
    }
    $('#cs-status', el).onchange = (e) => { filters.status = e.target.value; draw(); };
    $('#cs-cat', el).onchange = (e) => { filters.category = e.target.value; draw(); };
    $('#cs-new', el).onclick = () => newCase();
    $$('[data-case]', el).forEach((b) => { b.onclick = () => openCase(Number(b.dataset.case)); });
    icons();
  };
  const newCase = () => {
    if (!students.length) { toast('Belum ada murid di kelas yang Anda ajar/walikan pada tahun ajaran aktif.', 'error'); return; }
    formDialog({ title: 'Catatan pembinaan baru', intro: '<p class="subtle">Tulis fakta yang diamati dan tindakan awal. Hindari diagnosis atau label yang tidak didukung bukti.</p>', fields: [
      { name: 'student_record_id', label: 'Murid', type: 'select', required: true, options: students.map((s) => ({ value: s.id, label: `${s.full_name} · ${s.class_name}${s.is_homeroom ? ' (perwalian)' : ''}` })) },
      { name: 'category', label: 'Kategori', type: 'select', placeholder: false, options: Object.entries(CC).map(([value, label]) => ({ value, label })) }, { name: 'occurred_on', label: 'Tanggal kejadian', type: 'date', required: true },
      { name: 'title', label: 'Judul singkat', required: true }, { name: 'description', label: 'Uraian', type: 'textarea', rows: 4, required: true },
      { name: 'confidentiality', label: 'Kerahasiaan', type: 'select', placeholder: false, options: [{ value: 'normal', label: 'Normal (wali kelas & Kepala Sekolah dapat membaca)' }, { value: 'rahasia', label: 'Rahasia (hanya saya & Kepala Sekolah)' }] },
      { name: 'parent_contacted', label: 'Orang tua/wali sudah dihubungi', type: 'checkbox' }],
      values: { occurred_on: todayJakarta(), category: 'akademik', confidentiality: 'normal' },
      onSubmit: async (v) => { const r = await api('/counseling/cases', { method: 'POST', body: v }); toast(r.message); draw(); } });
  };
  const openCase = async (id) => {
    const c = (await api(`/counseling/cases/${id}`)).data;
    const d = openModal(`${c.student_name} · ${c.title}`, `<dl class="kv mb"><dt>Kelas</dt><dd>${esc(c.class_name || '—')}</dd><dt>Kategori</dt><dd>${esc(c.category_label)}${c.confidentiality === 'rahasia' ? ` ${chip('Rahasia', 'bad', 'lock')}` : ''}</dd><dt>Tanggal</dt><dd>${fmtDate(c.occurred_on)}</dd><dt>Status</dt><dd>${chip(CS[c.status][0], CS[c.status][1])}</dd><dt>Orang tua dihubungi</dt><dd>${c.parent_contacted ? 'Ya' : 'Belum'}</dd><dt>Dicatat oleh</dt><dd>${esc(c.created_by_name || '—')}</dd></dl>
      <div class="prose mb"><p>${esc(c.description).replace(/\n/g, '<br>')}</p></div>
      <h4>Riwayat tindak lanjut</h4>${c.notes.length ? `<ol class="timeline">${c.notes.map((n) => `<li><strong>${fmtDateTime(n.created_at)}</strong> · ${esc(n.created_by_name || '')}<div>${esc(n.note)}</div>${n.action_taken ? `<div class="subtle">Tindakan: ${esc(n.action_taken)}</div>` : ''}${n.next_follow_up_on ? `<div class="subtle">Tindak lanjut berikutnya: ${fmtDate(n.next_follow_up_on)}</div>` : ''}</li>`).join('')}</ol>` : '<p class="subtle">Belum ada tindak lanjut.</p>'}
      <form id="cn-form" class="mt" novalidate><div class="form-grid"><label class="field full"><span>Catatan tindak lanjut <span class="req">*</span></span><textarea class="input" name="note" rows="3" required></textarea></label>
      <label class="field"><span>Tindakan</span><input class="input" name="action_taken" placeholder="Mis. konseling individu, panggilan orang tua"></label><label class="field"><span>Jadwal berikutnya</span><input class="input" type="date" name="next_follow_up_on"></label>
      <label class="field"><span>Status kasus</span><select class="input" name="status"><option value="">Tidak diubah</option><option value="in_progress">Dalam pembinaan</option><option value="resolved">Selesai</option><option value="open">Terbuka</option></select></label></div>
      <div class="form-actions"><button class="btn btn-primary" type="submit">${icon('save')} Simpan tindak lanjut</button></div></form>`);
    const f = $('#cn-form', d);
    f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => {
      try { const r = await api(`/counseling/cases/${id}/notes`, { method: 'POST', body: { note: f.note.value.trim(), action_taken: f.action_taken.value.trim(), next_follow_up_on: f.next_follow_up_on.value, status: f.status.value } }); d.close(); toast(r.message); draw(); } catch (err) { showErrors(f, err); }
    }); };
    icons();
  };
  await draw();
  const pre = Number(new URLSearchParams(location.search).get('case')); if (pre) openCase(pre).catch((e) => toast(e.message, 'error'));
}

// =====================================================================
// MONITORING & EVALUASI AKADEMIK (Kepala Sekolah)
// =====================================================================
export async function academicMonitorPage(el, periodId) {
  const d = (await api(`/records/academic-monitor${periodId ? `?period_id=${periodId}` : ''}`)).data;
  const t = d.totals;
  el.innerHTML = `${pageHead('Monitoring & Evaluasi Akademik', 'Daya serap, ketuntasan, pencapaian pengisian penilaian, beban mengajar, dan tren kehadiran. Nilai dihitung dari lembar e-Rapor yang sudah diverifikasi Operator.', d.periods.length ? `<select class="input" id="am-period">${d.periods.map((p) => `<option value="${p.id}" ${Number(d.period?.id) === Number(p.id) ? 'selected' : ''}>${esc(p.label || `${p.academic_year} S${p.semester}`)}</option>`).join('')}</select>` : '', 'Kepala Sekolah')}
    ${!d.period ? `<div class="notice warn mb">${icon('info')}<span>Belum ada periode Rapor Semester. Operator perlu membuat periode agar daya serap dapat dihitung.</span></div>` : ''}
    <div class="kpi-grid mb">${kpi('file-check', 'Lembar nilai terverifikasi', `${t.sheets_verified}/${t.assignments}`, 'penugasan mengajar')}${kpi('gauge', 'Rata-rata nilai rapor', t.average ?? '—', `${t.students_scored} nilai murid`)}${kpi('target', 'Ketuntasan (≥ KKTP)', pct(t.mastery_pct), 'daya serap keseluruhan', t.mastery_pct !== null && t.mastery_pct < 75 ? 'warn' : 'ok')}${kpi('users', 'Guru mengajar', d.teaching_load.length)}</div>
    <div class="grid g-2 mb"><section class="card chart-card"><h3>Daya serap per mata pelajaran</h3><p class="subtle">Persentase murid mencapai KKTP.</p>${d.by_subject.length ? '<div class="chart-box"><canvas id="am-subject" role="img" aria-label="Ketuntasan per mata pelajaran"></canvas></div>' : empty('Belum ada lembar terverifikasi.', 'bar-chart-3')}</section>
    <section class="card chart-card"><h3>Sebaran nilai rapor</h3><p class="subtle">Jumlah nilai murid per rentang.</p>${t.students_scored ? '<div class="chart-box"><canvas id="am-dist" role="img" aria-label="Sebaran nilai rapor"></canvas></div>' : empty('Belum ada nilai.', 'bar-chart')}</section></div>
    <section class="card chart-card mb"><h3>Tren kehadiran 8 minggu</h3><p class="subtle">Persentase hadir (termasuk terlambat) murid dan kehadiran guru dari presensi yang sudah divalidasi Operator.</p>${d.attendance.student_weeks.length || d.attendance.teacher_weeks.length ? '<div class="chart-box"><canvas id="am-att" role="img" aria-label="Tren kehadiran murid dan guru"></canvas></div>' : empty('Belum ada presensi tervalidasi dalam 8 minggu terakhir.', 'calendar-x')}</section>
    <div class="grid g-2 mb"><section class="card"><h3>Pengisian nilai per kelas</h3>${d.progress.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Kelas</th><th class="num">Terverifikasi</th><th class="num">Menunggu</th><th class="num">Dikembalikan</th><th class="num">Draf/belum</th></tr></thead><tbody>${d.progress.map((p) => `<tr><td>${esc(p.class_name)}</td><td class="num">${p.verified}/${p.total}</td><td class="num">${p.submitted}</td><td class="num">${p.returned ? chip(String(p.returned), 'warn') : 0}</td><td class="num">${p.draft + p.none}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada penugasan mengajar.', 'school')}</section>
    <section class="card"><h3>Tujuan pembelajaran dengan daya serap terendah</h3>${d.weakest_objectives.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Mapel · kelas</th><th>TP</th><th class="num">Tuntas</th></tr></thead><tbody>${d.weakest_objectives.map((w) => `<tr><td>${esc(w.subject_name)}<div class="subtle">${esc(w.class_name)}</div></td><td><span class="mono">${esc(w.code)}</span> ${esc(w.description)}</td><td class="num">${w.mastery_pct < 60 ? chip(pct(w.mastery_pct), 'bad') : w.mastery_pct < 75 ? chip(pct(w.mastery_pct), 'warn') : pct(w.mastery_pct)}</td></tr>`).join('')}</tbody></table></div><p class="subtle mt">Dasar program perbaikan (remedial) dan pengayaan.</p>` : empty('Belum ada data TP terverifikasi.', 'target')}</section></div>
    <div class="grid g-2 mb"><section class="card"><h3>Rekap per kelas</h3>${d.by_class.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Kelas</th><th class="num">Rata-rata</th><th class="num">Tuntas</th><th class="num">Kehadiran 30 hari</th></tr></thead><tbody>${d.by_class.map((c) => { const a = d.attendance.by_class.find((x) => x.class_name === c.name); return `<tr><td>${esc(c.name)}</td><td class="num">${c.average ?? '—'}</td><td class="num">${pct(c.mastery_pct)}</td><td class="num">${a ? pct(a.present_pct) : '—'}</td></tr>`; }).join('')}</tbody></table></div>` : empty('Belum ada data.', 'table')}</section>
    <section class="card"><h3>Beban mengajar guru</h3>${d.teaching_load.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Guru</th><th class="num">JP/minggu</th><th class="num">Kelas</th><th class="num">Mapel</th><th class="num">Wali kelas</th><th class="num">Nilai terverifikasi</th></tr></thead><tbody>${d.teaching_load.map((g) => `<tr><td>${esc(g.teacher_name)}</td><td class="num">${g.weekly_periods}</td><td class="num">${g.classes}</td><td class="num">${g.subjects}</td><td class="num">${g.homeroom || '—'}</td><td class="num">${g.sheets_verified}/${g.assignments}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada penugasan.', 'users')}</section></div>`;
  const brand = brandColor(); const gold = goldColor(); const grid = { color: 'rgba(148,163,184,.25)' };
  if (d.by_subject.length) renderChart($('#am-subject', el), { type: 'bar', data: { labels: d.by_subject.map((s) => s.name), datasets: [{ label: 'Tuntas (%)', data: d.by_subject.map((s) => s.mastery_pct), backgroundColor: brand, borderRadius: 4, maxBarThickness: 26 }] },
    options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${pct(c.raw)} · rata-rata ${d.by_subject[c.dataIndex].average}` } } }, scales: { x: { min: 0, max: 100, grid }, y: { grid: { display: false } } } } });
  if (t.students_scored) renderChart($('#am-dist', el), { type: 'bar', data: { labels: d.distribution.map((x) => x.label), datasets: [{ label: 'Jumlah nilai', data: d.distribution.map((x) => x.count), backgroundColor: brand, borderRadius: 4, maxBarThickness: 44 }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 }, grid }, x: { grid: { display: false } } } } });
  const weeks = [...new Set([...d.attendance.student_weeks.map((w) => String(w.week_start).slice(0, 10)), ...d.attendance.teacher_weeks.map((w) => String(w.week_start).slice(0, 10))])].sort();
  if (weeks.length) renderChart($('#am-att', el), { type: 'line', data: { labels: weeks.map((w) => `Mg ${fmtDate(w)}`), datasets: [
    { label: 'Murid hadir (%)', data: weeks.map((w) => d.attendance.student_weeks.find((x) => String(x.week_start).slice(0, 10) === w)?.present_pct ?? null), borderColor: brand, backgroundColor: brand, borderWidth: 2, pointRadius: 4, spanGaps: true },
    { label: 'Guru hadir (%)', data: weeks.map((w) => d.attendance.teacher_weeks.find((x) => String(x.week_start).slice(0, 10) === w)?.present_pct ?? null), borderColor: gold, backgroundColor: gold, borderWidth: 2, pointRadius: 4, pointStyle: 'rectRot', spanGaps: true }] },
    options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } }, scales: { y: { min: 0, max: 100, grid }, x: { grid: { display: false } } } } });
  const sel = $('#am-period', el); if (sel) sel.onchange = (e) => academicMonitorPage(el, Number(e.target.value));
  icons();
}

