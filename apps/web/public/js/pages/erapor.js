// Nilai rapor model e-Rapor: input guru (impor Daftar Nilai Excel atau editor TP), verifikasi & ekspor Operator,
// leger & data rapor wali kelas, monitoring nilai serta rapor murid seperti format resmi sekolah.
import { api, state } from '../api.js';
import { esc, icon, icons, $, toast, empty, withLoading, confirmDialog, fmtDate, fmtDateTime, pageHead, kpi, chip, renderChart, openModal } from '../ui.js';

const STATUS = {
  none: ['Belum diisi', 'neutral', 'circle-dashed'], draft: ['Draf', 'neutral', 'file-pen'], returned: ['Dikembalikan', 'bad', 'undo-2'],
  submitted: ['Menunggu verifikasi', 'warn', 'hourglass'], verified: ['Terverifikasi', 'ok', 'badge-check'],
};
const statusChip = (s) => { const [t, tone, ic] = STATUS[s || 'none'] || STATUS.none; return chip(t, tone, ic); };
const num = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const f2 = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 }));
const lowerFirst = (s) => { const t = String(s || '').trim().replace(/[.\s]+$/, ''); return t ? t.charAt(0).toLowerCase() + t.slice(1) : t; };
const periodOptions = (periods, selected) => periods.map((p) => `<option value="${Number(p.id)}" ${Number(p.id) === Number(selected) ? 'selected' : ''}>${esc(p.label)} · ${esc(p.academic_year)} · Semester ${Number(p.semester)} (${esc({ draft: 'draf', open: 'dibuka', closed: 'ditutup', locked: 'dikunci' }[p.status] || p.status)})</option>`).join('');

// Perhitungan identik dengan backend (computeResult) agar guru melihat hasil secara langsung.
function compute(objectives, row, kktp, wSlm, wSas) {
  const tp = objectives.map((o, i) => ({ ...o, i, score: num(row.tp[o.code]) }));
  const filled = tp.filter((x) => x.score !== null);
  const slm = filled.length ? mean(filled.map((x) => x.score)) : null;
  const sasVals = [num(row.sas_nontes), num(row.sas_tes)].filter((x) => x !== null);
  const sas = sasVals.length ? mean(sasVals) : null;
  const final = slm !== null && sas !== null ? (slm * wSlm + sas * wSas) / 100 : null;
  let achieved = ''; let improve = '';
  if (filled.length) {
    const sorted = [...filled].sort((a, b) => b.score - a.score || a.i - b.i);
    const top = sorted[0]; const low = sorted[sorted.length - 1];
    achieved = top.score >= kktp ? `Menunjukkan penguasaan yang baik dalam ${lowerFirst(top.description)}.` : `Mulai berkembang dalam ${lowerFirst(top.description)}.`;
    if (low && low.code !== top.code) improve = low.score < kktp ? `Perlu bantuan dalam ${lowerFirst(low.description)}.` : `Perlu peningkatan dalam ${lowerFirst(low.description)}.`;
  }
  return { slm, sas, final, rapor: final === null ? null : Math.round(final), achieved, improve };
}

// =====================================================================
// GURU · Input nilai rapor
// =====================================================================
export async function teacherGradesPage(el) {
  const periods = (await api('/erapor/periods')).data;
  const params = new URLSearchParams(location.search);
  const openOne = periods.find((p) => p.status === 'open');
  let periodId = Number(params.get('period') || openOne?.id || periods[0]?.id || 0);
  el.innerHTML = `${pageHead('Input Nilai Rapor', 'Impor Daftar Nilai sesuai template Excel sekolah (Pengetahuan & Keterampilan) atau isi TP langsung di SIAKAD. Setelah dikirim, Operator memverifikasi dan mengekspor ke e-Rapor — nilai tidak perlu diinput dua kali.', '', 'Nilai · e-Rapor')}
    <ol class="stepper mb"><li class="done"><span>1</span>Pilih periode & kelas</li><li><span>2</span>Unduh template Daftar Nilai</li><li><span>3</span>Impor Excel & periksa pratinjau</li><li><span>4</span>Lampirkan PDF (opsional)</li><li><span>5</span>Kirim ke Operator</li></ol>
    ${periods.length ? `<div class="card mb"><div class="form-grid"><div class="field"><label for="er-period">Periode rapor</label><select class="input" id="er-period">${periodOptions(periods, periodId)}</select></div></div></div><div id="er-assignments"></div><div id="er-editor"></div>`
    : `<div class="card">${empty('Belum ada periode Rapor Semester. Operator perlu membuat dan membuka periode terlebih dahulu.', 'calendar-x')}</div>`}`;
  if (!periods.length) return;
  const loadAssignments = async () => {
    const host = $('#er-assignments', el); host.innerHTML = '<div class="skeleton"></div>';
    const list = (await api(`/erapor/assignments/mine?period_id=${periodId}`)).data;
    const period = periods.find((p) => Number(p.id) === periodId);
    host.innerHTML = list.length ? `<div class="assign-grid mb">${list.map((a) => `<button type="button" class="assign-card ${a.sheet_status === 'returned' ? 'is-alert' : ''}" data-assignment="${Number(a.teaching_assignment_id)}">
        <span class="assign-top"><strong>${esc(a.subject_name)}</strong>${statusChip(a.sheet_status)}</span>
        <span class="subtle">${esc(a.class_name)} · ${Number(a.student_count)} murid · ${esc(a.academic_year)}</span>
        ${a.sheet_id ? `<span class="assign-mode">${a.input_mode === 'import' ? `${icon('file-spreadsheet')} Impor Daftar Nilai` : `${icon('table-2')} Editor TP`}${a.attachment_name ? ` · ${icon('paperclip')} PDF` : ''}</span>` : ''}
        ${a.sheet_status === 'returned' && a.review_reason ? `<span class="assign-note">${icon('message-square-warning')} ${esc(a.review_reason)}</span>` : ''}
        <span class="assign-cta">${a.sheet_status === 'verified' || a.sheet_status === 'submitted' ? 'Lihat lembar' : period?.status === 'open' ? 'Isi nilai' : 'Lihat'} ${icon('arrow-right')}</span></button>`).join('')}</div>`
      : `<div class="card mb">${empty('Anda belum memiliki penugasan mengajar pada tahun ajaran ini.', 'book-x')}</div>`;
    host.querySelectorAll('[data-assignment]').forEach((b) => { b.onclick = () => { host.querySelectorAll('.assign-card').forEach((x) => x.classList.remove('is-active')); b.classList.add('is-active'); openEditor(Number(b.dataset.assignment)); }; });
    icons();
    const pre = Number(params.get('assignment'));
    if (pre) host.querySelector(`[data-assignment="${pre}"]`)?.click();
  };
  const openEditor = async (assignmentId) => {
    const host = $('#er-editor', el); host.innerHTML = '<div class="skeleton"></div>';
    try { renderSheet(host, (await api(`/erapor/sheet?period_id=${periodId}&assignment_id=${assignmentId}`)).data, () => { loadAssignments(); }); }
    catch (err) { host.innerHTML = `<div class="form-error">${esc(err.message)}</div>`; }
    host.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('#er-period', el).onchange = (e) => { periodId = Number(e.target.value); $('#er-editor', el).innerHTML = ''; loadAssignments(); };
  await loadAssignments();
}

function renderEditor(host, d, onChanged, setMode) {
  const editable = d.period.status === 'open' && ['draft', 'returned'].includes(d.sheet.status);
  let objectives = d.objectives.length ? d.objectives.map((o) => ({ code: o.code, description: o.description, id: o.id })) : [{ code: 'TP1', description: '' }];
  const byId = new Map(d.objectives.map((o) => [Number(o.id), o.code]));
  const rows = d.roster.map((st) => {
    const own = d.scores.filter((s) => Number(s.student_record_id) === Number(st.student_record_id));
    const res = d.results.find((r) => Number(r.student_record_id) === Number(st.student_record_id)) || {};
    const tp = {}; own.filter((s) => s.component === 'slm').forEach((s) => { tp[byId.get(Number(s.objective_key))] = s.score === null ? '' : Number(s.score); });
    const pick = (c) => { const s = own.find((x) => x.component === c); return s && s.score !== null ? Number(s.score) : ''; };
    return { ...st, tp, sas_nontes: pick('sas_nontes'), sas_tes: pick('sas_tes'), edited: !!Number(res.desc_edited), desc_achieved: res.desc_achieved || '', desc_improve: res.desc_improve || '' };
  });
  let kktp = Number(d.sheet.kktp); let wSlm = Number(d.sheet.slm_weight); let wSas = Number(d.sheet.sas_weight);
  let tab = 'nilai';
  const dis = editable ? '' : 'disabled';
  const banner = d.sheet.status === 'returned' ? `<div class="notice warn mb">${icon('undo-2')}<span><strong>Dikembalikan Operator:</strong> ${esc(d.sheet.review_reason || '')}</span></div>`
    : d.sheet.status === 'submitted' ? `<div class="notice mb">${icon('hourglass')}<span>Lembar sedang diverifikasi Operator (dikirim ${fmtDateTime(d.sheet.submitted_at)}). Perubahan hanya dapat dilakukan bila Operator mengembalikan lembar.</span></div>`
      : d.sheet.status === 'verified' ? `<div class="notice ok mb">${icon('badge-check')}<span>Terverifikasi oleh ${esc(d.sheet.verified_by_name || 'Operator')} pada ${fmtDateTime(d.sheet.verified_at)}. Nilai siap diekspor ke e-Rapor dan tampil di monitoring murid.</span></div>`
        : d.period.status !== 'open' ? `<div class="notice warn mb">${icon('lock')}<span>Periode rapor tidak sedang dibuka. Lembar hanya dapat dilihat.</span></div>` : '';

  const draw = () => {
    host.innerHTML = `<section class="card erapor-sheet">
      <div class="sheet-head"><div><div class="eyebrow">${esc(d.period.label)} · Semester ${Number(d.period.semester)}</div><h2>${esc(d.assignment.subject_name)} <span class="muted">· ${esc(d.assignment.class_name)}</span></h2>
        <p class="subtle">${esc(d.assignment.teacher_name)} · ${rows.length} murid · Versi ${Number(d.sheet.version_no || 1)}</p></div>${statusChip(d.sheet.id ? d.sheet.status : 'none')}</div>
      <div class="row between wrap mb">${modeSwitch('editor')}<span class="subtle">Model Kurikulum Merdeka: TP, S-LM, SAS, dan capaian otomatis.</span></div>
      ${banner}
      ${d.sheet.id && d.sheet.input_mode === 'import' ? `<div class="notice warn mb">${icon('triangle-alert')}<span>Lembar ini berisi hasil impor Daftar Nilai. Menyimpan dari editor TP akan mengganti nilai impor tersebut.</span></div>` : ''}
      <div class="sheet-config">
        <label class="field"><span>KKTP</span><input class="input" type="number" min="0" max="100" step="1" id="er-kktp" value="${kktp}" ${dis}></label>
        <label class="field"><span>Bobot rata-rata S-LM (%)</span><input class="input" type="number" min="0" max="100" step="1" id="er-wslm" value="${wSlm}" ${dis}></label>
        <label class="field"><span>Bobot SAS (%)</span><input class="input" type="number" min="0" max="100" step="1" id="er-wsas" value="${wSas}" ${dis}></label>
        <p class="subtle sheet-formula">Nilai akhir = (rata-rata S-LM × ${wSlm}% + rata-rata SAS × ${wSas}%), dibulatkan. SAS = rata-rata SAS non-tes dan tes yang terisi. <em>Sesuaikan bila pedoman e-Rapor sekolah berbeda.</em></p>
      </div>
      <details class="tp-panel" ${objectives.some((o) => !o.description) ? 'open' : ''}><summary>${icon('target')} Tujuan Pembelajaran (${objectives.length} TP)</summary>
        <div class="tp-list">${objectives.map((o, i) => `<div class="tp-row"><input class="input mono tp-code" data-tp-code="${i}" value="${esc(o.code)}" maxlength="20" ${dis} aria-label="Kode TP"><input class="input" data-tp-desc="${i}" value="${esc(o.description)}" maxlength="500" placeholder="Deskripsi tujuan pembelajaran, contoh: Menerapkan konfigurasi VLAN pada switch" ${dis} aria-label="Deskripsi TP">${editable && objectives.length > 1 ? `<button type="button" class="icon-btn icon-btn-sm" data-tp-remove="${i}" aria-label="Hapus TP">${icon('trash-2')}</button>` : ''}</div>`).join('')}</div>
        ${editable ? `<button type="button" class="btn btn-outline btn-sm mt" id="tp-add">${icon('plus')} Tambah TP</button>` : ''}</details>
      <div class="tabs mt"><button class="${tab === 'nilai' ? 'active' : ''}" data-tab="nilai">${icon('table-2')} Nilai Sumatif</button><button class="${tab === 'capaian' ? 'active' : ''}" data-tab="capaian">${icon('quote')} Capaian Kompetensi</button><button class="${tab === 'riwayat' ? 'active' : ''}" data-tab="riwayat">${icon('history')} Riwayat</button></div>
      <div id="er-tab"></div>
      ${editable ? `<div class="sheet-actions"><span class="subtle" id="er-progress"></span><div class="row"><button class="btn btn-outline" id="er-save">${icon('save')} Simpan draf</button><button class="btn btn-primary" id="er-submit">${icon('send')} Kirim ke Operator</button></div></div>` : ''}
    </section>`;
    bindTop(); drawTab(); icons();
  };

  const syncTp = () => {
    host.querySelectorAll('[data-tp-code]').forEach((inp) => { objectives[Number(inp.dataset.tpCode)].code = inp.value.trim(); });
    host.querySelectorAll('[data-tp-desc]').forEach((inp) => { objectives[Number(inp.dataset.tpDesc)].description = inp.value.trim(); });
  };
  const bindTop = () => {
    bindModeSwitch(host, 'editor', setMode);
    const cfg = () => { kktp = Number($('#er-kktp', host).value || 0); wSlm = Number($('#er-wslm', host).value || 0); wSas = Number($('#er-wsas', host).value || 0); };
    ['#er-kktp', '#er-wslm', '#er-wsas'].forEach((s) => { const inp = $(s, host); if (inp) inp.oninput = () => { cfg(); if (s !== '#er-kktp') { const other = s === '#er-wslm' ? '#er-wsas' : '#er-wslm'; $(other, host).value = Math.max(0, 100 - Number(inp.value || 0)); cfg(); } refreshComputed(); }; });
    host.querySelectorAll('[data-tp-code],[data-tp-desc]').forEach((inp) => { inp.onchange = () => { syncTp(); if (tab !== 'riwayat') drawTab(); }; });
    host.querySelectorAll('[data-tp-remove]').forEach((b) => { b.onclick = () => { syncTp(); objectives.splice(Number(b.dataset.tpRemove), 1); draw(); }; });
    const add = $('#tp-add', host); if (add) add.onclick = () => { syncTp(); let n = objectives.length + 1; while (objectives.some((o) => o.code.toUpperCase() === `TP${n}`)) n += 1; objectives.push({ code: `TP${n}`, description: '' }); draw(); host.querySelector('details.tp-panel').open = true; };
    host.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { syncTp(); tab = b.dataset.tab; host.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === b)); drawTab(); }; });
    const save = $('#er-save', host); if (save) save.onclick = (e) => withLoading(e.currentTarget, () => persist(false));
    const submit = $('#er-submit', host); if (submit) submit.onclick = (e) => withLoading(e.currentTarget, () => persist(true));
  };

  const cellInput = (r, key, val, label) => `<input class="grade-cell" type="number" inputmode="decimal" min="0" max="100" step="0.01" data-row="${Number(r.student_record_id)}" data-key="${esc(key)}" value="${val === '' || val === null || val === undefined ? '' : esc(val)}" ${dis} aria-label="${esc(label)} ${esc(r.full_name)}">`;
  const drawTab = () => {
    const box = $('#er-tab', host);
    if (tab === 'riwayat') {
      box.innerHTML = d.logs.length ? logsHtml(d.logs) : empty('Belum ada riwayat. Simpan draf untuk memulai lembar nilai.', 'history');
      return;
    }
    if (tab === 'capaian') {
      box.innerHTML = `<p class="subtle">Deskripsi dibuat otomatis dari TP dengan nilai tertinggi (tercapai optimal) dan terendah (perlu peningkatan). Sunting bila perlu; deskripsi yang disunting tidak ditimpa otomatis.</p>
        <div class="table-wrap"><table class="data"><thead><tr><th>Murid</th><th>Nilai</th><th>Capaian tercapai optimal</th><th>Perlu peningkatan</th><th></th></tr></thead><tbody>${rows.map((r) => {
          const c = compute(objectives, r, kktp, wSlm, wSas);
          const a = r.edited ? r.desc_achieved : c.achieved; const b = r.edited ? r.desc_improve : c.improve;
          return `<tr><td><strong>${esc(r.full_name)}</strong><div class="subtle mono">${esc(r.student_number || '')}</div></td><td class="mono">${c.rapor ?? '—'}</td>
            <td><textarea class="input desc-input" rows="2" data-desc="a" data-row="${Number(r.student_record_id)}" ${dis}>${esc(a)}</textarea></td>
            <td><textarea class="input desc-input" rows="2" data-desc="b" data-row="${Number(r.student_record_id)}" ${dis}>${esc(b)}</textarea></td>
            <td>${r.edited ? `<button type="button" class="btn btn-ghost btn-sm" data-reset-desc="${Number(r.student_record_id)}" ${dis}>${icon('rotate-ccw')} Otomatis</button>` : chip('Otomatis', 'info')}</td></tr>`;
        }).join('')}</tbody></table></div>`;
      box.querySelectorAll('.desc-input').forEach((t) => { t.oninput = () => { const r = rows.find((x) => Number(x.student_record_id) === Number(t.dataset.row)); const c = compute(objectives, r, kktp, wSlm, wSas); if (!r.edited) { r.desc_achieved = c.achieved; r.desc_improve = c.improve; } r.edited = true; r[t.dataset.desc === 'a' ? 'desc_achieved' : 'desc_improve'] = t.value; }; });
      box.querySelectorAll('[data-reset-desc]').forEach((b) => { b.onclick = () => { const r = rows.find((x) => Number(x.student_record_id) === Number(b.dataset.resetDesc)); r.edited = false; drawTab(); icons(); }; });
      icons();
      return;
    }
    box.innerHTML = `<p class="subtle">Isi angka 0–100. Kosong berarti belum dinilai (bukan nol). Tekan <kbd>Enter</kbd> untuk turun ke murid berikutnya; tempel (paste) blok nilai dari Excel langsung ke sel.</p>
      <div class="table-wrap grade-grid-wrap"><table class="data grade-grid"><thead><tr><th class="sticky-col">Murid</th>${objectives.map((o) => `<th title="${esc(o.description)}">S-LM<br><span class="mono">${esc(o.code || '?')}</span></th>`).join('')}<th class="calc">Rata-rata<br>S-LM</th><th>SAS<br>Non-Tes</th><th>SAS<br>Tes</th><th class="calc">Nilai<br>SAS</th><th class="calc">Nilai<br>Akhir</th></tr></thead>
      <tbody>${rows.map((r) => `<tr data-row-id="${Number(r.student_record_id)}"><td class="sticky-col"><strong>${esc(r.full_name)}</strong><div class="subtle mono">${esc(r.student_number || '')}</div></td>
        ${objectives.map((o) => `<td>${cellInput(r, `tp:${o.code}`, r.tp[o.code], `Nilai ${o.code}`)}</td>`).join('')}
        <td class="calc" data-out="slm"></td><td>${cellInput(r, 'sas_nontes', r.sas_nontes, 'SAS non-tes')}</td><td>${cellInput(r, 'sas_tes', r.sas_tes, 'SAS tes')}</td><td class="calc" data-out="sas"></td><td class="calc final" data-out="final"></td></tr>`).join('')}</tbody></table></div>`;
    const cells = [...box.querySelectorAll('.grade-cell')];
    const cols = objectives.length + 2;
    cells.forEach((inp, idx) => {
      inp.oninput = () => { const r = rows.find((x) => Number(x.student_record_id) === Number(inp.dataset.row)); const v = inp.value === '' ? '' : Number(inp.value); inp.classList.toggle('invalid', inp.value !== '' && (!Number.isFinite(v) || v < 0 || v > 100)); if (inp.dataset.key.startsWith('tp:')) r.tp[inp.dataset.key.slice(3)] = v; else r[inp.dataset.key] = v; refreshComputed(); };
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); cells[idx + cols]?.focus(); cells[idx + cols]?.select(); } };
      inp.onpaste = (e) => {
        const text = (e.clipboardData || window.clipboardData).getData('text');
        if (!/[\t\n]/.test(text)) return;
        e.preventDefault();
        const lines = text.replace(/\r/g, '').split('\n').filter((l, i, arr) => l.length || i < arr.length - 1);
        lines.forEach((line, ri) => line.split('\t').forEach((val, ci) => { const t = cells[idx + ri * cols + ci]; if (t && !t.disabled) { t.value = String(val).trim().replace(',', '.'); t.dispatchEvent(new Event('input')); } }));
        toast(`${lines.length} baris nilai ditempel.`);
      };
    });
    refreshComputed();
  };
  const refreshComputed = () => {
    let complete = 0;
    rows.forEach((r) => {
      const tr = host.querySelector(`tr[data-row-id="${Number(r.student_record_id)}"]`);
      const c = compute(objectives, r, kktp, wSlm, wSas);
      if (objectives.every((o) => num(r.tp[o.code]) !== null) && (num(r.sas_nontes) !== null || num(r.sas_tes) !== null)) complete += 1;
      if (!tr) return;
      tr.querySelector('[data-out="slm"]').textContent = f2(c.slm);
      tr.querySelector('[data-out="sas"]').textContent = f2(c.sas);
      const fin = tr.querySelector('[data-out="final"]');
      fin.innerHTML = c.rapor === null ? '—' : `<strong>${c.rapor}</strong>${c.final < kktp ? ' <span class="below" title="Di bawah KKTP">▼</span>' : ''}`;
    });
    const prog = $('#er-progress', host); if (prog) prog.textContent = `${complete}/${rows.length} murid lengkap`;
  };

  const persist = async (submitAfter) => {
    syncTp();
    if (objectives.some((o) => !o.code || o.description.length < 5)) { toast('Lengkapi kode dan deskripsi setiap TP (minimal 5 karakter).', 'error'); tab = 'nilai'; host.querySelector('details.tp-panel').open = true; return; }
    if (Math.round(wSlm + wSas) !== 100) { toast('Bobot S-LM dan SAS harus berjumlah 100%.', 'error'); return; }
    const scores = [];
    for (const r of rows) {
      for (const o of objectives) scores.push({ student_record_id: Number(r.student_record_id), component: 'slm', objective_code: o.code, score: num(r.tp[o.code]) });
      scores.push({ student_record_id: Number(r.student_record_id), component: 'sas_nontes', score: num(r.sas_nontes) });
      scores.push({ student_record_id: Number(r.student_record_id), component: 'sas_tes', score: num(r.sas_tes) });
    }
    if (scores.some((s) => s.score !== null && (s.score < 0 || s.score > 100))) { toast('Nilai harus berada pada rentang 0–100.', 'error'); return; }
    const descriptions = rows.filter((r) => r.edited).map((r) => ({ student_record_id: Number(r.student_record_id), desc_achieved: r.desc_achieved, desc_improve: r.desc_improve, edited: true }));
    try {
      const saved = await api('/erapor/sheet', { method: 'PUT', body: { period_id: Number(d.period.id), teaching_assignment_id: Number(d.assignment.teaching_assignment_id), kktp, slm_weight: wSlm, sas_weight: wSas, objectives: objectives.map(({ code, description }) => ({ code, description })), scores, descriptions } });
      if (submitAfter) {
        const ok = await confirmDialog({ title: 'Kirim nilai ke Operator?', message: `Lembar ${d.assignment.subject_name} ${d.assignment.class_name} akan dikunci dan diperiksa Operator. Anda menerima notifikasi bila diverifikasi atau dikembalikan.`, confirmText: 'Kirim sekarang' });
        if (!ok) { toast('Draf tersimpan.'); renderSheet(host, saved.data, onChanged, 'editor'); onChanged(); return; }
        const r = await api(`/erapor/sheets/${saved.data.sheet.id}/submit`, { method: 'POST', body: {} });
        toast(r.message);
        renderSheet(host, (await api(`/erapor/sheets/${saved.data.sheet.id}`)).data, onChanged, 'editor');
      } else { toast(saved.message); renderSheet(host, saved.data, onChanged, 'editor'); }
      onChanged();
    } catch (err) {
      const miss = err.details?.missing;
      toast(miss ? `${err.message} Contoh: ${miss.slice(0, 3).map((m) => m.student).join(', ')}` : err.message, 'error');
    }
  };
  draw();
}

// =====================================================================
// OPERATOR · Verifikasi & ekspor
// =====================================================================
function outputTable(d) {
  if (d.sheet.input_mode === 'import') return importedTable(d);
  const resOf = (id) => d.results.find((r) => Number(r.student_record_id) === Number(id)) || {};
  const sc = (id, comp, key = 0) => { const s = d.scores.find((x) => Number(x.student_record_id) === Number(id) && x.component === comp && Number(x.objective_key) === Number(key)); return s && s.score !== null ? f2(s.score) : '—'; };
  return `<div class="table-wrap"><table class="data compact"><thead><tr><th>No</th><th>NIS</th><th>Nama</th>${d.objectives.map((o) => `<th title="${esc(o.description)}">${esc(o.code)}</th>`).join('')}<th>S-LM</th><th>SAS NT</th><th>SAS T</th><th>Akhir</th><th>Capaian kompetensi</th></tr></thead><tbody>
    ${d.roster.map((st, i) => { const r = resOf(st.student_record_id); const below = r.final_score !== null && r.final_score !== undefined && Number(r.final_score) < Number(d.sheet.kktp); return `<tr class="${below ? 'row-below' : ''}"><td>${i + 1}</td><td class="mono">${esc(st.student_number || '')}</td><td>${esc(st.full_name)}</td>${d.objectives.map((o) => `<td class="mono">${sc(st.student_record_id, 'slm', o.id)}</td>`).join('')}<td class="mono">${f2(r.slm_average)}</td><td class="mono">${sc(st.student_record_id, 'sas_nontes')}</td><td class="mono">${sc(st.student_record_id, 'sas_tes')}</td><td class="mono"><strong>${r.rapor_score ?? '—'}</strong></td><td class="desc-cell">${esc(r.desc_achieved || '')}${r.desc_improve ? `<br><span class="subtle">${esc(r.desc_improve)}</span>` : ''}</td></tr>`; }).join('')}</tbody></table></div>
    <details class="mt"><summary>Daftar TP (${d.objectives.length})</summary><ul class="tp-legend">${d.objectives.map((o) => `<li><span class="mono">${esc(o.code)}</span> ${esc(o.description)}</li>`).join('')}</ul></details>`;
}
const exportLinks = (base) => `<div class="export-group"><a class="btn btn-outline btn-sm" href="${base}format=xlsx" download>${icon('file-spreadsheet')} Excel (.xlsx)</a><a class="btn btn-outline btn-sm" href="${base}format=csv" download>${icon('file-text')} CSV</a></div>`;

export async function operatorVerificationPage(el) {
  const [periods, setup] = await Promise.all([api('/erapor/periods').then((r) => r.data), api('/academics/setup-options').then((r) => r.data).catch(() => ({ academicYears: [], classes: [] }))]);
  const params = new URLSearchParams(location.search);
  let periodId = Number(params.get('period') || periods.find((p) => ['open', 'closed'].includes(p.status))?.id || periods[0]?.id || 0);
  let status = 'submitted'; let classId = '';
  el.innerHTML = `${pageHead('Verifikasi Nilai Rapor', 'Periksa output lembar nilai guru, verifikasi atau kembalikan dengan alasan, lalu ekspor ke Excel/CSV untuk diimpor ke aplikasi e-Rapor.', '', 'Operator · e-Rapor')}
    <details class="card mb" id="period-admin"><summary>${icon('calendar-cog')} Kelola periode Rapor Semester</summary><div id="period-admin-body" class="mt"></div></details>
    <details class="card mb" id="rapor-settings"><summary>${icon('settings-2')} Pengaturan rapor semester (tempat, tanggal, kepala sekolah)</summary><div id="rs-body" class="mt"></div></details>
    <details class="card mb" id="subject-meta"><summary>${icon('tags')} Kode leger & kelompok mata pelajaran</summary><div id="sm-body" class="mt"></div></details>
    <div class="card mb toolbar"><label class="field"><span>Periode</span><select class="input" id="ov-period">${periods.length ? periodOptions(periods, periodId) : '<option value="">Belum ada periode</option>'}</select></label>
      <label class="field"><span>Kelas</span><select class="input" id="ov-class"><option value="">Semua kelas</option>${(setup.classes || []).filter((c) => Number(c.is_active)).map((c) => `<option value="${Number(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
      <div class="field"><span>Ekspor per kelas</span><div class="row"><select class="input" id="ov-export-format"><option value="xlsx">Excel (.xlsx) · leger + per mapel</option><option value="csv">CSV (UTF-8)</option></select><button class="btn btn-primary" id="ov-export-class">${icon('download')} Ekspor</button><button class="btn btn-outline" id="ov-export-leger" title="Format f_leger sekolah">${icon('table-2')} Leger resmi</button></div></div></div>
    <div id="ov-kpis" class="kpi-grid mb"></div>
    <div class="tabs" id="ov-tabs">${[['submitted', 'Menunggu verifikasi'], ['returned', 'Dikembalikan'], ['verified', 'Terverifikasi'], ['draft', 'Draf guru'], ['', 'Semua']].map(([k, l]) => `<button data-status="${k}" class="${k === status ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div id="ov-list"></div><div id="ov-missing" class="mt"></div>`;
  const periodAdmin = async () => {
    const box = $('#period-admin-body', el);
    const all = (await api('/assessments/periods')).data.filter((p) => p.period_type === 'semester');
    box.innerHTML = `<form id="sem-form" class="form-grid"><label class="field"><span>Tahun ajaran</span><select class="input" name="academic_year_id" required>${(setup.academicYears || []).map((y) => `<option value="${Number(y.id)}" ${y.is_active ? 'selected' : ''}>${esc(y.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Semester</span><select class="input" name="semester"><option value="1">Semester 1 (Ganjil)</option><option value="2">Semester 2 (Genap)</option></select></label>
      <label class="field"><span>Nama periode</span><input class="input" name="label" required maxlength="100" placeholder="Rapor Semester Ganjil 2026/2027"></label>
      <label class="field"><span>Bobot S-LM / SAS default (%)</span><div class="row"><input class="input" type="number" name="task_weight" value="50" min="0" max="100"><input class="input" type="number" name="exam_weight" value="50" min="0" max="100"></div></label>
      <label class="field"><span>Mulai</span><input class="input" type="date" name="starts_on"></label><label class="field"><span>Selesai</span><input class="input" type="date" name="ends_on"></label>
      <div class="field"><span>&nbsp;</span><button class="btn btn-primary">${icon('plus')} Buat periode (draf)</button></div></form>
      <div class="table-wrap mt"><table class="data"><thead><tr><th>Periode</th><th>Tahun ajaran</th><th>Status</th><th>Tindakan</th></tr></thead><tbody>${all.map((p) => { const next = { draft: ['open', 'Buka input'], open: ['closed', 'Tutup input'], closed: ['locked', 'Kunci'] }[p.status]; return `<tr><td>${esc(p.label)}</td><td>${esc(p.academic_year)} · S${Number(p.semester)}</td><td>${chip({ draft: 'Draf', open: 'Dibuka', closed: 'Ditutup', locked: 'Dikunci' }[p.status], { open: 'ok', closed: 'warn', locked: 'neutral' }[p.status] || 'neutral')}</td><td>${next ? `<button class="btn btn-outline btn-sm" data-period-next="${Number(p.id)}" data-to="${next[0]}">${next[1]}</button>` : '—'}</td></tr>`; }).join('') || `<tr><td colspan="4">${empty('Belum ada periode Rapor Semester.')}</td></tr>`}</tbody></table></div>`;
    $('#sem-form', box).onsubmit = (e) => { e.preventDefault(); const f = e.currentTarget; withLoading(f.querySelector('button'), async () => { try { await api('/assessments/periods', { method: 'POST', body: { academic_year_id: Number(f.academic_year_id.value), semester: Number(f.semester.value), period_type: 'semester', period_number: null, label: f.label.value.trim(), task_weight: Number(f.task_weight.value), exam_weight: Number(f.exam_weight.value), starts_on: f.starts_on.value || null, ends_on: f.ends_on.value || null, status: 'draft' } }); toast('Periode rapor dibuat sebagai draf.'); operatorVerificationPage(el); } catch (err) { toast(err.message, 'error'); } }); };
    box.querySelectorAll('[data-period-next]').forEach((b) => { b.onclick = () => withLoading(b, async () => { const ok = await confirmDialog({ title: 'Ubah status periode?', message: b.dataset.to === 'open' ? 'Guru akan diberi notifikasi dan dapat mulai mengisi nilai.' : b.dataset.to === 'closed' ? 'Input guru dihentikan; verifikasi tetap dapat dilakukan.' : 'Periode dikunci permanen.', confirmText: 'Ubah status' }); if (!ok) return; try { await api(`/assessments/periods/${b.dataset.periodNext}/status`, { method: 'PUT', body: { status: b.dataset.to } }); toast('Status periode diperbarui.'); operatorVerificationPage(el); } catch (err) { toast(err.message, 'error'); } }); });
    icons();
  };
  $('#period-admin', el).addEventListener('toggle', (e) => { if (e.target.open) periodAdmin().catch((err) => toast(err.message, 'error')); });
  const refreshPanels = () => {
    if ($('#rapor-settings', el).open) raporSettingsPanel($('#rs-body', el), periodId).catch((err) => toast(err.message, 'error'));
    if ($('#subject-meta', el).open) subjectMetaPanel($('#sm-body', el), Number(classId) || 0).catch((err) => toast(err.message, 'error'));
  };
  $('#rapor-settings', el).addEventListener('toggle', (e) => { if (e.target.open) refreshPanels(); });
  $('#subject-meta', el).addEventListener('toggle', (e) => { if (e.target.open) refreshPanels(); });
  if (!periods.length) $('#period-admin', el).open = true;

  const load = async () => {
    if (!periodId) { $('#ov-list', el).innerHTML = `<div class="card">${empty('Buat periode Rapor Semester terlebih dahulu.', 'calendar-plus')}</div>`; return; }
    const d = (await api(`/erapor/verification?period_id=${periodId}${status ? `&status=${status}` : ''}${classId ? `&class_id=${classId}` : ''}`)).data;
    const s = d.summary || {};
    $('#ov-kpis', el).innerHTML = [kpi('hourglass', 'Menunggu verifikasi', s.submitted || 0, '', 'warn'), kpi('undo-2', 'Dikembalikan', s.returned || 0, '', 'bad'), kpi('badge-check', 'Terverifikasi', s.verified || 0, '', 'ok'), kpi('file-pen', 'Masih draf', s.draft || 0), kpi('circle-dashed', 'Belum diisi', s.not_started || 0)].join('');
    $('#ov-list', el).innerHTML = d.sheets.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Kelas · Mapel</th><th>Guru</th><th>Status</th><th>Rata-rata</th><th>&lt; KKTP</th><th>Dikirim / Diverifikasi</th><th>Tindakan</th></tr></thead><tbody>${d.sheets.map((x) => `<tr>
      <td><strong>${esc(x.class_name)}</strong><div class="subtle">${esc(x.subject_name)}</div><div class="subtle">${x.input_mode === 'import' ? `${icon('file-spreadsheet')} Daftar Nilai` : `${icon('table-2')} Editor TP`}${x.attachment_name ? ` · ${icon('paperclip')} PDF` : ''}</div></td><td>${esc(x.teacher_name)}</td><td>${statusChip(x.status)}${x.review_reason ? `<div class="subtle">${esc(x.review_reason)}</div>` : ''}</td>
      <td class="mono">${f2(x.average_score)}</td><td>${x.below_kktp ? chip(String(x.below_kktp), 'warn') : '0'}</td><td class="subtle">${x.submitted_at ? fmtDateTime(x.submitted_at) : '—'}${x.verified_at ? `<br>${fmtDateTime(x.verified_at)}` : ''}${x.export_count ? `<br>${icon('download')} ${x.export_count}× ekspor` : ''}</td>
      <td><div class="row wrap"><button class="btn btn-outline btn-sm" data-open="${Number(x.id)}">${icon('eye')} Periksa</button>${x.status === 'verified' ? exportLinks(`/api/erapor/sheets/${Number(x.id)}/export?`) : ''}</div></td></tr>`).join('')}</tbody></table></div>` : `<div class="card">${empty('Tidak ada lembar pada filter ini.', 'inbox')}</div>`;
    $('#ov-missing', el).innerHTML = d.missing.length && (!status || status === 'draft') ? `<div class="card"><h3>${icon('circle-dashed')} Belum mengisi (${d.missing.length})</h3><div class="table-wrap"><table class="data compact"><thead><tr><th>Kelas</th><th>Mata pelajaran</th><th>Guru</th></tr></thead><tbody>${d.missing.map((m) => `<tr><td>${esc(m.class_name)}</td><td>${esc(m.subject_name)}</td><td>${esc(m.teacher_name)}</td></tr>`).join('')}</tbody></table></div></div>` : '';
    el.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openSheet(Number(b.dataset.open)); });
    icons();
  };
  const openSheet = async (id) => {
    try {
      const d = (await api(`/erapor/sheets/${id}`)).data;
      const isImport = d.sheet.input_mode === 'import';
      const dlg = wideModal(`${d.assignment.subject_name} · ${d.assignment.class_name}`, `<div class="sheet-meta"><span>${statusChip(d.sheet.status)}</span><span>Guru: <strong>${esc(d.assignment.teacher_name)}</strong></span><span>${isImport ? 'KKM' : 'KKTP'} ${f2(d.sheet.kktp)}</span>${isImport ? `<span>${icon('file-spreadsheet')} ${esc(d.sheet.import_file_name || 'Daftar Nilai')}${d.sheet.imported_at ? ` · ${fmtDateTime(d.sheet.imported_at)}` : ''}</span>` : `<span>Bobot S-LM/SAS ${f2(d.sheet.slm_weight)}/${f2(d.sheet.sas_weight)}</span>`}${d.sheet.attachment_name ? `<a class="btn btn-outline btn-sm" href="/api/erapor/sheets/${id}/attachment" target="_blank" rel="noopener">${icon('file-text')} Lampiran PDF</a>` : ''}</div>
        ${outputTable(d)}
        <div class="form-actions">${d.sheet.status === 'submitted' ? `<button class="btn btn-danger" data-act="return">${icon('undo-2')} Kembalikan</button><button class="btn btn-primary" data-act="verify">${icon('badge-check')} Verifikasi</button>` : ''}${d.sheet.status === 'verified' ? `<button class="btn btn-danger" data-act="return">${icon('undo-2')} Buka kembali untuk koreksi</button>${exportLinks(`/api/erapor/sheets/${id}/export?`)}` : ''}</div>`, 'erapor-sheet-dialog');
      icons();
      dlg.querySelectorAll('[data-act]').forEach((b) => { b.onclick = async () => {
        const action = b.dataset.act;
        const res = await confirmDialog({ title: action === 'verify' ? 'Verifikasi lembar nilai?' : 'Kembalikan ke guru?', message: action === 'verify' ? 'Nilai akan dikunci, guru dan murid kelas menerima notifikasi, dan data siap diekspor ke e-Rapor.' : 'Guru akan menerima notifikasi beserta alasan untuk memperbaiki nilai.', confirmText: action === 'verify' ? 'Verifikasi' : 'Kembalikan', danger: action === 'return', notes: action === 'return' ? 'Alasan pengembalian' : '', notesRequired: action === 'return' });
        if (!res) return;
        try { const r = await api(`/erapor/sheets/${id}/review`, { method: 'POST', body: { action, reason: res.notes || '' } }); toast(r.message); load(); } catch (err) { toast(err.message, 'error'); }
      }; });
    } catch (err) { toast(err.message, 'error'); }
  };
  $('#ov-period', el).onchange = (e) => { periodId = Number(e.target.value); load(); refreshPanels(); };
  $('#ov-class', el).onchange = (e) => { classId = e.target.value; load(); refreshPanels(); };
  $('#ov-export-leger', el).onclick = () => {
    if (!periodId || !classId) { toast('Pilih periode dan kelas untuk leger.', 'error'); return; }
    const a = document.createElement('a'); a.href = `/api/erapor/leger/export?class_id=${classId}&period_id=${periodId}`; a.setAttribute('download', ''); document.body.appendChild(a); a.click(); a.remove();
  };
  $('#ov-tabs', el).querySelectorAll('[data-status]').forEach((b) => { b.onclick = () => { status = b.dataset.status; $('#ov-tabs', el).querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); load(); }; });
  $('#ov-export-class', el).onclick = () => {
    if (!periodId || !classId) { toast('Pilih periode dan kelas yang akan diekspor.', 'error'); return; }
    const a = document.createElement('a'); a.href = `/api/erapor/export?period_id=${periodId}&class_id=${classId}&format=${$('#ov-export-format', el).value}`; a.setAttribute('download', ''); document.body.appendChild(a); a.click(); a.remove();
  };
  await load();
  if (Number(params.get('sheet'))) openSheet(Number(params.get('sheet')));
}

// =====================================================================
// MURID · Monitoring & track record nilai
// =====================================================================
export async function studentMonitoringPage(el) {
  const d = (await api('/erapor/me')).data;
  const periods = d.periods;
  if (!periods.length) { el.innerHTML = `${pageHead('Monitoring Nilai', 'Nilai rapor tampil setelah guru mengirim dan Operator memverifikasi.', '', 'Akademik')}<div class="card">${empty('Belum ada nilai rapor terverifikasi untuk Anda.', 'line-chart')}</div>`; return; }
  let idx = periods.length - 1;
  const draw = () => {
    const p = periods[idx];
    const vals = p.subjects.filter((s) => s.final_score !== null);
    const best = vals.reduce((a, s) => (!a || s.final_score > a.final_score ? s : a), null);
    const low = vals.reduce((a, s) => (!a || s.final_score < a.final_score ? s : a), null);
    const prev = idx > 0 ? periods[idx - 1] : null;
    const delta = prev && p.average !== null && prev.average !== null ? Math.round((p.average - prev.average) * 100) / 100 : null;
    el.innerHTML = `${pageHead('Monitoring Nilai', `Track record nilai rapor ${esc(d.student.full_name)} · ${esc(d.student.student_number)}`, '<button class="btn btn-outline" data-print-page>' + icon('printer') + ' Cetak</button>', 'Akademik')}
      <div class="segmented mb">${periods.map((x, i) => `<button class="${i === idx ? 'active' : ''}" data-p="${i}">${esc(x.academic_year)} · S${Number(x.semester)}</button>`).join('')}</div>
      <div class="kpi-grid mb">${kpi('gauge', 'Rata-rata nilai', p.average === null ? '—' : f2(p.average), delta === null ? `Kelas ${p.class_name}` : `${delta >= 0 ? '▲' : '▼'} ${f2(Math.abs(delta))} dari semester lalu`, delta === null ? '' : delta >= 0 ? 'ok' : 'warn')}${kpi('trophy', 'Nilai tertinggi', best ? best.rapor_score : '—', best ? best.subject_name : '')}${kpi('trending-down', 'Nilai terendah', low ? low.rapor_score : '—', low ? low.subject_name : '')}${kpi('flag', 'Di bawah KKTP', p.below_kktp, p.below_kktp ? 'Perlu perhatian' : 'Semua tuntas', p.below_kktp ? 'bad' : 'ok')}</div>
      <div class="grid g-2 mb"><div class="card chart-card"><h3>Nilai akhir per mata pelajaran</h3><p class="subtle">Batang = nilai Anda · garis = KKTP · titik = rata-rata kelas</p><div class="chart-box"><canvas id="ch-subjects" aria-label="Grafik nilai per mata pelajaran" role="img"></canvas></div></div>
        <div class="card chart-card"><h3>Track record rata-rata semester</h3><p class="subtle">Perkembangan rata-rata nilai rapor dari semester ke semester</p><div class="chart-box"><canvas id="ch-trend" aria-label="Grafik tren rata-rata semester" role="img"></canvas></div></div></div>
      <div class="subject-cards">${p.subjects.map((s) => `<article class="card subject-card ${s.final_score !== null && s.final_score < s.kktp ? 'is-below' : ''}">
        <header><div><span class="mono subtle">${esc(s.subject_code)}</span><h3>${esc(s.subject_name)}</h3><span class="subtle">${esc(s.teacher_name)}</span></div><div class="score-ring" style="--p:${Math.max(0, Math.min(100, s.final_score || 0))}"><span>${s.rapor_score ?? '—'}</span></div></header>
        <div class="compare"><div><span class="subtle">Anda</span><div class="bar"><i style="width:${Math.min(100, s.final_score || 0)}%"></i></div></div><div><span class="subtle">Rata-rata kelas ${f2(s.class_average)}</span><div class="bar muted"><i style="width:${Math.min(100, s.class_average || 0)}%"></i></div></div></div>
        <div class="tp-bars">${s.objectives.map((o) => `<div class="tp-bar" title="${esc(o.description)}"><span class="mono">${esc(o.code)}</span><div class="bar ${o.score !== null && o.score < s.kktp ? 'warn' : ''}"><i style="width:${Math.min(100, o.score || 0)}%"></i></div><span class="mono">${o.score === null ? '—' : f2(o.score)}</span></div>`).join('')}</div>
        <p class="capaian">${esc(s.desc_achieved || '')}${s.desc_improve ? ` <span class="subtle">${esc(s.desc_improve)}</span>` : ''}</p>
        <footer class="subtle">KKTP ${f2(s.kktp)} · S-LM ${f2(s.slm_average)} · SAS ${f2(s.sas_score)} · ${s.final_score !== null && s.final_score >= s.kktp ? 'Tuntas' : 'Belum tuntas'}</footer></article>`).join('')}</div>
      <details class="card mt"><summary>Tabel track record semua semester</summary><div class="table-wrap mt"><table class="data"><thead><tr><th>Mata pelajaran</th>${periods.map((x) => `<th>${esc(x.academic_year)} S${Number(x.semester)}</th>`).join('')}</tr></thead><tbody>${[...new Set(periods.flatMap((x) => x.subjects.map((s) => s.subject_name)))].map((name) => `<tr><td>${esc(name)}</td>${periods.map((x) => { const s = x.subjects.find((y) => y.subject_name === name); return `<td class="mono">${s ? s.rapor_score ?? '—' : ''}</td>`; }).join('')}</tr>`).join('')}<tr><td><strong>Rata-rata</strong></td>${periods.map((x) => `<td class="mono"><strong>${f2(x.average)}</strong></td>`).join('')}</tr></tbody></table></div></details>`;
    el.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { idx = Number(b.dataset.p); draw(); }; });
    const css = getComputedStyle(document.documentElement);
    const brand = css.getPropertyValue('--g700').trim() || '#1D5FA7';
    const gold = css.getPropertyValue('--emerald').trim() || '#D9A514';
    renderChart($('#ch-subjects', el), { type: 'bar', data: { labels: p.subjects.map((s) => s.subject_name), datasets: [
      { type: 'bar', label: 'Nilai akhir', data: p.subjects.map((s) => s.final_score), backgroundColor: brand, borderRadius: 4, maxBarThickness: 28, order: 2 },
      { type: 'line', label: 'KKTP', data: p.subjects.map((s) => s.kktp), borderColor: '#b42318', borderWidth: 2, borderDash: [6, 4], pointRadius: 0, order: 1 },
      { type: 'line', label: 'Rata-rata kelas', data: p.subjects.map((s) => s.class_average), borderColor: gold, backgroundColor: gold, showLine: false, pointRadius: 5, pointHoverRadius: 7, order: 0 },
    ] }, options: { responsive: true, maintainAspectRatio: false, scales: { y: { min: 0, max: 100, grid: { color: 'rgba(148,163,184,.25)' } }, x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 50 } } }, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { mode: 'index', intersect: false } } } });
    renderChart($('#ch-trend', el), { type: 'line', data: { labels: periods.map((x) => `${x.academic_year} S${x.semester}`), datasets: [{ label: 'Rata-rata semester', data: periods.map((x) => x.average), borderColor: brand, backgroundColor: brand, borderWidth: 2, pointRadius: 5, tension: 0.25 }] }, options: { responsive: true, maintainAspectRatio: false, scales: { y: { suggestedMin: 50, max: 100, grid: { color: 'rgba(148,163,184,.25)' } }, x: { grid: { display: false } } }, plugins: { legend: { display: false }, tooltip: { mode: 'index', intersect: false } } } });
    icons();
  };
  draw();
}

// =====================================================================
// KEPALA SEKOLAH · progres nilai rapor (dipakai di ringkasan)
// =====================================================================
export async function leaderEraporWidget(host) {
  try {
    const d = (await api('/erapor/summary')).data;
    if (!d.classes.length) { host.innerHTML = empty('Belum ada periode rapor.', 'file-check'); return; }
    host.innerHTML = `<div class="progress-list">${d.classes.map((c) => { const pct = c.assignments ? Math.round(c.verified / c.assignments * 100) : 0; return `<div class="progress-row"><span>${esc(c.name)}</span><div class="bar"><i style="width:${pct}%"></i></div><span class="mono">${c.verified}/${c.assignments}</span><span class="mono subtle">${c.average === null ? '—' : f2(c.average)}</span></div>`; }).join('')}</div><p class="subtle mt">Kolom: mapel terverifikasi / total mapel · rata-rata nilai terverifikasi.</p>`;
  } catch (err) { host.innerHTML = `<p class="subtle">${esc(err.message)}</p>`; }
}

// =====================================================================
// Revisi 2026-12 · Bersama: mode input, impor Daftar Nilai, dokumen rapor
// =====================================================================
const n2 = (v) => (v === null || v === undefined || v === '' ? '—' : f2(v));
const LOG_LABEL = { created: 'Lembar dibuat', submitted: 'Dikirim ke Operator', verified: 'Diverifikasi Operator', returned: 'Dikembalikan Operator', exported: 'Diekspor ke format e-Rapor', imported: 'Daftar Nilai diimpor', attachment: 'Lampiran PDF diunggah', attachment_removed: 'Lampiran PDF dihapus', mode_editor: 'Beralih ke editor TP' };
const logsHtml = (logs) => (logs.length ? `<ol class="timeline">${logs.map((l) => `<li><strong>${esc(LOG_LABEL[l.action] || l.action)}</strong><span class="subtle">${fmtDateTime(l.created_at)} · ${esc(l.actor_name || 'Sistem')}</span>${l.notes ? `<p>${esc(l.notes)}</p>` : ''}</li>`).join('')}</ol>` : empty('Belum ada riwayat.', 'history'));
const predChip = (p, auto) => (p ? `<span class="pred pred-${esc(String(p)[0].toLowerCase())}" title="${auto ? 'Dihitung otomatis dari KKM' : 'Sesuai berkas'}">${esc(p)}${auto ? '<sup>auto</sup>' : ''}</span>` : '<span class="subtle">—</span>');
const modeSwitch = (mode) => `<div class="segmented mode-switch" role="group" aria-label="Cara input nilai">
  <button type="button" class="${mode === 'import' ? 'active' : ''}" data-mode="import" aria-pressed="${mode === 'import'}">${icon('file-spreadsheet')} Impor Daftar Nilai (Excel)</button>
  <button type="button" class="${mode === 'editor' ? 'active' : ''}" data-mode="editor" aria-pressed="${mode === 'editor'}">${icon('table-2')} Isi TP di SIAKAD</button></div>`;
const sheetBanner = (d) => (d.sheet.status === 'returned' ? `<div class="notice warn mb">${icon('undo-2')}<span><strong>Dikembalikan Operator:</strong> ${esc(d.sheet.review_reason || '')}</span></div>`
  : d.sheet.status === 'submitted' ? `<div class="notice mb">${icon('hourglass')}<span>Lembar sedang diverifikasi Operator (dikirim ${fmtDateTime(d.sheet.submitted_at)}). Perubahan hanya dapat dilakukan bila Operator mengembalikan lembar.</span></div>`
    : d.sheet.status === 'verified' ? `<div class="notice ok mb">${icon('badge-check')}<span>Terverifikasi oleh ${esc(d.sheet.verified_by_name || 'Operator')} pada ${fmtDateTime(d.sheet.verified_at)}. Nilai siap diekspor ke e-Rapor dan tampil pada rapor murid.</span></div>`
      : d.period.status !== 'open' ? `<div class="notice warn mb">${icon('lock')}<span>Periode rapor tidak sedang dibuka. Lembar hanya dapat dilihat.</span></div>` : '');
const sheetHeadHtml = (d, n) => `<div class="sheet-head"><div><div class="eyebrow">${esc(d.period.label)} · Semester ${Number(d.period.semester)}</div><h2>${esc(d.assignment.subject_name)} <span class="muted">· ${esc(d.assignment.class_name)}</span></h2>
  <p class="subtle">${esc(d.assignment.teacher_name)} · ${n} murid · Versi ${Number(d.sheet.version_no || 1)}</p></div>${statusChip(d.sheet.id ? d.sheet.status : 'none')}</div>`;
function wideModal(title, html, testid) {
  const dlg = openModal(title, html, testid);
  dlg.classList.add('modal-wide');
  dlg.addEventListener('close', () => dlg.classList.remove('modal-wide'), { once: true });
  return dlg;
}
function bindModeSwitch(host, current, setMode) {
  host.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { if (b.dataset.mode !== current && setMode) setMode(b.dataset.mode); }; });
}

// Pilih tampilan lembar: lembar lama berbasis TP tetap memakai editor; lembar baru default impor Excel.
function renderSheet(host, d, onChanged, mode) {
  const m = mode || (d.sheet.id && d.sheet.input_mode === 'editor' ? 'editor' : 'import');
  const setMode = (x) => renderSheet(host, d, onChanged, x);
  if (m === 'editor') renderEditor(host, d, onChanged, setMode); else renderImport(host, d, onChanged, setMode);
}

function importedTable(d) {
  const resOf = (id) => d.results.find((r) => Number(r.student_record_id) === Number(id)) || {};
  return `<div class="table-wrap"><table class="data compact dn-result"><thead><tr><th>No</th><th>Murid</th><th>KKM</th><th>Pengetahuan</th><th>Keterampilan</th><th>Nilai akhir</th><th>Capaian kompetensi</th></tr></thead><tbody>${d.roster.map((st, i) => {
    const r = resOf(st.student_record_id); const fin = num(r.final_score); const below = fin !== null && fin < Number(d.sheet.kktp);
    return `<tr class="${below ? 'row-below' : ''}"><td class="mono">${i + 1}</td><td><strong>${esc(st.full_name)}</strong><div class="subtle mono">${esc(st.student_number || '')}</div></td><td class="mono">${f2(d.sheet.kktp)}</td>
      <td><span class="mono">${n2(r.knowledge_score)}</span> ${predChip(r.knowledge_predicate)}</td><td><span class="mono">${n2(r.skill_score)}</span> ${predChip(r.skill_predicate)}</td>
      <td class="mono"><strong>${r.rapor_score ?? '—'}</strong>${below ? ' <span class="below" title="Di bawah KKM">▼</span>' : ''}</td>
      <td class="desc-cell">${r.knowledge_desc ? `<p><span class="subtle">P:</span> ${esc(r.knowledge_desc)}</p>` : ''}${r.skill_desc ? `<p><span class="subtle">K:</span> ${esc(r.skill_desc)}</p>` : ''}${!r.knowledge_desc && !r.skill_desc ? '<span class="subtle">—</span>' : ''}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function renderImport(host, d, onChanged, setMode) {
  const editable = d.period.status === 'open' && ['draft', 'returned'].includes(d.sheet.status);
  const imported = !!d.sheet.id && d.sheet.input_mode === 'import';
  const filled = imported ? d.roster.filter((st) => num((d.results.find((r) => Number(r.student_record_id) === Number(st.student_record_id)) || {}).final_score) !== null).length : 0;
  const tplHref = `/api/erapor/template?period_id=${Number(d.period.id)}&assignment_id=${Number(d.assignment.teaching_assignment_id)}`;
  let pendingFile = null;
  host.innerHTML = `<section class="card erapor-sheet">
    ${sheetHeadHtml(d, d.roster.length)}
    <div class="row between wrap mb">${modeSwitch('import')}<span class="subtle">Nilai akhir = rata-rata angka Pengetahuan & Keterampilan yang terisi (dibulatkan).</span></div>
    ${sheetBanner(d)}
    ${d.sheet.id && d.sheet.input_mode === 'editor' ? `<div class="notice mb">${icon('info')}<span>Lembar ini sebelumnya diisi melalui editor TP. Hasil impor Daftar Nilai akan menggantikan nilai rapornya.</span></div>` : ''}
    <div class="dn-steps">
      <article class="dn-step"><span class="dn-num">1</span><div><h4>Unduh template</h4><p class="subtle">Daftar Nilai format sekolah berisi identitas kelas, mapel, KKM, dan daftar murid ${esc(d.assignment.class_name)}${imported ? ' beserta nilai yang sudah diimpor' : ''}.</p><a class="btn btn-outline btn-sm" href="${tplHref}" download data-testid="dn-template">${icon('download')} Template Excel</a></div></article>
      <article class="dn-step ${editable ? '' : 'is-disabled'}"><span class="dn-num">2</span><div><h4>Impor Daftar Nilai</h4><p class="subtle">Isi Angka, Predikat, dan Deskripsi, lalu unggah .xlsx. Murid dicocokkan melalui No. Induk; berkas sekolah yang memuat banyak kelas juga dapat dipakai.</p>
        <label class="dn-drop" id="dn-drop">${icon('file-up')}<span><strong>${editable ? 'Pilih atau seret berkas .xlsx' : 'Impor tidak tersedia'}</strong><small class="subtle">${editable ? 'Maks. 5 MB · template Daftar Nilai' : 'Lembar terkunci atau periode ditutup'}</small></span><input type="file" id="dn-file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ${editable ? '' : 'disabled'} data-testid="dn-file"></label></div></article>
      <article class="dn-step"><span class="dn-num">3</span><div><h4>Lampiran PDF <span class="subtle">(opsional)</span></h4><p class="subtle">PDF Daftar Nilai bertanda tangan sebagai bukti untuk Operator. Lampiran tidak dibaca sebagai nilai.</p><div id="dn-attach"></div></div></article>
    </div>
    <div id="dn-preview"></div>
    ${imported ? `<div class="dn-current"><div class="row between wrap"><h3>${icon('table-2')} Nilai tersimpan</h3><span class="subtle">${d.sheet.import_file_name ? `${icon('file-spreadsheet')} ${esc(d.sheet.import_file_name)} · ` : ''}${d.sheet.imported_at ? fmtDateTime(d.sheet.imported_at) : ''}</span></div>${importedTable(d)}</div>` : ''}
    ${editable && imported ? `<div class="sheet-actions"><span class="subtle">${filled}/${d.roster.length} murid bernilai</span><div class="row"><button class="btn btn-primary" id="dn-submit" data-testid="dn-submit">${icon('send')} Kirim ke Operator</button></div></div>` : ''}
    <details class="mt"><summary>${icon('history')} Riwayat lembar</summary><div class="mt">${logsHtml(d.logs)}</div></details>
  </section>`;
  bindModeSwitch(host, 'import', setMode);
  const refresh = async () => { const fresh = (await api(`/erapor/sheets/${d.sheet.id}`)).data; renderSheet(host, fresh, onChanged, 'import'); onChanged(); };

  // ---- Lampiran PDF
  const attach = $('#dn-attach', host);
  if (!d.sheet.id) attach.innerHTML = `<p class="subtle">${icon('info')} Tersedia setelah hasil impor disimpan.</p>`;
  else {
    attach.innerHTML = `${d.sheet.attachment_name ? `<div class="attach-row">${icon('file-text')}<a href="/api/erapor/sheets/${Number(d.sheet.id)}/attachment" target="_blank" rel="noopener">${esc(d.sheet.attachment_name)}</a>${editable ? `<button type="button" class="icon-btn icon-btn-sm" id="dn-attach-del" aria-label="Hapus lampiran" title="Hapus lampiran">${icon('trash-2')}</button>` : ''}</div>` : '<p class="subtle">Belum ada lampiran.</p>'}
      ${editable ? `<label class="btn btn-outline btn-sm">${icon('paperclip')} ${d.sheet.attachment_name ? 'Ganti PDF' : 'Unggah PDF'}<input type="file" id="dn-pdf" accept="application/pdf,.pdf" hidden></label>` : ''}`;
    const pdf = $('#dn-pdf', host);
    if (pdf) pdf.onchange = async () => {
      const file = pdf.files[0]; if (!file) return;
      if (file.size > 5 * 1024 * 1024) { toast('Ukuran PDF melebihi 5 MB.', 'error'); return; }
      const fd = new FormData(); fd.append('file', file);
      try { const r = await api(`/erapor/sheets/${d.sheet.id}/attachment`, { method: 'POST', form: fd }); toast(r.message); await refresh(); } catch (err) { toast(err.message, 'error'); }
    };
    const del = $('#dn-attach-del', host);
    if (del) del.onclick = async () => {
      const ok = await confirmDialog({ title: 'Hapus lampiran PDF?', message: 'Lampiran Daftar Nilai akan dihapus dari lembar ini.', confirmText: 'Hapus', danger: true });
      if (!ok) return;
      try { const r = await api(`/erapor/sheets/${d.sheet.id}/attachment`, { method: 'DELETE' }); toast(r.message); await refresh(); } catch (err) { toast(err.message, 'error'); }
    };
  }

  // ---- Unggah & pratinjau
  const formFor = (file) => { const fd = new FormData(); fd.append('period_id', String(d.period.id)); fd.append('teaching_assignment_id', String(d.assignment.teaching_assignment_id)); fd.append('file', file); return fd; };
  const preview = $('#dn-preview', host);
  const showPreview = (p) => {
    const s = p.summary; let onlyIssues = false;
    const rowHtml = (r) => `<tr class="${r.errors.length ? 'row-bad' : !r.student_record_id ? 'row-muted' : r.warnings.length ? 'row-warn' : ''}" data-issue="${r.errors.length || r.warnings.length || !r.student_record_id ? 1 : 0}">
      <td class="mono">${Number(r.excel_row)}</td><td>${esc(r.name || '—')}<div class="subtle mono">${esc(r.induk || '')}</div></td>
      <td>${r.student_record_id ? `${esc(r.student_name)}<div class="subtle">via ${esc(r.matched_by)}</div>` : '<span class="subtle">—</span>'}</td>
      <td class="mono">${n2(r.knowledge_score)}</td><td>${predChip(r.knowledge_predicate, r.knowledge_predicate_auto)}</td>
      <td class="mono">${n2(r.skill_score)}</td><td>${predChip(r.skill_predicate, r.skill_predicate_auto)}</td>
      <td class="mono"><strong>${r.rapor_score ?? '—'}</strong></td>
      <td class="dn-notes">${r.errors.map((e) => `<span class="dn-err">${icon('circle-alert')} ${esc(e)}</span>`).join('')}${r.warnings.map((w) => `<span class="dn-warn">${icon('triangle-alert')} ${esc(w)}</span>`).join('')}${(r.knowledge_desc || r.skill_desc) && !r.errors.length ? `<details><summary>Deskripsi</summary>${r.knowledge_desc ? `<p><strong>P:</strong> ${esc(r.knowledge_desc)}</p>` : ''}${r.skill_desc ? `<p><strong>K:</strong> ${esc(r.skill_desc)}</p>` : ''}</details>` : ''}</td></tr>`;
    preview.innerHTML = `<div class="dn-preview">
      <div class="row between wrap"><div><h3>${icon('scan-search')} Pratinjau impor</h3><p class="subtle">${esc(p.file_name)} · sheet "${esc(p.block.sheet)}" baris ${Number(p.block.header_row)}${p.block.class_label ? ` · ${esc(p.block.class_label)}` : ''}${p.block.subject_label ? ` · ${esc(p.block.subject_label)}` : ''} · KKM ${f2(p.kktp)}</p></div>
        <div class="chips">${chip(`${s.filled}/${s.roster} murid bernilai`, s.filled === s.roster ? 'ok' : 'warn', 'users')}${s.unmatched ? chip(`${s.unmatched} baris tidak cocok`, 'warn', 'user-x') : ''}${s.errors ? chip(`${s.errors} kesalahan`, 'bad', 'circle-alert') : chip('Tanpa kesalahan', 'ok', 'circle-check')}${s.warnings ? chip(`${s.warnings} peringatan`, 'warn', 'triangle-alert') : ''}</div></div>
      ${p.hints.map((h) => `<div class="notice mt">${icon('info')}<span>${esc(h)}</span></div>`).join('')}
      ${p.missing.length ? `<div class="notice warn mt">${icon('user-round-x')}<span><strong>${p.missing.length} murid kelas belum ada di berkas:</strong> ${p.missing.slice(0, 12).map((m) => esc(m.full_name)).join(', ')}${p.missing.length > 12 ? ', …' : ''}</span></div>` : ''}
      <div class="row between wrap mt"><label class="check-inline"><input type="checkbox" id="dn-only-issues"> Tampilkan hanya baris bermasalah</label><span class="subtle">Kesalahan harus diperbaiki di Excel; peringatan tidak menghalangi penyimpanan.</span></div>
      <div class="table-wrap mt"><table class="data compact dn-table"><thead><tr><th>Baris</th><th>Di berkas</th><th>Dicocokkan ke</th><th>P · Angka</th><th>Pred.</th><th>K · Angka</th><th>Pred.</th><th>Akhir</th><th>Catatan</th></tr></thead><tbody>${p.rows.map(rowHtml).join('')}</tbody></table></div>
      <div class="form-actions"><button type="button" class="btn btn-ghost" id="dn-cancel">Batal</button><button type="button" class="btn btn-primary" id="dn-commit" data-testid="dn-commit" ${s.errors || !s.filled || !p.editable ? 'disabled' : ''}>${icon('save')} Simpan hasil impor</button></div>
    </div>`;
    $('#dn-only-issues', preview).onchange = (e) => { onlyIssues = e.target.checked; preview.querySelectorAll('tbody tr').forEach((tr) => { tr.hidden = onlyIssues && tr.dataset.issue !== '1'; }); };
    $('#dn-cancel', preview).onclick = () => { preview.innerHTML = ''; pendingFile = null; };
    $('#dn-commit', preview).onclick = (e) => withLoading(e.currentTarget, async () => {
      if (d.sheet.id && d.sheet.input_mode === 'editor') {
        const ok = await confirmDialog({ title: 'Ganti nilai editor TP?', message: 'Nilai rapor lembar ini akan memakai hasil impor Daftar Nilai. Data TP lama tetap tersimpan namun tidak dipakai.', confirmText: 'Simpan hasil impor' });
        if (!ok) return;
      }
      try {
        const r = await api('/erapor/import/commit', { method: 'POST', form: formFor(pendingFile) });
        toast(r.message); renderSheet(host, r.data, onChanged, 'import'); onChanged();
      } catch (err) {
        const rows = err.details?.rows;
        toast(rows ? `${err.message} Baris: ${rows.slice(0, 5).map((x) => x.excel_row).join(', ')}.` : err.message, 'error');
      }
    });
    icons();
    preview.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const upload = async (file) => {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) { toast('Pilih berkas Excel berformat .xlsx.', 'error'); return; }
    if (file.size > 5 * 1024 * 1024) { toast('Ukuran berkas melebihi 5 MB.', 'error'); return; }
    pendingFile = file;
    preview.innerHTML = '<div class="skeleton"></div>';
    try { showPreview((await api('/erapor/import/preview', { method: 'POST', form: formFor(file) })).data); }
    catch (err) { preview.innerHTML = `<div class="form-error">${icon('circle-alert')} ${esc(err.message)}</div>`; pendingFile = null; icons(); }
  };
  const input = $('#dn-file', host); const drop = $('#dn-drop', host);
  if (editable) {
    input.onchange = () => { upload(input.files[0]); input.value = ''; };
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); upload(e.dataTransfer.files[0]); });
  }
  const submit = $('#dn-submit', host);
  if (submit) submit.onclick = (e) => withLoading(e.currentTarget, async () => {
    if (filled < d.roster.length) { toast(`Masih ada ${d.roster.length - filled} murid tanpa nilai. Lengkapi Daftar Nilai lalu impor ulang.`, 'error'); return; }
    const ok = await confirmDialog({ title: 'Kirim nilai ke Operator?', message: `Lembar ${d.assignment.subject_name} ${d.assignment.class_name} akan dikunci dan diperiksa Operator. Anda menerima notifikasi bila diverifikasi atau dikembalikan.`, confirmText: 'Kirim sekarang' });
    if (!ok) return;
    try { const r = await api(`/erapor/sheets/${d.sheet.id}/submit`, { method: 'POST', body: {} }); toast(r.message); await refresh(); }
    catch (err) { const miss = err.details?.missing; toast(miss ? `${err.message} Contoh: ${miss.slice(0, 3).map((m) => m.student).join(', ')}` : err.message, 'error'); }
  });
  icons();
}

// ----- Dokumen rapor (mengikuti PDF rapor resmi sekolah) -----
const longDate = (s) => { if (!s) return ''; const dt = new Date(`${String(s).slice(0, 10)}T00:00:00`); return Number.isNaN(dt.getTime()) ? String(s) : dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }); };
const para = (t) => esc(t || '').replace(/\n/g, '<br>');
function reportDocHtml(r) {
  const ex = r.extracurricular || [];
  const exNote = (e) => (e.note ? `${para(e.note)}${e.predicate ? ` <span class="rapor-pred">(Predikat ${esc(e.predicate)})</span>` : ''}` : e.predicate ? `Predikat ${esc(e.predicate)}` : '-');
  const foot = `${esc(r.class.name)} | ${esc(r.student.full_name)} | ${esc(r.student.student_number || '-')}`;
  return `<article class="rapor-doc" aria-label="Rapor ${esc(r.student.full_name)}">
    <table class="rapor-id"><tbody>
      <tr><td>Nama Murid</td><td>: <strong>${esc(String(r.student.full_name).toUpperCase())}</strong></td><td>Kelas</td><td>: ${esc(r.class.name)}</td></tr>
      <tr><td>NIS/NISN</td><td>: ${esc(r.student.student_number || '-')} / ${esc(r.student.nisn || '-')}</td><td>Fase</td><td>: ${esc(r.class.fase)}</td></tr>
      <tr><td>Sekolah</td><td>: ${esc(r.school.name)}</td><td>Semester</td><td>: ${Number(r.period.semester)}</td></tr>
      <tr><td>Alamat</td><td>: ${esc(r.school.address || '-')}</td><td>Tahun Ajaran</td><td>: ${esc(r.period.academic_year)}</td></tr>
    </tbody></table>
    <h2 class="rapor-title">LAPORAN HASIL BELAJAR</h2>
    ${r.complete ? '' : `<p class="rapor-provisional no-print">${icon('hourglass')} Rapor sementara: ${r.pending.length} mapel belum diverifikasi Operator (${r.pending.map((p) => esc(p.name)).join(', ')}).</p>`}
    <table class="rapor-table"><thead><tr><th class="c w-no">No</th><th class="w-subject">Mata Pelajaran</th><th class="c w-score">Nilai Akhir</th><th>Capaian Kompetensi</th></tr></thead><tbody>
      ${r.groups.map((g) => `<tr class="rapor-group"><td colspan="4">${esc(g.label)}</td></tr>${g.subjects.map((s) => `<tr><td class="c">${s.no}</td><td>${esc(s.name)}</td><td class="c"><strong>${s.score ?? '-'}</strong></td><td class="rapor-capaian">${s.achieved ? `<p>${para(s.achieved)}</p>` : ''}${s.improve ? `<p>${para(s.improve)}</p>` : ''}${!s.achieved && !s.improve ? '-' : ''}</td></tr>`).join('')}`).join('') || '<tr><td colspan="4" class="c">Belum ada nilai terverifikasi.</td></tr>'}
    </tbody></table>
    <section class="rapor-box"><h4>Kokurikuler</h4><p>${r.cocurricular ? para(r.cocurricular) : '-'}</p></section>
    <table class="rapor-table"><thead><tr><th class="c w-no">No</th><th class="w-subject">Ekstrakurikuler</th><th>Keterangan</th></tr></thead><tbody>
      ${ex.length ? ex.map((e, i) => `<tr><td class="c">${i + 1}</td><td>${esc(e.name)}</td><td>${exNote(e)}</td></tr>`).join('') : '<tr><td class="c">-</td><td>-</td><td>-</td></tr>'}
    </tbody></table>
    <div class="rapor-split">
      <table class="rapor-table rapor-att"><thead><tr><th colspan="2">Ketidakhadiran</th></tr></thead><tbody>
        <tr><td>Sakit</td><td>: ${Number(r.attendance.sick)} hari</td></tr><tr><td>Izin</td><td>: ${Number(r.attendance.permission)} hari</td></tr><tr><td>Tanpa Keterangan</td><td>: ${Number(r.attendance.absent)} hari</td></tr>
      </tbody></table>
      <section class="rapor-box"><h4>Catatan Wali Kelas</h4><p>${r.homeroom_note ? para(r.homeroom_note) : '-'}</p></section>
    </div>
    <section class="rapor-box rapor-parent"><h4>Tanggapan Orang Tua/Wali Murid</h4><div class="rapor-blank"></div></section>
    <div class="rapor-sign">
      <div><p>Orang Tua Murid</p><div class="sig-space"></div><p>....................................</p></div>
      <div><p>${esc(r.place || '....................')}, ${r.report_date ? esc(longDate(r.report_date)) : '....................'}</p><p>Wali Kelas</p><div class="sig-space"></div><p class="sig-name">${esc(r.homeroom?.full_name || '....................................')}</p><p>NIP. ${esc(r.homeroom?.nip || '')}</p></div>
    </div>
    <div class="rapor-sign rapor-sign-center"><div><p>Mengetahui,</p><p>Kepala Sekolah</p><div class="sig-space"></div><p class="sig-name">${esc(r.principal.name || '....................................')}</p><p>NIP. ${esc(r.principal.nip || '')}</p></div></div>
    <footer class="rapor-foot">${foot}</footer>
  </article>`;
}
function printDoc(title, html) {
  const w = window.open('', '_blank', 'width=900,height=1000');
  if (!w) { toast('Izinkan pop-up untuk mencetak rapor.', 'error'); return; }
  w.document.write(`<!doctype html><html lang="id" data-theme="light"><head><meta charset="utf-8"><title>${esc(title)}</title><link rel="stylesheet" href="/css/app.css"></head><body class="print-body rapor-print">${html}</body></html>`);
  w.document.close();
  // onclick inline diblokir CSP; dialog cetak dipanggil dari jendela utama setelah CSS dan font siap,
  // dengan batas waktu cadangan agar tetap tercetak bila event load tidak terpicu.
  let printed = false;
  const go = () => { if (printed) return; printed = true; try { w.focus(); w.print(); } catch { /* cetak manual */ } };
  const css = w.document.querySelector('link[rel="stylesheet"]');
  if (css) css.addEventListener('load', () => { Promise.resolve(w.document.fonts?.ready).finally(() => setTimeout(go, 120)); });
  setTimeout(go, 2500);
}

// =====================================================================
// OPERATOR · Pengaturan rapor & metadata mapel (dipanggil dari halaman verifikasi)
// =====================================================================
async function raporSettingsPanel(box, periodId) {
  if (!periodId) { box.innerHTML = empty('Pilih periode rapor terlebih dahulu.', 'calendar'); return; }
  const s = (await api(`/erapor/periods/${periodId}/settings`)).data;
  box.innerHTML = `<form id="rs-form" class="form-grid">
    <label class="field"><span>Tempat penerbitan rapor</span><input class="input" name="report_place" maxlength="80" value="${esc(s.report_place || '')}" placeholder="Contoh: Sunggal"></label>
    <label class="field"><span>Tanggal rapor</span><input class="input" type="date" name="report_date" value="${esc(s.report_date || '')}"></label>
    <label class="field"><span>Nama kepala sekolah</span><input class="input" name="principal_name" maxlength="150" value="${esc(s.principal_name || '')}"></label>
    <label class="field"><span>NIP kepala sekolah</span><input class="input" name="principal_nip" maxlength="40" value="${esc(s.principal_nip || '')}" placeholder="Kosongkan bila tidak ada"></label>
    <div class="field"><span>&nbsp;</span><button class="btn btn-primary">${icon('save')} Simpan pengaturan</button></div></form>
    <p class="subtle mt">Dipakai pada blok tanda tangan rapor murid, template Daftar Nilai, dan leger semester ini.</p>`;
  $('#rs-form', box).onsubmit = (e) => {
    e.preventDefault(); const f = e.currentTarget;
    withLoading(f.querySelector('button'), async () => {
      try { const r = await api(`/erapor/periods/${periodId}/settings`, { method: 'PUT', body: { report_place: f.report_place.value.trim(), report_date: f.report_date.value || '', principal_name: f.principal_name.value.trim(), principal_nip: f.principal_nip.value.trim() } }); toast(r.message); }
      catch (err) { toast(err.message, 'error'); }
    });
  };
  icons();
}

async function subjectMetaPanel(box, classId) {
  const rows = (await api(`/erapor/subjects${classId ? `?class_id=${classId}` : ''}`)).data;
  const groups = [['umum', 'Umum'], ['kejuruan', 'Kejuruan'], ['muatan_lokal', 'Muatan lokal']];
  box.innerHTML = `<p class="subtle">${classId ? 'Mata pelajaran yang diajarkan pada kelas terpilih.' : 'Semua mata pelajaran aktif. Pilih kelas pada filter untuk mempersempit daftar.'} Kode leger dipakai sebagai judul kolom leger (contoh PAIDBP, PP, BI); kosongkan untuk memakai kode otomatis. Kelompok dan urutan menentukan susunan Laporan Hasil Belajar.</p>
    ${rows.length ? `<div class="table-wrap mt"><table class="data compact"><thead><tr><th>Mata pelajaran</th><th>Kode leger</th><th>Kelompok rapor</th><th>Urutan</th><th></th></tr></thead><tbody>${rows.map((s) => `<tr data-subject="${Number(s.id)}">
      <td><strong>${esc(s.name)}</strong><div class="subtle mono">${esc(s.code)}${s.grade_level ? ` · kelas ${esc(s.grade_level)}` : ''}</div></td>
      <td><input class="input input-sm mono" name="rapor_code" maxlength="20" value="${esc(s.rapor_code || '')}" placeholder="${esc(s.auto_code)}" aria-label="Kode leger ${esc(s.name)}"></td>
      <td><select class="input input-sm" name="rapor_group" aria-label="Kelompok ${esc(s.name)}">${groups.map(([k, l]) => `<option value="${k}" ${s.rapor_group === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td><input class="input input-sm" type="number" min="0" max="999" name="rapor_order" value="${s.rapor_order ?? ''}" placeholder="—" aria-label="Urutan ${esc(s.name)}"></td>
      <td><button type="button" class="btn btn-outline btn-sm" data-save-subject>${icon('save')} Simpan</button></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada mata pelajaran.', 'book-x')}`;
  box.querySelectorAll('[data-save-subject]').forEach((b) => { b.onclick = () => withLoading(b, async () => {
    const tr = b.closest('tr'); const order = tr.querySelector('[name=rapor_order]').value;
    try {
      const r = await api(`/erapor/subjects/${tr.dataset.subject}/meta`, { method: 'PUT', body: { rapor_code: tr.querySelector('[name=rapor_code]').value.trim(), rapor_group: tr.querySelector('[name=rapor_group]').value, rapor_order: order === '' ? null : Number(order) } });
      toast(r.message);
    } catch (err) { toast(err.message, 'error'); }
  }); });
  icons();
}

// =====================================================================
// WALI KELAS / OPERATOR · Leger, data rapor murid, dan cetak rapor
// =====================================================================
const PRED_OPTIONS = ['', 'A', 'B', 'C', 'D'];
export async function homeroomLegerPage(el) {
  const isOperator = state.user?.permissions?.includes('erapor.verify');
  const [periods, classes] = await Promise.all([
    api('/erapor/periods').then((r) => r.data),
    isOperator ? api('/academics/setup-options').then((r) => (r.data.classes || []).filter((c) => Number(c.is_active))) : api('/erapor/homeroom/classes').then((r) => r.data),
  ]);
  let tab = 'leger'; let d = null; let dirty = false; let rows = [];
  el.innerHTML = `${pageHead('Leger & Rapor Kelas', 'Leger nilai seluruh mata pelajaran, data rapor yang dilengkapi wali kelas (ketidakhadiran, ekstrakurikuler, kokurikuler, catatan), dan rapor murid siap cetak.', `<button class="btn btn-outline" id="lg-export" disabled>${icon('file-spreadsheet')} Leger resmi (.xlsx)</button><button class="btn btn-outline" data-print-page>${icon('printer')} Cetak halaman</button>`, 'Wali kelas · e-Rapor')}
    <div class="card mb toolbar"><label class="field"><span>Kelas</span><select class="input" id="lg-class"><option value="">Pilih kelas</option>${classes.map((c) => `<option value="${Number(c.id)}">${esc(c.name)}${c.academic_year ? ` · ${esc(c.academic_year)}` : ''}</option>`).join('')}</select></label>
    <label class="field"><span>Periode rapor</span><select class="input" id="lg-period">${periodOptions(periods, periods.find((p) => p.status === 'open')?.id || periods[0]?.id)}</select></label></div>
    <div class="tabs no-print" id="lg-tabs">${[['leger', 'table-2', 'Leger nilai'], ['data', 'clipboard-pen', 'Data rapor murid'], ['rapor', 'file-text', 'Rapor murid']].map(([k, ic, l]) => `<button type="button" data-tab="${k}" class="${k === tab ? 'active' : ''}">${icon(ic)} ${l}</button>`).join('')}</div>
    <div id="lg-body">${classes.length ? empty('Pilih kelas dan periode untuk menampilkan leger.', 'table-2') : empty('Anda belum memiliki penugasan wali kelas aktif.', 'user-x')}</div>`;
  const body = $('#lg-body', el);
  const ids = () => ({ cid: Number($('#lg-class', el).value), pid: Number($('#lg-period', el).value) });
  const toRows = () => d.students.map((st) => {
    const sem = st.semester;
    return {
      id: Number(st.student_record_id), name: st.full_name, nis: st.student_number, auto: st.attendance_days,
      sick: sem?.sick_days ?? null, permission: sem?.permission_days ?? null, absent: sem?.absent_days ?? null,
      extracurricular: (sem?.extracurricular || []).map((e) => ({ name: e.name, predicate: e.predicate || '', note: e.note || '' })),
      cocurricular_text: sem?.cocurricular_text || '', homeroom_note: sem?.homeroom_note || '', saved: !!sem,
    };
  });
  const load = async () => {
    const { cid, pid } = ids();
    $('#lg-export', el).disabled = !(cid && pid);
    if (!cid || !pid) return;
    if (dirty && !(await confirmDialog({ title: 'Buang perubahan?', message: 'Data rapor murid yang belum disimpan akan hilang.', confirmText: 'Buang', danger: true }))) return;
    body.innerHTML = '<div class="skeleton"></div>';
    try { d = (await api(`/erapor/homeroom/${cid}/${pid}`)).data; rows = toRows(); dirty = false; draw(); }
    catch (err) { body.innerHTML = `<div class="form-error">${esc(err.message)}</div>`; }
  };
  const subjCode = (s) => s.leger_code || s.rapor_code || s.subject_code || s.subject_name;
  const drawLeger = () => {
    const done = d.subjects.filter((s) => s.status === 'verified').length;
    const att = (r) => ({ s: r.sick ?? r.auto.sick, i: r.permission ?? r.auto.permission, a: r.absent ?? r.auto.absent });
    return `<div class="card mb"><div class="row between wrap"><h3>${esc(d.class.name)} · ${esc(d.period.label)}</h3><div class="progress-inline"><div class="bar"><i style="width:${d.subjects.length ? Math.round(done / d.subjects.length * 100) : 0}%"></i></div><span>${done}/${d.subjects.length} mapel terverifikasi</span></div></div>
      <div class="chips mt">${d.subjects.map((s) => `<span class="subject-status" title="${esc(s.teacher_name)}"><span class="mono">${esc(subjCode(s))}</span> ${esc(s.subject_name)} ${statusChip(s.status)}</span>`).join('')}</div></div>
      <div class="table-wrap"><table class="data compact leger"><thead><tr><th>No</th><th class="sticky-col">Nama murid</th>${d.subjects.map((s) => `<th title="${esc(s.subject_name)} · ${esc(s.teacher_name)}">${esc(subjCode(s))}</th>`).join('')}<th>Rata-rata</th><th title="Sakit (hari)">S</th><th title="Izin (hari)">I</th><th title="Tanpa keterangan (hari)">A</th></tr></thead><tbody>${d.students.map((st, i) => {
        const v = st.scores.map((x) => (x && x.rapor_score !== null ? x.rapor_score : null)); const f = v.filter((x) => x !== null); const a = att(rows[i]);
        return `<tr><td>${i + 1}</td><td class="sticky-col">${esc(st.full_name)}<div class="subtle mono">${esc(st.student_number || '')}</div></td>${st.scores.map((x, j) => `<td class="mono ${x && x.status !== 'verified' ? 'unverified' : ''} ${x && x.rapor_score !== null && d.subjects[j].kktp && x.rapor_score < Number(d.subjects[j].kktp) ? 'below' : ''}">${x && x.rapor_score !== null ? x.rapor_score : '—'}</td>`).join('')}<td class="mono"><strong>${f.length ? f2(f.reduce((p, q) => p + q, 0) / f.length) : '—'}</strong></td><td class="mono">${a.s}</td><td class="mono">${a.i}</td><td class="mono">${a.a}</td></tr>`;
      }).join('')}</tbody></table></div>
      <p class="subtle mt">Angka miring = lembar belum diverifikasi Operator (tidak ikut leger resmi). Merah = di bawah KKM. S/I/A dalam hari: isian wali kelas, atau otomatis dari presensi tervalidasi bila belum diisi.</p>`;
  };
  const exSummary = (r) => (r.extracurricular.length ? r.extracurricular.map((e) => `<span class="ex-chip">${esc(e.name)}${e.predicate ? ` · ${esc(e.predicate)}` : ''}</span>`).join('') : '<span class="subtle">—</span>');
  const drawData = () => {
    const editable = d.can_edit_semester;
    return `<div class="card mb"><div class="row between wrap"><div><h3>${icon('clipboard-pen')} Data rapor murid</h3><p class="subtle">Diisi wali kelas untuk halaman rapor: ketidakhadiran (hari), ekstrakurikuler, kokurikuler, dan catatan wali kelas.</p></div>
      ${editable ? `<div class="row wrap"><button type="button" class="btn btn-outline btn-sm" id="hd-auto">${icon('wand-2')} Isi S/I/A dari presensi</button><button type="button" class="btn btn-outline btn-sm" id="hd-ex-all">${icon('users')} Ekstrakurikuler untuk semua</button><button type="button" class="btn btn-outline btn-sm" id="hd-co-all">${icon('layers')} Kokurikuler untuk semua</button></div>` : chip('Periode dikunci', 'neutral', 'lock')}</div>
      <div class="table-wrap mt"><table class="data compact sem-table"><thead><tr><th>No</th><th class="sticky-col">Murid</th><th title="Sakit">S</th><th title="Izin">I</th><th title="Tanpa keterangan">A</th><th>Ekstrakurikuler</th><th>Kokurikuler</th><th>Catatan wali kelas</th><th></th></tr></thead><tbody>${rows.map((r, i) => `<tr data-row="${i}">
        <td>${i + 1}</td><td class="sticky-col"><strong>${esc(r.name)}</strong><div class="subtle mono">${esc(r.nis || '')}</div></td>
        ${['sick', 'permission', 'absent'].map((k) => `<td><input class="input input-xs mono" type="number" min="0" max="366" data-k="${k}" value="${r[k] ?? ''}" placeholder="${Number(r.auto[k] || 0)}" ${editable ? '' : 'disabled'} aria-label="${{ sick: 'Sakit', permission: 'Izin', absent: 'Tanpa keterangan' }[k]} (hari) ${esc(r.name)}"></td>`).join('')}
        <td>${exSummary(r)}</td><td class="clip">${r.cocurricular_text ? esc(r.cocurricular_text) : '<span class="subtle">—</span>'}</td><td class="clip">${r.homeroom_note ? esc(r.homeroom_note) : '<span class="subtle">—</span>'}</td>
        <td>${editable ? `<button type="button" class="btn btn-ghost btn-sm" data-edit="${i}">${icon('pencil')} Ubah</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      ${editable ? `<div class="sheet-actions"><span class="subtle" id="hd-dirty">${dirty ? 'Ada perubahan yang belum disimpan.' : 'Placeholder abu-abu = hitungan otomatis dari presensi.'}</span><button type="button" class="btn btn-primary" id="hd-save">${icon('save')} Simpan data rapor</button></div>` : ''}
      <datalist id="ex-options">${(d.extracurricular_options || []).map((o) => `<option value="${esc(o)}"></option>`).join('')}</datalist></div>`;
  };
  // Kelengkapan data wali kelas: lengkap bila catatan wali kelas terisi; sebagian bila baru S/I/A, ekskul, atau kokurikuler.
  const semState = (st) => {
    const s = st.semester;
    const any = s && (s.homeroom_note || s.cocurricular_text || (s.extracurricular || []).length || [s.sick_days, s.permission_days, s.absent_days].some((v) => v !== null && v !== undefined));
    if (!any) return 'none';
    return s.homeroom_note ? 'full' : 'partial';
  };
  const drawRapor = () => `<div class="card mb"><div class="row between wrap"><div><h3>${icon('file-text')} Rapor murid</h3><p class="subtle">Pratinjau dan cetak rapor sesuai format sekolah. Hanya mapel terverifikasi yang tercetak; data wali kelas diambil dari tab Data rapor murid.</p></div>
      <button type="button" class="btn btn-primary" id="rp-print-all">${icon('printer')} Cetak semua rapor</button></div>
      ${(() => { const miss = [['report_place', 'tempat penerbitan'], ['report_date', 'tanggal rapor'], ['principal_name', 'nama kepala sekolah']].filter(([k]) => !d.settings?.[k]).map(([, l]) => l);
        return miss.length ? `<div class="notice warn mt">${icon('triangle-alert')}<span>Pengaturan rapor periode ini belum lengkap: ${esc(miss.join(', '))}. Operator mengisinya di Verifikasi Nilai Rapor → Pengaturan rapor semester.</span></div>` : ''; })()}
      <div class="table-wrap mt"><table class="data compact"><thead><tr><th>No</th><th>Murid</th><th>Mapel bernilai</th><th>Data wali kelas</th><th></th></tr></thead><tbody>${d.students.map((st, i) => {
        const has = st.scores.filter((x) => x && x.status === 'verified' && x.rapor_score !== null).length;
        return `<tr><td>${i + 1}</td><td><strong>${esc(st.full_name)}</strong><div class="subtle mono">${esc(st.student_number || '')}</div></td><td class="mono">${has}/${d.subjects.length}</td><td>${{ full: chip('Lengkap', 'ok', 'check'), partial: `<span title="Catatan wali kelas belum diisi">${chip('Sebagian', 'warn', 'circle-dot')}</span>`, none: chip('Belum diisi', 'neutral', 'circle-dashed') }[semState(st)]}</td>
          <td><button type="button" class="btn btn-outline btn-sm" data-report="${Number(st.student_record_id)}">${icon('eye')} Lihat rapor</button></td></tr>`;
      }).join('')}</tbody></table></div></div>`;
  const draw = () => {
    if (!d) return;
    body.innerHTML = tab === 'leger' ? drawLeger() : tab === 'data' ? drawData() : drawRapor();
    bindTab(); icons();
  };
  const markDirty = () => { dirty = true; const n = $('#hd-dirty', body); if (n) n.textContent = 'Ada perubahan yang belum disimpan.'; };
  const editStudent = (i) => {
    const r = rows[i];
    const exRows = [...r.extracurricular, { name: '', predicate: '', note: '' }].slice(0, Math.max(2, r.extracurricular.length + 1));
    const dlg = openModal(`Data rapor · ${r.name}`, `<form id="hd-form" class="stack">
      <fieldset class="ex-fieldset"><legend>Ekstrakurikuler</legend>${exRows.map((e, k) => `<div class="ex-edit" data-ex="${k}"><input class="input" name="ex_name" list="ex-options" maxlength="80" value="${esc(e.name)}" placeholder="Nama kegiatan, mis. Pramuka" aria-label="Nama ekstrakurikuler"><select class="input" name="ex_pred" aria-label="Predikat">${PRED_OPTIONS.map((p) => `<option value="${p}" ${e.predicate === p ? 'selected' : ''}>${p || 'Predikat'}</option>`).join('')}</select><textarea class="input" name="ex_note" rows="2" maxlength="500" placeholder="Keterangan (tampil di rapor)" aria-label="Keterangan ekstrakurikuler">${esc(e.note)}</textarea></div>`).join('')}
        <p class="subtle">Kosongkan nama untuk menghapus baris. Maksimal 8 kegiatan.</p></fieldset>
      <label class="field"><span>Kokurikuler</span><textarea class="input" name="co" rows="3" maxlength="1500">${esc(r.cocurricular_text)}</textarea></label>
      <label class="field"><span>Catatan wali kelas</span><textarea class="input" name="note" rows="3" maxlength="1500">${esc(r.homeroom_note)}</textarea></label>
      <div class="form-actions"><button type="button" class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary">${icon('check')} Terapkan</button></div></form>`, 'homeroom-student-dialog');
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    dlg.querySelector('#hd-form').onsubmit = (e) => {
      e.preventDefault();
      r.extracurricular = [...dlg.querySelectorAll('.ex-edit')].map((x) => ({ name: x.querySelector('[name=ex_name]').value.trim(), predicate: x.querySelector('[name=ex_pred]').value, note: x.querySelector('[name=ex_note]').value.trim() })).filter((x) => x.name).slice(0, 8);
      r.cocurricular_text = dlg.querySelector('[name=co]').value.trim(); r.homeroom_note = dlg.querySelector('[name=note]').value.trim();
      dirty = true; dlg.close(); draw();
    };
    icons();
  };
  const bulkDialog = (kind) => {
    const isEx = kind === 'ex';
    const dlg = openModal(isEx ? 'Ekstrakurikuler untuk semua murid' : 'Kokurikuler untuk semua murid', `<form id="bulk-form" class="stack">
      ${isEx ? `<label class="field"><span>Nama kegiatan</span><input class="input" name="bulk_name" list="ex-options-bulk" maxlength="80" required placeholder="Pramuka"></label>
        <label class="field"><span>Predikat bawaan</span><select class="input" name="pred">${PRED_OPTIONS.map((p) => `<option value="${p}">${p || '—'}</option>`).join('')}</select></label>
        <label class="field"><span>Keterangan bawaan</span><textarea class="input" name="note" rows="2" maxlength="500"></textarea></label><datalist id="ex-options-bulk">${(d.extracurricular_options || []).map((o) => `<option value="${esc(o)}"></option>`).join('')}</datalist>`
    : `<label class="field"><span>Deskripsi kokurikuler</span><textarea class="input" name="co" rows="4" maxlength="1500" required></textarea></label><label class="check-inline"><input type="checkbox" name="overwrite"> Timpa juga murid yang sudah berisi</label>`}
      <p class="subtle">${isEx ? 'Ditambahkan ke murid yang belum memiliki kegiatan dengan nama sama.' : 'Secara bawaan hanya mengisi murid yang masih kosong.'} Perubahan disimpan setelah menekan "Simpan data rapor".</p>
      <div class="form-actions"><button type="button" class="btn btn-ghost" data-close>Batal</button><button class="btn btn-primary">${icon('check')} Terapkan</button></div></form>`, 'homeroom-bulk-dialog');
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    dlg.querySelector('#bulk-form').onsubmit = (e) => {
      e.preventDefault(); const f = e.currentTarget;
      if (isEx) {
        const name = f.bulk_name.value.trim(); if (!name) return;
        rows.forEach((r) => { if (!r.extracurricular.some((x) => x.name.toLowerCase() === name.toLowerCase()) && r.extracurricular.length < 8) r.extracurricular.push({ name, predicate: f.pred.value, note: f.note.value.trim() }); });
      } else {
        const co = f.co.value.trim(); rows.forEach((r) => { if (f.overwrite.checked || !r.cocurricular_text) r.cocurricular_text = co; });
      }
      dirty = true; dlg.close(); draw(); toast('Diterapkan. Jangan lupa menyimpan data rapor.');
    };
    icons();
  };
  const openReport = async (sid) => {
    try {
      const r = (await api(`/erapor/report/${sid}/${d.period.id}`)).data;
      const dlg = wideModal(`Rapor · ${r.student.full_name}`, `<div class="rapor-preview">${reportDocHtml(r)}</div><div class="form-actions"><button type="button" class="btn btn-primary" id="rp-print-one">${icon('printer')} Cetak rapor</button></div>`, 'rapor-dialog');
      dlg.querySelector('#rp-print-one').onclick = () => printDoc(`Rapor ${r.student.full_name}`, reportDocHtml(r));
      icons();
    } catch (err) { toast(err.message, 'error'); }
  };
  const bindTab = () => {
    if (tab === 'data' && d.can_edit_semester) {
      body.querySelectorAll('input[data-k]').forEach((inp) => { inp.oninput = () => { const r = rows[Number(inp.closest('tr').dataset.row)]; r[inp.dataset.k] = inp.value === '' ? null : Math.max(0, Math.min(366, Math.round(Number(inp.value)))); markDirty(); }; });
      body.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => editStudent(Number(b.dataset.edit)); });
      $('#hd-auto', body).onclick = () => { rows.forEach((r) => { r.sick = Number(r.auto.sick || 0); r.permission = Number(r.auto.permission || 0); r.absent = Number(r.auto.absent || 0); }); dirty = true; draw(); toast('S/I/A diisi dari presensi tervalidasi. Periksa lalu simpan.'); };
      $('#hd-ex-all', body).onclick = () => bulkDialog('ex');
      $('#hd-co-all', body).onclick = () => bulkDialog('co');
      $('#hd-save', body).onclick = (e) => withLoading(e.currentTarget, async () => {
        try {
          const r = await api(`/erapor/homeroom/${d.class.id}/${d.period.id}/students`, { method: 'PUT', body: { students: rows.map((x) => ({ student_record_id: x.id, sick_days: x.sick, permission_days: x.permission, absent_days: x.absent, extracurricular: x.extracurricular, cocurricular_text: x.cocurricular_text, homeroom_note: x.homeroom_note })) } });
          toast(r.message); dirty = false; d = (await api(`/erapor/homeroom/${d.class.id}/${d.period.id}`)).data; rows = toRows(); draw();
        } catch (err) { toast(err.message, 'error'); }
      });
    }
    if (tab === 'rapor') {
      body.querySelectorAll('[data-report]').forEach((b) => { b.onclick = () => withLoading(b, () => openReport(Number(b.dataset.report))); });
      $('#rp-print-all', body).onclick = (e) => withLoading(e.currentTarget, async () => {
        const docs = [];
        for (const st of d.students) {
          try { docs.push(reportDocHtml((await api(`/erapor/report/${Number(st.student_record_id)}/${d.period.id}`)).data)); } catch { /* murid tanpa data dilewati */ }
        }
        if (!docs.length) { toast('Belum ada rapor yang dapat dicetak.', 'error'); return; }
        printDoc(`Rapor ${d.class.name} ${d.period.label}`, docs.map((x) => `<div class="page-break">${x}</div>`).join(''));
      });
    }
  };
  $('#lg-tabs', el).querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; $('#lg-tabs', el).querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); draw(); }; });
  $('#lg-class', el).onchange = load; $('#lg-period', el).onchange = load;
  $('#lg-export', el).onclick = () => {
    const { cid, pid } = ids(); if (!cid || !pid) return;
    if (d && d.subjects.some((s) => s.status !== 'verified')) toast('Leger resmi hanya memuat mapel yang sudah diverifikasi Operator.');
    const a = document.createElement('a'); a.href = `/api/erapor/leger/export?class_id=${cid}&period_id=${pid}`; a.setAttribute('download', ''); document.body.appendChild(a); a.click(); a.remove();
  };
  if (classes.length === 1) { $('#lg-class', el).value = String(classes[0].id); load(); }
}

// =====================================================================
// MURID · Rapor Saya (format rapor resmi + grafik nilai per semester)
// =====================================================================
export async function studentReportPage(el) {
  const me = (await api('/erapor/me')).data;
  const periods = me.periods;
  if (!periods.length) { el.innerHTML = `${pageHead('Rapor Saya', 'Rapor tampil setelah nilai dikirim guru dan diverifikasi Operator.', '', 'Akademik')}<div class="card">${empty('Belum ada nilai rapor terverifikasi untuk Anda.', 'file-text')}</div>`; return; }
  let idx = periods.length - 1; let current = null;
  el.innerHTML = `${pageHead('Rapor Saya', `Laporan hasil belajar ${esc(me.student.full_name)} per semester sesuai format rapor sekolah, beserta grafik perkembangan nilai.`, `<button class="btn btn-primary" id="rp-print" disabled>${icon('printer')} Cetak rapor</button>`, 'Akademik')}
    <div class="segmented mb no-print" id="rp-sem">${periods.map((p, i) => `<button type="button" data-p="${i}" class="${i === idx ? 'active' : ''}">${esc(p.academic_year)} · S${Number(p.semester)}</button>`).join('')}</div>
    <div class="grid g-2 mb no-print"><div class="card chart-card"><h3>Nilai per mata pelajaran tiap semester</h3><p class="subtle">Batang berwarna = semester; membandingkan perkembangan nilai setiap mapel.</p><div class="chart-box"><canvas id="rp-subjects" role="img" aria-label="Grafik nilai per mapel tiap semester"></canvas></div></div>
      <div class="card chart-card"><h3>Rata-rata & ketuntasan per semester</h3><p class="subtle">Garis = rata-rata nilai rapor · batang = jumlah mapel tuntas.</p><div class="chart-box"><canvas id="rp-trend" role="img" aria-label="Grafik rata-rata per semester"></canvas></div></div></div>
    <div id="rp-doc"><div class="skeleton"></div></div>`;
  const css = getComputedStyle(document.documentElement);
  const palette = [css.getPropertyValue('--g700').trim() || '#1D5FA7', '#D9A514', '#0F9D8A', '#8B5CF6', '#E2556F', '#64748B'];
  const recent = periods.slice(-4);
  const names = [...new Set(recent.flatMap((p) => p.subjects.map((s) => s.subject_name)))];
  renderChart($('#rp-subjects', el), { type: 'bar', data: { labels: names, datasets: recent.map((p, i) => ({ label: `${p.academic_year} S${p.semester}`, data: names.map((n) => p.subjects.find((s) => s.subject_name === n)?.rapor_score ?? null), backgroundColor: palette[i % palette.length], borderRadius: 4, maxBarThickness: 22 })) },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { min: 0, max: 100 }, x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 50 } } }, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { mode: 'index', intersect: false } } } });
  renderChart($('#rp-trend', el), { type: 'bar', data: { labels: periods.map((p) => `${p.academic_year} S${p.semester}`), datasets: [
    { type: 'line', label: 'Rata-rata', data: periods.map((p) => p.average), borderColor: palette[0], backgroundColor: palette[0], borderWidth: 2, pointRadius: 5, tension: 0.25, yAxisID: 'y', order: 0 },
    { type: 'bar', label: 'Mapel tuntas', data: periods.map((p) => p.subjects.length - p.below_kktp), backgroundColor: 'rgba(15,157,138,.35)', borderRadius: 4, maxBarThickness: 30, yAxisID: 'y1', order: 1 },
  ] }, options: { responsive: true, maintainAspectRatio: false, scales: { y: { suggestedMin: 50, max: 100, position: 'left', title: { display: true, text: 'Rata-rata' } },
      // Sumbu kanan diberi ruang di atas jumlah mapel terbanyak agar batang tidak menutupi garis rata-rata.
      y1: { position: 'right', min: 0, max: Math.ceil(Math.max(1, ...periods.map((p) => p.subjects.length)) * 1.25), grid: { display: false }, ticks: { precision: 0, stepSize: 1 }, title: { display: true, text: 'Jumlah mapel' } }, x: { grid: { display: false } } },
      plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { mode: 'index', intersect: false, callbacks: { label: (c) => (c.dataset.yAxisID === 'y1' ? ` Mapel tuntas: ${c.parsed.y} dari ${periods[c.dataIndex].subjects.length}` : ` Rata-rata: ${c.parsed.y}`) } } } } });
  const show = async () => {
    const box = $('#rp-doc', el); box.innerHTML = '<div class="skeleton"></div>'; $('#rp-print', el).disabled = true;
    try {
      current = (await api(`/erapor/me/report/${Number(periods[idx].period_id)}`)).data;
      box.innerHTML = `<div class="rapor-preview">${reportDocHtml(current)}</div>`;
      $('#rp-print', el).disabled = false; icons();
    } catch (err) { current = null; box.innerHTML = `<div class="card">${empty(err.message, 'file-x')}</div>`; icons(); }
  };
  $('#rp-sem', el).querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { idx = Number(b.dataset.p); $('#rp-sem', el).querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); show(); }; });
  $('#rp-print', el).onclick = () => { if (current) printDoc(`Rapor ${current.student.full_name} ${current.period.academic_year} S${current.period.semester}`, reportDocHtml(current)); };
  icons();
  await show();
}

export { fmtDate };
