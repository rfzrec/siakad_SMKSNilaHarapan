import { api, state } from '../api.js';
import { esc, icon, icons, paragraphs, fmtDate, fmtDateTime, empty, STAGE_LABEL, renderChart } from '../ui.js';
import { errorPage } from '../main.js';

const getData = async () => (await api('/admissions/public')).data;

// Metadata halaman SPMB: ikon & ringkasan untuk kepala halaman dan akses cepat.
const PAGE_META = {
  informasi: ['info', 'Status pendaftaran, periode, dan keterangan resmi penerimaan.'],
  jalur: ['git-branch', 'Pilihan jalur penerimaan beserta ketentuan khususnya.'],
  persyaratan: ['file-check', 'Dokumen yang perlu disiapkan untuk pendaftaran dan daftar ulang.'],
  jadwal: ['calendar-days', 'Tahapan penerimaan dari pendaftaran hingga daftar ulang.'],
  kuota: ['users', 'Kuota tiap jalur dan jumlah pengajuan yang sudah masuk.'],
  alur: ['route', 'Langkah-langkah pendaftaran daring dari awal hingga akhir.'],
  faq: ['help-circle', 'Jawaban atas pertanyaan yang sering diajukan calon pendaftar.'],
  pengumuman: ['megaphone', 'Informasi terbaru seputar penerimaan peserta didik baru.'],
  kontak: ['phone', 'Kanal resmi panitia SPMB untuk pertanyaan dan bantuan.'],
  statistik: ['bar-chart-3', 'Jumlah murid yang diterima setiap tahun beserta periode pendaftarannya.'],
};

const head = (title, lead, ic) => `<section class="page-head spmb-page-head"><div class="container"><nav class="breadcrumb" aria-label="Breadcrumb"><a href="/spmb">SPMB</a><span aria-hidden="true">/</span><span>${esc(title)}</span></nav>
  <div class="spmb-page-title">${ic ? `<span class="spmb-page-ic" aria-hidden="true">${icon(ic)}</span>` : ''}<div><h1 data-testid="page-title" data-split>${esc(title)}</h1>${lead ? `<p class="muted prose" data-reveal>${esc(lead)}</p>` : ''}</div></div></div></section>`;
const wrap = (inner) => `<section class="section spmb-page-body"><div class="container">${inner}</div></section>`;

// Waktu tahap disimpan sebagai "YYYY-MM-DD HH:MM[:SS]" (waktu sekolah); tanggal saja = akhir hari.
const ts = (v, endOfDay) => {
  if (!v) return NaN;
  const s = String(v).trim();
  return new Date(s.length <= 10 ? `${s}T${endOfDay ? '23:59:59' : '00:00:00'}` : s.replace(' ', 'T')).getTime();
};
const stageState = (s, now = Date.now()) => (ts(s.end_at) < now ? 'done' : ts(s.start_at) <= now ? 'now' : 'next');

function statusBanner(d) {
  if (!d.period) return `<div class="status-banner closed" data-testid="ppdb-status-banner"><span class="sb-ic">${icon('calendar-x')}</span><div><strong>Belum ada periode penerimaan</strong><div>Informasi akan diumumkan oleh Admin Sekolah.</div></div></div>`;
  return d.registration_open
    ? `<div class="status-banner open" data-testid="ppdb-status-banner"><span class="sb-ic"><span class="sb-live" aria-hidden="true"></span>${icon('door-open')}</span><div><strong>Pendaftaran dibuka</strong><div>${esc(d.period.name)} · Tahun Ajaran ${esc(d.period.academic_year)}</div></div></div>`
    : `<div class="status-banner closed" data-testid="ppdb-status-banner"><span class="sb-ic">${icon('lock')}</span><div><strong>Pendaftaran belum dibuka atau sudah ditutup</strong><div>${esc(d.period.name)}. Pengajuan baru tidak dapat dikirim saat ini.</div></div></div>`;
}

const STATE_CHIP = { done: ['Selesai', 'ok', 'check'], now: ['Berlangsung', 'info', 'radio'], next: ['Mendatang', 'neutral', 'clock'] };
const stagesList = (stages) => (stages.length ? `<ol class="timeline sp-timeline" data-testid="ppdb-schedule" data-stagger>${stages.map((s) => {
  const st = stageState(s); const [lbl, tone, ic] = STATE_CHIP[st];
  return `<li class="is-${st}${st === 'now' ? ' now' : ''}" data-reveal><div class="sp-tl-row"><strong>${esc(STAGE_LABEL[s.stage_type] || s.stage_type)}</strong><span class="badge b-${tone}">${icon(ic)} ${lbl}</span></div><div class="subtle">${fmtDateTime(s.start_at)} — ${fmtDateTime(s.end_at)}</div>${s.notes ? `<div class="muted">${esc(s.notes)}</div>` : ''}</li>`;
}).join('')}</ol>` : empty('Jadwal belum ditetapkan.', 'calendar'));

const quotaMeter = (p) => {
  if (p.quota == null || !Number(p.quota)) return '';
  const pct = Math.min(100, Math.round((Number(p.applicant_count || 0) / Number(p.quota)) * 100));
  return `<div class="sp-meter" role="img" aria-label="Terisi ${pct}% dari kuota"><span style="--w:${pct}%"></span></div><div class="sp-meter-cap"><span>Keterisian</span><b class="mono">${pct}%</b></div>`;
};
const pathsGrid = (paths, showQuota) => (paths.length ? `<div class="grid g-3 sp-paths" data-stagger>${paths.map((p) => `<div class="card sp-path spotlight" data-reveal data-testid="ppdb-path-card">
  <div class="sp-path-top"><div class="icon-tile">${icon('git-branch')}</div>${showQuota ? `<span class="badge b-neutral">${icon('users')} ${p.quota == null ? 'Kuota belum ditetapkan' : `Kuota ${esc(p.quota)}`}</span>` : ''}</div>
  <h3>${esc(p.name)}</h3><p class="muted">${esc(p.description || '')}</p>
  ${p.special_requirements ? `<div class="subtle sp-path-req">${icon('info')}<span><strong>Persyaratan khusus:</strong> ${esc(p.special_requirements)}</span></div>` : ''}
  ${showQuota ? `${quotaMeter(p)}<dl class="kv mt"><dt>Kuota</dt><dd class="mono">${p.quota == null ? 'Belum ditetapkan' : esc(p.quota)}</dd><dt>Pengajuan masuk</dt><dd class="mono">${esc(p.applicant_count)}</dd></dl>` : ''}</div>`).join('')}</div>` : empty('Jalur penerimaan belum ditetapkan.', 'git-branch'));

const reqTable = (reqs) => (reqs.length ? `<div class="table-wrap" data-reveal><table class="data" data-testid="ppdb-requirements-table"><thead><tr><th>Dokumen</th><th>Tahap</th><th>Jalur</th><th>Sifat</th><th>Format & Ukuran</th></tr></thead><tbody>
  ${reqs.map((r) => `<tr><td><strong>${esc(r.name)}</strong><div class="subtle">${esc(r.description || '')}</div></td><td>${r.stage === 'application' ? 'Pendaftaran' : 'Daftar Ulang'}</td><td>${esc(r.path_name || 'Semua jalur')}</td>
  <td>${r.is_required ? '<span class="badge b-warn">Wajib</span>' : '<span class="badge b-neutral">Opsional</span>'}</td><td class="mono">${esc(r.allowed_types.toUpperCase())} · maks ${esc(r.max_size_kb)} KB</td></tr>`).join('')}</tbody></table></div>`
  : empty('Persyaratan dokumen belum ditetapkan.', 'file-check'));

const FLOW = [
  ['user-plus', 'Buat akun', 'Registrasi akun pendaftar menggunakan email aktif.'], ['file-pen', 'Lengkapi formulir', 'Isi data diri, orang tua/wali, pendidikan asal, dan pilih jalur.'],
  ['upload', 'Unggah dokumen', 'Unggah dokumen sesuai persyaratan dan format yang ditentukan.'], ['send', 'Kirim pengajuan', 'Periksa pratinjau lalu kirim; bukti pendaftaran dapat dicetak.'],
  ['shield-check', 'Verifikasi Admin Sekolah', 'Admin Sekolah memeriksa dokumen dan meminta perbaikan bila diperlukan.'], ['award', 'Pengumuman hasil', 'Hasil seleksi resmi tampil di dashboard setelah dipublikasikan.'],
  ['clipboard-check', 'Daftar ulang', 'Peserta diterima mengonfirmasi dan melengkapi daftar ulang.'],
];
const flowList = `<ol class="steps sp-steps" data-testid="ppdb-flow" data-stagger>${FLOW.map(([ic, t, d]) => `<li data-reveal><span class="sp-step-ic" aria-hidden="true">${icon(ic)}</span><strong>${t}</strong><div class="muted">${d}</div></li>`).join('')}</ol>`;

const ctas = (d) => `<div class="hero-actions">${d.registration_open ? `<a class="btn btn-primary" href="/portal/daftar" data-testid="ppdb-register-btn">${icon('user-plus')} Daftar Sekarang</a>`
  : `<button class="btn btn-primary" disabled data-testid="ppdb-register-btn" title="Pendaftaran tidak dibuka">${icon('lock')} Pendaftaran Ditutup</button>`}
  <a class="btn btn-outline" href="${state.user ? '/dashboard' : '/portal?from=spmb'}" data-testid="ppdb-login-btn">${icon('log-in')} Login Pendaftar</a></div>`;

// Hitung mundur ke penutupan (atau pembukaan) pendaftaran.
function deadline(d) {
  const now = Date.now();
  const reg = (d.stages || []).find((s) => s.stage_type === 'registration');
  if (d.registration_open) {
    const end = reg ? ts(reg.end_at) : ts(d.period?.end_date, true);
    return Number.isFinite(end) && end > now ? { at: end, label: 'Menuju penutupan pendaftaran' } : null;
  }
  if (reg && ts(reg.start_at) > now) return { at: ts(reg.start_at), label: 'Menuju pembukaan pendaftaran' };
  return null;
}
const countdownHtml = (dl) => (dl ? `<div class="sp-countdown" data-deadline="${dl.at}"><div class="sp-cd-label">${icon('timer')} ${esc(dl.label)}</div><div class="sp-cd-cells">${['Hari', 'Jam', 'Menit'].map((u) => `<div><b data-cd="${u}">--</b><span>${u}</span></div>`).join('')}</div></div>` : '');
function startCountdown(root) {
  const box = root.querySelector('[data-deadline]');
  if (!box) return;
  const at = Number(box.dataset.deadline);
  const tick = () => {
    if (!box.isConnected) { clearInterval(timer); return; }
    const left = Math.max(0, at - Date.now());
    const d = Math.floor(left / 86400000); const h = Math.floor((left % 86400000) / 3600000); const m = Math.floor((left % 3600000) / 60000);
    const set = (k, v) => { const el = box.querySelector(`[data-cd="${k}"]`); if (el && el.textContent !== String(v)) el.textContent = String(v).padStart(2, '0'); };
    set('Hari', d); set('Jam', h); set('Menit', m);
  };
  tick();
  const timer = setInterval(tick, 30000);
  const stop = () => clearInterval(timer);
  window.addEventListener('app:navigate', stop, { once: true });
  window.addEventListener('popstate', stop, { once: true });
}
function periodProgress(d) {
  if (!d.period) return '';
  const a = ts(d.period.start_date); const b = ts(d.period.end_date, true); const now = Date.now();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return '';
  const pct = Math.max(0, Math.min(100, Math.round(((now - a) / (b - a)) * 100)));
  return `<div class="sp-progress"><div class="sp-progress-cap"><span>Perjalanan periode</span><b class="mono">${pct}%</b></div><div class="sp-meter is-light" role="img" aria-label="Periode berjalan ${pct}%"><span style="--w:${pct}%"></span></div><div class="sp-progress-dates"><span>${fmtDate(d.period.start_date)}</span><span>${fmtDate(d.period.end_date)}</span></div></div>`;
}


// ---------------------------------------------------------------------
// Statistik penerimaan per tahun (data diisi Tata Usaha melalui CMS; tahun baru otomatis bertambah).
// ---------------------------------------------------------------------
const MONTHS_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const dayLabel = (iso) => { const [y, m, d] = String(iso || '').slice(0, 10).split('-').map(Number); return y ? `${d} ${MONTHS_ID[m - 1]} ${y}` : '—'; };
const openLabel = (r) => { const [y, m] = String(r.opens_on || '').slice(0, 10).split('-').map(Number); return r.opens_precision === 'month' && y ? `${MONTHS_ID[m - 1]} ${y}` : dayLabel(r.opens_on); };
export const spmbPeriodLabel = (r) => `${openLabel(r)} – ${dayLabel(r.closes_on)}`;
const statsSection = (compact) => `<div class="sp-card spmb-stats" data-reveal ${compact ? '' : 'data-full'}><div class="sp-card-head"><div><div class="caption">Statistik Penerimaan</div><h2>Murid diterima per tahun</h2><p class="muted" id="spmb-stats-sub">Data resmi penerimaan peserta didik baru.</p></div>
  <div class="segmented" role="group" aria-label="Jenis grafik"><button type="button" class="active" data-chart="bar">${icon('bar-chart-3')}Batang</button><button type="button" data-chart="line">${icon('line-chart')}Garis</button></div></div>
  <div class="spmb-trend"><div class="chart-box"><canvas id="spmb-stats-chart" role="img" aria-label="Grafik jumlah murid diterima per tahun"></canvas></div><ul class="spmb-years" id="spmb-stats-list"><li class="skeleton" style="height:64px"></li></ul></div></div>`;
async function mountStats(root) {
  const host = root.querySelector('.spmb-stats'); if (!host) return;
  let rows = [];
  try { rows = (await api('/public/spmb-stats')).data || []; } catch { rows = []; }
  const list = host.querySelector('#spmb-stats-list'); const canvas = host.querySelector('#spmb-stats-chart');
  if (!rows.length) { host.querySelector('.spmb-trend').innerHTML = empty('Statistik penerimaan belum diisi.', 'bar-chart-3'); icons(); return; }
  const total = rows.reduce((n, r) => n + Number(r.accepted_count || 0), 0);
  const first = rows[0]; const last = rows[rows.length - 1];
  const growth = rows.length > 1 && Number(first.accepted_count) ? Math.round(((Number(last.accepted_count) - Number(first.accepted_count)) / Number(first.accepted_count)) * 100) : null;
  host.querySelector('#spmb-stats-sub').textContent = `${rows.length} tahun terakhir · total ${total.toLocaleString('id-ID')} murid diterima${growth == null ? '' : ` · tumbuh ${growth}% sejak ${first.stat_year}`}.`;
  list.innerHTML = [...rows].reverse().map((r, i, arr) => { const prev = arr[i + 1]; const delta = prev && Number(prev.accepted_count) ? Math.round(((Number(r.accepted_count) - Number(prev.accepted_count)) / Number(prev.accepted_count)) * 100) : null;
    return `<li class="${r === last ? 'is-latest' : ''}" data-year="${esc(r.stat_year)}" tabindex="0"><span class="yr">${esc(r.stat_year)}</span><span><small>${esc(spmbPeriodLabel(r))}</small>${r.applicant_count ? `<small>${Number(r.applicant_count).toLocaleString('id-ID')} pendaftar</small>` : ''}</span><span class="right"><b>${Number(r.accepted_count).toLocaleString('id-ID')}</b>${delta == null ? '<small>murid diterima</small>' : `<span class="delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}%</span>`}</span></li>`; }).join('');
  const css = getComputedStyle(document.documentElement);
  const brand = css.getPropertyValue('--g700').trim() || '#1D5FA7';
  const tint = (hex, a) => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex); return m ? `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})` : `rgba(29,95,167,${a})`; };
  let chart = null;
  const draw = (type) => {
    if (chart) chart.destroy();
    chart = renderChart(canvas, { type, data: { labels: rows.map((r) => String(r.stat_year)), datasets: [{ label: 'Murid diterima', data: rows.map((r) => Number(r.accepted_count)),
      backgroundColor: type === 'bar' ? rows.map((r) => (r === last ? brand : tint(brand, 0.42))) : tint(brand, 0.14), borderColor: brand, borderWidth: type === 'bar' ? 0 : 3, borderRadius: 10, maxBarThickness: 64,
      fill: type === 'line', tension: 0.35, pointRadius: 6, pointHoverRadius: 8, pointBackgroundColor: '#fff', pointBorderColor: brand, pointBorderWidth: 3 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: { duration: 700 }, interaction: { mode: 'index', intersect: false },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: 'Murid diterima' } }, x: { grid: { display: false } } },
        plugins: { legend: { display: false }, tooltip: { padding: 12, callbacks: { title: (c) => `Tahun ${c[0].label}`, label: (c) => `${c.parsed.y.toLocaleString('id-ID')} murid diterima`, afterLabel: (c) => `Pendaftaran: ${spmbPeriodLabel(rows[c.dataIndex])}` } } } } });
  };
  draw('bar');
  host.querySelectorAll('[data-chart]').forEach((b) => { b.onclick = () => { host.querySelectorAll('[data-chart]').forEach((x) => x.classList.toggle('active', x === b)); draw(b.dataset.chart); }; });
  const focusYear = (y) => { if (!chart) return; const i = rows.findIndex((r) => String(r.stat_year) === String(y)); if (i < 0) return; chart.setActiveElements([{ datasetIndex: 0, index: i }]); chart.tooltip.setActiveElements([{ datasetIndex: 0, index: i }], { x: 0, y: 0 }); chart.update(); };
  list.querySelectorAll('[data-year]').forEach((li) => { li.onmouseenter = () => focusYear(li.dataset.year); li.onfocus = () => focusYear(li.dataset.year); });
  icons();
}

const QUICK = [['informasi', 'Informasi', 'Status & periode'], ['jalur', 'Jalur', 'Pilihan penerimaan'], ['persyaratan', 'Persyaratan', 'Dokumen wajib'],
  ['jadwal', 'Jadwal', 'Tahapan seleksi'], ['kuota', 'Kuota', 'Daya tampung'], ['faq', 'FAQ', 'Pertanyaan umum']];

export async function home(main) {
  const d = await getData();
  const reqCount = d.requirements.filter((r) => r.is_required).length;
  const quotaTotal = d.paths.reduce((a, p) => a + (Number(p.quota) || 0), 0);
  const applicants = d.paths.reduce((a, p) => a + (Number(p.applicant_count) || 0), 0);
  main.innerHTML = `<section class="sp-hero" aria-labelledby="spmb-hero-title">
    <div class="sp-hero-bg" aria-hidden="true"><span class="sp-orb a"></span><span class="sp-orb b"></span></div>
    <div class="container sp-hero-grid"><div class="sp-hero-copy">
      <span class="sp-chip" data-reveal>${icon('calendar-check')} ${d.period ? `SPMB T.A. ${esc(d.period.academic_year)}` : 'SPMB Online'}</span>
      <h1 id="spmb-hero-title" data-testid="ppdb-hero-title" data-split>Penerimaan Peserta Didik Baru</h1>
      <p class="sp-lead" data-reveal style="--d:3">SMK SWASTA NILA HARAPAN membuka layanan pendaftaran daring. Ikuti tahapan, siapkan dokumen, dan pantau status pengajuan Anda secara langsung.</p>
      <div data-reveal style="--d:4">${statusBanner(d)}</div>
      <div data-reveal style="--d:5">${ctas(d)}</div>
    </div>
    <aside class="sp-panel" data-reveal style="--d:3" aria-label="Ringkasan periode penerimaan">
      <div class="sp-panel-head"><span class="caption">Periode Penerimaan</span><h2>${esc(d.period ? d.period.name : 'Belum ditetapkan')}</h2></div>
      ${countdownHtml(deadline(d))}
      ${periodProgress(d)}
      ${d.period ? `<dl class="sp-facts"><div class="fact"><dt>Tahun ajaran</dt><dd>${esc(d.period.academic_year)}</dd></div><div class="fact"><dt>Jenjang</dt><dd>${esc(d.period.level)}</dd></div>
      <div class="fact"><dt>Periode</dt><dd>${fmtDate(d.period.start_date)} — ${fmtDate(d.period.end_date)}</dd></div><div class="fact"><dt>Jalur</dt><dd>${d.paths.length} jalur tersedia</dd></div></dl>` : '<p class="sp-panel-empty">Informasi periode akan diumumkan oleh Admin Sekolah.</p>'}
    </aside></div>
  </section>
  <section class="sp-quick" aria-label="Akses cepat SPMB"><div class="container">
    <div class="sp-quick-grid" data-stagger>${QUICK.map(([k, l, s]) => `<a class="sp-quick-tile spotlight" href="/spmb/${k}" data-reveal><span class="sp-quick-ic">${icon(PAGE_META[k][0])}</span><span><strong>${l}</strong><small>${s}</small></span>${icon('arrow-up-right')}</a>`).join('')}</div>
    <dl class="sp-kpis" data-stagger>
      <div data-reveal><dt>Jalur penerimaan</dt><dd data-count="${d.paths.length}">${d.paths.length}</dd></div>
      <div data-reveal><dt>Total kuota</dt><dd ${quotaTotal ? `data-count="${quotaTotal}"` : ''}>${quotaTotal || '—'}</dd></div>
      <div data-reveal><dt>Pengajuan masuk</dt><dd data-count="${applicants}">${applicants}</dd></div>
      <div data-reveal><dt>Dokumen wajib</dt><dd data-count="${reqCount}">${reqCount}</dd></div>
    </dl>
  </div></section>
  <section class="section sp-section sp-stats-section" aria-label="Statistik penerimaan"><div class="container">${statsSection(true)}</div></section>
  <section class="section alt sp-section"><div class="container"><div class="section-head"><div><div class="caption" data-reveal>Tahapan</div><h2 data-split>Alur pendaftaran</h2><p class="muted" data-reveal>Tujuh langkah dari pembuatan akun hingga daftar ulang.</p></div><a class="btn btn-outline" href="/spmb/alur" data-reveal>Detail alur ${icon('arrow-right')}</a></div>${flowList}</div></section>
  <section class="section sp-section"><div class="container sp-split">
    <div class="sp-card" data-reveal><div class="sp-card-head"><div><div class="caption">Jadwal Penting</div><h2>Jadwal tahapan</h2></div><a class="btn btn-ghost btn-sm" href="/spmb/jadwal">Selengkapnya ${icon('arrow-right')}</a></div>${stagesList(d.stages)}</div>
    <div class="sp-card" data-reveal><div class="sp-card-head"><div><div class="caption">Persyaratan</div><h2>Ringkasan dokumen</h2></div>${d.requirements.length ? `<span class="badge b-warn">${reqCount} wajib</span>` : ''}</div>
      ${d.requirements.length ? `<ul class="sp-docs">${d.requirements.slice(0, 6).map((r) => `<li><span class="sp-doc-ic">${icon('file-text')}</span><span class="sp-doc-name">${esc(r.name)}<small>${esc(r.allowed_types.toUpperCase())} · maks ${esc(r.max_size_kb)} KB</small></span>${r.is_required ? '<span class="badge b-warn">Wajib</span>' : '<span class="badge b-neutral">Opsional</span>'}</li>`).join('')}</ul>` : empty('Belum ditetapkan.')}
      <a class="btn btn-outline mt" href="/spmb/persyaratan">Lihat semua persyaratan ${icon('arrow-right')}</a></div>
  </div></section>
  <section class="section alt sp-section"><div class="container"><div class="section-head"><div><div class="caption" data-reveal>Jalur & Kuota</div><h2 data-split>Jalur penerimaan</h2></div><a class="btn btn-outline" href="/spmb/kuota" data-reveal>Kuota lengkap ${icon('arrow-right')}</a></div>${pathsGrid(d.paths, true)}</div></section>
  <section class="section sp-section"><div class="container sp-split">
    <div class="faq"><div class="caption" data-reveal>FAQ</div><h2 data-split>Pertanyaan umum</h2>${faqList(d.faqs.slice(0, 5))}${d.faqs.length > 5 ? `<a class="btn btn-ghost btn-sm" href="/spmb/faq">Semua pertanyaan ${icon('arrow-right')}</a>` : ''}</div>
    <div><div class="caption" data-reveal>Pengumuman SPMB</div><h2 data-split>Informasi terbaru</h2>${annList(d.announcements)}
    <div class="card mt sp-contact" data-testid="ppdb-contact-card" data-reveal><h3>${icon('phone')} ${esc(d.contact ? d.contact.title : 'Kontak SPMB')}</h3>${paragraphs(d.contact ? d.contact.content : 'Belum dilengkapi.')}</div>
    <div class="card mt" data-reveal><h3>${icon('school')} Tentang Sekolah</h3><p class="muted">SMK SWASTA NILA HARAPAN · Yayasan Perguruan Nila Harapan · berdiri 21 Mei 2002 · Jl. Binjai Km 11,2, Sunggal, Deli Serdang.</p><a href="/identitas">Profil lengkap sekolah →</a></div></div></div></section>`;
  startCountdown(main);
  mountStats(main);
}

const faqList = (faqs) => (faqs.length ? faqs.map((f) => `<details data-testid="faq-item" data-reveal><summary>${esc(f.question)}</summary><div class="faq-body">${paragraphs(f.answer)}</div></details>`).join('') : empty('Belum ada FAQ.', 'help-circle'));
const annList = (anns) => (anns.length ? `<div class="sp-anns" data-stagger>${anns.map((a) => `<a class="sp-ann" href="/pengumuman/${esc(a.slug)}" data-testid="ppdb-announcement-item" data-reveal><span class="sp-ann-date"><b>${esc(fmtDate(a.published_at).split(' ')[0] || '')}</b><small>${esc(fmtDate(a.published_at).split(' ').slice(1).join(' '))}</small></span><span class="sp-ann-body"><strong>${esc(a.title)}</strong><span class="muted">${esc(a.summary || '')}</span></span>${icon('arrow-up-right')}</a>`).join('')}</div>` : empty('Belum ada pengumuman SPMB.', 'megaphone'));

const PAGES = {
  informasi: ['Informasi SPMB', (d) => `${statusBanner(d)}${d.period ? `<dl class="kv mt card" data-reveal><dt>Periode</dt><dd>${esc(d.period.name)}</dd><dt>Tahun ajaran</dt><dd>${esc(d.period.academic_year)}</dd><dt>Jenjang</dt><dd>${esc(d.period.level)}</dd><dt>Tanggal</dt><dd>${fmtDate(d.period.start_date)} — ${fmtDate(d.period.end_date)}</dd><dt>Keterangan</dt><dd>${paragraphs(d.period.description)}</dd></dl>` : ''}${countdownHtml(deadline(d)) ? `<div class="card mt sp-cd-card" data-reveal>${countdownHtml(deadline(d))}</div>` : ''}${ctas(d)}`],
  jalur: ['Jalur Pendaftaran', (d) => pathsGrid(d.paths, false) + d.paths.filter((p) => p.terms).map((p) => `<div class="card mt" data-reveal><h3>Ketentuan ${esc(p.name)}</h3>${paragraphs(p.terms)}</div>`).join('')],
  persyaratan: ['Persyaratan', (d) => reqTable(d.requirements)],
  jadwal: ['Jadwal', (d) => `<div class="sp-card">${stagesList(d.stages)}</div>`],
  kuota: ['Kuota Penerimaan', (d) => `<p class="muted">Kuota ditetapkan oleh sekolah. "Belum ditetapkan" berarti kuota resmi belum diumumkan.</p>${pathsGrid(d.paths, true)}`],
  alur: ['Alur Pendaftaran', () => flowList],
  faq: ['FAQ', (d) => `<div class="faq faq-page">${faqList(d.faqs)}</div>`],
  pengumuman: ['Pengumuman SPMB', (d) => annList(d.announcements)],
  statistik: ['Statistik Penerimaan', () => statsSection(false)],
  kontak: ['Kontak SPMB', (d) => `<div class="card sp-contact" data-testid="ppdb-contact-card" data-reveal>${paragraphs(d.contact ? d.contact.content : 'Belum dilengkapi.')}</div>`],
};

export async function page(main, { page: p }) {
  const def = PAGES[p];
  if (!def) { main.innerHTML = errorPage(404); return; }
  const d = await getData();
  const [ic, lead] = PAGE_META[p] || [];
  main.innerHTML = head(def[0], lead, ic) + wrap(def[1](d));
  startCountdown(main);
  if (p === 'statistik') mountStats(main);
}
