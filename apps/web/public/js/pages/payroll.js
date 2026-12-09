// Honor & gaji (revisi 2026-12).
// Operator/TU: komponen & tarif (draf -> terbit), honor harian otomatis, periode -> persetujuan -> pembayaran.
// Guru/pegawai: dashboard honor read-only dan slip terintegrasi.
import { api, state } from '../api.js';
import { esc, $, $$, icon, icons, toast, empty, withLoading, confirmDialog, fmtDate, fmtDateTime, openModal, pageHead, kpi, chip, todayJakarta, renderChart, printDocument } from '../ui.js';

const can = (p) => (state.user?.permissions || []).includes(p);
const rp = (v) => `Rp${Math.round(Number(v || 0)).toLocaleString('id-ID')}`;
const jp = (v) => `${Number(v || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })} JP`;
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const monthLabel = (ym) => { const [y, m] = String(ym || '').split('-'); return m ? `${MONTHS[Number(m) - 1]} ${y}` : ym; };
const shortMonth = (ym) => { const [y, m] = String(ym || '').split('-'); return m ? `${MONTHS[Number(m) - 1].slice(0, 3)} ${y.slice(2)}` : ym; };
const PERIOD = { draft: ['Draf', 'neutral', 'file-pen'], pending_approval: ['Menunggu persetujuan', 'warn', 'hourglass'], approved: ['Disetujui', 'info', 'badge-check'], paid: ['Dibayar', 'ok', 'banknote'] };
const EMPLOYMENT = { gty: 'Guru Tetap Yayasan', gtt: 'Guru Tidak Tetap', permanent: 'Pegawai tetap', contract: 'Kontrak', honorary: 'Honorer', other: 'Lainnya' };
const cssVar = (n, f) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || f;
const charts = [];
const destroyCharts = () => { while (charts.length) { try { charts.pop()?.destroy(); } catch { /* abaikan */ } } };
window.addEventListener('app:navigate', destroyCharts);

// Terbilang (Bahasa Indonesia) untuk slip.
function terbilang(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  const s = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  const f = (x) => {
    if (x < 12) return s[x];
    if (x < 20) return `${f(x - 10)} belas`;
    if (x < 100) return `${f(Math.floor(x / 10))} puluh ${f(x % 10)}`;
    if (x < 200) return `seratus ${f(x - 100)}`;
    if (x < 1000) return `${f(Math.floor(x / 100))} ratus ${f(x % 100)}`;
    if (x < 2000) return `seribu ${f(x - 1000)}`;
    if (x < 1e6) return `${f(Math.floor(x / 1000))} ribu ${f(x % 1000)}`;
    if (x < 1e9) return `${f(Math.floor(x / 1e6))} juta ${f(x % 1e6)}`;
    return `${f(Math.floor(x / 1e9))} miliar ${f(x % 1e9)}`;
  };
  const out = f(n).replace(/\s+/g, ' ').trim();
  return out ? `${out.charAt(0).toUpperCase()}${out.slice(1)} rupiah` : 'Nol rupiah';
}

// ---------------------------------------------------------------------
// Slip (dipakai pegawai dan Operator/TU)
// Judul mengikuti isi: tanpa honor mengajar per JP (mis. Kepala Sekolah) menjadi "SLIP GAJI PEGAWAI".
// Periode yang belum disetujui dicetak sebagai PRATINJAU (tanda air) agar tidak dianggap slip resmi.
// ---------------------------------------------------------------------
const isFinalPeriod = (p) => ['approved', 'paid'].includes(p?.status);
const hasTeachingHonor = (detail) => (detail.components_json || []).some((c) => c.code === 'HONOR_JP' && (Number(c.amount) > 0 || Number(c.quantity) > 0));
function slipNumber(period, detail, employee) {
  const ym = String(period.starts_on || '').slice(0, 7).replace('-', '');
  return `SLP/${ym || '000000'}/${String(detail.teacher_record_id || employee.id || 0).padStart(4, '0')}`;
}
function slipHtml({ period, employee, detail, daily = [] }) {
  const b = state.branding || {};
  const comps = detail.components_json || [];
  const earnings = comps.filter((c) => c.kind === 'earning' && !(c.code === 'HONOR_JP' && !Number(c.amount) && !Number(c.quantity)));
  const deductions = comps.filter((c) => c.kind === 'deduction');
  const teaching = hasTeachingHonor(detail);
  const final = isFinalPeriod(period);
  const title = teaching ? 'SLIP HONOR & GAJI PEGAWAI' : 'SLIP GAJI PEGAWAI';
  const printedAt = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date());
  const row = (c) => `<tr><td>${esc(c.name)}${c.basis === 'per_jp' ? `<div class="slip-sub">${jp(c.quantity)} × ${rp(c.rate)}${c.days ? ` · ${c.days} hari mengajar` : ''}${Number(c.deduction_jp) ? ` · potongan terlambat ${jp(c.deduction_jp)} (${c.late_days} hari)` : ''}</div>` : c.reference ? `<div class="slip-sub">${esc(c.reference)}</div>` : ''}</td><td class="num">${rp(c.amount)}</td></tr>`;
  const note = teaching
    ? 'Honor mengajar dihitung otomatis dari presensi harian terverifikasi sistem dan foto kegiatan yang disetujui Operator. Keterlambatan presensi masuk mengurangi JP sesuai kebijakan sekolah.'
    : 'Gaji dihitung dari komponen gaji dan tunjangan bulanan yang diterbitkan Tata Usaha untuk jabatan Anda; tidak termasuk honor mengajar per JP.';
  return `<div class="print-sheet payslip">
    ${final ? '' : `<div class="slip-draft-flag no-print">${icon('alert-triangle')}<span><strong>Pratinjau.</strong> Periode ini ${period.status === 'pending_approval' ? 'menunggu persetujuan' : 'masih draf'}; angka dapat berubah dan slip belum resmi. Slip resmi tersedia setelah periode disetujui.</span></div>`}
    <header class="letterhead"><img src="${esc(b.logo_path || '/assets/logo-sekolah.jpeg')}" alt=""><div><strong>YAYASAN PERGURUAN NILA HARAPAN</strong><strong>${esc(b.school_name || 'SMK SWASTA NILA HARAPAN')}</strong><span>${esc(b.address || '')}</span></div></header>
    <h3 class="center slip-title">${title}</h3><p class="center slip-period">Periode ${esc(period.name)} · ${fmtDate(period.starts_on)} – ${fmtDate(period.ends_on)}</p>
    <div class="slip-doc-meta"><span>No. ${esc(slipNumber(period, detail, employee))}</span><span>Status: <strong>${final ? (period.status === 'paid' ? 'Resmi · dibayar' : 'Resmi · disetujui') : 'Pratinjau (belum disetujui)'}</strong></span><span>Dicetak ${esc(printedAt)} WIB</span></div>
    <table class="slip-id"><tr><td>Nama</td><td>: <strong>${esc(employee.full_name)}</strong></td><td>Jabatan</td><td>: ${esc(employee.position_name || '—')}</td></tr>
      <tr><td>NIP / NUPTK</td><td>: ${esc(employee.nip || employee.nuptk || '—')}</td><td>Status</td><td>: ${esc(EMPLOYMENT[employee.employment_type] || employee.employment_type || '—')}</td></tr>
      <tr><td>Kode pegawai</td><td>: ${esc(employee.teacher_code || employee.employee_number || employee.employee_code || '—')}</td><td>Rekening</td><td>: ${esc([employee.bank_name, employee.bank_account_number].filter(Boolean).join(' ') || '—')}</td></tr></table>
    <div class="slip-cols"><table class="slip-table"><thead><tr><th>Pendapatan</th><th class="num">Jumlah</th></tr></thead><tbody>${earnings.map(row).join('') || '<tr><td colspan="2">—</td></tr>'}</tbody><tfoot><tr><td>Total pendapatan</td><td class="num">${rp(detail.gross_amount)}</td></tr></tfoot></table>
      <table class="slip-table"><thead><tr><th>Potongan</th><th class="num">Jumlah</th></tr></thead><tbody>${deductions.map(row).join('') || '<tr><td>Tidak ada potongan</td><td class="num">Rp0</td></tr>'}</tbody><tfoot><tr><td>Total potongan</td><td class="num">${rp(detail.deduction_amount)}</td></tr></tfoot></table></div>
    <div class="slip-net"><span>Diterima bersih</span><strong>${rp(detail.net_amount)}</strong><em>Terbilang: ${esc(terbilang(detail.net_amount))}</em></div>
    ${teaching && daily.length ? `<h4 class="slip-h4">Rincian honor harian</h4><table class="slip-table compact"><thead><tr><th>Tanggal</th><th class="num">JP disetujui</th><th class="num">Potongan</th><th class="num">JP dibayar</th><th class="num">Honor</th></tr></thead><tbody>${daily.map((d) => `<tr><td>${fmtDate(d.honor_date)}</td><td class="num">${Number(d.approved_jp)}</td><td class="num">${Number(d.deduction_jp) || '—'}</td><td class="num">${Number(d.payable_jp)}</td><td class="num">${rp(d.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
    <p class="slip-note">${note}${period.paid_at ? ` Dibayarkan ${fmtDateTime(period.paid_at)}${period.payment_reference ? ` · ref. ${esc(period.payment_reference)}` : ''}.` : ''} Dokumen ini dihasilkan oleh SIAKAD ${esc(b.school_name || 'SMK Swasta Nila Harapan')}.</p>
    <div class="signatures"><div><span>Penerima,</span><strong>${esc(employee.full_name)}</strong></div><div><span>${esc(b.city || 'Sunggal')}, ${fmtDate(period.admin_approved_at || period.paid_at || todayJakarta())}<br>Bendahara / Tata Usaha,</span><strong class="sig-blank">( ............................................ )</strong></div></div></div>`;
}
function printHtml(title, html, watermark = '') { return printDocument(title, html, { bodyClass: 'slip-print', watermark }); }
function wideModal(title, html) {
  const dlg = openModal(title, html, 'payroll-modal');
  dlg.classList.add('modal-wide');
  dlg.addEventListener('close', () => dlg.classList.remove('modal-wide'), { once: true });
  return dlg;
}

// =====================================================================
// PEGAWAI · Dashboard honor (read-only)
// =====================================================================
async function employeePage(el, month) {
  month = month || todayJakarta().slice(0, 7);
  const leader = state.user?.role === 'school_leader';
  let d;
  try { d = (await api(`/payroll/me/overview?month=${month}`)).data; }
  catch (err) { el.innerHTML = `${pageHead(leader ? 'Gaji & Slip Gaji' : 'Honor & Slip Gaji', '', '', 'Keuangan pegawai')}<div class="card">${empty(err.message, 'wallet')}</div>`; return; }
  destroyCharts();
  const salaryOnly = !!d.employee?.salary_only;
  const t = d.totals; const honorRate = d.rates.find((r) => r.code === 'HONOR_JP');
  const monthly = d.rates.filter((r) => r.basis === 'monthly');
  const basic = monthly.filter((r) => r.kind === 'earning' && r.code === 'GAJI_POKOK').reduce((n, r) => n + Number(r.amount || 0), 0);
  const allowances = monthly.filter((r) => r.kind === 'earning' && r.code !== 'GAJI_POKOK').reduce((n, r) => n + Number(r.amount || 0), 0);
  const slipList = d.slips.length ? `<ul class="slip-list">${d.slips.map((s) => `<li class="${s.is_final ? '' : 'is-draft'}"><div><strong>${esc(s.name)}</strong><span>${fmtDate(s.starts_on)} – ${fmtDate(s.ends_on)}${s.is_final ? '' : ' · pratinjau, belum resmi'}</span></div><div class="slip-list-end">${chip(...PERIOD[s.status])}<b>${rp(s.net_amount)}</b><button class="btn btn-outline btn-sm" data-slip="${Number(s.period_id)}">${icon('eye')} Lihat & cetak</button></div></li>`).join('')}</ul>` : empty('Slip tampil setelah Tata Usaha menghitung periode penggajian Anda.', 'receipt');
  const compList = d.rates.length ? `<ul class="comp-list">${d.rates.filter((r) => !salaryOnly || r.code !== 'HONOR_JP').map((r) => `<li><div><strong>${esc(r.name)}</strong><span>${r.basis === 'per_jp' ? 'per JP' : 'per bulan'} · sejak ${fmtDate(r.effective_from)}${r.basis_reference ? ` · ${esc(r.basis_reference)}` : ''}</span></div><b class="${r.kind === 'deduction' ? 'neg' : ''}">${r.kind === 'deduction' ? '−' : ''}${rp(r.amount)}</b></li>`).join('')}</ul>` : empty(salaryOnly ? 'Belum ada komponen gaji yang diterbitkan Tata Usaha.' : 'Belum ada komponen honor/gaji yang diterbitkan.', 'list');
  const monthInput = `<input class="input" type="month" id="hp-month" value="${month}" max="${d.today.slice(0, 7)}" aria-label="Bulan">`;
  if (salaryOnly) {
    const net = Math.max(0, Number(t.monthly_earnings) - Number(t.monthly_deductions));
    el.innerHTML = `${pageHead('Gaji & Slip Gaji', 'Gaji jabatan dihitung dari komponen gaji pokok dan tunjangan bulanan yang diterbitkan Tata Usaha. Tidak ada honor mengajar per JP. Halaman ini hanya untuk melihat dan mencetak slip milik Anda.', monthInput, 'Keuangan pegawai')}
      <section class="card honor-hero mb">
        <div class="honor-hero-main"><span class="eyebrow">Gaji bulanan berlaku · ${esc(monthLabel(d.month))}</span><strong class="honor-big">${rp(net)}</strong>
          <div class="honor-split">
            <div><span>Gaji pokok</span><strong>${rp(basic)}</strong><small>${esc(d.employee.position_name || 'jabatan')}</small></div>
            <div><span>Tunjangan</span><strong>${rp(allowances)}</strong><small>${monthly.filter((m) => m.kind === 'earning' && m.code !== 'GAJI_POKOK').length} komponen</small></div>
            <div><span>Potongan</span><strong>${rp(t.monthly_deductions)}</strong><small>${monthly.filter((m) => m.kind === 'deduction').length} komponen</small></div>
          </div></div>
        <div class="honor-hero-side"><div class="chart-box sm"><canvas id="hp-trend" aria-label="Grafik gaji diterima per periode"></canvas></div><p class="subtle center">Gaji diterima per periode slip</p></div>
      </section>
      <div class="grid g-2 mb">
        <section class="card"><h3>${icon('list')} Komponen gaji yang berlaku</h3>${compList}</section>
        <section class="card"><h3>${icon('receipt')} Slip gaji</h3>${slipList}<p class="subtle mt">Slip bertanda <strong>pratinjau</strong> berasal dari periode yang belum disetujui; cetakannya diberi tanda air dan bukan dokumen resmi.</p></section>
      </div>`;
  } else {
    el.innerHTML = `${pageHead('Honor & Slip Gaji', 'Honor mengajar dihitung otomatis setiap hari dari presensi harian dan foto kegiatan yang disetujui Operator. Halaman ini hanya untuk melihat; tidak ada data yang perlu Anda isi.', monthInput, 'Keuangan pegawai')}
    ${t.rate_missing ? `<div class="notice warn mb">${icon('alert-triangle')}<span>Tarif honor per JP Anda belum diterbitkan Operator untuk sebagian hari. Honor hari tersebut akan dihitung otomatis setelah tarif diterbitkan.</span></div>` : ''}
    <section class="card honor-hero mb">
      <div class="honor-hero-main"><span class="eyebrow">Perkiraan diterima · ${esc(monthLabel(d.month))}</span><strong class="honor-big">${rp(t.estimated_net)}</strong>
        <div class="honor-split">
          <div><span>Honor mengajar</span><strong>${rp(t.teaching_amount)}</strong><small>${rp(t.final_amount)} final${t.provisional_amount ? ` · ${rp(t.provisional_amount)} sementara` : ''}</small></div>
          <div><span>Tunjangan bulanan</span><strong>${rp(t.monthly_earnings)}</strong><small>${monthly.filter((m) => m.kind === 'earning').length} komponen</small></div>
          <div><span>Potongan</span><strong>${rp(t.monthly_deductions)}</strong><small>${t.late_days ? `${t.late_days} hari terlambat (−${jp(t.deduction_jp)})` : 'tidak ada keterlambatan'}</small></div>
        </div></div>
      <div class="honor-hero-side"><div class="chart-box sm"><canvas id="hp-trend" aria-label="Grafik honor enam bulan terakhir"></canvas></div><p class="subtle center">Honor mengajar 6 bulan terakhir</p></div>
    </section>
    <div class="kpi-grid mb">${kpi('badge-check', 'JP dibayar', jp(t.payable_jp), `${t.teaching_days} hari mengajar`, 'ok')}${kpi('hourglass', 'JP menunggu verifikasi', jp(t.pending_jp), 'foto kegiatan belum diputuskan', t.pending_jp ? 'warn' : '')}${kpi('alarm-clock', 'Potongan terlambat', jp(t.deduction_jp), `${t.late_days} hari`, t.late_days ? 'bad' : '')}${kpi('coins', 'Tarif per JP', honorRate ? rp(honorRate.amount) : 'Belum terbit', honorRate ? `berlaku ${fmtDate(honorRate.effective_from)}` : 'hubungi Operator')}</div>
    <div class="grid g-2 mb">
      <section class="card"><h3>${icon('list')} Komponen yang berlaku</h3>${compList}</section>
      <section class="card"><h3>${icon('receipt')} Slip honor & gaji</h3>${slipList}<p class="subtle mt">Slip bertanda <strong>pratinjau</strong> berasal dari periode yang belum disetujui; cetakannya diberi tanda air dan bukan dokumen resmi.</p></section>
    </div>
    <section class="card"><div class="row between wrap"><h3>${icon('calendar-days')} Honor harian · ${esc(monthLabel(d.month))}</h3><a class="btn btn-ghost btn-sm" href="/dashboard/checkin">${icon('scan-face')} Kalender presensi</a></div>
      ${d.daily.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Tanggal</th><th>Pertemuan</th><th class="num">JP disetujui</th><th class="num">Menunggu</th><th class="num">Potongan</th><th class="num">JP dibayar</th><th class="num">Honor</th><th class="c">Status</th></tr></thead><tbody>${d.daily.map((h) => {
        const lessons = h.breakdown_json?.lessons || [];
        return `<tr><td><strong>${fmtDate(h.honor_date)}</strong>${h.breakdown_json?.daily?.status === 'late' ? '<div class="subtle">terlambat</div>' : ''}</td><td>${lessons.length ? lessons.map((l) => `<span class="lesson-pill is-${esc(l.state)}" title="${esc(l.subject_name)} · ${esc(l.class_name)}">${esc(l.starts_at)} ${esc(l.subject_name || '')}</span>`).join('') : '<span class="subtle">—</span>'}</td>
          <td class="num">${Number(h.approved_jp)}</td><td class="num">${Number(h.pending_jp) || '—'}</td><td class="num">${Number(h.deduction_jp) ? `−${Number(h.deduction_jp)}` : '—'}</td><td class="num"><strong>${Number(h.payable_jp)}</strong></td><td class="num mono">${Number(h.rate_missing) && Number(h.approved_jp) ? '<span class="subtle">tarif belum terbit</span>' : rp(h.amount)}</td>
          <td class="c">${h.status === 'final' ? chip('Final', 'ok') : chip('Sementara', 'warn')}${h.period_name ? `<div class="subtle">${esc(h.period_name)}</div>` : ''}</td></tr>`; }).join('')}</tbody><tfoot><tr><td colspan="2">Total</td><td class="num">${t.approved_jp}</td><td class="num">${t.pending_jp}</td><td class="num">${t.deduction_jp ? `−${t.deduction_jp}` : '—'}</td><td class="num">${t.payable_jp}</td><td class="num mono">${rp(t.teaching_amount)}</td><td></td></tr></tfoot></table></div>` : empty('Belum ada honor harian pada bulan ini.', 'calendar-x')}
      <p class="subtle mt">Status <strong>Sementara</strong> berarti masih ada foto kegiatan yang menunggu verifikasi atau hari belum selesai. Honor menjadi <strong>Final</strong> otomatis setelah seluruh presensi hari itu terverifikasi.</p></section>`;
  }
  const canvas = $('#hp-trend', el);
  if (canvas) {
    const series = salaryOnly
      ? [...d.slips].reverse().slice(-6).map((s) => ({ label: s.name.replace(/^Honor & Gaji\s*/i, ''), amount: Number(s.net_amount || 0), current: s.starts_on?.slice(0, 7) === d.month, final: s.is_final }))
      : (d.trend.length ? d.trend : [{ month: d.month, amount: 0 }]).map((x) => ({ label: shortMonth(x.month), amount: x.amount, current: x.month === d.month, final: true }));
    const data = series.length ? series : [{ label: monthLabel(d.month), amount: 0, current: true, final: true }];
    // Tanpa nilai sama sekali: tampilkan keadaan kosong, bukan sumbu desimal 0–1.
    if (!data.some((x) => Number(x.amount) > 0)) { canvas.closest('.chart-box')?.replaceWith(Object.assign(document.createElement('div'), { className: 'chart-empty', innerHTML: empty(salaryOnly ? 'Belum ada slip gaji untuk digambarkan.' : 'Belum ada honor tercatat.', 'bar-chart-3') })); icons(); }
    else {
    const c = renderChart(canvas, { type: 'bar', data: { labels: data.map((x) => x.label), datasets: [{ label: salaryOnly ? 'Gaji diterima' : 'Honor mengajar', data: data.map((x) => x.amount), backgroundColor: data.map((x) => (x.current ? cssVar('--g700', '#1D5FA7') : x.final ? cssVar('--g100', '#E8F1FB') : 'rgba(194,124,14,.35)')), borderRadius: 6, maxBarThickness: 34 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `${rp(ctx.parsed.y)}${data[ctx.dataIndex]?.final ? '' : ' (pratinjau)'}` } } }, scales: { y: { beginAtZero: true, ticks: { maxTicksLimit: 5, precision: 0, callback: (v) => (v >= 1e6 ? `${v / 1e6} jt` : v >= 1e3 ? `${v / 1e3} rb` : v) } }, x: { grid: { display: false } } } } });
    if (c) charts.push(c);
    }
  }
  $('#hp-month', el).onchange = (e) => employeePage(el, e.target.value);
  $$('[data-slip]', el).forEach((b) => { b.onclick = () => withLoading(b, async () => {
    try {
      const s = (await api(`/payroll/me/payslips/${Number(b.dataset.slip)}`)).data;
      const html = slipHtml(s); const final = isFinalPeriod(s.period);
      const dlg = wideModal(`Slip ${s.period.name}`, `<div class="slip-preview ${final ? '' : 'is-draft'}">${html}</div><div class="form-actions"><button class="btn btn-primary" data-print>${icon('printer')} ${final ? 'Cetak / simpan PDF' : 'Cetak pratinjau'}</button></div>`);
      $('[data-print]', dlg).onclick = () => printHtml(`Slip ${s.period.name} - ${s.employee.full_name}`, html, final ? '' : 'PRATINJAU');
      icons();
    } catch (err) { toast(err.message, 'error'); }
  }); });
  icons();
}

// =====================================================================
// OPERATOR / TU · Realisasi honor & gaji
// =====================================================================
async function managerPage(el, tab = 'ringkasan', month) {
  month = month || todayJakarta().slice(0, 7);
  destroyCharts();
  const tabs = [['ringkasan', 'Ringkasan', 'layout-dashboard'], ['harian', 'Honor harian', 'calendar-days'], ['tarif', 'Tarif & komponen', 'coins'], ['periode', 'Periode & slip', 'receipt']];
  el.innerHTML = `${pageHead('Realisasi Honor & Gaji', 'Tarif dan komponen gaji disusun sebagai draf lalu diterbitkan. Honor mengajar dihitung otomatis setiap hari dari presensi harian dan foto kegiatan yang disetujui; periode bulanan menggabungkan honor final, tunjangan, dan potongan.', `<input class="input" type="month" id="pm-month" value="${month}" aria-label="Bulan">`, 'Tata Usaha · Keuangan pegawai')}
    <div class="segmented mb" role="tablist">${tabs.map(([k, l, ic]) => `<button type="button" role="tab" data-tab="${k}" class="${k === tab ? 'active' : ''}" aria-selected="${k === tab}">${icon(ic)} ${l}</button>`).join('')}</div><div id="pm-body"><div class="skeleton"></div></div>`;
  $$('[data-tab]', el).forEach((b) => { b.onclick = () => managerPage(el, b.dataset.tab, $('#pm-month', el).value); });
  $('#pm-month', el).onchange = (e) => managerPage(el, tab, e.target.value || month);
  const body = $('#pm-body', el);
  const reload = () => managerPage(el, tab, month);
  try {
    if (tab === 'ringkasan') await summaryTab(body, month, (t) => managerPage(el, t, month));
    else if (tab === 'harian') await dailyTab(body, month, reload);
    else if (tab === 'tarif') await ratesTab(body, reload);
    else await periodsTab(body, month, reload);
  } catch (err) { body.innerHTML = `<div class="form-error">${esc(err.message)}</div>`; }
  icons();
}

async function summaryTab(body, month, go) {
  const [dh, rates, periods] = await Promise.all([api(`/payroll/daily-honor?month=${month}`), api('/payroll/rates?status=draft'), api('/payroll/periods')]);
  const s = dh.summary;
  const total = s.reduce((a, x) => a + x.amount, 0); const provisional = s.reduce((a, x) => a + x.provisional_days, 0);
  const missing = s.filter((x) => x.rate_missing_days > 0); const late = s.reduce((a, x) => a + x.late_days, 0);
  const period = periods.data.find((p) => p.starts_on <= dh.meta.to && p.ends_on >= dh.meta.from);
  const ready = !provisional && !missing.length;
  body.innerHTML = `<div class="kpi-grid mb">${kpi('wallet', 'Honor mengajar', rp(total), `${s.length} guru · ${monthLabel(month)}`, 'ok')}${kpi('badge-check', 'JP dibayar', jp(s.reduce((a, x) => a + x.payable_jp, 0)), `${jp(s.reduce((a, x) => a + x.pending_jp, 0))} menunggu verifikasi`)}${kpi('alarm-clock', 'Hari terlambat', late, `potongan ${jp(s.reduce((a, x) => a + x.deduction_jp, 0))}`, late ? 'warn' : '')}${kpi('file-pen', 'Draf tarif', rates.data.length, 'belum diterbitkan', rates.data.length ? 'warn' : '')}</div>
    <div class="grid g-2 mb"><section class="card"><h3>${icon('list-checks')} Kesiapan periode ${esc(monthLabel(month))}</h3><ul class="readiness">
        <li class="${provisional ? 'is-bad' : 'is-ok'}">${icon(provisional ? 'circle-alert' : 'circle-check')}<div><strong>${provisional ? `${provisional} hari honor masih sementara` : 'Semua honor harian final'}</strong><span>${provisional ? 'Selesaikan verifikasi foto kegiatan di menu Verifikasi Foto Kegiatan.' : 'Seluruh pertemuan telah diputuskan.'}</span></div>${provisional ? '<a class="btn btn-ghost btn-sm" href="/dashboard/verifikasi-presensi-guru">Verifikasi</a>' : ''}</li>
        <li class="${missing.length ? 'is-bad' : 'is-ok'}">${icon(missing.length ? 'circle-alert' : 'circle-check')}<div><strong>${missing.length ? `${missing.length} guru belum memiliki tarif per JP` : 'Tarif per JP lengkap'}</strong><span>${missing.length ? esc(missing.slice(0, 4).map((x) => x.full_name).join(', ')) : 'Setiap guru yang mengajar memiliki tarif terbit.'}</span></div>${missing.length ? '<button class="btn btn-ghost btn-sm" data-go="tarif">Atur tarif</button>' : ''}</li>
        <li class="${rates.data.length ? 'is-warn' : 'is-ok'}">${icon(rates.data.length ? 'circle-dot' : 'circle-check')}<div><strong>${rates.data.length ? `${rates.data.length} draf menunggu diterbitkan` : 'Tidak ada draf tertunda'}</strong><span>Draf tidak dipakai dalam perhitungan sampai diterbitkan.</span></div>${rates.data.length ? '<button class="btn btn-ghost btn-sm" data-go="tarif">Tinjau</button>' : ''}</li>
        <li class="${period ? (period.status === 'paid' ? 'is-ok' : 'is-warn') : 'is-warn'}">${icon('receipt')}<div><strong>${period ? `Periode "${esc(period.name)}" · ${PERIOD[period.status][0]}` : 'Periode bulan ini belum dibuat'}</strong><span>${ready ? 'Data siap dihitung dan diajukan.' : 'Periode dapat dihitung sebagai pratinjau; pengajuan menunggu data lengkap.'}</span></div><button class="btn btn-ghost btn-sm" data-go="periode">Buka</button></li>
      </ul></section>
      <section class="card chart-card"><h3>${icon('bar-chart-3')} Honor per guru</h3>${s.length ? '<div class="chart-box"><canvas id="pm-chart" aria-label="Grafik honor per guru"></canvas></div>' : empty('Belum ada honor harian pada bulan ini.', 'bar-chart-3')}</section></div>`;
  $$('[data-go]', body).forEach((b) => { b.onclick = () => go(b.dataset.go); });
  const canvas = $('#pm-chart', body);
  if (canvas) {
    const top = [...s].sort((a, b) => b.amount - a.amount).slice(0, 12);
    const c = renderChart(canvas, { type: 'bar', data: { labels: top.map((x) => String(x.full_name).split(',')[0].trim().split(/\s+/).slice(0, 2).join(' ')), datasets: [{ label: 'Final', data: top.map((x) => x.amount), backgroundColor: cssVar('--g700', '#1D5FA7'), borderRadius: 5, maxBarThickness: 22 }] },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { title: (items) => top[items[0]?.dataIndex]?.full_name || '', label: (ctx) => rp(ctx.parsed.x) } } }, scales: { x: { beginAtZero: true, ticks: { callback: (v) => (v >= 1e6 ? `${v / 1e6} jt` : v >= 1e3 ? `${v / 1e3} rb` : v) } }, y: { grid: { display: false } } } } });
    if (c) charts.push(c);
  }
}

async function dailyTab(body, month, reload) {
  const dh = await api(`/payroll/daily-honor?month=${month}`);
  const byTeacher = (id) => dh.data.filter((h) => Number(h.teacher_record_id) === Number(id));
  body.innerHTML = `<div class="card"><div class="row between wrap mb"><div><h3>${icon('calendar-days')} Honor harian ${esc(monthLabel(month))}</h3><p class="subtle">Dihitung ulang otomatis setiap ada presensi, keputusan foto, koreksi, atau penerbitan tarif. Klik baris untuk rincian per hari.</p></div><button class="btn btn-outline" id="dh-recalc">${icon('refresh-cw')} Hitung ulang bulan ini</button></div>
    ${dh.summary.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Guru</th><th class="num">Hari</th><th class="num">JP terjadwal</th><th class="num">JP disetujui</th><th class="num">Menunggu</th><th class="num">Potongan</th><th class="num">JP dibayar</th><th class="num">Honor</th><th>Status</th></tr></thead><tbody>${dh.summary.map((s) => `<tr class="row-click" data-expand="${Number(s.teacher_record_id)}" tabindex="0"><td><strong>${esc(s.full_name)}</strong><div class="subtle mono">${esc(s.employee_number || '')}</div></td><td class="num">${s.days}</td><td class="num">${s.scheduled_jp}</td><td class="num">${s.approved_jp}</td><td class="num">${s.pending_jp || '—'}</td><td class="num">${s.deduction_jp ? `−${s.deduction_jp}` : '—'}</td><td class="num"><strong>${s.payable_jp}</strong></td><td class="num mono">${rp(s.amount)}</td><td>${s.provisional_days ? chip(`${s.provisional_days} hari sementara`, 'warn') : chip('Final', 'ok')}${s.rate_missing_days ? chip('Tarif belum terbit', 'bad') : ''}</td></tr>
      <tr class="row-detail" data-detail="${Number(s.teacher_record_id)}" hidden><td colspan="9"><div class="table-wrap"><table class="data compact"><thead><tr><th>Tanggal</th><th>Presensi</th><th>Pertemuan</th><th class="num">Disetujui</th><th class="num">Potongan</th><th class="num">Dibayar</th><th class="num">Tarif</th><th class="num">Honor</th><th>Periode</th></tr></thead><tbody>${byTeacher(s.teacher_record_id).map((h) => `<tr><td>${fmtDate(h.honor_date)}</td><td>${h.breakdown_json?.daily ? esc({ present: 'Tepat waktu', late: `Terlambat ${h.breakdown_json.daily.late_minutes || 0} mnt`, permission: 'Izin', sick: 'Sakit', duty: 'Dinas', absent: 'Tidak hadir' }[h.breakdown_json.daily.status] || h.breakdown_json.daily.status) : '<span class="subtle">tanpa presensi</span>'}</td><td>${(h.breakdown_json?.lessons || []).map((l) => `<span class="lesson-pill is-${esc(l.state)}">${esc(l.starts_at)} ${esc(l.class_name || '')}</span>`).join('')}</td><td class="num">${Number(h.approved_jp)}</td><td class="num">${Number(h.deduction_jp) || '—'}</td><td class="num">${Number(h.payable_jp)}</td><td class="num mono">${h.rate_per_jp ? rp(h.rate_per_jp) : '—'}</td><td class="num mono">${rp(h.amount)}</td><td>${h.period_name ? esc(h.period_name) : '—'}</td></tr>`).join('')}</tbody></table></div></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada honor harian pada bulan ini.', 'calendar-x')}
    <div class="lesson-legend mt"><span class="lesson-pill is-approved">disetujui</span><span class="lesson-pill is-pending">menunggu</span><span class="lesson-pill is-returned">ditolak</span><span class="lesson-pill is-missing">tanpa foto</span></div></div>`;
  $$('[data-expand]', body).forEach((r) => { const toggle = () => { const d = $(`[data-detail="${r.dataset.expand}"]`, body); d.hidden = !d.hidden; r.classList.toggle('is-open', !d.hidden); }; r.onclick = toggle; r.onkeydown = (e) => { if (e.key === 'Enter') toggle(); }; });
  $('#dh-recalc', body).onclick = (e) => withLoading(e.currentTarget, async () => { try { const r = await api('/payroll/daily-honor/recalculate', { method: 'POST', body: { month } }); toast(r.message); reload(); } catch (err) { toast(err.message, 'error'); } });
}

async function ratesTab(body, reload) {
  const [emp, comps, drafts, active] = await Promise.all([api('/payroll/employees'), api('/payroll/components'), api('/payroll/rates?status=draft'), api('/payroll/rates?status=active')]);
  const components = comps.data; const activeComps = components.filter((c) => c.is_active);
  const monthlyCols = activeComps.filter((c) => c.basis === 'monthly');
  body.innerHTML = `<div class="card mb"><div class="row between wrap mb"><div><h3>${icon('users')} Tarif per pegawai</h3><p class="subtle">Nilai yang tampil adalah tarif <strong>terbit</strong> yang berlaku hari ini. Perubahan dibuat sebagai draf lalu diterbitkan.</p></div><div class="row wrap"><input class="input" type="search" id="emp-filter" placeholder="Cari pegawai…" aria-label="Cari pegawai"><button class="btn btn-primary" id="bulk-rate">${icon('users-round')} Tarif massal</button></div></div>
    <div class="table-wrap"><table class="data" id="emp-table"><thead><tr><th>Pegawai</th><th class="num">Honor per JP</th>${monthlyCols.map((c) => `<th class="num">${esc(c.name)}</th>`).join('')}<th></th></tr></thead><tbody>${emp.data.map((e) => `<tr data-name="${esc(e.full_name.toLowerCase())}"><td><strong>${esc(e.full_name)}</strong><div class="subtle">${esc(e.position_name || (e.is_teacher ? 'Guru' : 'Pegawai'))}${e.employment_type ? ` · ${esc(EMPLOYMENT[e.employment_type] || e.employment_type)}` : ''}</div>${e.drafts ? chip(`${e.drafts} draf`, 'warn') : ''}</td>
      <td class="num mono">${e.current.HONOR_JP ? rp(e.current.HONOR_JP.amount) : e.has_assignments ? '<span class="badge b-bad">Belum ada</span>' : '—'}</td>${monthlyCols.map((c) => `<td class="num mono">${e.current[c.code] ? `${c.kind === 'deduction' ? '−' : ''}${rp(e.current[c.code].amount)}` : '—'}</td>`).join('')}
      <td><button class="btn btn-outline btn-sm" data-rate-emp="${Number(e.id)}">${icon('plus')} Draf</button></td></tr>`).join('')}</tbody></table></div></div>
    <div class="card mb"><div class="row between wrap mb"><div><h3>${icon('file-pen')} Draf menunggu diterbitkan</h3><p class="subtle">Periksa nominal dan dasar ketentuan. Tarif terbuka sebelumnya otomatis ditutup sehari sebelum tanggal berlaku draf.</p></div><button class="btn btn-primary" id="launch-rates" ${drafts.data.length ? '' : 'disabled'}>${icon('rocket')} Terbitkan terpilih</button></div>
      ${drafts.data.length ? `<div class="table-wrap"><table class="data"><thead><tr><th><input type="checkbox" id="draft-all" aria-label="Pilih semua draf" checked></th><th>Pegawai</th><th>Komponen</th><th class="num">Nominal</th><th>Berlaku</th><th>Dasar / catatan</th><th>Dibuat</th><th></th></tr></thead><tbody>${drafts.data.map((r) => `<tr><td><input type="checkbox" data-draft="${Number(r.id)}" checked aria-label="Pilih draf"></td><td>${esc(r.full_name)}</td><td>${esc(r.component_name)}<div class="subtle">${r.basis === 'per_jp' ? 'per JP' : 'per bulan'}</div></td><td class="num mono">${r.kind === 'deduction' ? '−' : ''}${rp(r.amount)}</td><td>${fmtDate(r.effective_from)}${r.effective_to ? ` – ${fmtDate(r.effective_to)}` : ' – seterusnya'}</td><td>${esc(r.basis_reference || '—')}${r.notes ? `<div class="subtle">${esc(r.notes)}</div>` : ''}</td><td><span class="subtle">${esc(r.creator_name)} · ${fmtDateTime(r.created_at)}</span></td><td><button class="btn btn-ghost btn-sm" data-del-draft="${Number(r.id)}" aria-label="Hapus draf">${icon('trash-2')}</button></td></tr>`).join('')}</tbody></table></div>` : empty('Tidak ada draf.', 'file-check')}</div>
    <div class="grid g-2"><section class="card"><div class="row between wrap"><h3>${icon('layers')} Komponen gaji</h3><button class="btn btn-outline btn-sm" id="add-comp">${icon('plus')} Komponen</button></div><ul class="comp-list">${components.map((c) => `<li class="${c.is_active ? '' : 'is-off'}"><div><strong>${esc(c.name)}</strong><span class="mono">${esc(c.code)}</span><span>${c.kind === 'earning' ? 'Pendapatan' : 'Potongan'} · ${c.basis === 'per_jp' ? 'per JP (otomatis dari presensi)' : 'per bulan'}${c.is_system ? ' · sistem' : ''}</span></div>${c.is_system ? chip('Wajib', 'info') : `<button class="btn btn-ghost btn-sm" data-toggle-comp="${Number(c.id)}" data-active="${c.is_active ? 1 : 0}">${c.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>`}</li>`).join('')}</ul></section>
      <section class="card"><h3>${icon('history')} Riwayat tarif terbit</h3>${active.data.length ? `<div class="table-wrap scroll-y"><table class="data compact"><thead><tr><th>Pegawai</th><th>Komponen</th><th class="num">Nominal</th><th>Berlaku</th><th></th></tr></thead><tbody>${active.data.map((r) => `<tr><td>${esc(r.full_name)}</td><td>${esc(r.component_name)}</td><td class="num mono">${rp(r.amount)}</td><td>${fmtDate(r.effective_from)}${r.effective_to ? ` – ${fmtDate(r.effective_to)}` : ''}<div class="subtle">diterbitkan ${esc(r.launcher_name || '—')}</div></td><td><button class="btn btn-ghost btn-sm" data-cancel-rate="${Number(r.id)}">Batalkan</button></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada tarif terbit.', 'history')}</section></div>`;

  $('#emp-filter', body).oninput = (e) => { const q = e.target.value.trim().toLowerCase(); $$('#emp-table tbody tr', body).forEach((tr) => { tr.hidden = q && !tr.dataset.name.includes(q); }); };
  const rateForm = (title, employees, preselect) => {
    const dlg = openModal(title, `<form id="rate-form" class="form-grid">
      ${employees.length > 1 ? `<div class="field full"><label>Pegawai</label><div class="row wrap mb"><button type="button" class="btn btn-ghost btn-sm" data-pick="all">Semua</button><button type="button" class="btn btn-ghost btn-sm" data-pick="teachers">Guru mengajar</button><button type="button" class="btn btn-ghost btn-sm" data-pick="none">Kosongkan</button></div><div class="check-list">${employees.map((e) => `<label class="check"><input type="checkbox" name="emp" value="${Number(e.id)}" data-teacher="${e.has_assignments ? 1 : 0}" ${preselect(e) ? 'checked' : ''}> ${esc(e.full_name)} <span class="subtle">${esc(e.position_name || '')}</span></label>`).join('')}</div></div>` : `<input type="hidden" name="emp" value="${Number(employees[0].id)}">`}
      <div class="field"><label>Komponen</label><select class="input" name="component_id" required>${activeComps.map((c) => `<option value="${Number(c.id)}">${esc(c.name)} (${c.basis === 'per_jp' ? 'per JP' : 'per bulan'})</option>`).join('')}</select></div>
      <div class="field"><label>Nominal (Rp)</label><input class="input" name="amount" type="number" min="0" step="500" required inputmode="numeric"></div>
      <div class="field"><label>Berlaku mulai</label><input class="input" name="effective_from" type="date" required value="${todayJakarta().slice(0, 7)}-01"></div>
      <div class="field"><label>Berlaku sampai (opsional)</label><input class="input" name="effective_to" type="date"></div>
      <div class="field full"><label>Dasar ketentuan</label><input class="input" name="basis_reference" maxlength="200" placeholder="Contoh: SK Yayasan No. 12/YPNH/VII/2026 tentang honor GTT"></div>
      <div class="field full"><label>Catatan</label><input class="input" name="notes" maxlength="300"></div>
      <div class="form-actions full"><button class="btn btn-primary" type="submit">${icon('save')} Simpan sebagai draf</button></div></form>`);
    const f = $('#rate-form', dlg);
    $$('[data-pick]', f).forEach((b) => { b.onclick = () => $$('input[name=emp]', f).forEach((c) => { c.checked = b.dataset.pick === 'all' || (b.dataset.pick === 'teachers' && c.dataset.teacher === '1'); }); });
    f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('[type=submit]'), async () => {
      const ids = $$('input[name=emp]', f).filter((c) => c.type === 'hidden' || c.checked).map((c) => Number(c.value));
      if (!ids.length) { toast('Pilih minimal satu pegawai.', 'error'); return; }
      try { const r = await api('/payroll/rates', { method: 'POST', body: { teacher_record_ids: ids, component_id: Number(f.component_id.value), amount: Number(f.amount.value), effective_from: f.effective_from.value, effective_to: f.effective_to.value || null, basis_reference: f.basis_reference.value, notes: f.notes.value } }); toast(r.message); dlg.close(); reload(); } catch (err) { toast(err.message, 'error'); }
    }); };
  };
  $('#bulk-rate', body).onclick = () => rateForm('Tarif massal (draf)', emp.data, (e) => e.has_assignments);
  $$('[data-rate-emp]', body).forEach((b) => { b.onclick = () => { const e = emp.data.find((x) => Number(x.id) === Number(b.dataset.rateEmp)); rateForm(`Draf tarif · ${e.full_name}`, [e], () => true); }; });
  $('#draft-all', body)?.addEventListener('change', (e) => $$('[data-draft]', body).forEach((c) => { c.checked = e.target.checked; }));
  $('#launch-rates', body).onclick = async (e) => {
    const btn = e.currentTarget; const ids = $$('[data-draft]', body).filter((c) => c.checked).map((c) => Number(c.dataset.draft));
    if (!ids.length) { toast('Pilih draf yang akan diterbitkan.', 'error'); return; }
    if (!(await confirmDialog({ title: `Terbitkan ${ids.length} tarif?`, message: 'Tarif yang diterbitkan langsung berlaku sesuai tanggal efektif, honor harian terkait dihitung ulang, dan pegawai menerima notifikasi.', confirmText: 'Terbitkan' }))) return;
    withLoading(btn, async () => { try { const r = await api('/payroll/rates/launch', { method: 'POST', body: { ids } }); toast(r.message); reload(); } catch (err) { toast(err.details?.problems ? `${err.message} ${err.details.problems.slice(0, 3).join('; ')}` : err.message, 'error'); } });
  };
  $$('[data-del-draft]', body).forEach((b) => { b.onclick = async () => { if (!(await confirmDialog({ title: 'Hapus draf?', message: 'Draf tarif ini akan dihapus.', confirmText: 'Hapus', danger: true }))) return; try { const r = await api(`/payroll/rates/${Number(b.dataset.delDraft)}`, { method: 'DELETE' }); toast(r.message); reload(); } catch (err) { toast(err.message, 'error'); } }; });
  $$('[data-cancel-rate]', body).forEach((b) => { b.onclick = async () => { const res = await confirmDialog({ title: 'Batalkan tarif terbit?', message: 'Tarif tidak lagi berlaku dan honor harian terkait dihitung ulang. Tidak dapat dilakukan bila tarif sudah dipakai pada periode yang diajukan/disetujui.', confirmText: 'Batalkan tarif', danger: true, notes: 'Alasan pembatalan', notesRequired: true }); if (!res) return; try { const r = await api(`/payroll/rates/${Number(b.dataset.cancelRate)}/cancel`, { method: 'POST', body: { reason: res.notes } }); toast(r.message); reload(); } catch (err) { toast(err.message, 'error'); } }; });
  $('#add-comp', body).onclick = () => {
    const dlg = openModal('Komponen gaji baru', `<form id="comp-form" class="form-grid"><div class="field"><label>Kode</label><input class="input mono" name="code" required pattern="[A-Za-z][A-Za-z0-9_]{2,29}" placeholder="TUNJ_PIKET"></div><div class="field"><label>Jenis</label><select class="input" name="kind"><option value="earning">Pendapatan</option><option value="deduction">Potongan</option></select></div><div class="field full"><label>Nama</label><input class="input" name="name" required maxlength="100" placeholder="Tunjangan piket"></div><div class="field full"><label>Keterangan</label><input class="input" name="description" maxlength="300"></div><p class="subtle full">Komponen tambahan dihitung per bulan. Honor per JP dihitung otomatis dari presensi.</p><div class="form-actions full"><button class="btn btn-primary">${icon('save')} Simpan</button></div></form>`);
    const f = $('#comp-form', dlg); f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('button'), async () => { try { const r = await api('/payroll/components', { method: 'POST', body: { code: f.code.value, kind: f.kind.value, name: f.name.value, description: f.description.value } }); toast(r.message); dlg.close(); reload(); } catch (err) { toast(err.message, 'error'); } }); };
  };
  $$('[data-toggle-comp]', body).forEach((b) => { b.onclick = () => withLoading(b, async () => { try { const r = await api(`/payroll/components/${Number(b.dataset.toggleComp)}`, { method: 'PATCH', body: { is_active: b.dataset.active !== '1' } }); toast(r.message); reload(); } catch (err) { toast(err.message, 'error'); } }); });
}

async function periodsTab(body, month, reload) {
  const periods = (await api('/payroll/periods')).data;
  // Satu periode per rentang tanggal (backend menolak tumpang tindih): tombol buat hanya muncul bila bulan terpilih belum tercakup.
  const monthTaken = periods.some((p) => String(p.starts_on).slice(0, 7) <= month && String(p.ends_on).slice(0, 7) >= month);
  const steps = (s) => { const order = ['draft', 'pending_approval', 'approved', 'paid']; const i = order.indexOf(s); return `<ol class="period-steps">${order.map((k, j) => `<li class="${j < i ? 'is-done' : j === i ? 'is-current' : ''}">${PERIOD[k][0]}</li>`).join('')}</ol>`; };
  body.innerHTML = `<div class="card mb"><div class="row between wrap"><div><h3>${icon('receipt')} Periode penggajian</h3><p class="subtle">Hitung pratinjau kapan saja. Ajukan setelah seluruh honor harian final dan tarif lengkap; honor harian periode yang diajukan terkunci dari perubahan.</p></div>${monthTaken ? `<span class="badge b-ok">${icon('circle-check')} Periode ${esc(monthLabel(month))} sudah dibuat</span>` : `<button class="btn btn-primary" id="new-period">${icon('plus')} Periode ${esc(monthLabel(month))}</button>`}</div></div>
    ${periods.length ? periods.map((p) => `<article class="card period-card mb"><header class="row between wrap"><div><h3>${esc(p.name)}</h3><p class="subtle">${fmtDate(p.starts_on)} – ${fmtDate(p.ends_on)} · dibuat ${esc(p.creator_name)}</p></div>${chip(...PERIOD[p.status])}</header>${steps(p.status)}
      <div class="period-figures"><div><span>Pegawai</span><strong>${Number(p.teacher_count)}</strong></div><div><span>Honor mengajar</span><strong>${rp(p.teaching_total)}</strong></div><div><span>Tunjangan</span><strong>${rp(p.allowance_total)}</strong></div><div><span>Potongan</span><strong>${rp(p.deduction_total)}</strong></div><div class="is-total"><span>Total diterima</span><strong>${rp(p.total_amount)}</strong></div></div>
      ${p.payment_notes && p.status === 'draft' ? `<div class="notice warn">${icon('undo-2')}<span>${esc(p.payment_notes)}</span></div>` : ''}${p.status === 'paid' ? `<p class="subtle">Dibayar ${fmtDateTime(p.paid_at)} oleh ${esc(p.payer_name || '—')}${p.payment_reference ? ` · ref. ${esc(p.payment_reference)}` : ''}</p>` : ''}${p.admin_approved_at ? `<p class="subtle">Disetujui ${fmtDateTime(p.admin_approved_at)} oleh ${esc(p.approver_name || '—')}</p>` : ''}
      <div class="form-actions">${Number(p.teacher_count) ? `<button class="btn btn-outline" data-details="${Number(p.id)}">${icon('table')} Rincian & slip</button>` : ''}
        ${p.status === 'draft' ? `<button class="btn btn-ghost" data-del-period="${Number(p.id)}">${icon('trash-2')} Hapus</button><button class="btn btn-outline" data-calc="${Number(p.id)}">${icon('calculator')} Hitung pratinjau</button><button class="btn btn-primary" data-submit="${Number(p.id)}">${icon('send')} Hitung & ajukan</button>` : ''}
        ${p.status === 'pending_approval' && can('honor.approve') ? `<button class="btn btn-danger" data-reject="${Number(p.id)}">${icon('undo-2')} Kembalikan</button><button class="btn btn-primary" data-approve="${Number(p.id)}">${icon('badge-check')} Setujui</button>` : ''}
        ${p.status === 'approved' ? `<button class="btn btn-primary" data-pay="${Number(p.id)}">${icon('banknote')} Catat pembayaran</button>` : ''}</div></article>`).join('') : `<div class="card">${empty('Belum ada periode penggajian.', 'receipt')}</div>`}`;
  if ($('#new-period', body)) $('#new-period', body).onclick = async (e) => { const btn = e.currentTarget; withLoading(btn, async () => { try { const r = await api('/payroll/periods', { method: 'POST', body: { month, name: `Honor & Gaji ${monthLabel(month)}` } }); toast(r.message); reload(); } catch (err) { toast(err.message, 'error'); } }); };
  const run = (sel, fn) => $$(sel, body).forEach((b) => { b.onclick = () => fn(b); });
  const showIssues = (issues) => openModal('Catatan sebelum pengajuan', `<p class="subtle">Selesaikan hal berikut agar periode dapat diajukan:</p><ul class="plain-list">${issues.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`);
  run('[data-calc]', (b) => withLoading(b, async () => { try { const r = await api(`/payroll/periods/${b.dataset.calc}/calculate`, { method: 'POST', body: {} }); toast(r.message); if (r.data?.issues?.length) showIssues(r.data.issues); else reload(); } catch (err) { toast(err.message, 'error'); } }));
  run('[data-submit]', async (b) => { if (!(await confirmDialog({ title: 'Ajukan periode untuk persetujuan?', message: 'Periode dihitung ulang dari data terbaru lalu diajukan. Honor harian pada periode ini terkunci sampai periode dikembalikan.', confirmText: 'Hitung & ajukan' }))) return; withLoading(b, async () => { try { const r = await api(`/payroll/periods/${b.dataset.submit}/calculate`, { method: 'POST', body: { submit: true } }); toast(r.message); reload(); } catch (err) { if (err.details?.issues) showIssues(err.details.issues); toast(err.message, 'error'); } }); });
  run('[data-del-period]', async (b) => { if (!(await confirmDialog({ title: 'Hapus periode draf?', message: 'Periode dan pratinjau perhitungannya dihapus. Honor harian tidak terpengaruh.', confirmText: 'Hapus', danger: true }))) return; try { const r = await api(`/payroll/periods/${b.dataset.delPeriod}`, { method: 'DELETE' }); toast(r.message); reload(); } catch (err) { toast(err.message, 'error'); } });
  run('[data-approve]', async (b) => { if (!(await confirmDialog({ title: 'Setujui periode?', message: 'Slip menjadi tersedia bagi pegawai dan pembayaran dapat dicatat.', confirmText: 'Setujui' }))) return; try { const r = await api(`/payroll/periods/${b.dataset.approve}/approve`, { method: 'POST', body: { decision: 'approve' } }); toast(r.message); reload(); } catch (err) { toast(err.message, 'error'); } });
  run('[data-reject]', async (b) => { const res = await confirmDialog({ title: 'Kembalikan periode?', message: 'Periode kembali menjadi draf dan honor harian dapat dihitung ulang.', confirmText: 'Kembalikan', danger: true, notes: 'Alasan pengembalian', notesRequired: true }); if (!res) return; try { const r = await api(`/payroll/periods/${b.dataset.reject}/approve`, { method: 'POST', body: { decision: 'reject', note: res.notes } }); toast(r.message); reload(); } catch (err) { toast(err.message, 'error'); } });
  run('[data-pay]', (b) => {
    const dlg = openModal('Catat pembayaran', `<form id="pay-form"><div class="field"><label>Referensi pembayaran</label><input class="input" name="payment_reference" maxlength="100" placeholder="No. transfer / bukti kas"></div><div class="field mt"><label>Catatan</label><textarea class="input" name="payment_notes" rows="2" maxlength="500"></textarea></div><div class="form-actions"><button class="btn btn-primary">${icon('banknote')} Simpan pembayaran</button></div></form>`);
    const f = $('#pay-form', dlg); f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('button'), async () => { try { const r = await api(`/payroll/periods/${b.dataset.pay}/pay`, { method: 'POST', body: { payment_reference: f.payment_reference.value, payment_notes: f.payment_notes.value } }); toast(r.message); dlg.close(); reload(); } catch (err) { toast(err.message, 'error'); } }); };
  });
  run('[data-details]', (b) => withLoading(b, async () => {
    try {
      const res = await api(`/payroll/periods/${b.dataset.details}/details`); const p = res.period;
      const dlg = wideModal(`Rincian ${p.name}`, `<div class="table-wrap"><table class="data"><thead><tr><th>Pegawai</th><th class="num">JP dibayar</th><th class="num">Terlambat</th><th class="num">Honor mengajar</th><th class="num">Tunjangan</th><th class="num">Potongan</th><th class="num">Diterima</th><th></th></tr></thead><tbody>${res.data.map((d) => `<tr><td><strong>${esc(d.full_name)}</strong><div class="subtle">${esc(d.position_name || '')}</div></td><td class="num">${Number(d.teaching_jp)}</td><td class="num">${Number(d.late_days) ? `${d.late_days} hr (−${Number(d.deduction_jp)} JP)` : '—'}</td><td class="num mono">${rp(d.teaching_amount)}</td><td class="num mono">${rp(d.allowance_amount)}</td><td class="num mono">${rp(d.deduction_amount)}</td><td class="num mono"><strong>${rp(d.net_amount)}</strong></td><td><button class="btn btn-ghost btn-sm" data-print-slip="${Number(d.teacher_record_id)}" aria-label="Cetak slip ${esc(d.full_name)}" title="Cetak slip">${icon('printer')}</button></td></tr>`).join('')}</tbody>
        <tfoot><tr><td>Total</td><td class="num">${res.data.reduce((a, d) => a + Number(d.teaching_jp), 0)}</td><td></td><td class="num mono">${rp(res.data.reduce((a, d) => a + Number(d.teaching_amount), 0))}</td><td class="num mono">${rp(res.data.reduce((a, d) => a + Number(d.allowance_amount), 0))}</td><td class="num mono">${rp(res.data.reduce((a, d) => a + Number(d.deduction_amount), 0))}</td><td class="num mono">${rp(res.data.reduce((a, d) => a + Number(d.net_amount), 0))}</td><td></td></tr></tfoot></table></div>
        <div class="form-actions"><button class="btn btn-outline" data-print-all>${icon('printer')} Cetak semua slip</button></div>`);
      const slipOf = (d) => slipHtml({ period: p, employee: d, detail: d });
      const wm = isFinalPeriod(p) ? '' : 'PRATINJAU';
      $$('[data-print-slip]', dlg).forEach((x) => { x.onclick = () => { const d = res.data.find((r) => Number(r.teacher_record_id) === Number(x.dataset.printSlip)); printHtml(`Slip ${p.name} - ${d.full_name}`, slipOf(d), wm); }; });
      $('[data-print-all]', dlg).onclick = () => printHtml(`Slip ${p.name}`, res.data.map((d) => `<div class="page-break">${slipOf(d)}</div>`).join(''), wm);
    } catch (err) { toast(err.message, 'error'); }
  }));
}

export async function page(el) {
  if (can('honor.manage')) return managerPage(el);
  if (can('honor.self')) return employeePage(el);
  el.innerHTML = `${pageHead('Honor & Slip Gaji', '', '', 'Keuangan pegawai')}<div class="card">${empty('Anda tidak memiliki izin untuk membuka modul honor.', 'lock')}</div>`;
}
// Slip gaji milik sendiri untuk pegawai dengan izin pengelolaan (Admin/TU) atau Kepala Sekolah.
export async function myPayslipPage(el) { return employeePage(el); }
