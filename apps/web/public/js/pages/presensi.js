// Presensi: visual per mapel untuk murid, verifikasi foto kegiatan guru oleh Operator,
// revisi presensi (toleransi 7 hari), dan rekap absensi bulanan per kelas.
import { api, state } from '../api.js';
import { esc, icon, icons, $, toast, empty, withLoading, confirmDialog, fmtDate, fmtDateTime, pageHead, kpi, chip, openModal, todayJakarta, renderChart } from '../ui.js';

export const ST = {
  present: { label: 'Hadir', code: 'H', cls: 'st-present' }, late: { label: 'Terlambat', code: 'T', cls: 'st-late' },
  permission: { label: 'Izin', code: 'I', cls: 'st-permission' }, sick: { label: 'Sakit', code: 'S', cls: 'st-sick' },
  absent: { label: 'Alpa', code: 'A', cls: 'st-absent' }, pending: { label: 'Menunggu validasi', code: '…', cls: 'st-pending' },
  unmarked: { label: 'Belum ditandai', code: '?', cls: 'st-pending' },
};
const DAYS = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const hm = (t) => String(t || '').slice(0, 5);
const legend = () => `<div class="att-legend">${['present', 'late', 'permission', 'sick', 'absent', 'pending'].map((k) => `<span><i class="seg-dot ${ST[k].cls}">${ST[k].code}</i>${ST[k].label}</span>`).join('')}<span><i class="seg-dot st-empty"></i>Belum berlangsung</span></div>`;

// =====================================================================
// MURID · Presensi per mata pelajaran
// =====================================================================
const MIN_ATTENDANCE = 75;
let studentCharts = [];
export async function studentAttendancePage(el, semesterOverride) {
  const d = (await api(`/academics/me/attendance-subjects${semesterOverride ? `?semester=${semesterOverride}` : ''}`)).data;
  studentCharts.forEach((c) => { try { c.destroy(); } catch { /* abaikan */ } }); studentCharts = [];
  if (!d.enrollment) { el.innerHTML = `${pageHead('Presensi Saya', '', '', 'Akademik')}<div class="card">${empty('Anda belum ditempatkan pada kelas aktif. Hubungi Operator.', 'school')}</div>`; return; }
  const released = d.subjects.flatMap((s) => s.meetings.filter((m) => m.released && m.status).map((m) => ({ ...m, subject: s })));
  const pendingCount = d.subjects.reduce((n, s) => n + s.meetings.filter((m) => !m.released).length, 0);
  const attended = released.filter((m) => ['present', 'late'].includes(m.status)).length;
  const count = (k) => released.filter((m) => m.status === k).length;
  const overall = released.length ? Math.round((attended / released.length) * 1000) / 10 : null;
  const low = d.subjects.filter((s) => s.percentage !== null && s.percentage < MIN_ATTENDANCE);
  const recent = [...released].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 8);
  const tone = overall === null ? 'neutral' : overall < MIN_ATTENDANCE ? 'bad' : overall < 85 ? 'warn' : 'ok';
  const dash = overall === null ? 0 : Math.max(0, Math.min(100, overall));
  el.innerHTML = `${pageHead('Presensi Saya', `Kelas <strong>${esc(d.enrollment.class_name)}</strong> · ${esc(d.enrollment.academic_year)}. Status tampil setelah divalidasi Operator; kesalahan dapat diajukan revisi maksimal ${d.revision_window_days} hari sejak divalidasi.`, `<div class="segmented" role="tablist">${[1, 2].map((s) => `<button role="tab" aria-selected="${d.semester === s}" class="${d.semester === s ? 'active' : ''}" data-sem="${s}">Semester ${s === 1 ? 'Ganjil' : 'Genap'}</button>`).join('')}</div>`, 'Akademik')}
    <section class="card sa-hero mb">
      <div class="sa-ring tone-${tone}" style="--p:${dash}"><div><strong>${overall === null ? '—' : `${String(overall).replace('.', ',')}%`}</strong><span>kehadiran</span></div></div>
      <div class="sa-hero-body"><span class="eyebrow">Ringkasan semester ${d.semester === 1 ? 'ganjil' : 'genap'}</span>
        <h2>${overall === null ? 'Belum ada pertemuan tervalidasi' : overall < MIN_ATTENDANCE ? 'Kehadiran di bawah batas minimal' : overall < 85 ? 'Kehadiran cukup, tingkatkan lagi' : 'Kehadiran sangat baik'}</h2>
        <p class="subtle">${attended} dari ${released.length} pertemuan tervalidasi dihadiri. Batas minimal kehadiran ${MIN_ATTENDANCE}% per mata pelajaran.${pendingCount ? ` ${pendingCount} pertemuan masih menunggu validasi.` : ''}</p>
        <div class="sa-counts">${[['present', 'Hadir'], ['late', 'Terlambat'], ['permission', 'Izin'], ['sick', 'Sakit'], ['absent', 'Alpa']].map(([k, l]) => `<div class="sa-count"><i class="seg-dot ${ST[k].cls}">${ST[k].code}</i><span>${l}</span><strong>${count(k)}</strong></div>`).join('')}</div>
        ${low.length ? `<div class="notice warn mt">${icon('alert-triangle')}<span><strong>${low.length} mata pelajaran</strong> di bawah ${MIN_ATTENDANCE}%: ${low.map((s) => esc(s.subject_name)).join(', ')}.</span></div>` : ''}</div>
      <div class="sa-hero-chart"><canvas id="sa-donut" aria-label="Komposisi status kehadiran"></canvas></div>
    </section>
    <div class="grid g-2 mb sa-grid">
      <section class="card chart-card"><div class="row between wrap"><h3>${icon('bar-chart-3')} Persentase per mata pelajaran</h3><span class="subtle">garis = batas ${MIN_ATTENDANCE}%</span></div><div class="chart-box"><canvas id="sa-bars" aria-label="Persentase kehadiran per mata pelajaran"></canvas></div></section>
      <section class="card"><h3>${icon('history')} Pertemuan terbaru</h3>${recent.length ? `<ol class="sa-timeline">${recent.map((m) => `<li><i class="seg-dot ${ST[m.state]?.cls || 'st-pending'}">${ST[m.state]?.code || '…'}</i><div><strong>${esc(m.subject.subject_name)}</strong><span>${fmtDate(m.date)} · pertemuan ${m.no} · ${ST[m.state]?.label || m.state}</span></div></li>`).join('')}</ol>` : empty('Belum ada pertemuan tervalidasi.', 'calendar-x')}<a class="btn btn-ghost btn-sm mt" href="/dashboard/revisi-presensi">${icon('history')} Riwayat pengajuan revisi</a></section>
    </div>
    <section class="card"><div class="row between wrap mb"><h3>${icon('book-open')} Detail per mata pelajaran</h3><div class="row sa-tools"><input class="input" type="search" id="sa-search" placeholder="Cari mata pelajaran…" aria-label="Cari mata pelajaran"><select class="input" id="sa-sort" aria-label="Urutkan"><option value="name">Urut nama</option><option value="low">Kehadiran terendah</option></select></div></div>
      ${legend()}
      <div class="sa-list" id="sa-list">${d.subjects.map((s) => subjectRow(s)).join('') || empty('Belum ada mata pelajaran pada kelas Anda.')}</div>
      <p class="subtle mt">Ketuk nomor pertemuan untuk melihat rincian dan mengajukan revisi bila status tidak sesuai.</p></section>`;

  el.querySelectorAll('[data-sem]').forEach((b) => { b.onclick = () => studentAttendancePage(el, Number(b.dataset.sem)); });
  const list = $('#sa-list', el);
  const applyFilter = () => {
    const q = $('#sa-search', el).value.trim().toLowerCase();
    const rows = [...list.querySelectorAll('.sa-row')];
    rows.forEach((r) => { r.hidden = q && !r.dataset.name.includes(q); });
    const by = $('#sa-sort', el).value;
    rows.sort((a, b) => (by === 'low' ? Number(a.dataset.pct) - Number(b.dataset.pct) : a.dataset.name.localeCompare(b.dataset.name))).forEach((r) => list.appendChild(r));
  };
  $('#sa-search', el).oninput = applyFilter; $('#sa-sort', el).onchange = applyFilter;
  el.querySelectorAll('button.seg').forEach((b) => { b.onclick = (e) => {
    e.stopPropagation();
    const s = d.subjects.find((x) => Number(x.assignment_id) === Number(b.dataset.subject)); const m = s.meetings.find((x) => Number(x.no) === Number(b.dataset.no));
    const dlg = openModal(`${s.subject_name} · Pertemuan ${m.no}`, `<dl class="kv"><dt>Tanggal</dt><dd>${fmtDateTime(m.date)}</dd><dt>Status</dt><dd>${m.released ? `<i class="seg-dot ${ST[m.state].cls}">${ST[m.state].code}</i> ${ST[m.state].label}` : 'Menunggu validasi Operator'}</dd><dt>Dicatat oleh</dt><dd>${esc(m.recorded_by || s.teacher_name)}</dd>${m.corrected ? '<dt>Catatan</dt><dd>Status pernah direvisi</dd>' : ''}${m.revision_deadline ? `<dt>Batas revisi</dt><dd>${fmtDateTime(m.revision_deadline)}</dd>` : ''}</dl>
      ${m.revision_status === 'pending' ? `<div class="notice mt">${icon('hourglass')}<span>Pengajuan revisi sedang ditinjau guru pengampu.</span></div>` : ''}
      ${m.can_request_revision ? `<form id="rev-form" class="mt"><div class="field"><label>Status yang benar</label><select class="input" name="requested_status" required>${['present', 'late', 'permission', 'sick', 'absent'].filter((k) => k !== m.status).map((k) => `<option value="${k}">${ST[k].label}</option>`).join('')}</select></div><div class="field mt"><label>Alasan & bukti (misal: surat sakit diserahkan ke wali kelas)</label><textarea class="input" name="reason" minlength="10" maxlength="1000" required rows="3"></textarea></div><div class="form-actions"><button class="btn btn-primary" type="submit">${icon('send')} Ajukan revisi</button></div></form>` : m.released && !m.revision_status ? '<p class="subtle mt">Masa toleransi revisi telah berakhir.</p>' : ''}`);
    const f = dlg.querySelector('#rev-form');
    if (f) f.onsubmit = (ev) => { ev.preventDefault(); withLoading(f.querySelector('button'), async () => { try { const r = await api(`/attendance-revisions/student-record/${m.session_id}`, { method: 'POST', body: { requested_status: f.requested_status.value, reason: f.reason.value.trim() } }); toast(r.message); dlg.close(); studentAttendancePage(el, d.semester); } catch (err) { toast(err.message, 'error'); } }); };
  }; });

  // Grafik: komposisi status & persentase per mapel.
  const css = getComputedStyle(document.documentElement);
  const v = (n, f) => css.getPropertyValue(n).trim() || f;
  const donut = $('#sa-donut', el);
  if (donut && released.length) {
    const keys = ['present', 'late', 'permission', 'sick', 'absent'];
    const c = renderChart(donut, { type: 'doughnut', data: { labels: keys.map((k) => ST[k].label), datasets: [{ data: keys.map(count), backgroundColor: keys.map((k) => v(`--st-${k}`, '#94a3b8')), borderWidth: 0 }] }, options: { cutout: '66%', responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, usePointStyle: true } } } } });
    if (c) studentCharts.push(c);
  } else if (donut) donut.replaceWith(Object.assign(document.createElement('p'), { className: 'subtle center', textContent: 'Grafik tampil setelah ada pertemuan tervalidasi.' }));
  const bars = $('#sa-bars', el);
  // Murid mengenali nama mapel, bukan kodenya; nama panjang dipendekkan, nama lengkap + kode ada di tooltip.
  const shortName = (n) => (String(n).length > 24 ? `${String(n).slice(0, 23).trimEnd()}…` : String(n));
  const withPct = d.subjects.filter((s) => s.percentage !== null);
  if (bars && withPct.length) {
    const threshold = { id: 'threshold', afterDatasetsDraw(chart) { const { ctx, chartArea, scales } = chart; const x = scales.x.getPixelForValue(MIN_ATTENDANCE); ctx.save(); ctx.strokeStyle = v('--bad-fg', '#991b1b'); ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, chartArea.top); ctx.lineTo(x, chartArea.bottom); ctx.stroke(); ctx.restore(); } };
    const c = renderChart(bars, { type: 'bar', data: { labels: withPct.map((s) => shortName(s.subject_name || s.subject_code)), datasets: [{ label: 'Kehadiran', minBarLength: 3, data: withPct.map((s) => Number(s.percentage.toFixed(1))), backgroundColor: withPct.map((s) => (s.percentage < MIN_ATTENDANCE ? v('--st-absent', '#d64545') : v('--st-present', '#1f9d55'))), borderRadius: 5, maxBarThickness: 18 }] },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { title: (items) => { const sb = withPct[items[0].dataIndex]; return sb.subject_code ? `${sb.subject_name} (${sb.subject_code})` : sb.subject_name; }, label: (ctx) => `${ctx.parsed.x}%` } } }, scales: { x: { min: 0, max: 100, ticks: { callback: (x) => `${x}%` } }, y: { grid: { display: false } } } }, plugins: [threshold] });
    if (c) studentCharts.push(c);
  } else if (bars) bars.replaceWith(Object.assign(document.createElement('p'), { className: 'subtle center', textContent: 'Belum ada persentase kehadiran.' }));
  icons();
}
function subjectRow(s) {
  const segs = Array.from({ length: Math.max(s.planned, s.meetings.length) }, (_, i) => s.meetings[i] || null);
  const pct = s.percentage;
  const sched = s.schedules.map((x) => `${DAYS[x.day_of_week]} ${hm(x.starts_at)}–${hm(x.ends_at)}${x.room ? ` · ${esc(x.room)}` : ''}`).join(' | ') || 'Jadwal belum diterbitkan';
  const counts = ['present', 'late', 'permission', 'sick', 'absent'].map((k) => [k, s.meetings.filter((m) => m.released && m.status === k).length]).filter(([, n]) => n);
  return `<article class="sa-row ${pct !== null && pct < MIN_ATTENDANCE ? 'is-low' : ''}" data-name="${esc(String(s.subject_name).toLowerCase())}" data-pct="${pct === null ? 101 : pct}">
    <div class="sa-row-head"><div class="sa-subject"><span class="sa-code mono">${esc(s.subject_code || '')}</span><strong>${esc(s.subject_name)}</strong><span class="subtle">${esc(s.teacher_name || '—')} · ${sched}${s.weekly_periods ? ` · ${Number(s.weekly_periods)} JP/minggu` : ''}</span></div>
      <div class="sa-pct"><strong>${pct === null ? '—' : `${pct.toFixed(1).replace('.', ',')}%`}</strong><div class="sa-bar" role="img" aria-label="Kehadiran ${pct === null ? 'belum ada data' : `${pct.toFixed(1)} persen`}"><span style="width:${pct === null ? 0 : Math.min(100, pct)}%"></span><i style="left:${MIN_ATTENDANCE}%"></i></div></div></div>
    <div class="sa-segs">${segs.map((m, i) => m ? `<button type="button" class="seg ${ST[m.state]?.cls || 'st-pending'} ${m.revision_status === 'pending' ? 'has-rev' : ''}" data-subject="${Number(s.assignment_id)}" data-no="${m.no}" title="Pertemuan ${m.no} · ${fmtDate(m.date)} · ${ST[m.state]?.label || m.state}" aria-label="Pertemuan ${m.no}, ${ST[m.state]?.label || m.state}"><span>${i + 1}</span></button>` : `<span class="seg st-empty" title="Pertemuan ${i + 1} belum berlangsung"><span>${i + 1}</span></span>`).join('')}</div>
    ${counts.length ? `<div class="sa-chips">${counts.map(([k, n]) => `<span class="sa-chip"><i class="seg-dot ${ST[k].cls}">${ST[k].code}</i>${n} ${ST[k].label.toLowerCase()}</span>`).join('')}</div>` : ''}</article>`;
}

// =====================================================================
// OPERATOR · Verifikasi foto kegiatan mengajar guru
// =====================================================================
const PHOTO_FLAG = { inside: ['Di area sekolah', 'ok'], outside: ['Di luar radius', 'warn'], low_accuracy: ['Akurasi GPS rendah', 'warn'], mock: ['Lokasi palsu terdeteksi', 'bad'], unavailable: ['Lokasi tidak tersedia', 'neutral'] };
const DAILY_LABEL = { present: ['Tepat waktu', 'ok'], late: ['Terlambat', 'warn'], permission: ['Izin', 'info'], sick: ['Sakit', 'info'], duty: ['Dinas luar', 'info'], absent: ['Tidak hadir', 'bad'] };
export async function teacherPresensiVerificationPage(el) {
  const params = new URLSearchParams(location.search);
  let status = 'pending';
  const to = todayJakarta(); const from = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(Date.now() - 30 * 86400000));
  el.innerHTML = `${pageHead('Verifikasi Foto Kegiatan Guru', 'Presensi masuk dan keluar sudah diverifikasi otomatis oleh sistem. Di sini Operator memeriksa <strong>foto diri saat mengajar</strong> dan <strong>foto kegiatan kelas</strong> setiap pertemuan. Pertemuan yang disetujui dihitung ke honor harian guru.', `<a class="btn btn-outline" href="/dashboard/presensi-harian-guru">${icon('calendar-clock')} Presensi harian</a>`, 'Operator · Presensi')}
    <div class="card mb toolbar"><label class="field"><span>Dari</span><input class="input" type="date" id="tv-from" value="${from}"></label><label class="field"><span>Sampai</span><input class="input" type="date" id="tv-to" value="${to}" max="${to}"></label>
    <div class="field"><span>Status</span><div class="segmented" id="tv-status">${[['pending', 'Menunggu'], ['incomplete', 'Foto belum lengkap'], ['approved', 'Disetujui'], ['returned', 'Ditolak']].map(([k, l]) => `<button data-s="${k}" class="${k === status ? 'active' : ''}">${l}</button>`).join('')}</div></div></div>
    <div id="tv-kpi" class="kpi-grid mb"></div><div id="tv-list"></div>`;
  const photoFigure = (x, kind) => {
    const p = x.photos.find((ph) => ph.photo_kind === kind); const label = kind === 'teacher' ? 'Foto diri saat mengajar' : 'Foto kegiatan kelas';
    if (!p) return `<figure class="evidence is-missing"><div class="evidence-empty">${icon('circle-dashed')}<span>${label} belum dikirim</span></div><figcaption><strong>${label}</strong></figcaption></figure>`;
    const [fl, ft] = PHOTO_FLAG[p.location_flag] || PHOTO_FLAG.unavailable;
    return `<figure class="evidence ${kind === 'activity' ? 'is-key' : ''}">
      ${p.evidence_available ? `<a href="/api/teacher-attendance/activity-photo/${Number(p.id)}" data-zoom="${esc(label)} · ${esc(x.teacher_name)}"><img loading="lazy" src="/api/teacher-attendance/activity-photo/${Number(p.id)}" alt="${esc(label)} ${esc(x.teacher_name)}"></a>` : `<div class="evidence-empty">${icon('image-off')}<span>Masa simpan foto berakhir</span></div>`}
      <figcaption><strong>${label}</strong><span>${fmtDateTime(p.captured_at)} · kamera ${p.camera_facing === 'environment' ? 'belakang' : p.camera_facing === 'user' ? 'depan' : '—'}</span>
        <span>${chip(fl, ft, 'map-pin')} ${p.distance_m == null ? '' : `${Math.round(Number(p.distance_m))} m dari sekolah`}${p.accuracy_m == null ? '' : ` · ±${Math.round(Number(p.accuracy_m))} m`}</span>
        ${p.stamp_text ? `<span class="subtle stamp-text">${esc(p.stamp_text)}</span>` : ''}</figcaption></figure>`;
  };
  const load = async () => {
    const list = $('#tv-list', el); list.innerHTML = '<div class="skeleton"></div>';
    let r;
    try { r = await api(`/teacher-attendance/verification?status=${status}&from=${$('#tv-from', el).value}&to=${$('#tv-to', el).value}`); } catch (err) { list.innerHTML = `<div class="form-error">${esc(err.message)}</div>`; return; }
    const c = r.meta.counts;
    $('#tv-kpi', el).innerHTML = [kpi('hourglass', 'Menunggu verifikasi', c.pending, 'menunggu keputusan Operator', c.pending ? 'warn' : ''), kpi('image', 'Foto belum lengkap', c.incomplete, 'dapat ditetapkan manual', ''), kpi('badge-check', 'Disetujui', c.approved, 'dihitung ke honor', 'ok'), kpi('x-circle', 'Ditolak', c.returned, 'guru dapat mengajukan revisi', c.returned ? 'bad' : '')].join('');
    list.innerHTML = r.data.length ? r.data.map((x) => {
      const d = x.daily; const [dl, dt] = d ? DAILY_LABEL[d.status] || [d.status, 'neutral'] : ['Tanpa presensi harian', 'bad'];
      // complete = sudah ada catatan presensi mengajar; photosOk = kedua foto benar-benar ada.
      // Catatan lama/hasil migrasi bisa berstatus menunggu tanpa foto: tampilkan apa adanya.
      const photosOk = ['teacher', 'activity'].every((k) => x.photos.some((ph) => ph.photo_kind === k));
      const review = x.complete && !photosOk && x.review_status === 'pending' ? ['Menunggu · foto tidak lengkap', 'warn', 'image-off'] : x.complete ? [{ pending: 'Menunggu', approved: 'Disetujui', returned: 'Ditolak' }[x.review_status] || x.review_status, { pending: 'warn', approved: 'ok', returned: 'bad' }[x.review_status] || 'neutral', { pending: 'hourglass', approved: 'check', returned: 'x' }[x.review_status] || ''] : ['Foto belum lengkap', 'neutral', 'image'];
      return `<article class="card audit-card" id="session-${Number(x.session_id)}">
      <header class="row between wrap"><div><h3>${esc(x.teacher_name)} <span class="subtle mono">${esc(x.teacher_code || '')}</span></h3><p class="subtle">${esc(x.subject_name || '—')} · ${esc(x.class_name || '—')} · ${fmtDateTime(x.starts_at)}–${hm(String(x.ends_at).slice(11))}</p></div><div class="row wrap">${chip(...review)}</div></header>
      <div class="audit-daily">${icon('scan-face')}<span>Presensi harian: ${chip(dl, dt)}${d?.check_in_at ? ` masuk ${hm(String(d.check_in_at).slice(11))}` : ''}${d?.check_out_at ? ` · keluar ${hm(String(d.check_out_at).slice(11))}` : d ? ' · belum keluar' : ''}${d?.source === 'operator' ? ' · dikoreksi Operator' : ''}${d?.status === 'late' ? ` · terlambat ${Number(d.late_minutes || 0)} menit` : ''}</span></div>
      <div class="evidence-grid is-pair">${photoFigure(x, 'teacher')}${photoFigure(x, 'activity')}</div>
      ${x.legacy_events?.length ? `<details class="mt"><summary class="subtle">Bukti presensi format lama (${x.legacy_events.length})</summary><ul class="plain-list">${x.legacy_events.map((e) => `<li>${esc(e.event_type)} · ${fmtDateTime(e.captured_at)} · ${esc(e.event_status)} ${e.evidence_available ? `· <a href="/api/teacher-attendance/evidence/${Number(e.id)}" target="_blank" rel="noopener">lihat</a>` : ''}</li>`).join('')}</ul></details>` : ''}
      ${x.review_notes ? `<p class="notice ${x.review_status === 'returned' ? 'warn' : ''}">${icon('message-square')} <span>${esc(x.review_notes)}${x.reviewer_name ? ` — ${esc(x.reviewer_name)}, ${fmtDateTime(x.reviewed_at)}` : ''}</span></p>` : ''}
      ${x.complete && x.review_status === 'pending' ? `${photosOk ? '' : `<p class="notice warn">${icon('triangle-alert')}<span>Foto kegiatan pertemuan ini tidak lengkap${x.legacy_events?.length ? '; periksa bukti presensi format lama di atas' : ''}. Setujui hanya bila kehadiran mengajar terkonfirmasi dari bukti lain, dan tulis dasar keputusannya.</span></p>`}<div class="form-actions"><button class="btn btn-danger" data-decide="${Number(x.session_id)}" data-d="returned">${icon('x')} Tolak</button><button class="btn btn-primary" data-decide="${Number(x.session_id)}" data-d="approved" ${photosOk ? '' : 'data-nophoto="1"'}>${icon('badge-check')} ${photosOk ? 'Foto valid · Setujui' : 'Setujui dengan catatan'}</button></div>`
        : !x.complete ? `<div class="form-actions"><button class="btn btn-outline" data-manual="${Number(x.session_id)}">${icon('clipboard-pen')} Tetapkan status kehadiran</button></div>` : ''}</article>`; }).join('') : `<div class="card">${empty('Tidak ada pertemuan pada filter ini.', 'images')}</div>`;
    list.querySelectorAll('[data-zoom]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); openModal(a.dataset.zoom, `<img class="photo-full" src="${esc(a.getAttribute('href'))}" alt="${esc(a.dataset.zoom)}">`); }; });
    list.querySelectorAll('[data-decide]').forEach((b) => { b.onclick = async () => {
      const approve = b.dataset.d === 'approved'; const noPhoto = approve && b.dataset.nophoto === '1';
      const res = await confirmDialog({ title: approve ? 'Setujui pertemuan ini?' : 'Tolak pertemuan ini?', message: noPhoto ? 'Foto kegiatan tidak lengkap. Pertemuan tetap dihitung ke honor harian bila disetujui, jadi tuliskan dasar keputusan (misal konfirmasi wali kelas).' : approve ? 'Foto diri dan foto kegiatan dinyatakan valid. Pertemuan dihitung ke honor harian dan guru menerima notifikasi.' : 'Pertemuan berstatus Ditolak di kalender guru beserta catatan Anda dan tidak dihitung honor. Guru dapat mengajukan revisi.', confirmText: approve ? 'Setujui' : 'Tolak', danger: !approve, notes: noPhoto ? 'Dasar keputusan' : approve ? 'Catatan (opsional)' : 'Alasan penolakan', notesRequired: !approve || noPhoto });
      if (!res) return;
      try { const r = await api(`/teacher-attendance/verification/${b.dataset.decide}/decision`, { method: 'POST', body: { decision: b.dataset.d, notes: res.notes } }); toast(r.message); load(); } catch (err) { toast(err.message, 'error'); }
    }; });
    list.querySelectorAll('[data-manual]').forEach((b) => { b.onclick = () => {
      const dlg = openModal('Tetapkan status kehadiran mengajar', `<p class="subtle">Foto kegiatan belum lengkap. Tetapkan status berdasarkan bukti lain (misal kamera guru rusak tetapi kehadiran dikonfirmasi wali kelas). Status langsung dirilis ke kalender guru.</p><form id="manual-form"><div class="field"><label>Status</label><select class="input" name="status" required><option value="present">Hadir mengajar</option><option value="permission">Izin</option><option value="sick">Sakit</option><option value="absent">Tidak hadir</option></select></div><div class="field mt"><label>Catatan & dasar keputusan</label><textarea class="input" name="notes" rows="3" minlength="5" required></textarea></div><div class="form-actions"><button class="btn btn-primary">${icon('save')} Simpan & rilis</button></div></form>`);
      const f = dlg.querySelector('form'); f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('button'), async () => { try { const r = await api(`/teacher-attendance/verification/${b.dataset.manual}/decision`, { method: 'POST', body: { decision: 'approved', status: f.status.value, notes: f.notes.value.trim() } }); toast(r.message); dlg.close(); load(); } catch (err) { toast(err.message, 'error'); } }); };
    }; });
    icons();
    const target = Number(params.get('session')); if (target) document.getElementById(`session-${target}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  $('#tv-status', el).querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => { status = b.dataset.s; $('#tv-status', el).querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); load(); }; });
  $('#tv-from', el).onchange = load; $('#tv-to', el).onchange = load;
  await load();
}

// =====================================================================
// SEMUA ROLE · Pengajuan revisi presensi
// =====================================================================
export async function revisionsPage(el) {
  let status = 'pending';
  const role = state.user?.role;
  const sub = role === 'admin' ? 'Keputusan revisi presensi guru dan riwayat revisi presensi murid.' : role === 'guru' ? 'Pengajuan revisi presensi Anda dan pengajuan murid pada sesi yang Anda ampu.' : 'Riwayat pengajuan revisi presensi Anda.';
  el.innerHTML = `${pageHead('Revisi Presensi', `${sub} Toleransi revisi 7 hari setelah status presensi dirilis.`, '', 'Presensi')}<div class="segmented mb" id="rv-tabs">${[['pending', 'Menunggu'], ['approved', 'Disetujui'], ['rejected', 'Ditolak'], ['', 'Semua']].map(([k, l]) => `<button data-s="${k}" class="${k === status ? 'active' : ''}">${l}</button>`).join('')}</div><div id="rv-list"></div>
    ${role === 'guru' ? '<div id="rv-direct" class="mt"></div>' : ''}`;
  const load = async () => {
    const rows = (await api(`/attendance-revisions${status ? `?status=${status}` : ''}`)).data;
    $('#rv-list', el).innerHTML = rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Diajukan</th><th>Jenis</th><th>Pertemuan</th><th>Perubahan</th><th>Alasan</th><th>Status</th><th>Tindakan</th></tr></thead><tbody>${rows.map((r) => `<tr>
      <td>${fmtDateTime(r.created_at)}<div class="subtle">${esc(r.requester_name)}</div></td><td>${r.target_type === 'teacher_session' ? chip('Presensi guru', 'info', 'scan-face') : chip('Presensi murid', 'neutral', 'users')}${r.student_name ? `<div class="subtle">${esc(r.student_name)}</div>` : ''}</td>
      <td>${esc(r.subject_name || '—')} · ${esc(r.class_name || '')}<div class="subtle">${fmtDateTime(r.starts_at)}</div></td><td>${esc(r.current_label || '—')} → <strong>${esc(r.requested_label)}</strong></td><td class="desc-cell">${esc(r.reason)}</td>
      <td>${chip({ pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', cancelled: 'Dibatalkan' }[r.status], { pending: 'warn', approved: 'ok', rejected: 'bad', cancelled: 'neutral' }[r.status])}${r.decision_notes ? `<div class="subtle">${esc(r.decision_notes)}</div>` : ''}${r.decider_name ? `<div class="subtle">${esc(r.decider_name)}</div>` : ''}</td>
      <td><div class="row wrap">${r.can_decide ? `<button class="btn btn-primary btn-sm" data-dec="${Number(r.id)}" data-d="approved">Setujui</button><button class="btn btn-outline btn-sm" data-dec="${Number(r.id)}" data-d="rejected">Tolak</button>` : ''}${r.can_cancel ? `<button class="btn btn-ghost btn-sm" data-cancel="${Number(r.id)}">Batalkan</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>` : `<div class="card">${empty('Tidak ada pengajuan revisi.', 'history')}</div>`;
    el.querySelectorAll('[data-dec]').forEach((b) => { b.onclick = async () => { const ok = b.dataset.d === 'approved'; const res = await confirmDialog({ title: ok ? 'Setujui revisi?' : 'Tolak revisi?', message: ok ? 'Status presensi akan diubah sesuai pengajuan dan tercatat di audit log.' : 'Pemohon menerima alasan penolakan.', confirmText: ok ? 'Setujui' : 'Tolak', danger: !ok, notes: ok ? 'Catatan (opsional)' : 'Alasan penolakan', notesRequired: !ok }); if (!res) return; try { const r = await api(`/attendance-revisions/${b.dataset.dec}/decide`, { method: 'POST', body: { decision: b.dataset.d, notes: res.notes } }); toast(r.message); load(); } catch (err) { toast(err.message, 'error'); } }; });
    el.querySelectorAll('[data-cancel]').forEach((b) => { b.onclick = () => withLoading(b, async () => { try { const r = await api(`/attendance-revisions/${b.dataset.cancel}/cancel`, { method: 'POST', body: {} }); toast(r.message); load(); } catch (err) { toast(err.message, 'error'); } }); });
    icons();
  };
  $('#rv-tabs', el).querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => { status = b.dataset.s; $('#rv-tabs', el).querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b)); load(); }; });
  await load();
  if (role === 'guru') await teacherDirectRevisionPanel($('#rv-direct', el));
}

// Guru: revisi langsung status murid pada sesi yang masih dalam masa toleransi.
export async function teacherDirectRevisionPanel(host) {
  if (!host) return;
  const sessions = (await api('/attendance-revisions/teacher-sessions')).data;
  host.innerHTML = `<div class="card"><h3>${icon('pencil-line')} Revisi langsung presensi murid (≤ 7 hari)</h3><p class="subtle">Sesi yang sudah divalidasi Operator masih dapat Anda revisi hingga batas waktu. Murid dan Operator menerima notifikasi setiap revisi.</p>
    ${sessions.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Pertemuan</th><th>Kelas · Mapel</th><th>Batas revisi</th><th></th></tr></thead><tbody>${sessions.map((s) => `<tr><td>${fmtDateTime(s.starts_at)}</td><td>${esc(s.class_name)} · ${esc(s.subject_name)}</td><td>${fmtDateTime(s.revision_deadline)}</td><td><button class="btn btn-outline btn-sm" data-revise="${Number(s.session_id)}">${icon('pencil')} Revisi</button></td></tr>`).join('')}</tbody></table></div>` : empty('Tidak ada sesi dalam masa revisi.', 'calendar-check')}</div>`;
  host.querySelectorAll('[data-revise]').forEach((b) => { b.onclick = async () => {
    try {
      const r = await api(`/academics/sessions/${b.dataset.revise}/roster`);
      const dlg = openModal('Revisi presensi murid', `<div class="table-wrap"><table class="data compact"><thead><tr><th>Murid</th><th>Status</th><th></th></tr></thead><tbody>${r.data.students.map((st) => `<tr><td>${esc(st.full_name)}</td><td><select class="input" data-st="${Number(st.student_record_id)}">${['present', 'late', 'permission', 'sick', 'absent'].map((k) => `<option value="${k}" ${st.status === k ? 'selected' : ''}>${ST[k].label}</option>`).join('')}</select></td><td><button class="btn btn-outline btn-sm" data-save="${Number(st.student_record_id)}" data-old="${esc(st.status || '')}">Simpan</button></td></tr>`).join('')}</tbody></table></div>`);
      dlg.querySelectorAll('[data-save]').forEach((sb) => { sb.onclick = async () => {
        const sel = dlg.querySelector(`[data-st="${sb.dataset.save}"]`); if (sel.value === sb.dataset.old) { toast('Status belum berubah.', 'error'); return; }
        const res = await confirmDialog({ title: 'Simpan revisi?', message: 'Revisi tercatat pada audit log dan murid menerima notifikasi.', confirmText: 'Simpan revisi', notes: 'Alasan revisi', notesRequired: true });
        if (!res) return;
        try { const out = await api(`/attendance-revisions/teacher-direct/${b.dataset.revise}`, { method: 'PUT', body: { student_record_id: Number(sb.dataset.save), status: sel.value, reason: res.notes } }); toast(out.message); sb.dataset.old = sel.value; } catch (err) { toast(err.message, 'error'); }
      }; });
    } catch (err) { toast(err.message, 'error'); }
  }; });
  icons();
}

// =====================================================================
// OPERATOR / WALI KELAS / KEPALA SEKOLAH · Rekap absensi bulanan
// =====================================================================
export async function monthlyRecapPage(el) {
  const isWide = state.user?.permissions?.includes('attendance.view') || state.user?.permissions?.includes('leadership.school.view');
  const classes = isWide ? (await api(state.user.role === 'school_leader' ? '/erapor/summary' : '/academics/setup-options').then((r) => (r.data.classes || []).filter((c) => c.is_active === undefined || Number(c.is_active)))) : (await api('/academics/homeroom/mine')).data;
  const month = todayJakarta().slice(0, 7);
  el.innerHTML = `${pageHead('Rekap Absensi Bulanan', 'Digitalisasi buku absensi kelas: status harian murid tanggal 1–31, jumlah S/I/A, dan persentase ketidakhadiran. Hanya sesi yang sudah divalidasi Operator yang dihitung.', '', 'Presensi')}
    <div class="card mb toolbar"><label class="field"><span>Kelas</span><select class="input" id="mr-class"><option value="">Pilih kelas</option>${classes.map((c) => `<option value="${Number(c.id)}">${esc(c.name)}</option>`).join('')}</select></label><label class="field"><span>Bulan</span><input class="input" type="month" id="mr-month" value="${month}"></label>
    <div class="field"><span>Unduh</span><div class="row"><button class="btn btn-outline btn-sm" data-dl="xlsx">${icon('file-spreadsheet')} Excel</button><button class="btn btn-outline btn-sm" data-dl="csv">${icon('file-text')} CSV</button></div></div></div><div id="mr-body">${empty('Pilih kelas untuk menampilkan rekap.', 'calendar-range')}</div>`;
  const load = async () => {
    const cid = $('#mr-class', el).value; const m = $('#mr-month', el).value; if (!cid || !m) return;
    const body = $('#mr-body', el); body.innerHTML = '<div class="skeleton"></div>';
    try {
      const d = (await api(`/academics/attendance/monthly?class_id=${cid}&month=${m}`)).data;
      const codeCls = { H: 'st-present', T: 'st-late', I: 'st-permission', S: 'st-sick', A: 'st-absent' };
      body.innerHTML = `<div class="kpi-grid mb">${kpi('calendar-days', 'Hari efektif', d.summary.effective_days)}${kpi('thermometer', 'Sakit', `${d.summary.sick_pct}%`, `${d.summary.sick} hari-murid`)}${kpi('mail', 'Izin', `${d.summary.permission_pct}%`, `${d.summary.permission} hari-murid`)}${kpi('circle-x', 'Tanpa keterangan', `${d.summary.absent_pct}%`, `${d.summary.absent} hari-murid`, d.summary.absent ? 'bad' : '')}</div>
        <div class="table-wrap"><table class="data compact month-grid"><thead><tr><th>No</th><th class="sticky-col">Nama murid</th>${Array.from({ length: d.days }, (_, i) => `<th>${i + 1}</th>`).join('')}<th>S</th><th>I</th><th>A</th></tr></thead><tbody>${d.students.map((st, i) => `<tr><td>${i + 1}</td><td class="sticky-col">${esc(st.full_name)}</td>${st.cells.map((c) => `<td>${c ? `<i class="seg-dot ${codeCls[c]}">${c}</i>` : ''}</td>`).join('')}<td class="mono">${st.totals.S}</td><td class="mono">${st.totals.I}</td><td class="mono">${st.totals.A}</td></tr>`).join('')}</tbody></table></div>`;
    } catch (err) { body.innerHTML = `<div class="form-error">${esc(err.message)}</div>`; }
  };
  $('#mr-class', el).onchange = load; $('#mr-month', el).onchange = load;
  el.querySelectorAll('[data-dl]').forEach((b) => { b.onclick = () => { const cid = $('#mr-class', el).value; const m = $('#mr-month', el).value; if (!cid) { toast('Pilih kelas terlebih dahulu.', 'error'); return; } const a = document.createElement('a'); a.href = `/api/academics/attendance/monthly?class_id=${cid}&month=${m}&format=${b.dataset.dl}`; a.setAttribute('download', ''); document.body.appendChild(a); a.click(); a.remove(); }; });
  if (classes.length === 1) { $('#mr-class', el).value = String(classes[0].id); load(); }
  icons();
}
