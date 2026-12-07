// PKL/Prakerin berbasis kunjungan guru pembina (Kartu Kunjungan Prakerin digital).
import { api, state } from '../api.js';
import { esc, icon, icons, $, toast, empty, withLoading, confirmDialog, fmtDate, fmtDateTime, pageHead, kpi, chip, openModal, todayJakarta, formDialog } from '../ui.js';

const VS = { present: ['Hadir', 'ok'], absent: ['Tidak hadir (absen)', 'bad'], sick: ['Sakit', 'warn'], permission: ['Izin', 'info'] };
const VSTATUS = { submitted: ['Menunggu verifikasi', 'warn'], verified: ['Terverifikasi', 'ok'], returned: ['Dikembalikan', 'bad'] };
const vchip = (s) => chip(VSTATUS[s]?.[0] || s, VSTATUS[s]?.[1] || 'neutral');
const DAY = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const dayName = (d) => DAY[new Date(`${String(d).slice(0, 10)}T00:00:00`).getDay()];

function visitCardHtml(d, branding = state.branding || {}) {
  const v = d.visit; const hadir = d.students.filter((s) => s.status === 'present'); const absen = d.students.filter((s) => s.status !== 'present');
  return `<div class="print-sheet kartu-kunjungan"><header class="letterhead"><img src="${esc(branding.logo_path || '/assets/logo-sekolah.jpeg')}" alt=""><div><strong>YAYASAN PERGURUAN NILA HARAPAN</strong><strong>${esc(branding.school_name || 'SMK SWASTA NILA HARAPAN')}</strong><span>${esc(branding.address || 'Jl. Binjai Km 11,2 Mulyorejo, Kec. Sunggal, Kab. Deli Serdang')}</span></div></header>
    <h3 class="center">KARTU KUNJUNGAN PRAKERIN</h3>
    <dl class="kv"><dt>Hari, tanggal</dt><dd>${dayName(v.visit_date)}, ${fmtDate(v.visit_date)}</dd><dt>Instansi yang dikunjungi</dt><dd>${esc(v.industry_name)}${v.industry_address ? `<br>${esc(v.industry_address)}` : ''}</dd></dl>
    <h4>Siswa yang hadir</h4><ol>${hadir.map((s) => `<li>${esc(s.full_name)} · Kelas ${esc(s.class_name || '—')}</li>`).join('') || '<li>—</li>'}</ol>
    <h4>Siswa yang tidak hadir (absen)</h4><ol>${absen.map((s) => `<li>${esc(s.full_name)} · Kelas ${esc(s.class_name || '—')} · ${VS[s.status][0]}${s.notes ? ` (${esc(s.notes)})` : ''}</li>`).join('') || '<li>—</li>'}</ol>
    <h4>Masalah yang ditemui pembimbing dari sekolah</h4><p>${esc(v.problems || '—')}</p>
    <h4>Saran-saran dari instansi</h4><p>${esc(v.industry_suggestions || '—')}</p>
    <div class="signatures"><div><span>Diketahui oleh,<br>Pembimbing Instansi</span><strong>${esc(v.industry_mentor_name || '(...........................)')}</strong></div><div><span>Sunggal, ${fmtDate(v.visit_date)}<br>Pembimbing Sekolah</span><strong>${esc(v.teacher_name)}</strong></div></div>
    <p class="subtle">Status digital: ${VSTATUS[v.status]?.[0] || v.status}${v.verifier_name ? ` oleh ${esc(v.verifier_name)} (${fmtDateTime(v.verified_at)})` : ''}</p></div>`;
}
function printHtml(title, html) {
  // Jendela cetak dibuat dari asal yang sama; skrip inline tidak dipakai agar tetap sesuai CSP.
  const w = window.open('', '_blank', 'width=900,height=1000');
  if (!w) { toast('Izinkan pop-up untuk mencetak dokumen.', 'error'); return; }
  w.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(title)}</title><link rel="stylesheet" href="/css/app.css"></head><body class="print-body">${html}</body></html>`);
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch { /* pengguna dapat mencetak manual */ } }, 600);
}
async function showVisit(id, { onReview } = {}) {
  const d = (await api(`/pkl/visits/${id}`)).data;
  const dlg = openModal(`Kartu Kunjungan · ${d.visit.industry_name}`, `${visitCardHtml(d)}
    ${d.visit.has_evidence ? `<p class="mt"><a class="btn btn-outline btn-sm" href="/api/pkl/visits/${id}/evidence" target="_blank" rel="noopener">${icon('image')} Lihat bukti kunjungan</a></p>` : ''}
    ${d.visit.review_notes ? `<div class="notice warn mt">${icon('message-square-warning')}<span>${esc(d.visit.review_notes)}</span></div>` : ''}
    <div class="form-actions"><button class="btn btn-outline" data-print>${icon('printer')} Cetak kartu</button>${onReview && d.visit.status === 'submitted' ? `<button class="btn btn-danger" data-rv="return">${icon('undo-2')} Kembalikan</button><button class="btn btn-primary" data-rv="verify">${icon('badge-check')} Verifikasi</button>` : ''}</div>`);
  dlg.classList.add('modal-wide');
  dlg.querySelector('[data-print]').onclick = () => printHtml('Kartu Kunjungan Prakerin', visitCardHtml(d));
  dlg.querySelectorAll('[data-rv]').forEach((b) => { b.onclick = async () => { const v = b.dataset.rv === 'verify'; const res = await confirmDialog({ title: v ? 'Verifikasi kunjungan?' : 'Kembalikan kunjungan?', message: v ? 'Kehadiran murid dari kunjungan ini menjadi catatan resmi dan murid menerima notifikasi.' : 'Guru pembina menerima catatan untuk memperbaiki kartu kunjungan.', confirmText: v ? 'Verifikasi' : 'Kembalikan', danger: !v, notes: v ? 'Catatan (opsional)' : 'Alasan pengembalian', notesRequired: !v }); if (!res) return; try { const r = await api(`/pkl/visits/${id}/review`, { method: 'POST', body: { action: v ? 'verify' : 'return', notes: res.notes } }); toast(r.message); dlg.close(); onReview(); } catch (err) { toast(err.message, 'error'); } }; });
  icons();
}

// =====================================================================
// GURU PEMBINA · Kunjungan PKL
// =====================================================================
export async function teacherPklPage(el) {
  const d = (await api('/pkl/mine')).data;
  const active = d.placements.filter((p) => p.status === 'active');
  const industries = [...new Map(d.placements.map((p) => [Number(p.industry_id), { id: Number(p.industry_id), name: p.industry_name, address: p.industry_address, contact: p.contact_name, phone: p.contact_phone }])).values()];
  el.innerHTML = `${pageHead('Kunjungan PKL', 'Catat setiap kunjungan ke instansi sebagai Kartu Kunjungan Prakerin digital: murid hadir/tidak hadir, masalah yang ditemui, dan saran instansi. Operator memverifikasi sebelum kehadiran menjadi catatan resmi.', `<button class="btn btn-primary" id="new-visit" ${active.length ? '' : 'disabled'}>${icon('clipboard-plus')} Catat kunjungan</button>`, 'Guru pembina')}
    <div class="kpi-grid mb">${kpi('users', 'Murid bimbingan aktif', active.length)}${kpi('building-2', 'Instansi', industries.length)}${kpi('clipboard-check', 'Kunjungan tercatat', d.visits.length)}${kpi('hourglass', 'Menunggu verifikasi', d.visits.filter((v) => v.status === 'submitted').length, '', 'warn')}</div>
    <div class="grid g-2 mb">${industries.map((i) => { const list = d.placements.filter((p) => Number(p.industry_id) === i.id); return `<div class="card industry-card"><div class="row between"><h3>${icon('building-2')} ${esc(i.name)}</h3>${chip(`${list.filter((p) => p.status === 'active').length} aktif`, 'info')}</div><p class="subtle">${esc(i.address || 'Alamat belum diisi')}${i.contact ? ` · ${esc(i.contact)} ${esc(i.phone || '')}` : ''}</p><ul class="plain-list">${list.map((p) => `<li><span>${esc(p.student_name)} <span class="subtle">· ${esc(p.class_name || '')}</span></span><span class="subtle">${fmtDate(p.starts_on)} – ${fmtDate(p.ends_on)}</span></li>`).join('')}</ul></div>`; }).join('') || `<div class="card">${empty('Belum ada murid PKL yang ditugaskan kepada Anda. Operator menetapkan penempatan PKL dan guru pembina.', 'briefcase-business')}</div>`}</div>
    <div class="card"><h3>Riwayat kunjungan</h3>${d.visits.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Tanggal</th><th>Instansi</th><th>Kehadiran</th><th>Status</th><th></th></tr></thead><tbody>${d.visits.map((v) => `<tr><td>${dayName(v.visit_date)}, ${fmtDate(v.visit_date)}</td><td>${esc(v.industry_name)}</td><td>${v.present_count}/${v.student_count} hadir</td><td>${vchip(v.status)}${v.review_notes ? `<div class="subtle">${esc(v.review_notes)}</div>` : ''}</td><td><div class="row"><button class="btn btn-outline btn-sm" data-view="${Number(v.id)}">${icon('eye')} Kartu</button>${v.status === 'returned' ? `<button class="btn btn-primary btn-sm" data-fix="${Number(v.id)}">${icon('pencil')} Perbaiki</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada kunjungan tercatat.', 'clipboard-list')}</div>`;
  const openForm = async (existing) => {
    let detail = null; if (existing) detail = (await api(`/pkl/visits/${existing}`)).data;
    const dlg = openModal(existing ? 'Perbaiki kartu kunjungan' : 'Kartu Kunjungan Prakerin (digital)', `<form id="visit-form" class="visit-form">
      <div class="form-grid"><label class="field"><span>Instansi yang dikunjungi</span><select class="input" name="industry_id" required ${existing ? 'disabled' : ''}>${industries.map((i) => `<option value="${i.id}" ${detail && Number(detail.visit.industry_id) === i.id ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Tanggal kunjungan</span><input class="input" type="date" name="visit_date" max="${todayJakarta()}" value="${detail ? String(detail.visit.visit_date).slice(0, 10) : todayJakarta()}" required></label></div>
      <div id="visit-students" class="mt"></div>
      <div class="form-grid mt"><label class="field full"><span>Masalah yang ditemui pembimbing dari sekolah</span><textarea class="input" name="problems" rows="3" maxlength="4000">${esc(detail?.visit.problems || '')}</textarea></label>
      <label class="field full"><span>Saran-saran dari instansi</span><textarea class="input" name="industry_suggestions" rows="3" maxlength="4000">${esc(detail?.visit.industry_suggestions || '')}</textarea></label>
      <label class="field"><span>Nama pembimbing instansi (yang mengetahui)</span><input class="input" name="industry_mentor_name" maxlength="150" value="${esc(detail?.visit.industry_mentor_name || '')}"></label>
      <label class="field"><span>Bukti kunjungan (foto/scan kartu bertanda tangan, opsional)</span><input class="input" type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf"></label></div>
      <div class="form-actions"><button type="button" class="btn btn-outline" data-close-form>Batal</button><button class="btn btn-primary" type="submit">${icon('send')} Simpan & kirim ke Operator</button></div></form>`);
    dlg.classList.add('modal-wide');
    const f = dlg.querySelector('form');
    const drawStudents = () => {
      const iid = Number(f.industry_id.value); const date = f.visit_date.value;
      const list = d.placements.filter((p) => Number(p.industry_id) === iid && ['active', 'completed'].includes(p.status) && String(p.starts_on).slice(0, 10) <= date && String(p.ends_on).slice(0, 10) >= date);
      $('#visit-students', dlg).innerHTML = list.length ? `<div class="table-wrap"><table class="data compact"><thead><tr><th>Murid</th><th>Kelas</th><th>Kehadiran</th><th>Keterangan</th></tr></thead><tbody>${list.map((p) => { const prev = detail?.students.find((s) => Number(s.placement_id) === Number(p.id)); return `<tr><td>${esc(p.student_name)}</td><td>${esc(p.class_name || '—')}</td><td><div class="radio-pills">${Object.entries(VS).map(([k, [l]]) => `<label><input type="radio" name="st-${Number(p.id)}" value="${k}" ${(prev ? prev.status : 'present') === k ? 'checked' : ''}><span>${l.replace(' (absen)', '')}</span></label>`).join('')}</div></td><td><input class="input" data-note="${Number(p.id)}" maxlength="500" value="${esc(prev?.notes || '')}" placeholder="Opsional"></td></tr>`; }).join('')}</tbody></table></div>`
        : `<div class="notice warn">${icon('alert-triangle')}<span>Tidak ada murid bimbingan yang PKL di instansi ini pada tanggal tersebut.</span></div>`;
      f.dataset.placements = JSON.stringify(list.map((p) => Number(p.id)));
    };
    f.industry_id.onchange = drawStudents; f.visit_date.onchange = drawStudents; drawStudents();
    dlg.querySelector('[data-close-form]').onclick = () => dlg.close();
    f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => {
      const ids = JSON.parse(f.dataset.placements || '[]'); if (!ids.length) { toast('Tidak ada murid untuk dicatat.', 'error'); return; }
      const fd = new FormData();
      fd.append('industry_id', existing ? String(detail.visit.industry_id) : f.industry_id.value); fd.append('visit_date', f.visit_date.value);
      fd.append('problems', f.problems.value); fd.append('industry_suggestions', f.industry_suggestions.value); fd.append('industry_mentor_name', f.industry_mentor_name.value);
      fd.append('students', JSON.stringify(ids.map((id) => ({ placement_id: id, status: f.querySelector(`[name="st-${id}"]:checked`)?.value || 'present', notes: f.querySelector(`[data-note="${id}"]`).value }))));
      if (f.file.files[0]) fd.append('file', f.file.files[0]);
      try { const r = await api(existing ? `/pkl/visits/${existing}` : '/pkl/visits', { method: existing ? 'PUT' : 'POST', form: fd }); toast(r.message); dlg.close(); teacherPklPage(el); } catch (err) { toast(err.message, 'error'); }
    }); };
    icons();
  };
  const nv = $('#new-visit', el); if (nv) nv.onclick = () => openForm(null);
  el.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => showVisit(Number(b.dataset.view)).catch((err) => toast(err.message, 'error')); });
  el.querySelectorAll('[data-fix]').forEach((b) => { b.onclick = () => openForm(Number(b.dataset.fix)).catch((err) => toast(err.message, 'error')); });
  icons();
}

// =====================================================================
// OPERATOR · PKL & Prakerin
// =====================================================================
export async function operatorPklPage(el) {
  const params = new URLSearchParams(location.search);
  let tab = params.get('tab') || 'kunjungan';
  el.innerHTML = `${pageHead('PKL & Prakerin', 'Kelola instansi, penempatan murid beserta guru pembina, cetak surat permohonan/pengantar, dan verifikasi kartu kunjungan guru pembina.', '', 'Operator · PKL')}
    <div class="tabs" id="pkl-tabs">${[['kunjungan', 'Verifikasi Kunjungan', 'clipboard-check'], ['penempatan', 'Penempatan Murid', 'users'], ['instansi', 'Instansi PKL', 'building-2']].map(([k, l, ic]) => `<button data-t="${k}" class="${k === tab ? 'active' : ''}">${icon(ic)} ${l}</button>`).join('')}</div><div id="pkl-body"></div>`;
  const body = $('#pkl-body', el);
  const show = async () => {
    body.innerHTML = '<div class="skeleton"></div>';
    if (tab === 'kunjungan') {
      const rows = (await api('/pkl/visits')).data;
      body.innerHTML = `<div class="kpi-grid mb">${kpi('hourglass', 'Menunggu verifikasi', rows.filter((r) => r.status === 'submitted').length, '', 'warn')}${kpi('badge-check', 'Terverifikasi', rows.filter((r) => r.status === 'verified').length, '', 'ok')}${kpi('undo-2', 'Dikembalikan', rows.filter((r) => r.status === 'returned').length, '', 'bad')}</div>
        ${rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Tanggal</th><th>Instansi</th><th>Guru pembina</th><th>Kehadiran</th><th>Masalah</th><th>Status</th><th></th></tr></thead><tbody>${rows.map((v) => `<tr><td>${fmtDate(v.visit_date)}</td><td>${esc(v.industry_name)}</td><td>${esc(v.teacher_name)}</td><td>${v.present_count}/${v.student_count}</td><td class="desc-cell">${esc(v.problems || '—')}</td><td>${vchip(v.status)}</td><td><button class="btn btn-outline btn-sm" data-visit="${Number(v.id)}">${icon('eye')} Periksa</button></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada kunjungan PKL.', 'clipboard-list')}`;
      body.querySelectorAll('[data-visit]').forEach((b) => { b.onclick = () => showVisit(Number(b.dataset.visit), { onReview: show }).catch((err) => toast(err.message, 'error')); });
      if (Number(params.get('visit'))) { showVisit(Number(params.get('visit')), { onReview: show }).catch(() => {}); params.delete('visit'); }
    } else if (tab === 'instansi') {
      const rows = (await api('/pkl/industries')).data;
      const fields = [{ name: 'name', label: 'Nama instansi', required: true, full: true }, { name: 'business_field', label: 'Bidang usaha' }, { name: 'city', label: 'Kota/Kabupaten' }, { name: 'address', label: 'Alamat', type: 'textarea', rows: 2 }, { name: 'contact_name', label: 'Pembimbing/kontak instansi' }, { name: 'contact_phone', label: 'Telepon' }, { name: 'is_active', label: 'Aktif menerima PKL', type: 'checkbox', default: true }];
      body.innerHTML = `<div class="row between mb"><p class="subtle">Instansi mitra tempat murid melaksanakan PKL.</p><button class="btn btn-primary" id="ind-new">${icon('plus')} Tambah instansi</button></div>${rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Instansi</th><th>Alamat</th><th>Kontak</th><th>PKL aktif</th><th>Status</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td><strong>${esc(r.name)}</strong><div class="subtle">${esc(r.business_field || '')}</div></td><td>${esc(r.address || '—')}</td><td>${esc(r.contact_name || '—')}<div class="subtle">${esc(r.contact_phone || '')}</div></td><td>${r.active_placements}</td><td>${r.is_active ? chip('Aktif', 'ok') : chip('Nonaktif', 'neutral')}</td><td><button class="btn btn-outline btn-sm" data-ind="${Number(r.id)}">${icon('pencil')}</button></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada instansi PKL.', 'building-2')}`;
      const save = (id) => async (v) => { const r = await api(`/pkl/industries${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', body: { ...v, is_active: !!v.is_active } }); toast(r.message); show(); };
      $('#ind-new', body).onclick = () => formDialog({ title: 'Tambah instansi PKL', fields, onSubmit: save(null) });
      body.querySelectorAll('[data-ind]').forEach((b) => { b.onclick = () => { const r = rows.find((x) => Number(x.id) === Number(b.dataset.ind)); formDialog({ title: `Ubah instansi · ${r.name}`, fields, values: r, onSubmit: save(r.id) }); }; });
    } else {
      const [rows, opts] = await Promise.all([api('/pkl/placements').then((r) => r.data), api('/pkl/options').then((r) => r.data)]);
      body.innerHTML = `<div class="row between mb"><p class="subtle">Tetapkan murid ke instansi dan guru pembina. Guru pembina dan murid menerima notifikasi.</p><button class="btn btn-primary" id="pl-new" ${opts.industries.length ? '' : 'disabled'}>${icon('user-plus')} Tetapkan penempatan</button></div>
        ${rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Murid</th><th>Instansi</th><th>Guru pembina</th><th>Periode</th><th>Kunjungan</th><th>Status</th><th></th></tr></thead><tbody>${rows.map((p) => `<tr><td>${esc(p.student_name)}<div class="subtle">${esc(p.student_number)} · ${esc(p.class_name || '')}</div></td><td>${esc(p.industry_name)}</td><td>${esc(p.teacher_name)}</td><td>${fmtDate(p.starts_on)} – ${fmtDate(p.ends_on)}${p.letter_number ? `<div class="subtle mono">${esc(p.letter_number)}</div>` : ''}</td><td>${p.present_visits}/${p.verified_visits} hadir</td><td>${chip({ active: 'Aktif', completed: 'Selesai', withdrawn: 'Ditarik' }[p.status], { active: 'ok', completed: 'info', withdrawn: 'neutral' }[p.status])}</td><td><div class="row"><button class="btn btn-outline btn-sm" data-letter="${Number(p.id)}" title="Cetak surat">${icon('printer')}</button><button class="btn btn-outline btn-sm" data-pl="${Number(p.id)}">${icon('pencil')}</button></div></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada penempatan PKL.', 'users')}`;
      const pn = $('#pl-new', body); if (pn) pn.onclick = () => {
        const dlg = openModal('Tetapkan penempatan PKL', `<form id="pl-form"><div class="form-grid"><label class="field"><span>Instansi</span><select class="input" name="industry_id" required>${opts.industries.map((i) => `<option value="${Number(i.id)}">${esc(i.name)}</option>`).join('')}</select></label><label class="field"><span>Guru pembina</span><select class="input" name="supervising_teacher_id" required>${opts.teachers.map((t) => `<option value="${Number(t.id)}">${esc(t.full_name)}</option>`).join('')}</select></label>
          <label class="field"><span>Mulai</span><input class="input" type="date" name="starts_on" required></label><label class="field"><span>Selesai</span><input class="input" type="date" name="ends_on" required></label><label class="field"><span>Pembimbing instansi</span><input class="input" name="industry_mentor_name" maxlength="150"></label><label class="field"><span>Nomor surat permohonan</span><input class="input" name="letter_number" maxlength="120" placeholder="4188/SMK-YNHS/S.6/06/2026"></label></div>
          <div class="field mt"><label>Murid (pilih satu atau lebih)</label><input class="input mb" id="pl-search" placeholder="Cari nama/kelas"><div class="check-list" id="pl-students">${opts.students.map((s) => `<label class="check" data-text="${esc(`${s.full_name} ${s.class_name || ''} ${s.student_number}`.toLowerCase())}"><input type="checkbox" value="${Number(s.id)}"> ${esc(s.full_name)} <span class="subtle">· ${esc(s.class_name || 'Belum ada kelas')}</span></label>`).join('')}</div></div>
          <div class="form-actions"><button class="btn btn-primary">${icon('save')} Simpan penempatan</button></div></form>`);
        const f = dlg.querySelector('form');
        dlg.querySelector('#pl-search').oninput = (e) => { const q = e.target.value.toLowerCase(); dlg.querySelectorAll('[data-text]').forEach((l) => { l.hidden = !l.dataset.text.includes(q); }); };
        f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('button'), async () => { const ids = [...dlg.querySelectorAll('#pl-students input:checked')].map((i) => Number(i.value)); if (!ids.length) { toast('Pilih minimal satu murid.', 'error'); return; } try { const r = await api('/pkl/placements', { method: 'POST', body: { student_record_ids: ids, industry_id: Number(f.industry_id.value), supervising_teacher_id: Number(f.supervising_teacher_id.value), starts_on: f.starts_on.value, ends_on: f.ends_on.value, industry_mentor_name: f.industry_mentor_name.value, letter_number: f.letter_number.value } }); toast(r.message); dlg.close(); show(); } catch (err) { toast(err.message, 'error'); } }); };
      };
      body.querySelectorAll('[data-pl]').forEach((b) => { b.onclick = () => { const p = rows.find((x) => Number(x.id) === Number(b.dataset.pl)); formDialog({ title: `Ubah penempatan · ${p.student_name}`, fields: [{ name: 'status', label: 'Status', type: 'select', placeholder: false, options: [{ value: 'active', label: 'Aktif' }, { value: 'completed', label: 'Selesai' }, { value: 'withdrawn', label: 'Ditarik' }] }, { name: 'ends_on', label: 'Tanggal selesai', type: 'date', required: true }, { name: 'industry_mentor_name', label: 'Pembimbing instansi' }, { name: 'letter_number', label: 'Nomor surat' }, { name: 'notes', label: 'Catatan', type: 'textarea', rows: 2 }], values: { ...p, ends_on: String(p.ends_on).slice(0, 10) }, onSubmit: async (v) => { const r = await api(`/pkl/placements/${p.id}`, { method: 'PUT', body: v }); toast(r.message); show(); } }); }; });
      body.querySelectorAll('[data-letter]').forEach((b) => { b.onclick = () => withLoading(b, async () => { try { const L = (await api(`/pkl/placements/${b.dataset.letter}/letter`)).data; printHtml('Surat Permohonan Prakerin', letterHtml(L)); } catch (err) { toast(err.message, 'error'); } }); });
    }
    icons();
  };
  $('#pkl-tabs', el).querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { tab = b.dataset.t; $('#pkl-tabs', el).querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); show(); }; });
  await show();
}

function letterHtml(L) {
  const p = L.placement; const b = L.branding || {};
  const today = fmtDate(todayJakarta());
  return `<div class="print-sheet surat"><header class="letterhead"><img src="${esc(b.logo_path || '/assets/logo-sekolah.jpeg')}" alt=""><div><strong>YAYASAN NILA HARAPAN SUNGGAL</strong><strong>${esc(b.school_name || 'SMK SWASTA NILA HARAPAN')}</strong><span>${esc(b.address || '')}${b.phone ? ` · Telp ${esc(b.phone)}` : ''}</span></div></header>
    <table class="letter-meta"><tr><td>Nomor</td><td>: ${esc(p.letter_number || '........................')}</td></tr><tr><td>Lamp</td><td>: -</td></tr><tr><td>Hal</td><td>: Surat Permohonan Praktek Kerja Industri (Prakerin)</td></tr></table>
    <p>Kepada Yth.<br><strong>Bapak/Ibu Pimpinan ${esc(p.industry_name)}</strong><br>${esc(p.industry_address || '')}<br>di – <u>Tempat</u></p>
    <p>Dengan hormat,</p><p>Dengan ini kami memohon kepada Bapak/Ibu untuk dapat menerima siswa/siswi kami dari ${esc(b.school_name || 'SMK Swasta Nila Harapan')} sebanyak ${L.students.length} orang untuk melaksanakan Praktek Kerja Industri (Prakerin) di instansi yang Bapak/Ibu pimpin. Daftar nama siswa sebagai berikut:</p>
    <table class="data letter-table"><thead><tr><th>No.</th><th>NIS/NISN</th><th>Nama Siswa</th><th>Kelas</th><th>Program Keahlian</th></tr></thead><tbody>${L.students.map((s, i) => `<tr><td>${i + 1}</td><td>${esc(s.student_number)}${s.nisn ? `/${esc(s.nisn)}` : ''}</td><td>${esc(s.full_name)}</td><td>${esc(s.class_name || '')}</td><td>${esc(s.program_title || '')}</td></tr>`).join('')}</tbody></table>
    <p>Adapun pelaksanaan Prakerin dimulai <strong>${fmtDate(p.starts_on)}</strong> s.d. <strong>${fmtDate(p.ends_on)}</strong>. Pada akhir Prakerin siswa diwajibkan membuat laporan yang disetujui pimpinan instansi. Guru pembina: ${esc(p.teacher_name)}.</p>
    <p>Demikian permohonan ini kami sampaikan. Atas perhatian dan kerja sama Bapak/Ibu, kami ucapkan terima kasih.</p>
    <div class="signatures single"><div><span>Sunggal, ${today}<br>Kepala ${esc(b.school_name || 'SMK Nila Harapan')}</span><strong>${esc(L.principal_name || '(...........................)')}</strong></div></div></div>`;
}

// =====================================================================
// MURID · PKL saya
// =====================================================================
export async function studentPklPage(el) {
  const d = (await api('/pkl/me')).data;
  const present = d.visits.filter((v) => v.status === 'present').length;
  el.innerHTML = `${pageHead('PKL Saya', 'Penempatan Praktik Kerja Lapangan dan kehadiran yang tercatat dari kunjungan guru pembina (setelah diverifikasi Operator).', '', 'Akademik')}
    <div class="kpi-grid mb">${kpi('building-2', 'Penempatan', d.placements.length)}${kpi('clipboard-check', 'Kunjungan pembina', d.visits.length)}${kpi('check-circle', 'Hadir saat kunjungan', d.visits.length ? `${present}/${d.visits.length}` : '—', '', d.visits.length && present < d.visits.length ? 'warn' : 'ok')}</div>
    <div class="grid g-2 mb">${d.placements.map((p) => `<div class="card"><div class="row between"><h3>${icon('building-2')} ${esc(p.industry_name)}</h3>${chip({ active: 'Berjalan', completed: 'Selesai', withdrawn: 'Ditarik' }[p.status], { active: 'ok', completed: 'info', withdrawn: 'neutral' }[p.status])}</div><p class="subtle">${esc(p.industry_address || '')}</p><dl class="kv"><dt>Periode</dt><dd>${fmtDate(p.starts_on)} – ${fmtDate(p.ends_on)}</dd><dt>Guru pembina</dt><dd>${esc(p.teacher_name)}</dd><dt>Pembimbing instansi</dt><dd>${esc(p.industry_mentor_name || '—')}</dd></dl></div>`).join('') || `<div class="card full">${empty('Anda belum memiliki penempatan PKL.', 'briefcase-business')}</div>`}</div>
    <div class="card"><h3>Kehadiran saat kunjungan pembina</h3>${d.visits.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Tanggal</th><th>Instansi</th><th>Guru pembina</th><th>Status</th></tr></thead><tbody>${d.visits.map((v) => `<tr><td>${fmtDate(v.visit_date)}</td><td>${esc(v.industry_name)}</td><td>${esc(v.teacher_name)}</td><td>${chip(VS[v.status][0], VS[v.status][1])}${v.notes ? `<div class="subtle">${esc(v.notes)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada kunjungan terverifikasi.', 'clipboard-list')}</div>`;
  icons();
}
