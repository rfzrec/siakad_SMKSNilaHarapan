import { api, state } from './api.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const icons = () => window.lucide && window.lucide.createIcons();
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const icon = (name, cls = '') => `<i data-lucide="${name}" class="${cls}"></i>`;

export function paragraphs(text) {
  return String(text || '').split(/\n{2,}/).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}
export const isPlaceholder = (t) => /\[Belum dilengkapi\]|\[belum dilengkapi\]/.test(t || '');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
export function fmtDate(v) {
  if (!v) return '—';
  const [d] = String(v).split(' ');
  const [y, m, dd] = d.split('-');
  return `${Number(dd)} ${MONTHS[Number(m) - 1]} ${y}`;
}
export const fmtDateTime = (v) => (v ? `${fmtDate(v)}, ${String(v).slice(11, 16)}` : '—');

// [label, varian, ikon] — status selalu ditampilkan dengan teks + ikon, bukan warna saja.
export const LABELS = {
  submission: { draft: ['Draf', 'neutral', 'file-pen'], submitted: ['Diajukan', 'info', 'send'], needs_revision: ['Perlu Perbaikan', 'bad', 'alert-triangle'], complete: ['Lengkap Administratif', 'ok', 'check-circle'], cancelled: ['Dibatalkan', 'neutral', 'x-circle'] },
  selection: { not_processed: ['Belum Diproses', 'neutral', 'circle-dashed'], in_process: ['Dalam Proses', 'info', 'loader'], pending_decision: ['Menunggu Penetapan', 'warn', 'hourglass'], accepted: ['Diterima', 'ok', 'award'], rejected: ['Tidak Diterima', 'bad', 'x-circle'], waitlist: ['Daftar Tunggu', 'warn', 'list-ordered'] },
  rereg: { not_open: ['Belum Dibuka', 'neutral', 'lock'], awaiting_confirmation: ['Menunggu Konfirmasi', 'warn', 'hand'], in_process: ['Dalam Proses', 'info', 'loader'], awaiting_verification: ['Menunggu Verifikasi', 'warn', 'clock'], needs_revision: ['Perlu Perbaikan', 'bad', 'alert-triangle'], completed: ['Selesai', 'ok', 'check-circle'], withdrawn: ['Tidak Dilanjutkan', 'neutral', 'log-out'] },
  integration: { not_processed: ['Belum Diproses', 'neutral', 'circle-dashed'], ready: ['Siap Diproses', 'info', 'database'], in_process: ['Dalam Proses', 'info', 'loader'], success: ['Berhasil', 'ok', 'check-circle'], failed: ['Gagal', 'bad', 'x-circle'], needs_review: ['Perlu Pemeriksaan', 'warn', 'search'] },
  doc: { not_uploaded: ['Belum Diunggah', 'neutral', 'upload'], pending: ['Menunggu Verifikasi', 'warn', 'clock'], verified: ['Terverifikasi', 'ok', 'check-circle'], needs_revision: ['Perlu Perbaikan', 'bad', 'alert-triangle'], rejected: ['Ditolak', 'bad', 'x-circle'] },
  period: { draft: ['Draf', 'neutral', 'file-pen'], scheduled: ['Terjadwal', 'info', 'calendar'], active: ['Aktif', 'ok', 'radio'], closed: ['Ditutup', 'warn', 'lock'], archived: ['Diarsipkan', 'neutral', 'archive'] },
  content: { draft: ['Draf', 'neutral', 'file-pen'], published: ['Terbit', 'ok', 'globe'], archived: ['Arsip', 'neutral', 'archive'] },
  approval: { submitted: ['Menunggu Persetujuan', 'warn', 'hourglass'], approved: ['Disetujui', 'info', 'check'], rejected: ['Dikembalikan', 'bad', 'undo-2'], published: ['Dipublikasikan', 'ok', 'megaphone'] },
  active: { 1: ['Aktif', 'ok', 'check-circle'], 0: ['Nonaktif', 'neutral', 'ban'] },
  proposed: { accepted: ['Usulan: Diterima', 'info', 'award'], rejected: ['Usulan: Tidak Diterima', 'info', 'x-circle'], waitlist: ['Usulan: Daftar Tunggu', 'info', 'list-ordered'] },
};
export const STAGE_LABEL = { registration: 'Pendaftaran', verification: 'Verifikasi', selection: 'Seleksi', announcement: 'Pengumuman', re_registration: 'Daftar Ulang' };
export const label = (group, v) => (LABELS[group][v] || [v || '—'])[0];
export function badge(group, v, testid) {
  const [text, kind, ic] = LABELS[group][v] || [v || '—', 'neutral', 'circle'];
  return `<span class="badge b-${kind}" ${testid ? `data-testid="${testid}"` : ''}>${icon(ic)} ${esc(text)}</span>`;
}
export const options = (group) => Object.entries(LABELS[group]).map(([value, [l]]) => ({ value, label: l }));

export function toast(message, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('data-testid', `toast-${type}`);
  el.innerHTML = `${icon(type === 'error' ? 'alert-circle' : 'check-circle')}<div>${esc(message)}</div>`;
  $('#toasts').appendChild(el);
  icons();
  setTimeout(() => el.remove(), 5000);
}

export const empty = (msg, ic = 'inbox') => `<div class="empty" data-testid="empty-state">${icon(ic)}<div>${esc(msg)}</div></div>`;
export const stat = (ic, k, v, testid) => `<div class="stat reveal" data-testid="${testid}"><div class="k">${icon(ic)} ${esc(k)}</div><div class="v${kpiIsText(v) ? ' is-text' : ''}">${esc(v ?? 0)}</div></div>`;

export async function withLoading(btn, fn) {
  if (btn.classList.contains('loading')) return;
  btn.classList.add('loading'); btn.disabled = true;
  try { return await fn(); } finally { btn.classList.remove('loading'); btn.disabled = false; }
}

// ===== Modal =====
export function openModal(title, body, testid = 'modal') {
  const d = $('#modal');
  d.setAttribute('data-testid', testid);
  d.innerHTML = `<div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close aria-label="Tutup" data-testid="modal-close-btn">${icon('x')}</button></div><div class="modal-body">${body}</div>`;
  d.querySelector('[data-close]').onclick = () => d.close();
  if (!d.open) d.showModal();
  icons();
  return d;
}

export function confirmDialog({ title, message, confirmText = 'Ya, lanjutkan', danger, notes, notesRequired }) {
  return new Promise((resolve) => {
    const d = openModal(title, `<p>${esc(message)}</p>
      ${notes ? `<div class="field"><label for="cd-notes">${esc(notes)}${notesRequired ? ' <span class="req">*</span>' : ''}</label><textarea id="cd-notes" class="input" data-testid="confirm-notes-input"></textarea><span class="err" id="cd-err"></span></div>` : ''}
      <div class="form-actions"><button class="btn btn-outline" data-act="no" data-testid="confirm-cancel-btn">Batal</button>
      <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="yes" data-testid="confirm-ok-btn">${esc(confirmText)}</button></div>`, 'confirm-dialog');
    let done = false;
    const finish = (v) => { if (!done) { done = true; d.close(); resolve(v); } };
    d.querySelector('[data-act=no]').onclick = () => finish(null);
    d.querySelector('[data-act=yes]').onclick = () => {
      const n = d.querySelector('#cd-notes');
      if (notesRequired && n && !n.value.trim()) { d.querySelector('#cd-err').textContent = 'Wajib diisi.'; return; }
      finish({ notes: n ? n.value.trim() : '' });
    };
    d.addEventListener('close', () => finish(null), { once: true });
  });
}

// ===== Form builder =====
function fieldHtml(f, v) {
  const id = `f-${f.name}`;
  const req = f.required ? ' <span class="req">*</span>' : '';
  const tid = `data-testid="field-${f.name.replace(/_/g, '-')}"`;
  const common = `id="${id}" name="${f.name}" class="input" ${f.required ? 'required' : ''} ${tid}`;
  let control;
  if (f.type === 'textarea') control = `<textarea ${common} rows="${f.rows || 5}">${esc(v)}</textarea>`;
  else if (f.type === 'select') control = `<select ${common}>${f.placeholder !== false ? `<option value="">${esc(f.placeholder || '— Pilih —')}</option>` : ''}${(f.options || []).map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(v ?? '') ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
  else if (f.type === 'checkbox') return `<div class="field ${f.full ? 'full' : ''}"><label class="check"><input type="checkbox" id="${id}" name="${f.name}" ${v ? 'checked' : ''} ${tid}> ${esc(f.label)}</label>${f.help ? `<span class="help">${esc(f.help)}</span>` : ''}</div>`;
  else if (f.type === 'checkboxes') control = `<div class="checks" ${tid}>${f.options.map((o) => `<label class="check"><input type="checkbox" name="${f.name}" value="${esc(o.value)}" ${(v || []).map(String).includes(String(o.value)) ? 'checked' : ''}> ${esc(o.label)}</label>`).join('')}</div>`;
  else if (f.type === 'image') control = `<input type="hidden" name="${f.name}" value="${esc(v)}"><div class="row"><input type="file" accept="image/png,image/jpeg,image/webp" data-image-for="${f.name}" class="input" ${tid}><span class="subtle" data-image-label="${f.name}">${v ? esc(v) : 'Belum ada gambar'}</span></div>`;
  else {
    // Input tanggal: batasi tahun 1900–2100 agar tahun lima digit tidak terkirim ke server.
    const min = f.min ?? (f.type === 'date' ? '1900-01-01' : undefined), max = f.max ?? (f.type === 'date' ? '2100-12-31' : undefined);
    control = `<input type="${f.type || 'text'}" ${common} value="${esc(v)}" ${min !== undefined ? `min="${min}"` : ''} ${max !== undefined ? `max="${max}"` : ''} ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : ''}>`;
  }
  return `<div class="field ${f.full || f.type === 'textarea' ? 'full' : ''}"><label for="${id}">${esc(f.label)}${req}</label>${control}${f.help ? `<span class="help">${esc(f.help)}</span>` : ''}<span class="err" data-err="${f.name}"></span></div>`;
}

export const formFields = (fields, values = {}) => `<div class="form-grid">${fields.map((f) => fieldHtml(f, values[f.name] ?? f.default ?? '')).join('')}</div>`;

export function readForm(form, fields) {
  const out = {};
  fields.forEach((f) => {
    if (f.type === 'checkbox') out[f.name] = form.querySelector(`[name="${f.name}"]`).checked;
    else if (f.type === 'checkboxes') out[f.name] = $$(`[name="${f.name}"]:checked`, form).map((i) => i.value);
    else out[f.name] = form.querySelector(`[name="${f.name}"]`).value.trim();
  });
  return out;
}

export function bindImageInputs(form) {
  $$('[data-image-for]', form).forEach((inp) => {
    inp.onchange = async () => {
      const name = inp.dataset.imageFor;
      const lbl = form.querySelector(`[data-image-label="${name}"]`);
      const fd = new FormData(); fd.append('file', inp.files[0]);
      lbl.textContent = 'Mengunggah...';
      try {
        const r = await api('/cms/uploads', { method: 'POST', form: fd });
        form.querySelector(`input[name="${name}"]`).value = r.data.path;
        lbl.textContent = r.data.path;
      } catch (e) { lbl.textContent = e.message; toast(e.message, 'error'); }
    };
  });
}

export function showErrors(form, err) {
  $$('.err', form).forEach((e) => { e.textContent = ''; });
  $$('[aria-invalid]', form).forEach((e) => e.removeAttribute('aria-invalid'));
  let box = form.querySelector('.form-error');
  if (!box) { box = document.createElement('div'); box.className = 'form-error'; box.setAttribute('data-testid', 'form-error'); box.setAttribute('role', 'alert'); form.prepend(box); }
  box.textContent = err.message;
  (Array.isArray(err.details) ? err.details : []).forEach((d) => {
    if (typeof d !== 'object') return;
    const slot = form.querySelector(`[data-err="${d.field.split('.')[0]}"]`);
    if (slot) { slot.textContent = d.message; const inp = form.querySelector(`[name="${d.field.split('.')[0]}"]`); if (inp) inp.setAttribute('aria-invalid', 'true'); }
  });
  if (Array.isArray(err.details) && typeof err.details[0] === 'string') box.textContent = `${err.message} (${err.details.join(', ')})`;
}
export const clearErrors = (form) => { const b = form.querySelector('.form-error'); if (b) b.remove(); $$('.err', form).forEach((e) => { e.textContent = ''; }); };

export function formDialog({ title, fields, values, submitText = 'Simpan', onSubmit, intro = '' }) {
  const d = openModal(title, `${intro}<form novalidate data-testid="dialog-form">${formFields(fields, values)}<div class="form-actions"><button type="button" class="btn btn-outline" data-cancel data-testid="dialog-cancel-btn">Batal</button><button class="btn btn-primary" type="submit" data-testid="dialog-submit-btn">${esc(submitText)}</button></div></form>`, 'form-dialog');
  const form = d.querySelector('form');
  bindImageInputs(form);
  d.querySelector('[data-cancel]').onclick = () => d.close();
  form.onsubmit = (e) => {
    e.preventDefault();
    withLoading(form.querySelector('[type=submit]'), async () => {
      try { await onSubmit(readForm(form, fields)); d.close(); } catch (err) { showErrors(form, err); }
    });
  };
  return d;
}

// ===== Tabel server-side: pencarian, filter, pagination, empty state =====
export function dataTable({ el, endpoint, columns, filters = [], search = true, testid = 'data-table', emptyText = 'Belum ada data.', pageSize = 10, extraParams = () => ({}) }) {
  const st = { page: 1, q: '', f: {} };
  el.innerHTML = `<div class="table-tools">${search ? `<div class="search">${icon('search')}<input class="input" type="search" placeholder="Cari..." data-testid="${testid}-search" aria-label="Cari"></div>` : ''}
    ${filters.map((f) => `<select class="input" data-filter="${f.name}" data-testid="${testid}-filter-${f.name.replace(/_/g, '-')}" aria-label="${esc(f.label)}"><option value="">${esc(f.label)}: Semua</option>${f.options.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('')}</select>`).join('')}</div>
    <div class="table-wrap"><table class="data" data-testid="${testid}"><thead><tr>${columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody></tbody></table></div>
    <div class="pager"><span data-info></span><div class="row"><button class="btn btn-outline btn-sm" data-prev data-testid="${testid}-prev">${icon('chevron-left')} Sebelumnya</button><button class="btn btn-outline btn-sm" data-next data-testid="${testid}-next">Berikutnya ${icon('chevron-right')}</button></div></div>`;
  const tbody = el.querySelector('tbody');
  let timer;
  async function load() {
    tbody.innerHTML = `<tr><td colspan="${columns.length}"><div class="skeleton"></div></td></tr>`;
    const params = new URLSearchParams({ page: st.page, page_size: pageSize, ...(st.q ? { q: st.q } : {}), ...Object.fromEntries(Object.entries({ ...st.f, ...extraParams() }).filter(([, v]) => v)) });
    try {
      const r = await api(`${endpoint}${endpoint.includes('?') ? '&' : '?'}${params}`);
      const rows = r.data || [];
      tbody.innerHTML = rows.length ? rows.map((row) => `<tr>${columns.map((c) => `<td>${c.render ? c.render(row) : esc(row[c.key] ?? '—')}</td>`).join('')}</tr>`).join('')
        : `<tr><td colspan="${columns.length}">${empty(emptyText)}</td></tr>`;
      const total = r.meta ? r.meta.total : rows.length;
      const pages = Math.max(1, Math.ceil(total / pageSize));
      el.querySelector('[data-info]').textContent = `Halaman ${st.page} dari ${pages} · ${total} data`;
      el.querySelector('[data-prev]').disabled = st.page <= 1;
      el.querySelector('[data-next]').disabled = st.page >= pages;
      icons();
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="${columns.length}"><div class="form-error">${esc(e.message)}</div></td></tr>`;
    }
  }
  const s = el.querySelector('input[type=search]');
  if (s) s.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { st.q = s.value.trim(); st.page = 1; load(); }, 300); };
  $$('[data-filter]', el).forEach((sel) => { sel.onchange = () => { st.f[sel.dataset.filter] = sel.value; st.page = 1; load(); }; });
  el.querySelector('[data-prev]').onclick = () => { st.page -= 1; load(); };
  el.querySelector('[data-next]').onclick = () => { st.page += 1; load(); };
  load();
  return { reload: load };
}

// ===== Komponen tambahan (revisi Nov 2026) =====
export const pageHead = (title, sub = '', actions = '', eyebrow = '') => `<div class="dash-head"><div>${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ''}<h1 data-testid="dashboard-title">${esc(title)}</h1>${sub ? `<p class="muted dash-sub">${sub}</p>` : ''}</div><div class="row no-print dash-actions">${actions}</div></div>`;
// Nilai berupa kalimat (mis. "Belum presensi", "07:30 · Matematika") memakai huruf biasa, bukan angka monospace besar.
const kpiIsText = (v) => typeof v === 'string' && /[A-Za-z]{2,}/.test(v.replace(/^Rp\s?/, ''));
export const kpi = (ic, label, value, hint = '', tone = '') => `<div class="kpi ${tone ? `kpi-${tone}` : ''}"><div class="kpi-icon">${icon(ic)}</div><div class="kpi-body"><span class="kpi-label">${esc(label)}</span><strong class="kpi-value${kpiIsText(value) ? ' is-text' : ''}">${esc(value ?? 0)}</strong>${hint ? `<span class="kpi-hint">${esc(hint)}</span>` : ''}</div></div>`;
export const chip = (text, tone = 'neutral', ic = '') => `<span class="badge b-${tone}">${ic ? icon(ic) : ''}${esc(text)}</span>`;
export const todayJakarta = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
// Warna grafik mengikuti token tema aktif (terang/gelap).
function chartPalette() {
  const css = getComputedStyle(document.documentElement);
  return { font: css.getPropertyValue('--font').trim() || 'sans-serif', color: css.getPropertyValue('--muted').trim() || '#475569', border: css.getPropertyValue('--border').trim() || '#e2e8f0' };
}
export function renderChart(canvas, config) {
  if (!canvas) return null;
  if (!window.Chart) { canvas.replaceWith(Object.assign(document.createElement('p'), { className: 'subtle', textContent: 'Grafik tidak dapat dimuat. Gunakan tabel di bawah.' })); return null; }
  const p = chartPalette();
  window.Chart.defaults.font.family = p.font;
  window.Chart.defaults.color = p.color;
  window.Chart.defaults.borderColor = p.border;
  return new window.Chart(canvas, config);
}
// Dipanggil saat tema berganti: perbarui warna sumbu, grid, dan legenda semua grafik yang tampil.
export function applyChartTheme() {
  if (!window.Chart) return;
  const p = chartPalette();
  window.Chart.defaults.color = p.color; window.Chart.defaults.borderColor = p.border;
  Object.values(window.Chart.instances || {}).forEach((c) => {
    try {
      Object.values(c.options.scales || {}).forEach((sc) => { if (sc.ticks) sc.ticks.color = p.color; if (sc.grid) sc.grid.color = p.border; if (sc.pointLabels) sc.pointLabels.color = p.color; if (sc.title) sc.title.color = p.color; });
      if (c.options.plugins?.legend?.labels) c.options.plugins.legend.labels.color = p.color;
      c.update('none');
    } catch { /* grafik yang sudah dilepas */ }
  });
}
// Ikon mata pada kolom kata sandi (tampil/sembunyi).
export function attachPasswordToggles(root) {
  root.querySelectorAll('input[type="password"]').forEach((input) => {
    if (input.dataset.toggleBound) return;
    input.dataset.toggleBound = '1';
    const wrap = document.createElement('div');
    wrap.className = 'input-affix';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'affix-btn'; btn.setAttribute('aria-label', 'Tampilkan kata sandi'); btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = icon('eye');
    btn.onclick = () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-label', show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi');
      btn.setAttribute('aria-pressed', String(show));
      btn.innerHTML = icon(show ? 'eye-off' : 'eye'); icons();
    };
    wrap.appendChild(btn);
  });
  icons();
}

// =====================================================================
// Perataan tabel otomatis (revisi UI v4)
// Kolom angka/nominal → kanan (angka tabular), kolom status (hanya chip/badge) → tengah, kolom aksi (hanya
// tombol) → kanan, teks → kiri. Kolom yang sudah diberi kelas (num/c/center/left/actions) tidak diubah.
// Berjalan otomatis untuk setiap tabel yang dirender, jadi semua halaman konsisten tanpa disunting satu per satu.
// =====================================================================
const NUM_RE = /^[-−+]?\s*(?:rp\.?\s*)?[\d.,]+(?:\s*(?:%|jp|jt|rb|hari|hr|mnt|menit|kb|mb|×|x|pertemuan|murid|siswa|kali))?(?:\s*\/\s*[\d.,]+(?:\s*%)?)?$/i;
function cellKind(td) {
  const text = td.textContent.replace(/\s+/g, ' ').trim();
  if (!text || text === '—' || text === '-') return td.querySelector('button, .btn, input, select') ? 'action' : 'empty';
  if (td.querySelector('input, select, textarea')) return 'input';
  const kids = [...td.children];
  if (kids.length && kids.every((k) => k.matches('.btn, button, a.btn, details, .row-actions')) && td.querySelectorAll('.btn, button').length) return 'action';
  if (kids.length && kids.every((k) => k.matches('.badge, .chip, .status-pill, br'))) return 'status';
  if (NUM_RE.test(text)) return 'num';
  return 'text';
}
export function alignTables(root = document) {
  root.querySelectorAll('table.data, table.slip-table').forEach((table) => {
    const body = [...(table.tBodies[0]?.rows || [])];
    const plain = (r) => ![...r.cells].some((c) => c.colSpan > 1);
    if (!table._colCls) {
      const head = table.tHead?.rows?.[table.tHead.rows.length - 1];
      const sample = body.filter(plain).slice(0, 60);
      if (!head || !sample.length || [...head.cells].some((c) => c.colSpan > 1)) return;
      const ths = [...head.cells];
      table._colCls = ths.map((th, i) => {
        if (/(num|c|center|left|actions)/.test(th.className)) return '';
        const kinds = new Set(sample.map((r) => r.cells[i]).filter(Boolean).map(cellKind).filter((k) => k !== 'empty'));
        if (kinds.size !== 1) return '';
        const k = [...kinds][0];
        const cls = k === 'num' ? 'num' : k === 'status' ? 'c' : k === 'action' ? 'actions' : '';
        if (cls) th.classList.add(cls);
        return cls;
      });
      [...(table.tFoot?.rows || [])].forEach((r) => { if (r.cells.length === ths.length) table._colCls.forEach((cls, i) => cls && r.cells[i]?.classList.add(cls)); });
    }
    if (!table._colCls.some(Boolean)) return;
    body.forEach((r) => {
      if (r._al || !plain(r) || r.cells.length !== table._colCls.length) return;
      r._al = true;
      table._colCls.forEach((cls, i) => cls && r.cells[i]?.classList.add(cls));
    });
  });
}
if (typeof MutationObserver !== 'undefined') {
  let alignRaf = 0;
  new MutationObserver(() => { if (!alignRaf) alignRaf = requestAnimationFrame(() => { alignRaf = 0; alignTables(document); }); })
    .observe(document.documentElement, { childList: true, subtree: true });
}

// =====================================================================
// Cetak dokumen (slip gaji, e-Rapor, surat, kartu kunjungan)
// Jendela cetak memuat stylesheet khusus kertas A4 (print.css) sehingga aturan responsif layar tidak ikut
// aktif di pratinjau cetak. Dialog cetak dibuka setelah font dan gambar selesai dimuat.
// =====================================================================
export function printDocument(title, html, { bodyClass = '', watermark = '' } = {}) {
  const w = window.open('', '_blank', 'width=960,height=1100');
  if (!w) { toast('Izinkan pop-up untuk mencetak dokumen.', 'error'); return null; }
  const fonts = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:ital,wght@0,400;0,500;0,600;0,700;1,400&family=IBM+Plex+Serif:wght@600;700&display=swap';
  w.document.write(`<!doctype html><html lang="id" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${fonts}"><link rel="stylesheet" href="/css/app.css"><link rel="stylesheet" href="/css/print.css"></head>
    <body class="print-body doc-print ${esc(bodyClass)}">${watermark ? `<div class="doc-watermark" aria-hidden="true">${esc(watermark)}</div>` : ''}<div class="print-toolbar no-print"><strong>${esc(title)}</strong><span>Gunakan ukuran kertas A4 · skala 100% · aktifkan "Grafik latar belakang" agar warna tabel ikut tercetak.</span></div>${html}</body></html>`);
  w.document.close();
  let printed = false;
  const go = () => { if (printed || w.closed) return; printed = true; try { w.focus(); w.print(); } catch { /* cetak manual */ } };
  const ready = async () => {
    try {
      const imgs = [...w.document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; }))).filter(Boolean);
      await Promise.race([Promise.all([w.document.fonts?.ready, ...imgs]), new Promise((r) => setTimeout(r, 2500))]);
    } catch { /* lanjut cetak */ }
    setTimeout(go, 150);
  };
  if (w.document.readyState === 'complete') ready(); else w.addEventListener('load', ready, { once: true });
  setTimeout(go, 4000);
  return w;
}

// =====================================================================
// Visual ringan tanpa pustaka (SVG/CSS) untuk ringkasan dashboard
// =====================================================================
// Donat: segments = [{ label, value, color }]. Tengah menampilkan nilai utama + keterangan.
export function donut(segments, { size = 132, stroke = 16, center = '', sub = '', label = 'Diagram' } = {}) {
  const total = segments.reduce((n, s) => n + Math.max(0, Number(s.value) || 0), 0);
  const r = (size - stroke) / 2; const c = 2 * Math.PI * r; let off = 0;
  const arcs = total ? segments.filter((s) => Number(s.value) > 0).map((s) => {
    const len = (Number(s.value) / total) * c; const gap = segments.length > 1 ? Math.min(2, len / 3) : 0;
    const el = `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${s.color}" stroke-width="${stroke}" stroke-dasharray="${Math.max(0, len - gap).toFixed(2)} ${(c - len + gap).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"><title>${esc(s.label)}: ${Number(s.value).toLocaleString('id-ID')}</title></circle>`;
    off += len; return el;
  }).join('') : '';
  const desc = segments.map((s) => `${s.label} ${Number(s.value || 0).toLocaleString('id-ID')}`).join(', ');
  return `<div class="donut" style="--size:${size}px"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${esc(label)}: ${esc(desc)}"><circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="var(--st-empty)" stroke-width="${stroke}"></circle><g transform="rotate(-90 ${size / 2} ${size / 2})">${arcs}</g></svg><div class="donut-c"><strong>${esc(center)}</strong>${sub ? `<span>${esc(sub)}</span>` : ''}</div></div>`;
}
export const legend = (segments) => `<ul class="viz-legend">${segments.map((s) => `<li><i style="background:${s.color}"></i><span>${esc(s.label)}</span><b>${Number(s.value || 0).toLocaleString('id-ID')}</b></li>`).join('')}</ul>`;
// Meter horizontal (0–100) dengan label.
export const meter = (pct, tone = '') => `<span class="meter ${tone ? `is-${tone}` : ''}" role="img" aria-label="${pct == null ? 'Belum ada data' : `${Math.round(pct)} persen`}"><span style="width:${pct == null ? 0 : Math.max(0, Math.min(100, pct))}%"></span></span>`;
// Garis tren mini (sparkline) SVG.
export function sparkline(values, { w = 120, h = 34, color = 'var(--g700)', label = 'Tren' } = {}) {
  const v = values.map((x) => Number(x) || 0); if (!v.length) return '';
  const max = Math.max(...v, 1); const min = Math.min(...v, 0); const span = max - min || 1;
  const pts = v.map((x, i) => [v.length === 1 ? w / 2 : (i / (v.length - 1)) * (w - 4) + 2, h - 3 - ((x - min) / span) * (h - 6)]);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const area = `${d} L${pts[pts.length - 1][0].toFixed(1)} ${h} L${pts[0][0].toFixed(1)} ${h} Z`;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}: ${v.join(', ')}"><path d="${area}" fill="${color}" opacity=".12"></path><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path><circle cx="${pts[pts.length - 1][0].toFixed(1)}" cy="${pts[pts.length - 1][1].toFixed(1)}" r="3" fill="${color}"></circle></svg>`;
}
// Bilah bertumpuk 100% (mis. komposisi status).
export const stackBar = (segments, label = 'Komposisi') => {
  const total = segments.reduce((n, s) => n + (Number(s.value) || 0), 0) || 1;
  return `<div class="stack-bar" role="img" aria-label="${esc(label)}: ${esc(segments.map((s) => `${s.label} ${s.value}`).join(', '))}">${segments.filter((s) => Number(s.value) > 0).map((s) => `<span style="flex:${Number(s.value) / total};background:${s.color}" title="${esc(s.label)}: ${Number(s.value).toLocaleString('id-ID')}"></span>`).join('') || '<span class="is-empty"></span>'}</div>`;
};
// Daftar batang horizontal: items = [{ label, value, hint }].
export function barList(items, { max, format = (n) => Number(n).toLocaleString('id-ID'), tone = '' } = {}) {
  const m = max || Math.max(1, ...items.map((x) => Number(x.value) || 0));
  return `<ul class="bar-list ${tone ? `is-${tone}` : ''}">${items.map((x) => `<li><div class="bl-row"><span class="bl-label">${esc(x.label)}</span><b>${esc(format(x.value))}</b></div><span class="bl-track"><span style="width:${Math.max(2, ((Number(x.value) || 0) / m) * 100)}%"></span></span>${x.hint ? `<small>${esc(x.hint)}</small>` : ''}</li>`).join('')}</ul>`;
}

// =====================================================================
// Roster mingguan interaktif (guru & murid) — jadwal resmi dari roster yang diterbitkan Operator.
// lessons = [{ day (1=Senin..7), starts_at, ends_at, title, subtitle, room, tone }]
// =====================================================================
export const DAY_LONG = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const ROSTER_TONES = 8;
export function rosterWidget(host, lessons, { todayDow, nowHm, emptyText = 'Roster belum diterbitkan Operator.', title = 'Roster mingguan', subtitleLabel = 'Guru' } = {}) {
  if (!host) return;
  const hm = (t) => String(t || '').slice(0, 5);
  const today = todayDow || ((new Date().getDay() + 6) % 7) + 1;
  const days = [1, 2, 3, 4, 5, 6].concat(lessons.some((l) => Number(l.day) === 7) ? [7] : []);
  const byDay = new Map(days.map((d) => [d, lessons.filter((l) => Number(l.day) === d).sort((a, b) => hm(a.starts_at).localeCompare(hm(b.starts_at)))]));
  const titles = [...new Set(lessons.map((l) => l.title))];
  const toneOf = (t) => (titles.indexOf(t) % ROSTER_TONES) + 1;
  let sel = byDay.get(today)?.length || !lessons.length ? today : days.find((d) => byDay.get(d).length) || today;
  if (!days.includes(sel)) sel = days[0];
  const now = nowHm || new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  const minT = lessons.length ? Math.min(...lessons.map((l) => toMin(hm(l.starts_at)))) : 420;
  const maxT = lessons.length ? Math.max(...lessons.map((l) => toMin(hm(l.ends_at)))) : 900;
  function toMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); }
  const span = Math.max(60, maxT - minT);
  const state = (l, d) => { if (d !== today) return ''; if (hm(l.ends_at) <= now) return 'is-past'; if (hm(l.starts_at) <= now) return 'is-now'; return 'is-next'; };
  const card = (l, d) => `<li class="rs-lesson tone-${toneOf(l.title)} ${state(l, d)}"><div class="rs-time"><b>${hm(l.starts_at)}</b><span>${hm(l.ends_at)}</span></div><div class="rs-body"><strong>${esc(l.title)}</strong><span>${icon(subtitleLabel === 'Guru' ? 'user-round' : 'users')} ${esc(l.subtitle || '—')}</span><span>${icon('map-pin')} ${esc(l.room ? `Ruang ${l.room}` : 'Ruang belum ditetapkan')}</span></div>${state(l, d) === 'is-now' ? '<em class="rs-live">Berlangsung</em>' : ''}</li>`;
  const render = () => {
    const list = byDay.get(sel) || [];
    const week = days.map((d) => { const n = byDay.get(d).length; return `<button type="button" role="tab" aria-selected="${d === sel}" class="rs-day ${d === sel ? 'is-active' : ''} ${d === today ? 'is-today' : ''}" data-day="${d}"><span>${DAY_LONG[d - 1].slice(0, 3)}</span><b>${n}</b><small>${n ? 'pelajaran' : 'libur'}</small></button>`; }).join('');
    const grid = `<div class="rs-grid" style="--rows:${Math.ceil(span / 15)}">${days.map((d) => `<div class="rs-col ${d === today ? 'is-today' : ''}"><div class="rs-col-head">${DAY_LONG[d - 1]}</div><div class="rs-col-body">${byDay.get(d).map((l) => { const top = ((toMin(hm(l.starts_at)) - minT) / span) * 100; const h = ((toMin(hm(l.ends_at)) - toMin(hm(l.starts_at))) / span) * 100; return `<button type="button" class="rs-block tone-${toneOf(l.title)} ${state(l, d)}" style="top:${top}%;height:${h}%" data-day="${d}" title="${esc(`${l.title} · ${hm(l.starts_at)}–${hm(l.ends_at)} · ${l.subtitle || ''} · ${l.room || ''}`)}"><b>${esc(l.title)}</b><span>${hm(l.starts_at)}–${hm(l.ends_at)}</span><span>${esc(l.room || '')}</span></button>`; }).join('')}</div></div>`).join('')}</div>`;
    host.innerHTML = `<div class="roster" data-view="${host.dataset.view || 'day'}">
      <div class="rs-head"><div><h3>${icon('calendar-range')} ${esc(title)}</h3><p class="subtle">Sumber: roster resmi yang diterbitkan Operator. Pilih hari untuk melihat ${subtitleLabel === 'Guru' ? 'guru pengajar' : 'kelas'}, jam, dan ruang.</p></div>
        <div class="segmented rs-view" role="tablist" aria-label="Tampilan roster"><button type="button" data-view="day" class="${(host.dataset.view || 'day') === 'day' ? 'active' : ''}">${icon('list')}Per hari</button><button type="button" data-view="week" class="${host.dataset.view === 'week' ? 'active' : ''}">${icon('calendar-days')}Sepekan</button></div></div>
      ${lessons.length ? `<div class="rs-week" role="tablist" aria-label="Pilih hari">${week}</div>
      <div class="rs-pane rs-pane-day">${list.length ? `<div class="rs-day-title"><strong>${DAY_LONG[sel - 1]}${sel === today ? ' · Hari ini' : ''}</strong><span>${list.length} pelajaran · ${hm(list[0].starts_at)}–${hm(list[list.length - 1].ends_at)}</span></div><ol class="rs-list">${list.map((l) => card(l, sel)).join('')}</ol>` : `<div class="rs-free">${icon('coffee')}<strong>Tidak ada pelajaran</strong><span>${DAY_LONG[sel - 1]} kosong pada roster yang berlaku.</span></div>`}</div>
      <div class="rs-pane rs-pane-week">${grid}</div>` : `<div class="rs-free">${icon('calendar-off')}<strong>Belum ada jadwal</strong><span>${esc(emptyText)}</span></div>`}</div>`;
    host.querySelectorAll('[data-day]').forEach((b) => { b.onclick = () => { sel = Number(b.dataset.day); if (b.classList.contains('rs-block')) host.dataset.view = 'day'; render(); }; });
    host.querySelectorAll('.rs-view [data-view]').forEach((b) => { b.onclick = () => { host.dataset.view = b.dataset.view; render(); }; });
    icons();
  };
  render();
}

// =====================================================================
// Foto profil akun (semua peran). Bila belum diunggah, tampil inisial nama.
// =====================================================================
export const initialsOf = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';
export const avatarSrc = (u) => (u && u.avatar_version ? `/api/auth/me/avatar?v=${encodeURIComponent(u.avatar_version)}` : '');
export const avatarInner = (u) => { const src = avatarSrc(u); return src ? `<img src="${src}" alt="" decoding="async">` : esc(initialsOf(u?.full_name)); };
// Sinkronkan semua tampilan foto profil di halaman (sidebar, kartu profil) setelah foto diganti.
export function refreshAvatars() {
  document.querySelectorAll('[data-avatar-self]').forEach((n) => { n.innerHTML = avatarInner(state.user); n.classList.toggle('has-photo', !!avatarSrc(state.user)); });
}
export function pickAvatar(onDone) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    if (f.size > 1024 * 1024) { toast('Ukuran foto maksimal 1 MB (JPG, PNG, atau WEBP).', 'error'); return; }
    const fd = new FormData(); fd.append('file', f);
    try {
      const r = await api('/auth/me/avatar', { method: 'POST', form: fd });
      if (state.user) state.user.avatar_version = r.avatar_version;
      refreshAvatars(); toast(r.message); if (onDone) onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  inp.click();
}

// Kartu statistik ringkas (dashboard semua peran): ikon, label, nilai, keterangan, nada warna, dan isi tambahan (meter/sparkline).
export function miniStat(ic, label, value, hint = '', { tone = '', extra = '', href = '', testid = '' } = {}) {
  const tag = href ? 'a' : 'div';
  const isText = typeof value === 'string' && /[A-Za-z]{2,}/.test(value.replace(/^Rp\s?/, ''));
  return `<${tag} class="mini-stat ${tone ? `tone-${tone}` : ''}" ${href ? `href="${esc(href)}"` : ''} ${testid ? `data-testid="${esc(testid)}"` : ''}><div class="ms-top"><span class="ms-label">${esc(label)}</span><span class="ms-ic">${icon(ic)}</span></div><strong class="ms-value${isText ? ' is-text' : ''}">${esc(value ?? '—')}</strong>${hint ? `<span class="ms-hint">${esc(hint)}</span>` : ''}${extra}</${tag}>`;
}
export const longDateJakarta = (d = new Date()) => new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
export const pctText = (n, digits = 1) => (n == null || !Number.isFinite(Number(n)) ? '—' : `${(Math.round(Number(n) * 10 ** digits) / 10 ** digits).toLocaleString('id-ID')}%`);
