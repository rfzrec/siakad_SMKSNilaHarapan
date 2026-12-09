import { api, state, loadMe } from '../api.js';
import { esc, icon, icons, $, fmtDateTime, empty, stat, formFields, readForm, showErrors, withLoading, toast, badge, STAGE_LABEL, fmtDate, confirmDialog, formDialog, kpi, chip, attachPasswordToggles, pageHead,
  todayJakarta, donut, legend, meter, sparkline, stackBar, barList, rosterWidget, renderChart, miniStat, DAY_LONG, longDateJakarta, pctText, avatarInner, avatarSrc, pickAvatar } from '../ui.js';
import { errorPage, navigate, refreshUnread } from '../main.js';
import * as applicant from './applicant.js';
import * as staff from './staff.js';
import * as adminPpdb from './admin-ppdb.js';
import * as sysadmin from './sysadmin.js';
import * as payroll from './payroll.js';
import * as adminWorkspaces from './admin-workspaces.js';
import * as workflows from './workflows.js';
import * as erapor from './erapor.js';
import * as presensi from './presensi.js';
import * as pkl from './pkl.js';
import * as records from './records.js';
import * as office from './office.js';
import * as teacherPresence from './teacher-presence.js';


// Label peran untuk tampilan: akun pendaftar yang sudah diaktifkan sebagai murid (account_stage=student)
// tetap memakai role "applicant" di backend, tetapi ditampilkan sebagai "Murid".
function displayRole(u = {}) {
  if ((u.role === 'applicant' || u.role === 'siswa') && u.account_stage === 'student') return 'Murid';
  if (u.role === 'applicant') return 'Calon Murid (Pendaftar SPMB)';
  return u.position_name || u.role_name || '—';
}

const COMMON = [['notifikasi', 'Notifikasi', 'bell', 'Akun'], ['akun', 'Pengaturan Akun', 'user-cog', 'Akun']];
// Menu per role. Elemen ke-4 adalah grup sidebar. Staff dihapus (fungsi Staff = TU pada ruang kerja Admin
// Sekolah); Kepala Sekolah tidak melakukan presensi dan dashboard Kepala Yayasan digabung ke Kepala Sekolah.
const MENUS = {
  applicantPortal: [['', 'Ringkasan SPMB', 'layout-dashboard', 'SPMB'], ['formulir', 'Formulir Pendaftaran', 'file-pen', 'SPMB'], ['bukti', 'Bukti Pendaftaran', 'printer', 'SPMB'], ['hasil', 'Hasil Seleksi', 'award', 'SPMB'], ['daftar-ulang', 'Daftar Ulang', 'clipboard-check', 'SPMB'], ...COMMON],
  school_leader: [['', 'Ringkasan Kepala Sekolah', 'layout-dashboard', 'Pemantauan'], ['kehadiran', 'Kehadiran Guru & Murid', 'calendar-check', 'Pemantauan'], ['rekap-absensi', 'Rekap Absensi Bulanan', 'calendar-range', 'Pemantauan'], ['buku-induk', 'Buku Induk Murid', 'book-user', 'Pemantauan'], ['monitoring-akademik', 'Monitoring Akademik', 'gauge', 'Pemantauan'], ['pembinaan', 'Pembinaan Siswa', 'heart-handshake', 'Pemantauan'], ['keuangan', 'Monitoring Keuangan', 'wallet', 'Pemantauan'], ['sarpras', 'Sarana & Prasarana', 'package', 'Pemantauan'], ['program-kerja', 'Program Kerja', 'list-checks', 'Program kerja'], ['surat', 'Surat & Disposisi', 'mail', 'Administrasi'], ['rapat', 'Rapat & Notulen', 'users', 'Administrasi'], ['slip-gaji', 'Gaji & Slip Gaji', 'wallet', 'Administrasi'], ...COMMON],
  siswa: [['', 'Ringkasan Akademik', 'layout-dashboard', 'Akademik'], ['roster', 'Roster Kelas', 'calendar-range', 'Akademik'], ['presensi-saya', 'Presensi Saya', 'calendar-check', 'Akademik'], ['monitoring-nilai', 'Monitoring Nilai', 'line-chart', 'Akademik'], ['rapor-saya', 'Rapor Saya', 'file-text', 'Akademik'], ['pkl-saya', 'PKL Saya', 'briefcase-business', 'Akademik'], ['revisi-presensi', 'Revisi Presensi', 'history', 'Akademik'], ['tagihan', 'Tagihan & Pembayaran', 'receipt', 'Layanan'], ['bantuan', 'Bantuan Pendidikan', 'hand-coins', 'Layanan'], ...COMMON],
  guru: [['', 'Ringkasan Guru', 'layout-dashboard', 'Mengajar'], ['roster', 'Roster Mengajar', 'calendar-range', 'Mengajar'], ['absensi', 'Jadwal & Presensi Murid', 'clipboard-check', 'Mengajar'], ['checkin', 'Presensi Guru', 'scan-face', 'Mengajar'], ['nilai', 'Input Nilai Rapor', 'book-open-check', 'Mengajar'], ['revisi-presensi', 'Revisi Presensi', 'history', 'Mengajar'], ['pkl', 'Kunjungan PKL', 'briefcase-business', 'Tugas tambahan'], ['honor', 'Honor & Slip Gaji', 'wallet', 'Tugas tambahan'], ['pembinaan', 'Pembinaan Siswa', 'heart-handshake', 'Tugas tambahan'], ['disposisi', 'Disposisi Surat', 'mail-check', 'Layanan'], ['notulen', 'Notulen Rapat', 'file-text', 'Layanan'], ['lapor-kerusakan', 'Lapor Kerusakan', 'wrench', 'Layanan'], ...COMMON],
  admin: [['', 'Ringkasan Sekolah', 'layout-dashboard', 'Admin Sekolah'], ['workspaces', 'Ruang Kerja', 'lock-keyhole', 'Admin Sekolah'], ...COMMON],
  superadmin: [['', 'Ringkasan Sistem', 'activity', 'Sistem'], ['pemulihan-ruang-kerja', 'Pemulihan Ruang Kerja', 'life-buoy', 'Sistem'], ['jurusan', 'Master Jurusan', 'layers', 'Master'], ['guru', 'Master Akun Pegawai', 'users', 'Master'], ['pengguna', 'Akun Admin', 'user-cog', 'Master'], ['pengaturan', 'Pengaturan Sistem', 'sliders', 'Sistem'], ['monitor-role', 'Monitoring Role', 'users-round', 'Sistem'], ['monitor-bug', 'Monitoring Bug & Tes', 'bug', 'Sistem'], ['audit', 'Audit Log', 'history', 'Sistem'], ['log-error', 'Log Kesalahan', 'bug', 'Sistem'], ...COMMON],
};
export const WORKSPACE_FEATURES = {
  operator: [['import-siswa', 'Impor Data Siswa', 'file-up'], ['integrasi', 'Integrasi Siswa', 'database'], ['akademik', 'Kesiswaan & Akademik', 'school'], ['wali-kelas', 'Penugasan Wali Kelas', 'user-round-check'], ['buku-induk', 'Buku Induk Murid', 'book-user'],
    ['verifikasi-nilai', 'Verifikasi Nilai Rapor', 'file-check'], ['leger', 'Leger & Rapor Kelas', 'table-2'], ['persetujuan-absen', 'Validasi Presensi Murid', 'calendar-check'], ['presensi-harian-guru', 'Presensi Harian Guru', 'calendar-clock'], ['verifikasi-presensi-guru', 'Verifikasi Foto Kegiatan', 'images'], ['revisi-presensi', 'Revisi Presensi', 'history'],
    ['rekap-absensi', 'Rekap Absensi Bulanan', 'calendar-range'], ['kehadiran-guru', 'Rekap Kehadiran Guru', 'clipboard-check'], ['biometrik-guru', 'Kebijakan Presensi Guru', 'map-pin'], ['pkl', 'PKL & Prakerin', 'briefcase-business'],
    ['bantuan', 'Bantuan Pendidikan', 'hand-coins'], ['kelulusan', 'Pemeriksaan Kelulusan', 'graduation-cap'], ['laporan', 'Laporan & Ekspor', 'bar-chart-3'], ['audit', 'Riwayat Perubahan', 'file-clock']],
  tu: [['cms', 'Website & Branding', 'layout-template'], ['cms-announcements', 'Pengumuman', 'megaphone'], ['keuangan', 'Keuangan Murid (SPP)', 'receipt'], ['inventaris', 'Inventaris & Pemeliharaan', 'package'], ['surat', 'Surat Masuk & Keluar', 'mail'], ['rapat', 'Rapat & Notulen', 'users'], ['honor', 'Realisasi Honor & Gaji', 'wallet']],
  admin_ppdb: [['pengajuan', 'Pendaftar SPMB', 'users'], ['periode', 'Periode SPMB', 'calendar-range'], ['jalur', 'Jalur & Kuota', 'git-branch'], ['persyaratan', 'Persyaratan SPMB', 'file-check'], ['seleksi', 'Seleksi & Persetujuan', 'award'], ['cms-announcements', 'Pengumuman SPMB', 'megaphone'], ['faq', 'FAQ SPMB', 'help-circle']],
};
const WORKSPACE_LABEL = { operator: 'Operator', tu: 'Tata Usaha', admin_ppdb: 'Admin SPMB' };

const HANDLERS = {
  applicantPortal: { '': applicant.overview, formulir: applicant.form, bukti: applicant.proof, hasil: applicant.result, 'daftar-ulang': applicant.reRegistration },
  siswa: { '': studentOverview, roster: studentRosterPage, 'presensi-saya': (el) => presensi.studentAttendancePage(el), 'monitoring-nilai': erapor.studentMonitoringPage, 'rapor-saya': erapor.studentReportPage, rapor: erapor.studentReportPage, 'pkl-saya': pkl.studentPklPage, 'revisi-presensi': presensi.revisionsPage, bantuan: workflows.educationAidPage, tagihan: office.studentInvoicesPage },
  guru: { '': teacherOverview, roster: teacherRosterPage, absensi: teacherAttendancePage, checkin: teacherPresence.teacherPresencePage, nilai: erapor.teacherGradesPage, rapor: erapor.homeroomLegerPage, 'rekap-absensi': presensi.monthlyRecapPage, 'revisi-presensi': presensi.revisionsPage, pkl: pkl.teacherPklPage, honor: payroll.page,
    pembinaan: (el) => office.counselingPage(el), disposisi: office.dispositionsPage, notulen: (el) => office.meetingsPage(el), 'lapor-kerusakan': office.damageReportPage },
  admin: { '': schoolOverview, workspaces: adminWorkspaces.page, 'import-siswa': workflows.studentImportPage, pengajuan: staff.applications, periode: adminPpdb.periods, jalur: adminPpdb.paths, persyaratan: adminPpdb.requirements,
    seleksi: adminPpdb.selection, integrasi: staff.integration, 'cms-announcements': adminPpdb.announcements, faq: adminPpdb.faqs, cms: adminPpdb.cms,
    akademik: academicSetupPage, 'wali-kelas': homeroomPage, 'buku-induk': records.ledgerPage, 'persetujuan-absen': attendanceReviewPage, 'kehadiran-guru': teacherAttendanceAdminPage,
    'presensi-harian-guru': teacherPresence.teacherDailyAdminPage, 'verifikasi-presensi-guru': presensi.teacherPresensiVerificationPage, 'revisi-presensi': presensi.revisionsPage, 'rekap-absensi': presensi.monthlyRecapPage,
    'biometrik-guru': workflows.teacherBiometricAdminPage, 'verifikasi-nilai': erapor.operatorVerificationPage, rapor: erapor.operatorVerificationPage, leger: erapor.homeroomLegerPage, bantuan: workflows.educationAidPage,
    kelulusan: workflows.graduationPage, pkl: pkl.operatorPklPage, laporan: staff.reports, honor: payroll.page, audit: sysadmin.audit,
    keuangan: (el) => office.financePage(el), inventaris: (el) => office.inventoryPage(el), pemeliharaan: (el) => office.inventoryPage(el, { tab: 'pemeliharaan' }), surat: (el) => office.lettersPage(el), rapat: (el) => office.meetingsPage(el), disposisi: office.dispositionsPage },
  school_leader: { '': schoolLeaderOverview, kehadiran: (el) => schoolLeaderAttendancePage(el), 'rekap-absensi': presensi.monthlyRecapPage, 'buku-induk': records.ledgerPage, 'program-kerja': (el) => records.workProgramPage(el),
    'monitoring-akademik': (el) => office.academicMonitorPage(el), pembinaan: (el) => office.counselingPage(el), keuangan: office.leaderFinancePage, sarpras: (el) => office.inventoryPage(el), surat: (el) => office.lettersPage(el), rapat: (el) => office.meetingsPage(el), 'slip-gaji': payroll.myPayslipPage },
  superadmin: { '': sysadmin.overview, 'pemulihan-ruang-kerja': adminWorkspaces.recoveryRequestsPage, jurusan: sysadmin.programs, guru: sysadmin.teachers, pengguna: sysadmin.users, pengaturan: sysadmin.settings, 'monitor-role': sysadmin.roleMonitoring, 'monitor-bug': sysadmin.bugMonitoring, audit: sysadmin.audit, 'log-error': sysadmin.errors },
};

export const dashHead = (title, sub, actions = '') => `<div class="dash-head"><div><h1 data-testid="dashboard-title">${esc(title)}</h1>${sub ? `<p class="muted dash-sub">${sub}</p>` : ''}</div><div class="row no-print dash-actions">${actions}</div></div>`;

// Ruang kerja terkunci: tampilkan form buka langsung di halaman tujuan (misal dari tautan notifikasi).
function workspaceLockedView(el, err) {
  const codes = err.details?.workspaces || ['operator'];
  el.innerHTML = `<div class="card locked-card"><div class="locked-icon">${icon('lock-keyhole')}</div><h2>Ruang kerja ${codes.map((c) => WORKSPACE_LABEL[c] || c).join(' / ')} terkunci</h2><p class="muted">Halaman ini milik ruang kerja ${codes.map((c) => WORKSPACE_LABEL[c] || c).join(' atau ')}. Masukkan kata sandi ruang kerja untuk melanjutkan; akses terbuka selama 30 menit.</p>
    <form id="ws-unlock" class="locked-form"><label class="field"><span>Ruang kerja</span><select class="input" name="code">${codes.map((c) => `<option value="${c}">${WORKSPACE_LABEL[c] || c}</option>`).join('')}</select></label><label class="field"><span>Kata sandi ruang kerja</span><input class="input" type="password" name="password" autocomplete="current-password" required></label><button class="btn btn-primary">${icon('lock-open')} Buka & lanjutkan</button></form>
    <p class="subtle mt">Belum membuat kata sandi? <a href="/dashboard/workspaces">Atur di menu Ruang Kerja</a> · Lupa sandi? <a href="/dashboard/workspaces?recover=${esc(codes[0])}">Pulihkan dengan verifikasi pemegang</a>.</p></div>`;
  attachPasswordToggles(el);
  const f = $('#ws-unlock', el);
  f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('button'), async () => { try { const r = await api(`/admin-workspaces/${f.code.value}/unlock`, { method: 'POST', body: { password: f.password.value } }); toast(r.message); navigate(location.pathname + location.search, true); } catch (er) { toast(er.message, 'error'); } }); };
  icons();
}

const dashKeyOf = (u) => ((u.role === 'applicant' && u.account_stage === 'applicant') || (u.role === 'siswa' && u.account_stage === 'applicant')
  ? 'applicantPortal'
  : ((u.role === 'applicant' || u.role === 'siswa') && u.account_stage === 'student' ? 'siswa' : u.role));
// Kerangka dashboard (sidebar) dipakai ulang antar-menu selama pengguna & perannya sama. Perpindahan menu
// cukup mengganti area konten sehingga sidebar tidak berkedip dan posisi gulirnya terjaga.
export function dashShellReusable() {
  const u = state.user; const dash = document.querySelector('#main > .dash');
  return !!(u && dash && dash.dataset.user === String(u.id) && dash.dataset.key === dashKeyOf(u));
}

export async function renderDashboard(main, params) {
  if (!state.user) { main.innerHTML = errorPage(401); return; }
  const u = state.user;
  const section = params.section || '';
  if (u.must_change_password && section !== 'akun') { navigate('/dashboard/akun', true); return; }
  const dashboardKey = dashKeyOf(u);
  const menu = [...(MENUS[dashboardKey] || [])];
  let unlocked = [];
  if (dashboardKey === 'admin') {
    try {
      unlocked = (await api('/admin-workspaces')).data.filter((x) => x.unlocked);
      const seen = new Set();
      for (const w of unlocked) for (const [key, label, ic] of WORKSPACE_FEATURES[w.code]) { if (seen.has(key)) continue; seen.add(key); menu.splice(menu.length - COMMON.length, 0, [key, label, ic, w.label]); }
    } catch (err) { console.warn('Status ruang kerja belum tersedia:', err.message); }
  }
  // Wali kelas adalah penugasan kelas-periode, bukan role. Backend tetap memverifikasi setiap request.
  if (dashboardKey === 'guru') {
    try {
      const assigned = (await api('/academics/homeroom/mine')).data;
      if (assigned.length) menu.splice(menu.length - COMMON.length, 0, ['rapor', 'Leger & Rapor Kelas', 'table-2', 'Wali kelas'], ['rekap-absensi', 'Rekap Absensi Bulanan', 'calendar-range', 'Wali kelas']);
    } catch (err) { if (err.status !== 403) console.warn('Penugasan wali kelas tidak dapat dimuat:', err.message); }
  }
  const groups = [];
  for (const item of menu) { const g = item[3] || ''; let grp = groups.find((x) => x.name === g); if (!grp) { grp = { name: g, items: [] }; groups.push(grp); } grp.items.push(item); }
  const initials = String(u.full_name || '?').split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  const shellKey = [u.id, dashboardKey, u.must_change_password ? 1 : 0, u.full_name, menu.map((m) => m[0]).join(','), unlocked.map((w) => w.code).join(',')].join('|');
  const existing = main.querySelector(':scope > .dash');
  if (existing && existing.dataset.shell === shellKey && $('#dash-content', existing)) {
    const href = `/dashboard${section ? `/${section}` : ''}`;
    existing.querySelectorAll('.side-nav a').forEach((a) => {
      const on = a.getAttribute('href') === href;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    $('#sidebar')?.classList.remove('open'); $('#sidebar-backdrop')?.classList.remove('open');
    return renderDashContent(menu, section, dashboardKey, params);
  }
  main.innerHTML = `<div class="dash" data-shell="${esc(shellKey)}" data-user="${esc(u.id)}" data-key="${esc(dashboardKey)}" data-testid="dashboard-${esc(dashboardKey)}"><button type="button" class="sidebar-backdrop" id="sidebar-backdrop" aria-label="Tutup menu"></button><aside class="sidebar" id="sidebar" aria-label="Menu dashboard">
    <div class="role" data-testid="sidebar-role"><span class="avatar ${avatarSrc(u) ? 'has-photo' : ''}" data-avatar-self>${avatarInner(u)}</span><div><strong>${esc(u.full_name)}</strong><span class="subtle">${esc(displayRole(u))}</span></div></div>
    ${dashboardKey === 'admin' && unlocked.length ? `<div class="ws-pills">${unlocked.map((w) => `<span class="ws-pill">${icon('lock-open')} ${esc(w.label)}</span>`).join('')}</div>` : ''}
    <nav class="side-nav">${groups.map((g) => `${g.name ? `<div class="side-group">${esc(g.name)}</div>` : ''}${g.items.map(([s, l, ic]) => `<a href="/dashboard${s ? `/${s}` : ''}" class="${s === section ? 'active' : ''}" ${s === section ? 'aria-current="page"' : ''} data-testid="sidebar-${s || 'overview'}-link">${icon(ic)}<span>${esc(l)}</span>${s === 'notifikasi' && state.unread ? `<b class="side-count">${state.unread}</b>` : ''}</a>`).join('')}`).join('')}</nav></aside>
    <div class="dash-main"><button class="btn btn-outline btn-sm dash-toggle mb no-print" id="dash-toggle" type="button" aria-controls="sidebar" aria-expanded="false" data-testid="sidebar-toggle-btn">${icon('menu')} <span>Menu</span></button>
    ${u.must_change_password ? `<div class="notice warn mb no-print" data-testid="must-change-password-notice">${icon('key-round')}<span>Akun Anda menggunakan kata sandi sementara. <a href="/dashboard/akun">Ganti kata sandi sekarang</a>.</span></div>` : ''}
    <div id="dash-content"><div class="skeleton"></div></div></div></div>`;
  const sidebar = $('#sidebar');
  const sidebarToggle = $('#dash-toggle');
  const sidebarBackdrop = $('#sidebar-backdrop');
  const setSidebarOpen = (open) => {
    sidebar.classList.toggle('open', open);
    sidebarBackdrop.classList.toggle('open', open);
    sidebarToggle.setAttribute('aria-expanded', String(open));
    sidebarToggle.innerHTML = `${icon(open ? 'x' : 'menu')} <span>${open ? 'Tutup' : 'Menu'}</span>`;
    icons();
  };
  sidebarToggle.onclick = () => setSidebarOpen(!sidebar.classList.contains('open'));
  sidebarBackdrop.onclick = () => setSidebarOpen(false);
  sidebar.querySelectorAll('a').forEach((link) => { link.onclick = () => setSidebarOpen(false); });
  icons();
  return renderDashContent(menu, section, dashboardKey, params);
}

async function renderDashContent(menu, section, dashboardKey, params) {
  const el = $('#dash-content');
  // Area konten selalu dimulai bersih seperti saat kerangka baru dibangun (konten lama tidak bocor ke halaman baru).
  el.innerHTML = '<div class="skeleton"></div>';
  const handler = section === 'notifikasi' ? notificationsPage : section === 'akun' ? accountPage : (HANDLERS[dashboardKey] || {})[section];
  if (!handler) { el.innerHTML = errorPage(menu.some(([s]) => s === section) ? 404 : 403); return; }
  try { await handler(el, params); } catch (e) {
    if (e.status === 423 && e.code === 'WORKSPACE_LOCKED') { workspaceLockedView(el, e); return; }
    el.innerHTML = e.status === 403 ? errorPage(403) : e.status === 404 ? errorPage(404) : `<div class="form-error">${esc(e.message)}</div>`;
  }
  icons();
}

export const rerender = () => navigate(location.pathname + location.search, true);

// Ringkasan Akademik murid: kartu profil + foto, presensi per mapel & nilai semester dalam satu wadah,
// roster mingguan resmi (guru, jam, ruang), status presensi hari ini, dan ringkasan tagihan.
async function studentOverview(el) {
  const [d, att] = await Promise.all([
    api('/academics/me').then((r) => r.data),
    api('/academics/me/attendance-subjects').then((r) => r.data).catch(() => null),
  ]);
  const s = d.student; const e = d.enrollment; const u = state.user || {};
  const ATT = { present: ['Hadir', 'ok'], late: ['Terlambat', 'ok'], sick: ['Sakit', 'warn'], permission: ['Izin', 'info'], absent: ['Alpa', 'bad'], unmarked: ['Belum diisi', 'neutral'], pending_confirmation: ['Menunggu validasi', 'warn'] };
  const VAL = { approved: ['Disetujui', 'ok', 'check'], pending: ['Menunggu', 'warn', 'hourglass'], returned: ['Ditolak', 'bad', 'x'] };
  const INV = { unpaid: ['Belum bayar', 'warn'], partially_paid: ['Dibayar sebagian', 'info'], paid: ['Lunas', 'ok'], waived: ['Dibebaskan', 'neutral'] };
  const GENDER = { L: 'Laki-laki', P: 'Perempuan', male: 'Laki-laki', female: 'Perempuan' };
  const hm = (t) => String(t || '').slice(0, 5);
  const rp = (n) => `Rp ${Math.round(Number(n || 0)).toLocaleString('id-ID')}`;
  const now = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  const today = todayJakarta();
  const sched = d.todaySchedule || [];
  const ongoing = sched.find((x) => hm(x.starts_at) <= now && hm(x.ends_at) > now);
  const next = ongoing || sched.find((x) => hm(x.starts_at) > now);

  // Nilai rapor periode terakhir yang sudah diverifikasi Operator.
  const latestPeriod = d.grades.length ? `${d.grades[0].academic_year} · Semester ${d.grades[0].semester}` : null;
  const latestGrades = d.grades.filter((g) => `${g.academic_year} · Semester ${g.semester}` === latestPeriod);
  const avg = latestGrades.length ? Math.round((latestGrades.reduce((n, g) => n + Number(g.score || 0), 0) / latestGrades.length) * 10) / 10 : null;
  const below = latestGrades.filter((g) => g.kktp != null && Number(g.score) < Number(g.kktp)).length;

  // Presensi per mata pelajaran (semester berjalan; hanya pertemuan yang sudah divalidasi Operator).
  const subjects = att?.subjects || [];
  const KEYS = [['present', 'Hadir', 'var(--st-present)'], ['late', 'Terlambat', 'var(--st-late)'], ['permission', 'Izin', 'var(--st-permission)'], ['sick', 'Sakit', 'var(--st-sick)'], ['absent', 'Alpa', 'var(--st-absent)']];
  const tot = Object.fromEntries(KEYS.map(([k]) => [k, 0]));
  subjects.forEach((sb) => Object.entries(sb.tally || {}).forEach(([k, v]) => { if (k in tot) tot[k] += Number(v) || 0; }));
  const released = Object.values(tot).reduce((a, b) => a + b, 0);
  const waiting = subjects.reduce((n, sb) => n + (sb.meetings || []).filter((m) => !m.released).length, 0);
  const attPct = released ? ((tot.present + tot.late) / released) * 100 : null;
  const toneOf = (n) => (n == null ? '' : n >= 90 ? 'ok' : n >= 75 ? 'warn' : 'bad');
  // Cincin hanya memuat pertemuan tervalidasi agar sama dengan persentase di tengahnya; "Menunggu validasi" cukup di legenda.
  const ringSegs = KEYS.map(([k, label, color]) => ({ label, value: tot[k], color }));
  const segs = ringSegs.concat(waiting ? [{ label: 'Menunggu validasi (belum dihitung)', value: waiting, color: 'var(--st-pending)' }] : []);
  const gradeBy = new Map(latestGrades.map((g) => [g.subject_name, g]));
  const names = [...new Set([...subjects.map((x) => x.subject_name), ...latestGrades.map((g) => g.subject_name)])];
  const rows = names.map((name) => {
    const sb = subjects.find((x) => x.subject_name === name); const g = gradeBy.get(name);
    return { name, teacher: sb?.teacher_name || '', pct: sb?.percentage ?? null, rel: sb?.released_count || 0, attended: sb?.attended || 0, score: g ? Number(g.score) : null, kktp: g && g.kktp != null ? Number(g.kktp) : null };
  });

  // Tagihan.
  const invoices = d.invoices || [];
  const sisa = (i) => (['waived', 'cancelled', 'paid'].includes(i.status) ? 0 : Math.max(0, Number(i.amount) - Number(i.paid_amount)));
  const outstanding = invoices.reduce((n, i) => n + sisa(i), 0);
  const paid = invoices.reduce((n, i) => n + (i.status === 'waived' ? 0 : Math.min(Number(i.amount), Number(i.paid_amount || 0))), 0);
  const waived = invoices.reduce((n, i) => n + (i.status === 'waived' ? Number(i.amount) : 0), 0);
  const overdue = invoices.filter((i) => sisa(i) > 0 && i.due_date && String(i.due_date).slice(0, 10) < today);
  const paidPct = paid + outstanding ? Math.round((paid / (paid + outstanding)) * 100) : null;
  const billOrder = [...invoices].sort((a, b) => (sisa(b) > 0) - (sisa(a) > 0) || String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')));

  // Roster resmi kelas.
  const lessons = subjects.flatMap((sb) => (sb.schedules || []).map((x) => ({ day: Number(x.day_of_week), starts_at: x.starts_at, ends_at: x.ends_at, title: sb.subject_name, subtitle: sb.teacher_name, room: x.room })));

  const facts = [['Kelas', e?.class_name], ['Program keahlian', e?.study_program], ['Tahun ajaran', e?.academic_year], ['Wali kelas', e?.homeroom_teacher], ['Jenis kelamin', GENDER[s.gender] || s.gender]].filter(([, v]) => v);
  el.innerHTML = `<section class="card st-hero mb" data-testid="student-profile-card">
      <div class="st-profile">
        <div class="st-id"><div class="st-photo-wrap"><div class="st-photo ${avatarSrc(u) ? 'has-photo' : ''}" data-avatar-self>${avatarInner(u)}</div><button class="st-photo-btn" id="st-photo-btn" type="button" aria-label="Ganti foto profil" title="Ganti foto profil (JPG/PNG/WEBP, maks. 1 MB)">${icon('camera')}</button></div>
          <div><h1 class="st-name" data-testid="dashboard-title">${esc(s.full_name)}</h1><div class="st-sub">NIS ${esc(s.student_number)}${s.entry_year ? ` · Angkatan ${esc(s.entry_year)}` : ''}</div></div></div>
        <div class="st-tags"><span class="st-tag">${icon('badge-check')} Murid aktif</span>${e ? `<span class="st-tag">${icon('school')} ${esc(e.class_name)}</span>` : `<span class="st-tag">${icon('alert-triangle')} Belum ditempatkan</span>`}${e?.grade_level ? `<span class="st-tag">${icon('layers')} Tingkat ${esc(e.grade_level)}</span>` : ''}</div>
        <dl class="st-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      </div>
      <div class="st-quick">
        <div class="card-head"><div><h3>${icon('sparkles')} Ringkasan akademik</h3><p class="subtle">${esc(longDateJakarta())}${att?.semester ? ` · Semester ${att.semester}` : ''}</p></div></div>
        <div class="mini-stats">
          ${miniStat(ongoing ? 'radio' : 'clock', ongoing ? 'Sedang berlangsung' : 'Pelajaran berikutnya', next ? `${hm(next.starts_at)} · ${next.subject_name}` : 'Tidak ada lagi hari ini', next ? `${next.teacher_name}${next.room ? ` · Ruang ${next.room}` : ''}` : `${sched.length} pelajaran terjadwal hari ini`)}
          ${miniStat('calendar-check', 'Kehadiran semester', pctText(attPct), released ? `hadir ${tot.present + tot.late} dari ${released} pertemuan tervalidasi` : 'belum ada pertemuan tervalidasi', { tone: toneOf(attPct), extra: meter(attPct, toneOf(attPct)), href: '/dashboard/presensi-saya' })}
          ${miniStat('gauge', 'Rata-rata rapor', avg == null ? '—' : avg.toLocaleString('id-ID'), latestPeriod ? `${latestPeriod}${below ? ` · ${below} di bawah KKTP` : ''}` : 'belum ada nilai terverifikasi', { tone: below ? 'warn' : avg != null ? 'ok' : '', href: '/dashboard/monitoring-nilai' })}
          ${miniStat('receipt', 'Sisa tagihan', rp(outstanding), outstanding ? `${overdue.length ? `${overdue.length} lewat jatuh tempo` : 'belum jatuh tempo'}` : 'tidak ada tunggakan', { tone: overdue.length ? 'bad' : outstanding ? 'warn' : 'ok', href: '/dashboard/tagihan' })}
        </div>
        <div class="st-actions no-print"><a class="btn btn-primary btn-sm" href="/dashboard/presensi-saya">${icon('calendar-check')} Presensi per mapel</a><a class="btn btn-outline btn-sm" href="/dashboard/rapor-saya">${icon('file-text')} Rapor saya</a><a class="btn btn-outline btn-sm" href="/dashboard/monitoring-nilai">${icon('line-chart')} Monitoring nilai</a></div>
      </div>
    </section>
    ${e ? '' : `<div class="notice warn mb">${icon('alert-triangle')}<span>Anda belum ditempatkan pada kelas aktif. Jadwal, presensi, dan nilai tampil setelah Operator menempatkan Anda di kelas.</span></div>`}
    <div class="dash-grid">
      <section class="card viz-card span-12" data-testid="student-academic-card"><div class="card-head"><div><h3>${icon('book-open-check')} Presensi & nilai per mata pelajaran</h3><p class="subtle">Kehadiran semester ${att?.semester || '—'} dari pertemuan yang sudah divalidasi Operator · nilai rapor ${esc(latestPeriod || 'belum tersedia')}.</p></div><a class="btn btn-ghost btn-sm" href="/dashboard/presensi-saya">Detail pertemuan ${icon('arrow-right')}</a></div>
        ${rows.length ? `<div class="acad-wrap"><div class="acad-summary">${donut(ringSegs, { size: 150, stroke: 18, center: pctText(attPct, 0), sub: 'kehadiran', label: 'Komposisi presensi semester tervalidasi' })}${legend(segs)}</div>
          <div class="table-wrap"><table class="data compact acad-table"><thead><tr><th>Mata pelajaran</th><th>Kehadiran</th><th class="num">Pertemuan</th><th class="c">Nilai rapor</th><th class="c">Ketuntasan</th></tr></thead><tbody>${rows.map((r) => `<tr><td><strong>${esc(r.name)}</strong>${r.teacher ? `<div class="subtle">${esc(r.teacher)}</div>` : ''}</td><td class="nowrap">${meter(r.pct, toneOf(r.pct))}<span class="pct">${pctText(r.pct, 0)}</span></td><td class="num">${r.attended}/${r.rel}</td><td class="c"><span class="score-pill ${r.score == null ? 'is-none' : r.kktp != null && r.score < r.kktp ? 'is-low' : ''}">${r.score == null ? '—' : r.score.toLocaleString('id-ID')}</span></td><td class="c">${r.score == null || r.kktp == null ? '<span class="subtle">—</span>' : r.score >= r.kktp ? chip('Tuntas', 'ok', 'check') : chip(`KKTP ${r.kktp}`, 'warn')}</td></tr>`).join('')}</tbody></table></div></div>` : empty(e ? 'Belum ada mata pelajaran pada kelas Anda.' : 'Data tampil setelah Anda ditempatkan di kelas.', 'book-open')}
      </section>
      <section class="card span-12" id="st-roster" data-testid="student-roster"></section>
      <section class="card viz-card span-7"><div class="card-head"><div><h3>${icon('calendar-days')} Presensi hari ini</h3><p class="subtle">Status final setelah Operator memvalidasi pengisian guru. "Belum diabsen" bukan berarti hadir.</p></div></div>
        ${sched.length ? `<div class="timeline-day">${sched.map((x) => `<div class="lesson ${x.confirmed ? 'is-done' : ''}"><span class="lesson-time mono">${hm(x.starts_at)}–${hm(x.ends_at)}</span><div><strong>${esc(x.subject_name)}</strong><div class="subtle">${esc(x.teacher_name)}${x.room ? ` · Ruang ${esc(x.room)}` : ''}</div></div>${x.confirmed ? chip(...ATT[x.attendance_status || 'unmarked']) : chip(x.session_id ? 'Menunggu validasi' : 'Belum diabsen', x.session_id ? 'warn' : 'neutral')}</div>`).join('')}</div>` : empty(e ? 'Tidak ada jadwal pelajaran hari ini.' : 'Jadwal tampil setelah Anda ditempatkan di kelas.', 'calendar')}
        ${d.attendance.length ? `<details class="mt"><summary class="subtle">Riwayat presensi terbaru (${Math.min(10, d.attendance.length)})</summary><div class="table-wrap mt"><table class="data compact"><thead><tr><th>Pertemuan</th><th>Mata pelajaran</th><th class="c">Status</th><th class="c">Validasi</th></tr></thead><tbody>${d.attendance.slice(0, 10).map((a) => { const [vl, vt, vi] = VAL[a.review_status] || VAL.pending; const [al, at] = ATT[a.status] || [a.status, 'neutral']; return `<tr><td class="nowrap">${fmtDateTime(a.starts_at || a.recorded_at)}</td><td>${esc(a.subject_name || '—')}</td><td class="c">${chip(al, at)}</td><td class="c">${chip(vl, vt, vi)}</td></tr>`; }).join('')}</tbody></table></div><a class="btn btn-ghost btn-sm mt" href="/dashboard/revisi-presensi">${icon('history')} Ajukan / lihat revisi presensi</a></details>` : ''}
        ${(d.pklAttendance || []).length ? `<h4 class="mt">Kehadiran PKL terakhir</h4><ul class="plain-list">${d.pklAttendance.slice(0, 4).map((x) => `<li>${fmtDate(x.attendance_date)} · ${esc(x.title)} ${chip(({ present: 'Hadir', sick: 'Sakit', permission: 'Izin', absent: 'Alpa' })[x.status] || x.status, x.status === 'present' ? 'ok' : 'warn')}</li>`).join('')}</ul>` : ''}
      </section>
      <section class="card viz-card span-5" data-testid="student-billing-card"><div class="card-head"><div><h3>${icon('receipt')} Ringkasan tagihan</h3><p class="subtle">${invoices.length ? `${invoices.filter((i) => sisa(i) === 0).length} dari ${invoices.length} tagihan selesai` : 'Belum ada tagihan'}</p></div><a class="btn btn-ghost btn-sm" href="/dashboard/tagihan">Rincian ${icon('arrow-right')}</a></div>
        ${invoices.length ? `<div class="bill-wrap">${donut([{ label: 'Sudah dibayar', value: paid, color: 'var(--st-present)' }, { label: 'Belum dibayar', value: outstanding, color: 'var(--st-absent)' }, { label: 'Dibebaskan', value: waived, color: 'var(--st-pending)' }], { size: 124, stroke: 15, center: paidPct == null ? '—' : `${paidPct}%`, sub: 'terbayar', label: 'Komposisi tagihan (rupiah)' })}
          <div class="bill-figs"><div class="bill-fig"><span><i style="background:var(--st-present)"></i>Sudah dibayar</span><b>${rp(paid)}</b></div><div class="bill-fig"><span><i style="background:var(--st-absent)"></i>Belum dibayar</span><b>${rp(outstanding)}</b></div>${waived ? `<div class="bill-fig"><span><i style="background:var(--st-pending)"></i>Dibebaskan</span><b>${rp(waived)}</b></div>` : ''}</div></div>
          <ul class="bill-list">${billOrder.slice(0, 5).map((i) => { const left = sisa(i); const late = left > 0 && i.due_date && String(i.due_date).slice(0, 10) < today; const [l, t] = late ? ['Lewat jatuh tempo', 'bad'] : INV[i.status] || [i.status, 'neutral']; return `<li><div><strong>${esc(i.description)}</strong><small>${esc(i.fee_type || 'Tagihan')}${i.due_date ? ` · jatuh tempo ${fmtDate(i.due_date)}` : ''}</small></div><b>${left ? rp(left) : rp(i.amount)}</b>${chip(l, t)}</li>`; }).join('')}</ul>` : empty('Belum ada tagihan untuk akun ini.', 'receipt')}
      </section>
    </div>`;
  rosterWidget($('#st-roster', el), lessons, { title: `Roster ${e ? e.class_name : 'kelas'}`, subtitleLabel: 'Guru', emptyText: e ? 'Roster kelas belum diterbitkan Operator.' : 'Roster tampil setelah Anda ditempatkan di kelas.' });
  $('#st-photo-btn', el).onclick = () => pickAvatar();
  icons();
}


// Monitoring kehadiran guru & murid untuk Kepala Sekolah (baca-saja).
// Status validasi memakai istilah yang sama dengan kalender guru & fitur revisi: Menunggu, Disetujui, Ditolak.
const REVIEW_CHIP = { pending: ['Menunggu', 'warn', 'hourglass'], approved: ['Disetujui', 'ok', 'check'], returned: ['Ditolak', 'bad', 'x'] };
const TEACHER_STATUS = { present: 'Hadir', absent: 'Tidak hadir', permission: 'Izin', sick: 'Sakit', pending: 'Belum lengkap' };
async function schoolLeaderAttendancePage(el, opts = {}) {
  const fmt = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
  const to = opts.to || fmt(new Date()); const from = opts.from || fmt(new Date(Date.now() - 29 * 86400000));
  let tab = opts.tab || 'pertemuan';
  const res = await api(`/teacher-attendance/monitor?from=${from}&to=${to}`);
  const rows = res.data || []; const period = res.period || { from, to };
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const pctTxt = (n) => (n === null ? '—' : `${String(n).replace('.', ',')}%`);
  const tReviewed = rows.filter((r) => r.teacher_review_status === 'approved');
  const tPresent = tReviewed.filter((r) => r.teacher_status === 'present').length;
  const sApproved = rows.filter((r) => r.student_review_status === 'approved');
  const sMarked = sApproved.reduce((n, r) => n + r.marked_students, 0); const sPresent = sApproved.reduce((n, r) => n + r.present_students + r.late_students, 0);
  const waiting = rows.filter((r) => (r.teacher_review_status || 'pending') === 'pending' || r.student_review_status === 'pending').length;
  const rc = (s) => { const [l, t, i] = REVIEW_CHIP[s || 'pending'] || REVIEW_CHIP.pending; return chip(l, t, i); };
  const studentBar = (r) => { const total = Math.max(1, r.marked_students); const seg = [['H', r.present_students, 'st-present'], ['T', r.late_students, 'st-late'], ['I', r.permission_students, 'st-permission'], ['S', r.sick_students, 'st-sick'], ['A', r.absent_students, 'st-absent']];
    return `<div class="att-mini" role="img" aria-label="Hadir ${r.present_students}, terlambat ${r.late_students}, izin ${r.permission_students}, sakit ${r.sick_students}, alpa ${r.absent_students}">${seg.filter(([, n]) => n).map(([k, n, c]) => `<span class="${c}" style="flex:${n / total}" title="${k} ${n}">${n >= 2 || total < 20 ? `${k}${n}` : ''}</span>`).join('') || '<span class="s-empty">Belum diisi</span>'}</div><div class="subtle">${r.marked_students}/${r.roster_students} murid tercatat</div>`; };
  const group = (key) => { const m = new Map(); for (const r of rows) { const k = r[key] || '—'; const g = m.get(k) || { name: k, sessions: 0, tApproved: 0, tPresent: 0, tPending: 0, tRejected: 0, marked: 0, present: 0, absent: 0 };
    g.sessions += 1; const tr = r.teacher_review_status || 'pending'; if (tr === 'approved') { g.tApproved += 1; if (r.teacher_status === 'present') g.tPresent += 1; } else if (tr === 'returned') g.tRejected += 1; else g.tPending += 1;
    if (r.student_review_status === 'approved') { g.marked += r.marked_students; g.present += r.present_students + r.late_students; g.absent += r.absent_students; } m.set(k, g); } return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'id')); };
  let body = '';
  if (!rows.length) body = `<div class="card">${empty('Tidak ada pertemuan pada periode ini.', 'calendar-x')}</div>`;
  else if (tab === 'guru') body = `<div class="table-wrap"><table class="data"><thead><tr><th>Guru</th><th class="num">Pertemuan</th><th class="num">Hadir (disetujui)</th><th>Validasi Operator</th><th class="num">Kehadiran guru</th></tr></thead><tbody>${group('teacher_name').map((g) => `<tr><td><strong>${esc(g.name)}</strong></td><td class="num">${g.sessions}</td><td class="num">${g.tPresent}/${g.tApproved}</td><td>${chip(`Disetujui ${g.tApproved}`, 'ok', 'check')} ${g.tPending ? chip(`Menunggu ${g.tPending}`, 'warn', 'hourglass') : ''} ${g.tRejected ? chip(`Ditolak ${g.tRejected}`, 'bad', 'x') : ''}</td><td class="num">${pctTxt(pct(g.tPresent, g.tApproved))}</td></tr>`).join('')}</tbody></table></div>`;
  else if (tab === 'kelas') body = `<div class="table-wrap"><table class="data"><thead><tr><th>Kelas</th><th class="num">Pertemuan</th><th class="num">Catatan murid tervalidasi</th><th class="num">Alpa</th><th class="num">Kehadiran murid</th></tr></thead><tbody>${group('class_name').map((g) => `<tr><td><strong>${esc(g.name)}</strong></td><td class="num">${g.sessions}</td><td class="num">${g.marked}</td><td class="num">${g.absent ? chip(String(g.absent), 'warn') : 0}</td><td class="num">${pctTxt(pct(g.present, g.marked))}</td></tr>`).join('')}</tbody></table></div>`;
  else body = `<div class="table-wrap"><table class="data att-monitor"><thead><tr><th>Waktu</th><th>Kelas · Mapel</th><th>Guru</th><th>Presensi guru</th><th>Presensi murid</th><th>Validasi murid</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="nowrap">${fmtDateTime(r.starts_at)}</td><td><strong>${esc(r.class_name || '—')}</strong><div class="subtle">${esc(r.subject_name || '—')}</div></td><td>${esc(r.teacher_name || '—')}</td>
    <td>${(r.teacher_review_status || 'pending') === 'approved' ? `<strong>${esc(TEACHER_STATUS[r.teacher_status] || 'Belum tercatat')}</strong><div>${rc('approved')}</div>` : rc(r.teacher_review_status)}</td><td class="att-cell">${studentBar(r)}</td><td>${rc(r.student_review_status)}</td></tr>`).join('')}</tbody></table></div>${rows.length >= 500 ? '<p class="subtle mt">Menampilkan 500 pertemuan terbaru. Persempit periode untuk data lebih lama.</p>' : ''}`;
  el.innerHTML = `${pageHead('Kehadiran Guru & Murid', 'Ringkasan baca-saja per pertemuan. Status final setelah divalidasi Operator; istilah status sama dengan kalender guru dan fitur revisi: Menunggu, Disetujui, Ditolak.', `<label class="field"><span class="sr-only">Dari</span><input class="input" type="date" id="la-from" value="${period.from}" max="${period.to}"></label><label class="field"><span class="sr-only">Sampai</span><input class="input" type="date" id="la-to" value="${period.to}"></label><button class="btn btn-primary" id="la-apply">${icon('filter')} Terapkan</button>`, 'Kepala Sekolah')}
    <div class="kpi-grid mb">${kpi('calendar-days', 'Pertemuan', rows.length, `${fmtDate(period.from)} – ${fmtDate(period.to)}`)}${kpi('user-check', 'Kehadiran guru', pctTxt(pct(tPresent, tReviewed.length)), `${tPresent} hadir dari ${tReviewed.length} pertemuan disetujui`, 'ok')}${kpi('users', 'Kehadiran murid', pctTxt(pct(sPresent, sMarked)), `hadir & terlambat · ${sMarked} catatan tervalidasi`)}${kpi('hourglass', 'Menunggu validasi', waiting, 'presensi guru/murid belum diputuskan Operator', waiting ? 'warn' : '')}</div>
    <div class="row between wrap mb"><div class="segmented" id="la-tabs">${[['pertemuan', 'Per pertemuan', 'list'], ['guru', 'Per guru', 'graduation-cap'], ['kelas', 'Per kelas', 'school']].map(([k, l, ic]) => `<button type="button" class="${k === tab ? 'active' : ''}" data-tab="${k}">${icon(ic)}${l}</button>`).join('')}</div>
    <div class="legend-row"><span class="lg st-present">H</span> Hadir <span class="lg st-late">T</span> Terlambat <span class="lg st-permission">I</span> Izin <span class="lg st-sick">S</span> Sakit <span class="lg st-absent">A</span> Alpa</div></div>${body}`;
  $('#la-apply', el).onclick = () => { const f = $('#la-from', el).value; const t = $('#la-to', el).value; if (!f || !t || f > t) { toast('Rentang tanggal tidak valid.', 'error'); return; } schoolLeaderAttendancePage(el, { from: f, to: t, tab }).catch((e) => toast(e.message, 'error')); };
  el.querySelectorAll('#la-tabs [data-tab]').forEach((b) => { b.onclick = () => schoolLeaderAttendancePage(el, { from: period.from, to: period.to, tab: b.dataset.tab }); });
  icons();
}

// ---------- Alat bantu grafik dashboard eksekutif ----------
const cssVar = (n, f) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || f;
const liveCharts = [];
const chartOn = (canvas, cfg) => { const c = renderChart(canvas, cfg); if (c) liveCharts.push(c); return c; };
const dropCharts = () => liveCharts.splice(0).forEach((c) => { try { c.destroy(); } catch { /* sudah dilepas */ } });
const rpFull = (n) => `Rp ${Math.round(Number(n || 0)).toLocaleString('id-ID')}`;
const rpShort = (n) => { const v = Number(n || 0); if (v >= 1e9) return `Rp ${(v / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 })} M`; if (v >= 1e6) return `Rp ${(v / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`; if (v >= 1e3) return `Rp ${(v / 1e3).toLocaleString('id-ID', { maximumFractionDigits: 0 })} rb`; return rpFull(v); };
function lastDays(n = 14) { const base = new Date(`${todayJakarta()}T00:00:00Z`); return Array.from({ length: n }, (_, i) => new Date(base.getTime() - (n - 1 - i) * 86400000).toISOString().slice(0, 10)); }
const shortDay = (iso) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
function lastMonths(n = 6) { const [y, m] = todayJakarta().split('-').map(Number); return Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1)); return d.toISOString().slice(0, 7); }); }
const shortMonthLabel = (ym) => new Intl.DateTimeFormat('id-ID', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${ym}-01T00:00:00Z`));
const ringCard = (title, done, total, hint, href, color = 'var(--g700)') => { const pct = total ? (done / total) * 100 : null; return `<a class="ring-card" href="${href}">${donut([{ label: 'Selesai', value: done, color }, { label: 'Belum', value: Math.max(0, total - done), color: 'var(--st-empty)' }], { size: 96, stroke: 11, center: pctText(pct, 0), label: title })}<h4>${esc(title)}</h4><p>${esc(hint)}</p></a>`; };
// Murid aktif = punya penempatan kelas aktif (sama dengan "Sebaran murid aktif"); d.students menghitung seluruh buku induk termasuk murid keluar.
const activeStudentCount = (d, ins) => (Array.isArray(ins?.students_by_grade) ? ins.students_by_grade.reduce((n, g) => n + Number(g.value || 0), 0) : Number(d.students || 0));
function attendanceSeries(ins, teachers) {
  const days = lastDays(14);
  const t = new Map((ins?.teacher_daily_14d || []).map((r) => [r.date, r]));
  const s = new Map((ins?.student_daily_14d || []).map((r) => [r.date, r]));
  // Hari yang punya sesi murid tervalidasi pasti hari sekolah: bila tidak ada presensi guru, hitung 0% (bukan celah).
  const teacherPct = days.map((d) => { const r = t.get(d); if (!teachers) return null; if (r) return Math.round((r.present / teachers) * 1000) / 10; return s.has(d) ? 0 : null; });
  const studentPct = days.map((d) => { const r = s.get(d); return r && r.total ? Math.round((r.present / r.total) * 1000) / 10 : null; });
  const sTot = (ins?.student_daily_14d || []).reduce((a, r) => ({ p: a.p + r.present, n: a.n + r.total }), { p: 0, n: 0 });
  const today = t.get(days[days.length - 1]);
  return { days, teacherPct, studentPct, studentAgg: sTot, teacherToday: today ? today.present : 0, teacherTodayLate: today ? today.late : 0 };
}
function attendanceChart(canvas, series) {
  return chartOn(canvas, { type: 'line', data: { labels: series.days.map(shortDay), datasets: [
    { label: 'Guru hadir', data: series.teacherPct, borderColor: cssVar('--g700', '#1D5FA7'), backgroundColor: 'rgba(29,95,167,.10)', fill: true, tension: 0.35, spanGaps: false, pointRadius: 3, pointHoverRadius: 5, borderWidth: 2 },
    { label: 'Murid hadir', data: series.studentPct, borderColor: '#15834a', backgroundColor: 'rgba(21,131,74,.08)', fill: true, tension: 0.35, spanGaps: false, pointRadius: 3, pointHoverRadius: 5, borderWidth: 2 },
  ] }, options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
    scales: { y: { min: 0, max: 100, ticks: { callback: (v) => `${v}%`, stepSize: 25 }, grid: { drawBorder: false } }, x: { grid: { display: false } } },
    plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y == null ? 'tidak ada data' : `${c.parsed.y.toLocaleString('id-ID')}%`}` } } } } });
}
function financeChart(canvas, ins) {
  const months = lastMonths(6); const by = new Map((ins?.finance_6m || []).map((r) => [r.month, r.amount]));
  if (!months.some((m) => Number(by.get(m) || 0) > 0)) { canvas?.closest('.chart-box')?.replaceWith(Object.assign(document.createElement('div'), { innerHTML: empty('Belum ada pembayaran terverifikasi dalam 6 bulan terakhir.', 'banknote') })); return null; }
  return chartOn(canvas, { type: 'bar', data: { labels: months.map(shortMonthLabel), datasets: [{ label: 'Pembayaran terverifikasi', data: months.map((m) => by.get(m) || 0), backgroundColor: months.map((m, i) => (i === months.length - 1 ? cssVar('--g700', '#1D5FA7') : 'rgba(29,95,167,.28)')), borderRadius: 6, maxBarThickness: 36 }] },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { maxTicksLimit: 6, precision: 0, callback: (v) => rpShort(v) } }, x: { grid: { display: false } } }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => rpFull(c.parsed.y) } } } } });
}
async function spmbYearChart(canvas, listHost) {
  let rows = [];
  try { rows = (await api('/public/spmb-stats')).data || []; } catch { rows = []; }
  if (!rows.length) { canvas.closest('.chart-box')?.replaceWith(Object.assign(document.createElement('p'), { className: 'subtle', textContent: 'Data SPMB tahunan belum diisi Tata Usaha.' })); return; }
  chartOn(canvas, { type: 'bar', data: { labels: rows.map((r) => String(r.stat_year)), datasets: [{ type: 'bar', label: 'Murid diterima', data: rows.map((r) => r.accepted_count), backgroundColor: rows.map((_, i) => (i === rows.length - 1 ? cssVar('--g700', '#1D5FA7') : 'rgba(29,95,167,.32)')), borderRadius: 8, maxBarThickness: 46, order: 2 },
    { type: 'line', label: 'Tren', data: rows.map((r) => r.accepted_count), borderColor: '#c27c0e', backgroundColor: '#c27c0e', tension: 0.3, pointRadius: 4, borderWidth: 2, order: 1 }] },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.parsed.y.toLocaleString('id-ID')} murid` } } } } });
  if (listHost) { const last = rows[rows.length - 1]; const prev = rows[rows.length - 2]; const delta = prev ? Math.round(((last.accepted_count - prev.accepted_count) / Math.max(1, prev.accepted_count)) * 100) : null; listHost.innerHTML = `<strong>${Number(last.accepted_count).toLocaleString('id-ID')}</strong> murid diterima ${last.stat_year}${delta == null ? '' : ` · <span class="${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}%</span> dibanding ${prev.stat_year}`}`; }
}

async function schoolOverview(el) {
  dropCharts();
  const d = (await api('/dashboard')).data.overview || {};
  let unlocked = [];
  try { unlocked = (await api('/admin-workspaces')).data.filter((x) => x.unlocked).map((x) => x.code); } catch { /* status ruang kerja opsional */ }
  const task = (ws, ic, label, value, href, hint) => `<a class="task-card ${value ? 'has-work' : ''}" href="${href}"><span class="task-ic">${icon(ic)}</span><span class="task-body"><span class="task-label">${esc(label)}</span><span class="subtle">${esc(hint)}</span></span><strong class="task-count">${Number(value || 0)}</strong>${unlocked.includes(ws) ? '' : `<span class="task-lock" title="Ruang kerja terkunci">${icon('lock')}</span>`}</a>`;
  const ins = d.insights || {}; const funnel = ins.spmb_funnel || {};
  const n = (v) => Number(v || 0);
  const opTotal = n(d.pending_erapor) + n(d.pending_teacher_attendance) + n(d.pending_attendance) + n(d.pending_revisions) + n(d.pending_pkl_visits);
  const tuTotal = n(d.payroll_attention) + n(d.invoices_overdue) + n(d.maintenance_open) + n(d.loans_overdue) + n(d.letters_disposed) + n(d.letters_approved_unsent) + n(d.meeting_actions_overdue);
  const spTotal = n(d.pending_applications);
  const comp = [{ label: 'Operator', value: opTotal, color: cssVar('--g700', '#1D5FA7') }, { label: 'Tata Usaha', value: tuTotal, color: '#b7791f' }, { label: 'Admin SPMB', value: spTotal, color: '#7c3aed' }];
  const allQ = opTotal + tuTotal + spTotal;
  const series = attendanceSeries(ins, n(d.teachers));
  el.innerHTML = `${dashHead(`Halo, ${state.user.full_name}`, `${esc(longDateJakarta())} · pusat kerja Admin Sekolah. Angka antrean menunggu tindak lanjut; klik untuk membuka halaman terkait.`)}
    <div class="mini-stats mb">
      ${miniStat('users', 'Murid aktif', activeStudentCount(d, ins).toLocaleString('id-ID'), `${n(d.classes)} kelas aktif${n(d.students) > activeStudentCount(d, ins) ? ` · ${n(d.students) - activeStudentCount(d, ins)} keluar/nonaktif` : ''}`)}
      ${miniStat('graduation-cap', 'Guru aktif', String(n(d.teachers)), `${n(d.programs)} program keahlian`)}
      ${miniStat('file-text', 'Pendaftar SPMB', String(n(d.applications)), `${n(d.accepted_applications)} diterima · ${n(d.pending_applications)} diproses`, { extra: meter(n(d.applications) ? (n(d.accepted_applications) / n(d.applications)) * 100 : null, 'ok') })}
      ${miniStat('inbox', 'Total antrean kerja', String(allQ), allQ ? 'lihat rincian per ruang kerja' : 'tidak ada antrean', { tone: allQ ? 'warn' : 'ok' })}
    </div>
    <div class="dash-grid mb">
      <section class="card viz-card span-4"><div class="card-head"><div><h3>${icon('pie-chart')} Komposisi antrean</h3><p class="subtle">Per ruang kerja</p></div></div><div class="viz-split">${donut(comp, { size: 128, stroke: 15, center: String(allQ), sub: 'antrean', label: 'Komposisi antrean per ruang kerja' })}${legend(comp)}</div></section>
      <section class="card viz-card span-8"><div class="card-head"><div><h3>${icon('activity')} Tren kehadiran 14 hari</h3><p class="subtle">Guru hadir (presensi harian) dan murid hadir (sesi tervalidasi Operator)</p></div></div><div class="chart-box md"><canvas id="adm-att" role="img" aria-label="Grafik tren kehadiran guru dan murid 14 hari"></canvas></div></section>
    </div>
    <div class="grid g-3 mb">
      <section class="card"><h3>${icon('briefcase')} Operator</h3><div class="task-list">${task('operator', 'file-check', 'Nilai rapor menunggu verifikasi', d.pending_erapor, '/dashboard/verifikasi-nilai', 'Periksa output lalu ekspor e-Rapor')}${task('operator', 'scan-face', 'Presensi guru menunggu audit selfie', d.pending_teacher_attendance, '/dashboard/verifikasi-presensi-guru', 'Rilis status ke kalender guru')}${task('operator', 'calendar-check', 'Presensi murid menunggu validasi', d.pending_attendance, '/dashboard/persetujuan-absen', 'Validasi kiriman guru per sesi')}${task('operator', 'history', 'Revisi presensi guru', d.pending_revisions, '/dashboard/revisi-presensi', 'Toleransi 7 hari')}${task('operator', 'briefcase-business', 'Kartu kunjungan PKL', d.pending_pkl_visits, '/dashboard/pkl', 'Verifikasi kunjungan guru pembina')}</div></section>
      <section class="card"><h3>${icon('landmark')} Tata Usaha</h3><div class="task-list">${task('tu', 'wallet', 'Draf tarif & periode honor perlu tindakan', d.payroll_attention, '/dashboard/honor', 'Terbitkan tarif atau setujui periode')}${task('tu', 'layout-template', 'Website & Branding', 0, '/dashboard/cms', 'Profil, berita, galeri, identitas sekolah')}${task('tu', 'megaphone', 'Pengumuman sekolah', 0, '/dashboard/cms-announcements', 'Pengumuman umum & khusus login')}${task('tu', 'receipt', 'Tagihan SPP lewat jatuh tempo', d.invoices_overdue, '/dashboard/keuangan', 'Catat pembayaran & tindak lanjuti tunggakan')}${task('tu', 'wrench', 'Laporan kerusakan terbuka', d.maintenance_open, '/dashboard/pemeliharaan', 'Tindak lanjuti laporan guru')}${task('tu', 'arrow-right-left', 'Peminjaman barang terlambat', d.loans_overdue, '/dashboard/inventaris?tab=pinjam', 'Hubungi peminjam')}${task('tu', 'mail', 'Surat perlu diproses TU', (d.letters_disposed || 0) + (d.letters_approved_unsent || 0), '/dashboard/surat', 'Disposisi untuk diarsipkan, surat keluar disetujui/dikembalikan')}${task('tu', 'list-todo', 'Tindak lanjut rapat lewat tenggat', d.meeting_actions_overdue, '/dashboard/rapat', 'Pantau penanggung jawab')}</div></section>
      <section class="card"><h3>${icon('user-plus')} Admin SPMB</h3><div class="task-list">${task('admin_ppdb', 'inbox', 'Pendaftar menunggu tindak lanjut', d.pending_applications, '/dashboard/pengajuan', 'Verifikasi berkas & data')}${task('admin_ppdb', 'award', 'Seleksi & pengumuman', 0, '/dashboard/seleksi', 'Usulan dan publikasi hasil')}</div></section>
    </div>
    <div class="dash-grid mb">
      <section class="card viz-card span-6"><div class="card-head"><div><h3>${icon('school')} Murid aktif per program</h3><p class="subtle">Berdasarkan penempatan kelas aktif</p></div></div>${(ins.students_by_program || []).length ? barList(ins.students_by_program) : '<p class="subtle">Belum ada penempatan kelas aktif.</p>'}</section>
      <section class="card viz-card span-6"><div class="card-head"><div><h3>${icon('filter')} Corong SPMB</h3><p class="subtle">Dari formulir terkirim hingga daftar ulang</p></div></div>${barList([{ label: 'Formulir terkirim', value: n(funnel.submitted) }, { label: 'Berkas lengkap', value: n(funnel.verified) }, { label: 'Diterima', value: n(funnel.accepted) }, { label: 'Daftar ulang selesai', value: n(funnel.reregistered) }], { max: Math.max(1, n(funnel.submitted)) })}</section>
    </div>
    <div class="notice">${icon('shield-check')}<span>Setiap ruang kerja dilindungi kata sandi terpisah dan terkunci otomatis setelah 30 menit. Ikon gembok menandai ruang kerja yang belum dibuka; Anda tetap dapat mengklik dan membukanya di halaman tujuan.</span></div>`;
  icons();
  attendanceChart($('#adm-att', el), series);
}

async function schoolLeaderOverview(el) {
  dropCharts();
  const d = (await api('/dashboard')).data.overview || {};
  const ins = d.insights || {};
  const teachers = Number(d.teachers || 0);
  const series = attendanceSeries(ins, teachers);
  const teacherTodayPct = teachers ? (series.teacherToday / teachers) * 100 : null;
  const studentPct = series.studentAgg.n ? (series.studentAgg.p / series.studentAgg.n) * 100 : null;
  const funnel = ins.spmb_funnel || {};
  const activeStudents = activeStudentCount(d, ins); const leftStudents = Math.max(0, Number(d.students || 0) - activeStudents);
  const lettersWaiting = Number(d.letters_awaiting_disposition || 0) + Number(d.letters_awaiting_approval || 0);
  const metric = (ic, label, value, hint, href, extra = '') => `<a class="exec-metric" href="${href}"><span>${icon(ic)} ${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(hint)}</small>${extra}</a>`;
  const alerts = [
    lettersWaiting ? ['mail-warning', 'Surat menunggu keputusan Anda', `${d.letters_awaiting_disposition || 0} disposisi · ${d.letters_awaiting_approval || 0} persetujuan surat keluar`, lettersWaiting, '/dashboard/surat', 'bad'] : null,
    d.pending_reports ? ['file-check', 'Nilai rapor menunggu verifikasi Operator', 'pantau progres per kelas', d.pending_reports, '/dashboard/monitoring-akademik', 'warn'] : null,
    d.invoices_overdue ? ['receipt', 'Tagihan lewat jatuh tempo', `tunggakan ${rpShort(d.finance_outstanding)}`, d.invoices_overdue, '/dashboard/keuangan', 'warn'] : null,
    d.counseling_active ? ['heart-handshake', 'Kasus pembinaan siswa aktif', 'terbuka / dalam pembinaan', d.counseling_active, '/dashboard/pembinaan', 'warn'] : null,
    d.maintenance_open ? ['wrench', 'Kerusakan sarana belum selesai', 'ditangani Tata Usaha', d.maintenance_open, '/dashboard/sarpras', ''] : null,
    d.pending_applications ? ['user-plus', 'Pendaftar SPMB sedang diproses', 'verifikasi berkas & seleksi', d.pending_applications, '/dashboard/monitoring-akademik', ''] : null,
  ].filter(Boolean);
  const grade = (ins.students_by_grade || []).map((g, i) => ({ label: `Kelas ${g.label}`, value: g.value, color: [cssVar('--g700', '#1D5FA7'), '#0f8a6a', '#b7791f', '#7c3aed'][i % 4] }));
  el.innerHTML = `<section class="exec-hero mb" data-testid="leader-hero">
      <div class="exec-top"><div><span class="exec-kicker">Dashboard Kepala Sekolah</span><h1 data-testid="dashboard-title">Halo, ${esc(state.user.full_name)}</h1><p>Ringkasan eksekutif kehadiran, akademik, keuangan, SPMB, dan program kerja. Data operasional bersifat baca-saja; disposisi dan persetujuan surat dilakukan di menu Surat & Disposisi.</p></div><span class="exec-date">${icon('calendar-days')} ${esc(longDateJakarta())}</span></div>
      <div class="exec-metrics">
        ${metric('users', 'Murid aktif', activeStudents.toLocaleString('id-ID'), `${d.classes || 0} kelas aktif · ${teachers} guru${leftStudents ? ` · ${leftStudents} keluar/nonaktif` : ''}`, '/dashboard/buku-induk')}
        ${metric('user-check', 'Guru hadir hari ini', pctText(teacherTodayPct, 0), `${series.teacherToday} dari ${teachers} guru${series.teacherTodayLate ? ` · ${series.teacherTodayLate} terlambat` : ''}`, '/dashboard/kehadiran', sparkline(series.teacherPct.map((v) => v ?? 0), { w: 140, h: 30, label: 'Tren kehadiran guru 14 hari' }))}
        ${metric('calendar-check', 'Kehadiran murid · 14 hari', pctText(studentPct, 0), `${series.studentAgg.p} dari ${series.studentAgg.n} catatan tervalidasi`, '/dashboard/kehadiran', sparkline(series.studentPct.map((v) => v ?? 0), { w: 140, h: 30, label: 'Tren kehadiran murid 14 hari' }))}
        ${metric('wallet', 'Tunggakan SPP / iuran', rpShort(d.finance_outstanding), `${d.invoices_overdue || 0} tagihan lewat jatuh tempo`, '/dashboard/keuangan')}
      </div>
    </section>
    <div class="dash-grid">
      <section class="card viz-card span-8"><div class="card-head"><div><h3>${icon('activity')} Tren kehadiran 14 hari</h3><p class="subtle">Persentase guru hadir (presensi harian) dan murid hadir (sesi tervalidasi Operator). Hari tanpa kegiatan tercatat tidak digambar; hari sekolah tanpa presensi guru dihitung 0%.</p></div><a class="btn btn-ghost btn-sm" href="/dashboard/kehadiran">Detail ${icon('arrow-right')}</a></div><div class="chart-box md"><canvas id="ks-att" aria-label="Grafik tren kehadiran guru dan murid 14 hari terakhir" role="img"></canvas></div></section>
      <section class="card viz-card span-4"><div class="card-head"><div><h3>${icon('bell-ring')} Perlu perhatian</h3><p class="subtle">Diurutkan menurut urgensi</p></div></div>${alerts.length ? `<ul class="alert-list">${alerts.map(([ic, t, h, n, href, tone]) => `<li class="${tone ? `is-${tone}` : ''}"><a href="${href}"><span class="al-ic">${icon(ic)}</span><span><strong>${esc(t)}</strong><small>${esc(h)}</small></span><b>${Number(n).toLocaleString('id-ID')}</b></a></li>`).join('')}</ul>` : `<div class="rs-free">${icon('check-circle-2')}<strong>Semua terkendali</strong><span>Tidak ada antrean yang menunggu keputusan Anda.</span></div>`}</section>
      <section class="card viz-card span-12"><div class="card-head"><div><h3>${icon('target')} Indikator kinerja sekolah</h3><p class="subtle">Capaian terhadap target masing-masing indikator</p></div></div><div class="ring-grid">
        ${ringCard('Nilai rapor terverifikasi', Number(d.published_reports || 0), Number(d.report_packages || 0), `${d.published_reports || 0} dari ${d.report_packages || 0} lembar nilai`, '/dashboard/monitoring-akademik')}
        ${ringCard('Presensi murid dikirim guru', Number(d.attendance_closed_30d || 0), Number(d.attendance_sessions_30d || 0), `${d.attendance_closed_30d || 0} dari ${d.attendance_sessions_30d || 0} sesi (30 hari)`, '/dashboard/kehadiran', '#15834a')}
        ${ringCard('Program kerja terealisasi', Number(d.program_items_done || 0), Number(d.program_items || 0), `${d.program_items_done || 0} dari ${d.program_items || 0} program`, '/dashboard/program-kerja', '#b7791f')}
        ${ringCard('Pendaftar SPMB diterima', Number(funnel.accepted || 0), Number(funnel.submitted || 0), `${funnel.accepted || 0} dari ${funnel.submitted || 0} pendaftar`, '/dashboard/monitoring-akademik', '#7c3aed')}
      </div></section>
      <section class="card viz-card span-6"><div class="card-head"><div><h3>${icon('pie-chart')} Sebaran murid aktif</h3><p class="subtle">Per tingkat dan program keahlian</p></div></div>
        ${grade.length ? `<div class="viz-split">${donut(grade, { size: 132, stroke: 16, center: grade.reduce((n, g) => n + g.value, 0).toLocaleString('id-ID'), sub: 'murid', label: 'Murid per tingkat' })}${legend(grade)}</div>` : '<p class="subtle">Belum ada penempatan kelas aktif.</p>'}
        ${(ins.students_by_program || []).length ? barList(ins.students_by_program.map((p) => ({ label: p.label, value: p.value }))) : ''}</section>
      <section class="card viz-card span-6"><div class="card-head"><div><h3>${icon('user-plus')} SPMB</h3><p class="subtle" id="ks-spmb-sum">Murid diterima per tahun</p></div><a class="btn btn-ghost btn-sm" href="/spmb">Lihat publik ${icon('arrow-right')}</a></div><div class="chart-box md"><canvas id="ks-spmb" aria-label="Grafik murid diterima SPMB per tahun" role="img"></canvas></div>
        <p class="viz-note">Grafik: murid diterima per tahun (diisi Tata Usaha). Di bawah: pendaftaran online melalui portal SPMB periode berjalan.</p>
        ${barList([{ label: 'Pendaftar mengirim formulir', value: funnel.submitted || 0 }, { label: 'Berkas lengkap / terverifikasi', value: funnel.verified || 0 }, { label: 'Diterima', value: funnel.accepted || 0 }, { label: 'Daftar ulang selesai', value: funnel.reregistered || 0 }], { max: Math.max(1, funnel.submitted || 0) })}</section>
      <section class="card viz-card span-7"><div class="card-head"><div><h3>${icon('file-check')} Progres nilai rapor per kelas</h3><p class="subtle">Mapel terverifikasi / total mapel · rata-rata nilai</p></div></div><div id="leader-erapor"><div class="skeleton"></div></div></section>
      <section class="card viz-card span-5"><div class="card-head"><div><h3>${icon('banknote')} Penerimaan pembayaran</h3><p class="subtle">Bulan ini ${esc(rpFull(ins.finance_collected_month))} · tunggakan ${esc(rpFull(d.finance_outstanding))}</p></div><a class="btn btn-ghost btn-sm" href="/dashboard/keuangan">Detail ${icon('arrow-right')}</a></div><div class="chart-box md"><canvas id="ks-fin" aria-label="Grafik penerimaan pembayaran 6 bulan" role="img"></canvas></div></section>
      <section class="card span-12"><h3>${icon('compass')} Akses cepat</h3><div class="quick-links"><a href="/dashboard/kehadiran">${icon('calendar-check')}<span>Kehadiran guru & murid</span></a><a href="/dashboard/rekap-absensi">${icon('calendar-range')}<span>Rekap absensi bulanan</span></a><a href="/dashboard/buku-induk">${icon('book-user')}<span>Buku induk murid</span></a><a href="/dashboard/program-kerja">${icon('list-checks')}<span>Program kerja & realisasi</span></a><a href="/dashboard/monitoring-akademik">${icon('gauge')}<span>Monitoring akademik</span></a><a href="/dashboard/keuangan">${icon('wallet')}<span>Monitoring keuangan</span></a><a href="/dashboard/surat">${icon('mail')}<span>Surat & disposisi</span></a><a href="/dashboard/slip-gaji">${icon('receipt')}<span>Gaji & slip gaji</span></a></div></section>
    </div>`;
  icons();
  attendanceChart($('#ks-att', el), series);
  financeChart($('#ks-fin', el), ins);
  await Promise.all([spmbYearChart($('#ks-spmb', el), $('#ks-spmb-sum', el)), erapor.leaderEraporWidget($('#leader-erapor', el))]);
  icons();
}

async function teacherOverview(el) {
  const [ov, todayRes, weekRes] = await Promise.all([
    api('/dashboard').then((r) => r.data.overview || {}),
    api('/academics/teacher/today').then((r) => ({ data: r.data })).catch((err) => ({ data: [], error: err.status === 404 ? 'Akun guru belum ditautkan ke data guru aktif.' : err.message })),
    api('/academics/teacher/week').then((r) => r.data).catch(() => null),
  ]);
  const d = ov; const schedule = todayRes.data || []; const scheduleError = todayRes.error || '';
  const daily = d.daily_today || null;
  const hm = (t) => String(t || '').slice(0, 5);
  const now = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  const ongoing = schedule.find((x) => hm(x.starts_at) <= now && hm(x.ends_at) > now);
  const next = ongoing || schedule.find((x) => hm(x.starts_at) > now);
  const todo = [
    d.erapor_returned ? ['undo-2', `${d.erapor_returned} lembar nilai dikembalikan Operator`, '/dashboard/nilai', 'bad'] : null,
    d.pending_student_revisions ? ['history', `${d.pending_student_revisions} pengajuan revisi presensi murid`, '/dashboard/revisi-presensi', 'warn'] : null,
    d.erapor_draft ? ['file-pen', `${d.erapor_draft} lembar nilai masih draf`, '/dashboard/nilai', 'neutral'] : null,
    schedule.some((x) => !x.confirmed && !x.closed_at) ? ['clipboard-check', 'Presensi murid hari ini belum dikirim', '/dashboard/absensi', 'warn'] : null,
    schedule.length && !daily ? ['scan-face', 'Anda belum presensi masuk hari ini', '/dashboard/checkin', 'warn'] : null,
  ].filter(Boolean);
  const dailyLabel = !daily ? 'Belum presensi' : daily.source === 'operator' && !daily.check_in_at ? ({ permission: 'Izin', sick: 'Sakit', duty: 'Dinas luar', absent: 'Tidak hadir' }[daily.status] || 'Dikoreksi Operator')
    : `${daily.status === 'late' ? `Terlambat ${daily.late_minutes || 0} mnt` : 'Tepat waktu'} · ${String(daily.check_in_at || '').slice(11, 16)}`;
  const dailyHint = !daily ? 'presensi masuk dengan verifikasi wajah' : daily.check_out_at ? `keluar ${String(daily.check_out_at).slice(11, 16)} WIB` : 'belum presensi keluar';
  const presenceCta = !daily ? `${icon('scan-face')} Presensi masuk` : !daily.check_out_at && ['present', 'late'].includes(daily.status) ? `${icon('camera')} Foto kegiatan & presensi keluar` : `${icon('calendar-days')} Kalender presensi`;
  const honorMonth = `Rp ${Math.round(Number(d.honor_month_amount || 0)).toLocaleString('id-ID')}`;
  const er = [['Terverifikasi', d.erapor_verified, 'var(--st-present)'], ['Menunggu Operator', d.erapor_submitted, 'var(--st-permission)'], ['Draf', d.erapor_draft, 'var(--st-pending)'], ['Dikembalikan', d.erapor_returned, 'var(--st-absent)']].map(([label, value, color]) => ({ label, value: Number(value || 0), color }));
  const erTotal = er.reduce((n, x) => n + x.value, 0);
  const erPct = erTotal ? (Number(d.erapor_verified || 0) / erTotal) * 100 : null;
  const pres = [{ label: 'Disetujui (30 hari)', value: Number(d.presensi_approved_30d || 0), color: 'var(--st-present)' }, { label: 'Menunggu audit', value: Number(d.presensi_pending || 0), color: 'var(--st-sick)' }, { label: 'Ditolak (30 hari)', value: Number(d.presensi_returned_30d || 0), color: 'var(--st-absent)' }];
  const lessons = (weekRes?.lessons || []).map((l) => ({ ...l, title: l.subject_name, subtitle: l.class_name }));
  const weeklyJp = lessons.length;
  el.innerHTML = `${dashHead(`Halo, ${state.user.full_name}`, `${esc(longDateJakarta())} · ringkasan mengajar, presensi, nilai rapor, dan honor.`, `<a class="btn btn-primary" href="/dashboard/checkin">${presenceCta}</a>`)}
    ${d.linked === false || scheduleError ? `<div class="notice warn mb">${icon('alert-triangle')}<span>${esc(scheduleError || 'Akun ini belum terhubung dengan data guru aktif. Hubungi Admin Sekolah.')}</span></div>` : ''}
    <div class="mini-stats mb" data-testid="teacher-stats">
      ${miniStat('scan-face', 'Presensi hari ini', dailyLabel, dailyHint, { tone: daily ? (daily.status === 'late' ? 'warn' : ['present'].includes(daily.status) ? 'ok' : '') : 'warn', href: '/dashboard/checkin' })}
      ${miniStat(ongoing ? 'radio' : 'clock', ongoing ? 'Sedang mengajar' : 'Mengajar berikutnya', next ? `${hm(next.starts_at)} · ${next.subject_name}` : schedule.length ? 'Selesai hari ini' : 'Tidak ada jadwal', next ? `${next.class_name} · Ruang ${next.room || '—'}` : `${schedule.length} sesi hari ini · ${weeklyJp} sesi/pekan`, { href: '/dashboard/absensi' })}
      ${miniStat('file-check', 'Nilai rapor terverifikasi', `${Number(d.erapor_verified || 0)}/${erTotal}`, erTotal ? `${Number(d.erapor_submitted || 0)} menunggu Operator` : 'belum ada lembar nilai', { tone: d.erapor_returned ? 'bad' : erTotal && erPct === 100 ? 'ok' : '', extra: meter(erPct, d.erapor_returned ? 'bad' : 'ok'), href: '/dashboard/nilai' })}
      ${miniStat('wallet', 'Honor bulan ini', honorMonth, `${Number(d.honor_month_jp || 0).toLocaleString('id-ID')} JP dibayar${d.honor_month_late_days ? ` · ${d.honor_month_late_days} hari terlambat` : ''}${d.honor_month_provisional_days ? ` · ${d.honor_month_provisional_days} hari sementara` : ''}`, { href: '/dashboard/honor' })}
      ${miniStat('briefcase-business', 'Murid PKL bimbingan', String(d.pkl_active || 0), d.homeroom_classes ? `wali kelas ${d.homeroom_classes} kelas` : 'kunjungan & kartu PKL', { href: '/dashboard/pkl' })}
    </div>
    ${todo.length ? `<div class="card mb"><h3>${icon('list-todo')} Perlu tindakan</h3><div class="task-list">${todo.map(([ic, t, h, tone]) => `<a class="task-card has-work tone-${tone}" href="${h}"><span class="task-ic">${icon(ic)}</span><span class="task-body"><span class="task-label">${esc(t)}</span></span>${icon('chevron-right')}</a>`).join('')}</div></div>` : ''}
    <div class="dash-grid">
      <section class="card viz-card span-7"><div class="card-head"><div><h3>${icon('calendar-days')} Jadwal mengajar hari ini</h3><p class="subtle">Mulai presensi murid langsung dari daftar ini.</p></div><a class="btn btn-outline btn-sm" href="/dashboard/absensi">Kelola presensi murid</a></div>
        ${schedule.length ? `<div class="timeline-day">${schedule.map((x) => `<div class="lesson ${x.confirmed ? 'is-done' : ''}"><span class="lesson-time mono">${esc(hm(x.starts_at))}<br>${esc(hm(x.ends_at))}</span><div class="lesson-body"><strong>${esc(x.subject_name)}</strong><span class="subtle">${esc(x.class_name)} · Ruang ${esc(x.room || '—')} · ${x.marked_count}/${x.student_count} murid ditandai</span></div>${x.confirmed ? chip('Tervalidasi', 'ok', 'check') : x.returned ? chip('Dikembalikan', 'bad') : x.closed_at ? chip('Menunggu Operator', 'warn') : `<button class="btn btn-primary btn-sm" data-start-session="${Number(x.schedule_id)}">${x.session_id ? 'Lanjutkan' : 'Mulai presensi'}</button>`}</div>`).join('')}</div>` : empty('Tidak ada jadwal mengajar hari ini, atau roster belum diterbitkan Operator.', 'calendar-off')}
      </section>
      <section class="card viz-card span-5"><div class="card-head"><div><h3>${icon('pie-chart')} Status pekerjaan</h3><p class="subtle">Nilai rapor & audit presensi guru</p></div></div>
        <div class="viz-split">${donut(er, { size: 128, stroke: 15, center: pctText(erPct, 0), sub: 'terverifikasi', label: 'Status lembar nilai rapor' })}${legend(er)}</div>
        <div><div class="row between"><strong class="small">Presensi mengajar (30 hari)</strong><span class="subtle">${pres.reduce((n, x) => n + x.value, 0)} sesi</span></div>${stackBar(pres, 'Status audit presensi mengajar')}${legend(pres)}</div>
      </section>
      <section class="card span-12" id="teacher-roster" data-testid="teacher-roster"></section>
    </div>`;
  rosterWidget($('#teacher-roster', el), lessons, { todayDow: weekRes?.today_dow, nowHm: weekRes?.now_hm, title: 'Roster mengajar pekan ini', subtitleLabel: 'Kelas', emptyText: 'Belum ada jadwal mengajar pada roster yang diterbitkan Operator.' });
  el.querySelectorAll('[data-start-session]').forEach((button) => {
    button.onclick = () => withLoading(button, async () => {
      try { const opened = await api('/academics/sessions/start', { method: 'POST', body: { schedule_id: Number(button.dataset.startSession) } }); await openAttendanceSession(el, opened.data.id); } catch (err) { toast(err.message, 'error'); }
    });
  });
  icons();
}

// Halaman roster penuh (guru: per kelas yang diajar; murid: per mata pelajaran kelasnya).
async function teacherRosterPage(el) {
  const w = (await api('/academics/teacher/week')).data;
  const lessons = (w.lessons || []).map((l) => ({ ...l, title: l.subject_name, subtitle: l.class_name }));
  const perClass = new Map();
  lessons.forEach((l) => { const k = `${l.class_name} · ${l.subject_name}`; const g = perClass.get(k) || { cls: l.class_name, subject: l.subject_name, n: 0, minutes: 0, students: l.student_count, rooms: new Set() }; g.n += 1; g.minutes += (Number(l.ends_at.slice(0, 2)) * 60 + Number(l.ends_at.slice(3))) - (Number(l.starts_at.slice(0, 2)) * 60 + Number(l.starts_at.slice(3))); if (l.room) g.rooms.add(l.room); perClass.set(k, g); });
  el.innerHTML = `${pageHead('Roster Mengajar', `Jadwal resmi dari roster yang diterbitkan Operator${w.roster ? ` · versi ${esc(w.roster.version_no)} · ${esc(w.roster.academic_year)}${w.roster.published_at ? ` · terbit ${esc(fmtDate(w.roster.published_at))}` : ''}` : ''}. Klik blok pada tampilan sepekan untuk melihat rincian hari itu.`, `<a class="btn btn-outline" href="/dashboard/absensi">${icon('clipboard-check')} Presensi murid</a>`, 'Guru')}
    <section class="card mb" id="roster-host"></section>
    ${perClass.size ? `<section class="card"><h3>${icon('table-2')} Beban mengajar per kelas</h3><div class="table-wrap"><table class="data compact"><thead><tr><th>Kelas</th><th>Mata pelajaran</th><th class="num">Sesi/pekan</th><th class="num">Menit/pekan</th><th class="num">Murid</th><th>Ruang</th></tr></thead><tbody>${[...perClass.values()].sort((a, b) => a.cls.localeCompare(b.cls, 'id')).map((g) => `<tr><td><strong>${esc(g.cls)}</strong></td><td>${esc(g.subject)}</td><td class="num">${g.n}</td><td class="num">${g.minutes}</td><td class="num">${g.students}</td><td>${esc([...g.rooms].join(', ') || '—')}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  $('#roster-host', el).dataset.view = 'week';
  rosterWidget($('#roster-host', el), lessons, { todayDow: w.today_dow, nowHm: w.now_hm, title: 'Roster mengajar', subtitleLabel: 'Kelas', emptyText: 'Belum ada jadwal mengajar pada roster yang diterbitkan Operator.' });
  icons();
}
async function studentRosterPage(el) {
  const att = (await api('/academics/me/attendance-subjects')).data;
  const subjects = att.subjects || [];
  const lessons = subjects.flatMap((sb) => (sb.schedules || []).map((x) => ({ day: Number(x.day_of_week), starts_at: x.starts_at, ends_at: x.ends_at, title: sb.subject_name, subtitle: sb.teacher_name, room: x.room })));
  el.innerHTML = `${pageHead(`Roster Kelas${att.enrollment ? ` ${att.enrollment.class_name}` : ''}`, `Jadwal resmi dari roster yang diterbitkan Operator${att.enrollment ? ` · tahun ajaran ${esc(att.enrollment.academic_year)}` : ''}. Pilih hari untuk melihat guru pengajar, jam, dan ruang.`, `<a class="btn btn-outline" href="/dashboard/presensi-saya">${icon('calendar-check')} Presensi per mapel</a>`, 'Murid')}
    <section class="card mb" id="roster-host"></section>
    ${subjects.length ? `<section class="card"><h3>${icon('users-round')} Guru pengajar</h3><div class="table-wrap"><table class="data compact"><thead><tr><th>Mata pelajaran</th><th>Guru</th><th class="num">Sesi/pekan</th><th>Hari</th><th>Ruang</th></tr></thead><tbody>${subjects.map((sb) => `<tr><td><strong>${esc(sb.subject_name)}</strong><div class="subtle">${esc(sb.subject_code || '')}</div></td><td>${esc(sb.teacher_name)}</td><td class="num">${(sb.schedules || []).length}</td><td>${esc([...new Set((sb.schedules || []).map((x) => DAY_LONG[Number(x.day_of_week) - 1]))].join(', ') || '—')}</td><td>${esc([...new Set((sb.schedules || []).map((x) => x.room).filter(Boolean))].join(', ') || '—')}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  rosterWidget($('#roster-host', el), lessons, { title: 'Roster kelas', subtitleLabel: 'Guru', emptyText: att.enrollment ? 'Roster kelas belum diterbitkan Operator.' : 'Roster tampil setelah Anda ditempatkan di kelas.' });
  icons();
}

async function teacherAttendancePage(el) {
  let schedule = [];
  try { schedule = (await api('/academics/teacher/today')).data; }
  catch (err) { el.innerHTML = `${dashHead('Jadwal & Absensi', 'Absensi per sesi pembelajaran.')}${`<div class="form-error">${esc(err.message)}</div>`}`; return; }
  el.innerHTML = `${dashHead('Jadwal & Presensi Murid', 'Presensi murid diisi guru per sesi, dikirim ke Operator untuk divalidasi, lalu tampil pada dashboard murid per mata pelajaran. Murid yang belum diberi status tidak otomatis dianggap hadir.')}
    ${schedule.length ? `<div class="grid g-2">${schedule.map((x) => `<div class="card"><h3>${esc(x.subject_name)}</h3><p>${esc(x.class_name)} · ${esc(String(x.starts_at).slice(0,5))}–${esc(String(x.ends_at).slice(0,5))}</p><p class="muted">${x.student_count} siswa · ${x.marked_count} sudah ditandai</p><p>${x.confirmed ? 'Absensi disetujui Admin' : x.returned ? 'Dikembalikan Admin — perlu koreksi' : x.session_id ? (x.closed_at ? 'Menunggu persetujuan Admin' : 'Absensi masih draf') : 'Belum ada sesi absensi'}</p><button class="btn btn-primary" data-start-session="${Number(x.schedule_id)}" ${x.confirmed ? 'disabled' : ''}>${x.returned ? 'Perbaiki Absensi' : x.session_id ? 'Lanjutkan Absensi' : 'Mulai Absensi'}</button></div>`).join('')}</div>` : empty('Belum ada jadwal mengajar untuk hari ini.')}`;
  el.querySelectorAll('[data-start-session]').forEach((button) => {
    button.onclick = () => withLoading(button, async () => {
      try { const opened = await api('/academics/sessions/start', { method: 'POST', body: { schedule_id: Number(button.dataset.startSession) } }); if (opened.data.review_status === 'returned') await api(`/academics/sessions/${opened.data.id}/reopen-returned`, { method: 'POST', body: {} }); await openAttendanceSession(el, opened.data.id); }
      catch (err) { toast(err.message, 'error'); }
    });
  });  el.insertAdjacentHTML('beforeend', '<div id="teacher-revision-panel" class="mt"></div>');
  await presensi.teacherDirectRevisionPanel($('#teacher-revision-panel', el)).catch(() => {});
}

async function openAttendanceSession(el, sessionId) {
  const response = await api(`/academics/sessions/${sessionId}/roster`);
  const { session, students } = response.data;
  if (session.closed_at) { toast('Absensi sesi ini sudah dikonfirmasi.', 'error'); return; }
  const statusOptions = [['present','Hadir'],['permission','Izin'],['sick','Sakit'],['absent','Alpa']];
  el.innerHTML = `${dashHead('Pencatatan Absensi Siswa', 'Tandai setiap siswa sesuai hasil pemanggilan nama. Tidak ada status yang dipilih otomatis.', '<a class="btn btn-outline" href="/dashboard/absensi">Kembali ke Jadwal</a>')}
    <div class="card mb"><div class="row between"><div><strong>${students.length} siswa</strong><p class="subtle">Isi seluruh status, lalu kirim ke Admin Sekolah untuk diverifikasi.</p></div><div id="attendance-progress" class="badge b-warn">0/${students.length} ditandai</div></div>
    <div class="field"><label for="attendance-search">Cari nama siswa</label><input class="input" id="attendance-search" placeholder="Ketik nama atau nomor induk"></div>
    <div class="table-wrap"><table class="data"><thead><tr><th>Nama</th><th>Nomor Induk</th><th>Status Kehadiran</th></tr></thead><tbody>${students.map((student) => `<tr data-student-row="${esc(student.full_name.toLowerCase())} ${esc(student.student_number || '')}"><td>${esc(student.full_name)}</td><td>${esc(student.student_number || '—')}</td><td><select class="input" data-attendance-student="${Number(student.student_record_id)}"><option value="">— Belum ditandai —</option>${statusOptions.map(([v,l]) => `<option value="${v}" ${student.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>
    <div class="form-actions"><button class="btn btn-primary" id="confirm-attendance" disabled>Kirim Absensi untuk Verifikasi</button></div></div>`;
  const selects = [...el.querySelectorAll('[data-attendance-student]')];
  const updateProgress = () => { const count = selects.filter((x) => x.value).length; $('#attendance-progress', el).textContent = `${count}/${selects.length} ditandai`; $('#confirm-attendance', el).disabled = count !== selects.length || count === 0; };
  selects.forEach((x) => x.addEventListener('change', updateProgress));
  $('#attendance-search', el).oninput = (e) => { const term = e.target.value.toLowerCase(); el.querySelectorAll('[data-student-row]').forEach((row) => { row.hidden = !row.dataset.studentRow.includes(term); }); };
  updateProgress();
  $('#confirm-attendance', el).onclick = (event) => withLoading(event.currentTarget, async () => {
    const ok = await confirmDialog({ title: 'Kirim absensi untuk verifikasi', message: `Anda akan mengirim status kehadiran ${students.length} siswa kepada Admin Sekolah. Data belum menjadi riwayat resmi murid sampai Admin menyetujuinya. Pastikan seluruh status benar.`, confirmText: 'Kirim ke Admin' });
    if (!ok) return;
    try {
      await api(`/academics/sessions/${sessionId}/confirm`, { method: 'POST', body: { records: selects.map((x) => ({ student_record_id: Number(x.dataset.attendanceStudent), status: x.value })) } });
      toast('Absensi berhasil dikirim. Status akan tampil pada dashboard murid setelah disetujui Admin Sekolah.');
      await teacherOverview(el);
    } catch (err) { toast(err.message, 'error'); }
  });
}



async function academicSetupPage(el) {
  const optionsRes = await api('/academics/setup-options');
  const d = optionsRes.data;
  const yearOptions = d.academicYears.map((y) => `<option value="${Number(y.id)}">${esc(y.name)}${y.is_active ? ' · Aktif' : ''}</option>`).join('');
  const classOptions = d.classes.map((c) => `<option value="${Number(c.id)}" data-program-id="${Number(c.program_id || 0)}">${esc(c.name)} · ${esc(c.program_title || c.study_program)} · Kelas ${esc(c.grade_level)}</option>`).join('');
  const programOptions = (d.programs || []).map((p) => `<option value="${Number(p.id)}">${esc(p.code)} · ${esc(p.title)}</option>`).join('');
  const subjectOptions = d.subjects.filter((s) => Number(s.is_active)).map((s) => `<option value="${Number(s.id)}">${esc(s.code)} · ${esc(s.name)}</option>`).join('');
  const teacherOptions = d.teachers.map((t) => `<option value="${Number(t.id)}">${esc(t.teacher_code || '—')} · ${esc(t.full_name)}</option>`).join('');
  const studentOptions = d.students.map((st) => `<option value="${Number(st.id)}" data-program-id="${Number(st.program_id || 0)}" data-class-id="${Number(st.class_id || 0)}">${esc(st.full_name)} · ${esc(st.student_number)}${st.program_title ? ` · ${esc(st.program_code)} ${esc(st.program_title)}` : ' · Jurusan belum ditetapkan'}${st.class_name ? ` · Kelas ${esc(st.class_name)}` : ' · Belum ditempatkan'}</option>`).join('');
  const assignmentOptions = d.assignments.map((a) => `<option value="${Number(a.id)}">${esc(a.class_name)} · ${esc(a.subject_name)} · ${esc(a.teacher_name)}</option>`).join('');
  const days = [['1','Senin'],['2','Selasa'],['3','Rabu'],['4','Kamis'],['5','Jumat'],['6','Sabtu']];
  const dayName = (n) => days.find(([v]) => Number(v) === Number(n))?.[1] || n;
  const programTable = (d.programs || []).length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Kode</th><th>Jurusan</th><th>Pendaftar</th><th>Siswa aktif</th><th>Kelas aktif</th></tr></thead><tbody>${d.programs.map((p) => `<tr><td class="mono">${esc(p.code)}</td><td>${esc(p.title)}</td><td>${Number(p.applicant_count || 0)}</td><td>${Number(p.student_count || 0)}</td><td>${Number(p.class_count || 0)}</td></tr>`).join('')}</tbody></table></div>` : empty('Master jurusan belum dibuat Superadmin.');
  const teacherTable = (d.teachers || []).length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Kode unik</th><th>Nama guru</th><th>Nomor identitas</th></tr></thead><tbody>${d.teachers.map((t) => `<tr><td class="mono">${esc(t.teacher_code || '—')}</td><td>${esc(t.full_name)}</td><td>${esc(t.employee_number || '—')}</td></tr>`).join('')}</tbody></table></div>` : empty('Master guru belum dibuat Superadmin.');
  const studentTable = (d.students || []).length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Nomor induk</th><th>Nama siswa</th><th>Jurusan</th><th>Tingkat / Kelas</th><th>Aksi</th></tr></thead><tbody>${d.students.map((st) => `<tr><td class="mono">${esc(st.student_number)}</td><td>${esc(st.full_name)}</td><td>${esc(st.program_code || '—')} · ${esc(st.program_title || 'Belum ditetapkan')}</td><td>${st.class_name ? `Kelas ${esc(st.grade_level)} · ${esc(st.class_name)}` : 'Belum ditempatkan'}</td><td><div class="row"><button type="button" class="btn btn-outline btn-sm" data-edit-student="${Number(st.id)}">Edit data</button><button type="button" class="btn btn-outline btn-sm" data-change-student-placement="${Number(st.id)}">Jurusan / kelas</button><button type="button" class="btn btn-danger btn-sm" data-student-status="${Number(st.id)}" data-to="inactive" data-label="${esc(`${st.student_number} · ${st.full_name}`)}" data-class="${esc(st.class_name || '')}">Nonaktifkan</button></div></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada siswa aktif yang sudah terintegrasi dari SPMB.');
  const inactive = d.inactiveStudents || [];
  const exitLabel = (x) => (!x ? 'Akun dinonaktifkan' : x.type === 'pindah' ? `Pindah ke ${x.destination_school}${x.destination_grade ? ` (kelas ${x.destination_grade})` : ''} · ${fmtDate(x.effective_on)}` : `Keluar sekolah · ${fmtDate(x.effective_on)}`);
  const inactiveStudentTable = inactive.length ? `<details class="mt" data-testid="inactive-students"><summary><strong>Murid nonaktif (${inactive.length})</strong> <span class="subtle">· tidak dapat login; data induk dan riwayat tetap tersimpan</span></summary><div class="table-wrap mt"><table class="data"><thead><tr><th>Nomor induk</th><th>Nama siswa</th><th>Jurusan</th><th>Keterangan</th><th>Dinonaktifkan</th><th>Aksi</th></tr></thead><tbody>${inactive.map((st) => `<tr><td class="mono">${esc(st.student_number)}</td><td>${esc(st.full_name)}</td><td>${esc(st.program_code || '—')} · ${esc(st.program_title || 'Belum ditetapkan')}</td><td>${esc(exitLabel(st.exit))}</td><td>${st.deactivated_at ? fmtDateTime(st.deactivated_at) : '—'}</td><td><button type="button" class="btn btn-outline btn-sm" data-student-status="${Number(st.id)}" data-to="active" data-label="${esc(`${st.student_number} · ${st.full_name}`)}" data-restore-class="${esc(st.restorable_class || '')}">Aktifkan kembali</button></td></tr>`).join('')}</tbody></table></div></details>` : '';
  const draftVersions = (d.rosterVersions || []).filter((v) => v.status === 'draft');
  const draftRosterHtml = draftVersions.length ? draftVersions.map((v) => {
    const rows = (d.draftSchedules || []).filter((x) => Number(x.roster_version_id) === Number(v.id));
    const table = rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Hari</th><th>Waktu</th><th>Kelas / Mapel</th><th>Guru</th><th>Ruang</th><th>Aksi</th></tr></thead><tbody>${rows.map((x) => `<tr><td>${dayName(x.day_of_week)}</td><td>${esc(String(x.starts_at).slice(0,5))}–${esc(String(x.ends_at).slice(0,5))}</td><td>${esc(x.class_name)} / ${esc(x.subject_name)}</td><td>${esc(x.teacher_name)}</td><td>${esc(x.room || '—')}</td><td><button class="btn btn-outline btn-sm" data-remove-schedule="${Number(x.id)}">Hapus dari draf</button></td></tr>`).join('')}</tbody></table></div>` : empty('Draf roster kosong. Tambahkan jadwal sebelum publikasi.');
    return `<div class="card mb"><div class="row between"><div><h3>Draf roster v${Number(v.version_no)} · ${esc(v.academic_year)}</h3><p class="subtle">${rows.length} slot jadwal. Versi aktif belum berubah.</p></div><button class="btn btn-primary" data-publish-roster="${Number(v.id)}" ${rows.length ? '' : 'disabled'}>Validasi & Publikasikan</button></div>${table}</div>`;
  }).join('') : empty('Belum ada draf perubahan roster. Saat Admin menambah jadwal, sistem akan membuat versi draf secara otomatis.');
  const publishedVersions = (d.rosterVersions || []).filter((v) => v.status === 'published');
  const rosterHistoryHtml = publishedVersions.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Tahun ajaran</th><th>Versi</th><th>Slot</th><th>Diterbitkan</th></tr></thead><tbody>${publishedVersions.map((v) => `<tr><td>${esc(v.academic_year)}</td><td>v${Number(v.version_no)}</td><td>${Number(v.schedule_count)}</td><td>${fmtDateTime(v.published_at)}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada roster yang diterbitkan.');
  el.innerHTML = `${dashHead('Data Akademik', 'Kelola data induk sekolah, penempatan siswa, penugasan guru, serta roster mingguan berversi. Jadwal baru menjadi aktif setelah draf divalidasi dan diterbitkan.')}
    <div class="grid g-2 mb">
      <form class="card" data-setup-form="year"><h3>Tahun Ajaran</h3><div class="field"><label>Nama tahun ajaran</label><input class="input" name="name" placeholder="2026/2027" pattern="[0-9]{4}/[0-9]{4}" required></div><div class="field"><label>Mulai</label><input class="input" name="starts_on" type="date" required></div><div class="field"><label>Selesai</label><input class="input" name="ends_on" type="date" required></div><label class="check"><input type="checkbox" name="is_active" checked> Jadikan tahun ajaran aktif</label><button class="btn btn-primary mt">Simpan Tahun Ajaran</button></form>
      <form class="card" data-setup-form="class"><h3>Tambah Kelas</h3><div class="field"><label>Tahun ajaran</label><select class="input" name="academic_year_id" required><option value="">Pilih tahun ajaran</option>${yearOptions}</select></div><div class="field"><label>Nama kelas</label><input class="input" name="name" placeholder="X TKJ 1" required maxlength="80"></div><div class="field"><label>Tingkat</label><select class="input" name="grade_level" required><option value="10">X</option><option value="11">XI</option><option value="12">XII</option></select></div><div class="field"><label>Jurusan</label><select class="input" name="program_id" required><option value="">Pilih jurusan</option>${programOptions}</select></div><button class="btn btn-primary mt" ${!d.academicYears.length ? 'disabled' : ''}>Tambah Kelas</button></form>
      <form class="card" data-setup-form="subject"><h3>Tambah Mata Pelajaran</h3><div class="field"><label>Kode</label><input class="input" name="code" required maxlength="30" placeholder="MTK-X"></div><div class="field"><label>Nama</label><input class="input" name="name" required maxlength="120"></div><div class="field"><label>Tingkat (opsional)</label><select class="input" name="grade_level"><option value="">Semua tingkat</option><option value="10">X</option><option value="11">XI</option><option value="12">XII</option></select></div><div class="field"><label>Jurusan (opsional untuk mapel umum)</label><select class="input" name="program_id"><option value="">Mapel umum</option>${programOptions}</select></div><button class="btn btn-primary mt">Tambah Mata Pelajaran</button></form>
      <form class="card" data-setup-form="enrollment"><h3>Penempatan / Pemindahan Siswa</h3><p class="subtle">Jurusan dan kelas selalu disimpan bersamaan. Riwayat penempatan lama dipertahankan.</p><div class="field"><label>Siswa aktif</label><select class="input" name="student_record_id" required><option value="">Pilih siswa</option>${studentOptions}</select></div><div class="field"><label>Jurusan</label><select class="input" name="program_id" required><option value="">Pilih jurusan</option>${programOptions}</select></div><div class="field"><label>Kelas tujuan</label><select class="input" name="class_id" required><option value="">Pilih kelas</option>${classOptions}</select></div><div class="field"><label>Tanggal mulai</label><input class="input" type="date" name="enrolled_on" required value="${new Date().toLocaleDateString('en-CA')}"></div><div class="field"><label>Alasan penempatan/perubahan</label><textarea class="input" name="reason" rows="3" minlength="5" required placeholder="Contoh: penempatan awal setelah aktivasi SPMB"></textarea></div><button class="btn btn-primary mt" ${!d.students.length || !d.classes.length ? 'disabled' : ''}>Simpan Penempatan</button></form>
      <form class="card" data-setup-form="assignment"><h3>Penugasan Mengajar</h3><div class="field"><label>Kelas</label><select class="input" name="class_id" required><option value="">Pilih kelas</option>${classOptions}</select></div><div class="field"><label>Mata pelajaran</label><select class="input" name="subject_id" required><option value="">Pilih mata pelajaran</option>${subjectOptions}</select></div><div class="field"><label>Guru</label><select class="input" name="teacher_record_id" required><option value="">Pilih guru aktif</option>${teacherOptions}</select></div><div class="field"><label>Jam pelajaran per minggu</label><input class="input" name="weekly_periods" type="number" min="1" max="48" value="1" required></div><button class="btn btn-primary mt" ${!d.classes.length || !d.subjects.length || !d.teachers.length ? 'disabled' : ''}>Buat Penugasan</button></form>
      <form class="card" data-setup-form="schedule"><h3>Susun Roster Mingguan</h3><p class="subtle">Jadwal masuk ke versi draf. Roster aktif tidak berubah sampai Admin menerbitkan versi baru.</p><div class="field"><label>Penugasan</label><select class="input" name="teaching_assignment_id" required><option value="">Pilih penugasan</option>${assignmentOptions}</select></div><div class="field"><label>Hari</label><select class="input" name="day_of_week" required>${days.map(([v,l]) => `<option value="${v}">${l}</option>`).join('')}</select></div><div class="grid g-2"><div class="field"><label>Mulai</label><input class="input" name="starts_at" type="time" required></div><div class="field"><label>Selesai</label><input class="input" name="ends_at" type="time" required></div></div><div class="field"><label>Ruang</label><input class="input" name="room" maxlength="60"></div><button class="btn btn-primary mt" ${!d.assignments.length ? 'disabled' : ''}>Tambah Jadwal</button></form>
    </div>
    <div class="grid g-3 mb"><div class="card"><h3>Master Jurusan dari Superadmin</h3>${programTable}</div><div class="card"><h3>Master Guru & Kode Unik</h3>${teacherTable}</div><div class="card"><h3>Ringkasan Siswa Aktif</h3><p class="subtle">Program diambil dari pilihan SPMB; kelas ditetapkan Admin. Pendaftar belum aktif tidak ditampilkan sebagai siswa aktif.</p>${studentTable}${inactiveStudentTable}</div></div>
    <div class="card mb"><div class="row between"><h3>Draf & Publikasi Roster Mingguan</h3><span class="subtle">Versi terbit tetap digunakan sampai versi baru disahkan.</span></div>${draftRosterHtml}</div>
    <div class="grid g-2 mb"><div class="card"><h3>Roster Aktif</h3>${rosterHistoryHtml}</div><div class="card"><h3>Kelas Terdaftar (${d.classes.length})</h3>${d.classes.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Kelas</th><th>Tingkat</th><th>Program</th><th>Wali Kelas</th></tr></thead><tbody>${d.classes.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.grade_level)}</td><td>${esc(c.program_title || c.study_program)}</td><td>${esc(c.homeroom_teacher || 'Belum ditetapkan')}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada kelas. Tambahkan tahun ajaran terlebih dahulu.')}</div>
    <div class="card"><h3>Jadwal Terdaftar (${d.schedules.length})</h3>${d.schedules.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Hari</th><th>Waktu</th><th>Kelas / Mapel</th><th>Guru</th><th>Ruang</th></tr></thead><tbody>${d.schedules.map((x) => `<tr><td>${dayName(x.day_of_week)}</td><td>${esc(String(x.starts_at).slice(0,5))}–${esc(String(x.ends_at).slice(0,5))}</td><td>${esc(x.class_name)} / ${esc(x.subject_name)}</td><td>${esc(x.teacher_name)}</td><td>${esc(x.room || '—')}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada jadwal pelajaran.')}</div></div>`;
  const reloadStudents = async () => academicSetupPage(el);
  // Nonaktifkan: akun saja, keluar sekolah, atau pindah sekolah (dua terakhir menutup penempatan kelas & mengisi Buku Induk).
  // Aktifkan kembali: bila penonaktifan terakhir menutup penempatan, kelas itu bisa dibuka lagi.
  el.querySelectorAll('[data-student-status]').forEach((button) => { button.onclick = () => {
    const id = Number(button.dataset.studentStatus);
    const send = async (body) => { const result = await api(`/academics/students/${id}/status`, { method: 'POST', body }); toast(result.message); await reloadStudents(); };
    const reasonField = { name: 'reason', label: 'Alasan (dicatat di log audit)', type: 'textarea', required: true, rows: 3 };
    if (button.dataset.to === 'active') {
      const restoreClass = button.dataset.restoreClass;
      const fields = [...(restoreClass ? [{ name: 'restore_placement', label: `Kembalikan ke kelas ${restoreClass} dan pulihkan catatan Buku Induk`, type: 'checkbox', full: true }] : []), reasonField];
      formDialog({ title: 'Aktifkan kembali murid?', submitText: 'Aktifkan kembali', fields, values: { restore_placement: !!restoreClass },
        intro: `<p class="subtle">${esc(button.dataset.label)} akan dapat login lagi dan kembali tampil di daftar murid aktif.${restoreClass ? '' : ' Tempatkan ke kelas lewat formulir penempatan bila perlu.'}</p>`,
        onSubmit: (v) => send({ active: true, reason: v.reason, restore_placement: !!v.restore_placement }) });
      return;
    }
    const currentClass = button.dataset.class;
    const fields = [
      { name: 'exit_type', label: 'Jenis', type: 'select', required: true, full: true, options: [
        { value: 'keluar', label: 'Keluar sekolah (penempatan kelas ditutup)' },
        { value: 'pindah', label: 'Pindah ke sekolah lain (penempatan kelas ditutup)' },
        { value: 'akun', label: 'Nonaktifkan akun saja (penempatan kelas tetap)' },
      ] },
      { name: 'effective_on', label: 'Tanggal keluar/pindah', type: 'date', required: true, max: new Date().toLocaleDateString('en-CA') },
      { name: 'destination_school', label: 'Sekolah tujuan', required: true },
      { name: 'destination_grade', label: 'Kelas di sekolah tujuan (opsional)' },
      reasonField,
    ];
    const dlg = formDialog({ title: 'Nonaktifkan murid?', submitText: 'Nonaktifkan', fields, values: { effective_on: new Date().toLocaleDateString('en-CA') },
      intro: `<p class="subtle">${esc(button.dataset.label)}${currentClass ? ` · kelas ${esc(currentClass)}` : ' · belum punya kelas aktif'}. Murid tidak akan dapat login dan semua sesinya diakhiri. Data induk, nilai, presensi, dan tagihan tetap tersimpan; murid dapat diaktifkan kembali.</p>`,
      onSubmit: (v) => {
        if (!v.exit_type) throw Object.assign(new Error('Pilih jenis penonaktifan.'), { details: [{ field: 'exit_type', message: 'Wajib dipilih.' }] });
        return send({ active: false, reason: v.reason, ...(v.exit_type === 'akun' ? {} : { exit: { type: v.exit_type, effective_on: v.effective_on, destination_school: v.destination_school, destination_grade: v.destination_grade } }) });
      } });
    const typeSelect = dlg.querySelector('[name="exit_type"]');
    const show = (name, visible) => { dlg.querySelector(`[name="${name}"]`).closest('.field').style.display = visible ? '' : 'none'; };
    const sync = () => { const t = typeSelect.value; show('effective_on', t === 'keluar' || t === 'pindah'); show('destination_school', t === 'pindah'); show('destination_grade', t === 'pindah'); };
    typeSelect.addEventListener('change', sync); sync();
  }; });
  el.querySelectorAll('[data-edit-student]').forEach((button) => { button.onclick = async () => {
    try {
      const id = Number(button.dataset.editStudent);
      const detail = (await api(`/academics/students/${id}/management`)).data;
      const fields = [
        { name: 'full_name', label: 'Nama lengkap', required: true },
        { name: 'nik', label: 'NIK (16 digit)', required: true },
        { name: 'nisn', label: 'NISN (10 digit, jika ada)' },
        { name: 'gender', label: 'Jenis kelamin', type: 'select', required: true, options: [{value:'L',label:'Laki-laki'},{value:'P',label:'Perempuan'}] },
        { name: 'birth_place', label: 'Tempat lahir' },
        { name: 'birth_date', label: 'Tanggal lahir', type: 'date', required: true },
        { name: 'religion', label: 'Agama' },
        { name: 'phone', label: 'Nomor kontak' },
        { name: 'address', label: 'Alamat lengkap', type: 'textarea', required: true, rows: 3 },
      ];
      formDialog({ title: `Edit data siswa · ${detail.student_number}`, intro: '<p class="subtle">Perubahan dicatat pada data induk dan profil SPMB sumber. Nomor induk tidak dapat diubah di formulir ini.</p>', fields, values: {
        full_name: detail.full_name || '', nik: detail.nik || '', nisn: detail.nisn || '', gender: detail.gender || '', birth_place: detail.birth_place || '',
        birth_date: String(detail.birth_date || '').slice(0,10), religion: detail.religion || '', phone: detail.applicant_phone || detail.account_phone || '', address: detail.address || '',
      }, onSubmit: async (values) => {
        const result = await api(`/academics/students/${id}/profile`, { method: 'PUT', body: values });
        toast(result.message); await reloadStudents();
      } });
    } catch (err) { toast(err.message, 'error'); }
  }; });
  el.querySelectorAll('[data-change-student-placement]').forEach((button) => { button.onclick = async () => {
    try {
      const id = Number(button.dataset.changeStudentPlacement);
      const detail = (await api(`/academics/students/${id}/management`)).data;
      const programs = (d.programs || []).filter((p) => Number(p.is_active));
      const classes = (d.classes || []).filter((c) => Number(c.is_active));
      if (!programs.length || !classes.length) { toast('Master jurusan dan kelas aktif harus tersedia terlebih dahulu.', 'error'); return; }
      const preferredProgram = Number(detail.program_id || detail.enrollment?.program_id || programs[0].id);
      const initialProgram = programs.some((p) => Number(p.id) === preferredProgram) ? preferredProgram : Number(programs[0].id);
      const classesFor = (programId) => classes.filter((c) => Number(c.program_id) === Number(programId));
      const fields = [
        { name: 'program_id', label: 'Jurusan aktif', type: 'select', required: true, options: programs.map((p) => ({ value: String(p.id), label: `${p.code} · ${p.title}` })) },
        { name: 'class_id', label: 'Kelas tujuan', type: 'select', required: true, options: classesFor(initialProgram).map((c) => ({ value: String(c.id), label: `${c.name} · Kelas ${c.grade_level} · ${c.academic_year || ''}` })) },
        { name: 'effective_on', label: 'Tanggal berlaku', type: 'date', required: true },
        { name: 'reason', label: 'Alasan perubahan', type: 'textarea', required: true, rows: 3 },
      ];
      const currentClass = Number(detail.enrollment?.class_id || 0);
      const preferredClass = classesFor(initialProgram).some((c) => Number(c.id) === currentClass) ? currentClass : Number(classesFor(initialProgram)[0]?.id || 0);
      const dlg = formDialog({ title: `Penempatan siswa · ${detail.student_number}`, intro: '<p class="subtle">Perubahan berlaku pada penempatan akademik. Pilihan jurusan pada formulir SPMB tetap tersimpan sebagai riwayat penerimaan. Wajib isi alasan dan tanggal efektif.</p>', fields, values: {
        program_id: String(initialProgram), class_id: String(preferredClass), effective_on: new Date().toLocaleDateString('en-CA'), reason: '',
      }, onSubmit: async (values) => {
        const result = await api(`/academics/students/${id}/program-class`, { method: 'PUT', body: values });
        toast(result.message); await reloadStudents();
      } });
      const programSelect = dlg.querySelector('[name="program_id"]');
      const classSelect = dlg.querySelector('[name="class_id"]');
      const refreshClassOptions = (preferred = '') => {
        const choices = classesFor(programSelect.value);
        classSelect.innerHTML = `<option value="">— Pilih kelas —</option>${choices.map((c) => `<option value="${Number(c.id)}">${esc(c.name)} · Kelas ${esc(c.grade_level)} · ${esc(c.academic_year || '')}</option>`).join('')}`;
        const selected = choices.some((c) => String(c.id) === String(preferred)) ? String(preferred) : String(choices[0]?.id || '');
        classSelect.value = selected;
        if (!choices.length) classSelect.setCustomValidity('Belum ada kelas aktif pada jurusan ini.'); else classSelect.setCustomValidity('');
      };
      refreshClassOptions(preferredClass);
      programSelect.addEventListener('change', () => refreshClassOptions(''));
    } catch (err) { toast(err.message, 'error'); }
  }; });
  el.querySelectorAll('[data-publish-roster]').forEach((button) => { button.onclick = async () => {
    if (!(await confirmDialog({ title: 'Publikasikan roster mingguan?', message: 'Roster draf akan dicek ulang untuk konflik guru, kelas, dan ruang. Setelah diterbitkan, versi baru menjadi acuan jadwal guru, siswa, absensi, dan rekap honor. Versi sebelumnya tetap tersimpan sebagai histori.' }))) return;
    withLoading(button, async () => { try { const r = await api(`/academics/rosters/${button.dataset.publishRoster}/publish`, { method: 'POST', body: {} }); toast(r.message); await academicSetupPage(el); } catch (err) { toast(err.message, 'error'); } });
  }; });
  el.querySelectorAll('[data-remove-schedule]').forEach((button) => { button.onclick = async () => {
    if (!(await confirmDialog({ title: 'Hapus slot dari draf?', message: 'Hanya slot pada draf yang dihapus. Roster aktif dan versi lama tidak berubah.', danger: true }))) return;
    withLoading(button, async () => { try { const r = await api(`/academics/schedules/${button.dataset.removeSchedule}`, { method: 'DELETE' }); toast(r.message); await academicSetupPage(el); } catch (err) { toast(err.message, 'error'); } });
  }; });
  el.querySelectorAll('[data-setup-form="enrollment"]').forEach((form) => {
    const studentSelect = form.elements.student_record_id;
    const programSelect = form.elements.program_id;
    const classSelect = form.elements.class_id;
    const syncClasses = (preferred = '') => {
      const pid = Number(programSelect.value || 0);
      const choices = [...classSelect.options].filter((opt) => opt.value && Number(opt.dataset.programId || 0) === pid);
      [...classSelect.options].forEach((opt) => { if (opt.value) { const show = Number(opt.dataset.programId || 0) === pid; opt.hidden = !show; opt.disabled = !show; } });
      const match = choices.find((opt) => opt.value === String(preferred));
      classSelect.value = match ? match.value : (choices[0]?.value || '');
    };
    studentSelect.addEventListener('change', () => {
      const opt = studentSelect.selectedOptions[0];
      const pid = Number(opt?.dataset.programId || 0);
      if (pid && [...programSelect.options].some((x) => Number(x.value) === pid)) programSelect.value = String(pid);
      else programSelect.value = '';
      syncClasses(opt?.dataset.classId || '');
    });
    programSelect.addEventListener('change', () => syncClasses(''));
    syncClasses('');
  });
  el.querySelectorAll('[data-setup-form]').forEach((form) => { form.onsubmit = (e) => { e.preventDefault(); withLoading(e.submitter, async () => {
    const type = form.dataset.setupForm; const get = (name) => form.elements[name]?.value || '';
    let path = ''; let body = {}; let method = 'POST';
    if (type === 'year') { path = '/academics/academic-years'; body = { name: get('name'), starts_on: get('starts_on'), ends_on: get('ends_on'), is_active: form.elements.is_active.checked }; }
    if (type === 'class') { path = '/academics/classes'; body = { academic_year_id: get('academic_year_id'), name: get('name'), grade_level: get('grade_level'), program_id: get('program_id') }; }
    if (type === 'subject') { path = '/academics/subjects'; body = { code: get('code'), name: get('name'), grade_level: get('grade_level'), program_id: get('program_id') }; }
    if (type === 'enrollment') { path = `/academics/students/${Number(get('student_record_id'))}/program-class`; method = 'PUT'; body = { program_id: get('program_id'), class_id: get('class_id'), effective_on: get('enrolled_on'), reason: get('reason') }; }
    if (type === 'assignment') { path = '/academics/assignments'; body = { class_id: get('class_id'), subject_id: get('subject_id'), teacher_record_id: get('teacher_record_id'), weekly_periods: get('weekly_periods') }; }
    if (type === 'schedule') { path = '/academics/schedules'; body = { teaching_assignment_id: get('teaching_assignment_id'), day_of_week: get('day_of_week'), starts_at: get('starts_at'), ends_at: get('ends_at'), room: get('room') }; }
    try { const result = await api(path, { method, body }); toast(result.message); await academicSetupPage(el); }
    catch (err) { toast(err.message, 'error'); }
  }); } });
}

async function homeroomPage(el) {
  const [optionsRes, historyRes] = await Promise.all([api('/academics/setup-options'), api('/academics/homeroom')]);
  const { classes, teachers, programs = [] } = optionsRes.data; const history = historyRes.data;
  const activeByClass = new Map();
  const todayJakarta = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  for (const h of history) if ((!h.ends_on || String(h.ends_on).startsWith('0000-00-00')) && String(h.starts_on).slice(0,10) <= todayJakarta) activeByClass.set(Number(h.class_id), h);
  const groups = new Map();
  for (const c of classes.filter((x) => Number(x.is_active))) {
    const key = c.program_id == null ? 'unassigned' : String(c.program_id);
    if (!groups.has(key)) groups.set(key, { program_id: c.program_id, code: c.program_code || 'Belum dipetakan', title: c.program_title || 'Jurusan belum dipetakan', classes: [] });
    groups.get(key).classes.push(c);
  }
  for (const p of programs) if (Number(p.is_active) && !groups.has(String(p.id))) groups.set(String(p.id), { program_id: p.id, code: p.code, title: p.title, classes: [] });
  const teacherOptions = (currentId) => `<option value="">Belum ditetapkan</option>${teachers.map((t) => `<option value="${Number(t.id)}" ${Number(t.id)===Number(currentId)?'selected':''}>${esc(t.teacher_code || '—')} · ${esc(t.full_name)}</option>`).join('')}`;
  const classCard = (c) => {
    const assignment = activeByClass.get(Number(c.id));
    const year = c.academic_year || 'Tahun ajaran belum ditentukan';
    return `<div class="homeroom-class-row" data-class-card="${Number(c.id)}"><div class="homeroom-class-info"><strong>${esc(c.name)}</strong><span class="subtle">Kelas ${esc(c.grade_level)} · ${esc(year)} · ${Number(c.active_student_count||0)} siswa aktif</span><span class="subtle">Wali kelas saat ini: ${esc(assignment?.teacher_name || c.homeroom_teacher || 'Belum ditetapkan')}</span></div><form class="homeroom-inline-form" data-homeroom-class="${Number(c.id)}"><div class="field"><label>Guru wali kelas</label><select class="input" name="teacher_record_id" required>${teacherOptions(assignment?.teacher_record_id)}</select></div><div class="field"><label>Berlaku mulai</label><input class="input" name="starts_on" type="date" required value="${new Date().toLocaleDateString('en-CA')}" /></div><button class="btn btn-primary btn-sm" ${!teachers.length?'disabled':''}>Simpan</button></form></div>`;
  };
  const cards = [...groups.values()].sort((a,b)=>a.title.localeCompare(b.title,'id')).map((g)=>`<details class="program-class-card" open><summary><span><strong>${esc(g.code)} · ${esc(g.title)}</strong><small>${g.classes.length} kelas · ${g.classes.reduce((n,c)=>n+Number(c.active_student_count||0),0)} siswa aktif</small></span><span class="subtle">Kelola kelas ${icon('chevron-down')}</span></summary><div class="program-class-body">${g.classes.length ? g.classes.sort((a,b)=>Number(a.grade_level)-Number(b.grade_level)||a.name.localeCompare(b.name,'id')).map(classCard).join('') : `<div class="empty-state">Belum ada kelas pada jurusan ini. Buat kelas di menu Data Akademik.</div>`}</div></details>`).join('');
  el.innerHTML = `${dashHead('Jurusan, Kelas & Wali Kelas', 'Buka jurusan untuk melihat kelas X, XI, dan XII. Pilih guru dari master yang dibuat Superadmin; penugasan berlaku pada kelas dan periode terkait, bukan sebagai role terpisah.')}
    ${cards ? `<div class="program-class-groups">${cards}</div>` : `<div class="card">${empty('Master jurusan belum tersedia. Minta Superadmin menambahkan jurusan terlebih dahulu.')}</div>`}
    <div class="card mt"><h3>Histori penugasan wali kelas</h3><p class="subtle">Pergantian wali kelas menyimpan rentang waktu dan pencatatnya. Histori lama tidak dihapus.</p>${history.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Jurusan / Kelas</th><th>Guru</th><th>Mulai</th><th>Sampai</th><th>Ditugaskan oleh</th></tr></thead><tbody>${history.map((h) => `<tr><td>${esc(h.class_name)}</td><td>${esc(h.teacher_name)}</td><td>${fmtDate(h.starts_on)}</td><td>${h.ends_on ? fmtDate(h.ends_on) : 'Aktif'}</td><td>${esc(h.assigned_by_name)}</td></tr>`).join('')}</tbody></table></div>` : empty('Riwayat wali kelas belum tersedia.')}</div>`;
  el.querySelectorAll('[data-homeroom-class]').forEach((form) => {
    form.onsubmit = (e) => { e.preventDefault(); withLoading(form.querySelector('button'), async () => {
      const values = new FormData(form);
      try {
        const result = await api('/academics/homeroom', { method: 'POST', body: { class_id: form.dataset.homeroomClass, teacher_record_id: values.get('teacher_record_id'), starts_on: values.get('starts_on') } });
        toast(result.message); await homeroomPage(el);
      } catch (err) { toast(err.message, 'error'); }
    }); };
  });
}

async function attendanceReviewPage(el) {
  const r=(await api('/academics/attendance/review-queue')).data;
  const actions=(type,id,oldNotes='')=>`<div class="row"><button class="btn btn-primary btn-sm" data-approve="${esc(type)}:${Number(id)}">Setujui</button><button class="btn btn-outline btn-sm" data-return="${esc(type)}:${Number(id)}">Kembalikan</button></div>${oldNotes?`<div class="subtle">Catatan sebelumnya: ${esc(oldNotes)}</div>`:''}`;
  const studentRows=r.studentSessions.map(x=>`<tr><td>${fmtDateTime(x.starts_at)}</td><td>${esc(x.class_name||'—')} · ${esc(x.subject_name||'—')}</td><td>${esc(x.teacher_name||'—')}</td><td>${x.marked_count}/${x.roster_count}</td><td>${badge('approval',x.review_status==='returned'?'rejected':'submitted')}</td><td><button class="btn btn-outline btn-sm" data-student-review-detail="${Number(x.id)}">Rincian</button> ${actions('student-session',x.id,x.review_notes)}</td></tr>`).join('');
  const teacherRows=r.teacherSessions.map(x=>`<tr><td>${fmtDateTime(x.recorded_at)}</td><td>${esc(x.teacher_name)}</td><td>${esc(x.class_name||'—')} · ${esc(x.subject_name||'—')}</td><td>${esc(x.status)} · ${esc(x.source)}</td><td>${badge('approval',x.review_status==='returned'?'rejected':'submitted')}</td><td>${actions('teacher-session',x.id,x.review_notes||x.notes)}</td></tr>`).join('');
  el.innerHTML=`${dashHead('Persetujuan Absensi','Absensi yang dikirim guru belum menjadi catatan resmi sampai Admin memeriksa dan menyetujuinya. Pengembalian wajib menyertakan alasan.')}
    <div class="grid g-3 mb">${stat('users','Sesi absensi siswa',r.studentSessions.length,'review-student-count')}${stat('clipboard-check','Absensi mengajar',r.teacherSessions.length,'review-teacher-count')}</div>
    <div class="card mb"><h3>Absensi Siswa per Sesi</h3><p class="subtle">Persetujuan dilakukan setelah guru mengirim seluruh roster. Sesi yang belum lengkap tidak muncul sebagai siap terbit.</p><div class="table-wrap"><table class="data"><thead><tr><th>Waktu</th><th>Kelas / Mapel</th><th>Guru</th><th>Roster</th><th>Status</th><th>Rincian / Aksi</th></tr></thead><tbody>${studentRows||`<tr><td colspan="6">${empty('Tidak ada absensi siswa yang menunggu review.')}</td></tr>`}</tbody></table></div></div>
    <div class="card mb"><h3>Absensi Mengajar per Sesi</h3><div class="table-wrap"><table class="data"><thead><tr><th>Waktu catat</th><th>Guru</th><th>Kelas / Mapel</th><th>Status & sumber</th><th>Review</th><th>Aksi</th></tr></thead><tbody>${teacherRows||`<tr><td colspan="6">${empty('Tidak ada catatan absensi mengajar yang menunggu review.')}</td></tr>`}</tbody></table></div></div>
`;
  el.querySelectorAll('[data-student-review-detail]').forEach(b=>b.onclick=()=>openStudentReviewDetail(el,Number(b.dataset.studentReviewDetail)));
  el.querySelectorAll('[data-approve]').forEach(b=>b.onclick=()=>reviewAttendanceAction(el,b.dataset.approve,'approved'));
  el.querySelectorAll('[data-return]').forEach(b=>b.onclick=()=>reviewAttendanceAction(el,b.dataset.return,'returned'));
}
async function openStudentReviewDetail(el, sessionId) {
  try {
    const r=await api(`/academics/sessions/${sessionId}/roster`); const students=r.data.students;
    const labels={present:'Hadir',late:'Terlambat',sick:'Sakit',permission:'Izin',absent:'Alpa'};
    el.innerHTML=`${dashHead('Rincian Presensi Murid','Pemeriksaan per pertemuan sebelum Admin Sekolah menyetujui hasil penginputan guru.', '<a class="btn btn-outline" href="/dashboard/persetujuan-absen">Kembali ke antrean</a>')}<div class="card"><div class="row between"><h3>Daftar murid</h3><span class="badge">${students.length} murid</span></div><div class="table-wrap"><table class="data"><thead><tr><th>No.</th><th>Nama</th><th>Nomor Induk</th><th>Status</th></tr></thead><tbody>${students.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.full_name)}</td><td>${esc(x.student_number||'—')}</td><td>${esc(labels[x.status]||'Belum diisi')}</td></tr>`).join('')}</tbody></table></div></div>`;
  } catch(err) { toast(err.message,'error'); await attendanceReviewPage(el); }
}

async function reviewAttendanceAction(el,key,decision){
  const [type,id]=key.split(':');
  const result=await confirmDialog({title:decision==='approved'?'Setujui absensi?':'Kembalikan absensi?',message:decision==='approved'?'Status ini menjadi catatan absensi resmi dan dapat ditampilkan pada dashboard siswa jika berupa absensi siswa.':'Catatan dikembalikan kepada proses terkait. Wajib berikan alasan agar petugas mengetahui yang harus diperbaiki.',confirmText:decision==='approved'?'Setujui':'Kembalikan',danger:decision==='returned',notes:decision==='returned'?'Alasan pengembalian':'Catatan (opsional)',notesRequired:decision==='returned'});
  if(!result)return;
  try{const response=await api(`/academics/attendance/review/${type}/${id}`,{method:'POST',body:{decision,notes:result.notes||''}});toast(response.message);await attendanceReviewPage(el);}catch(e){toast(e.message,'error');}
}

async function teacherAttendanceAdminPage(el) {
  const today = new Date().toLocaleDateString('en-CA');
  const [daily, summary] = await Promise.all([
    api(`/academics/teacher-attendance?date=${today}`),
    api(`/payroll/attendance-summary?from=${today.slice(0,8)}01&to=${today}`),
  ]);
  const rows = daily.data;
  const statusOptions = [['present','Hadir'],['absent','Tidak hadir'],['permission','Izin'],['sick','Sakit'],['pending','Belum dikonfirmasi']];
  const sourceOptions = [['physical_verification','Verifikasi fisik'],['manual_admin','Pencatatan manual petugas'],['assignment','Berdasarkan penugasan']];
  el.innerHTML = `${dashHead('Rekap & Koreksi Kehadiran Guru', 'Rekap biometrik yang sudah dikirim guru. Perubahan manual hanya digunakan sebagai prosedur koreksi/pengecualian dan wajib memiliki alasan.')}
    <div class="card mb"><div class="row between wrap"><div><h3>${icon('wallet')} Rekap JP & honor bulan ini</h3><p class="subtle">${fmtDate(summary.period.from)} – ${fmtDate(summary.period.to)} · dihitung otomatis dari presensi harian dan foto kegiatan yang disetujui</p></div><a class="btn btn-outline btn-sm" href="/dashboard/honor">Kelola honor</a></div>
      ${summary.data.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Guru</th><th class="num">JP terjadwal</th><th class="num">JP disetujui</th><th class="num">Menunggu</th><th class="num">Potongan</th><th class="num">JP dibayar</th><th class="num">Honor</th></tr></thead><tbody>${summary.data.map((r) => `<tr><td>${esc(r.full_name)}</td><td class="num">${r.scheduled_jp}</td><td class="num">${r.approved_jp}</td><td class="num">${r.pending_jp}</td><td class="num">${r.deduction_jp}</td><td class="num"><strong>${r.payable_jp}</strong></td><td class="num mono">Rp${Math.round(r.amount).toLocaleString('id-ID')}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada honor harian pada bulan ini.')}
      <p class="subtle mt">Koreksi kehadiran harian dilakukan di menu Presensi Harian Guru; koreksi per pertemuan dapat dilakukan di bawah.</p></div>
    <div class="card"><h3>Sesi Pembelajaran Hari Ini</h3><p class="muted">${esc(daily.note)}</p>
      ${rows.length ? `<div class="grid g-2">${rows.map((r) => `<form class="card teacher-attendance-form" data-session="${Number(r.session_id || 0)}" data-schedule="${Number(r.schedule_id)}"><h4>${esc(r.teacher_name)}</h4><p>${esc(r.subject_name)} · ${esc(r.class_name)} · ${esc(String(r.starts_at).slice(11,16))}–${esc(String(r.ends_at).slice(11,16))}</p><p class="subtle">Absensi siswa: ${r.student_attendance_confirmed ? 'sudah dikonfirmasi' : 'belum dikonfirmasi'}; ini bukan bukti kehadiran fisik guru.</p>
        <div class="field"><label>Status guru</label><select class="input" name="status" required><option value="">— Pilih status —</option>${statusOptions.map(([v,l]) => `<option value="${v}" ${r.teacher_status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label>Sumber pencatatan</label><select class="input" name="source" required><option value="">— Pilih sumber —</option>${sourceOptions.map(([v,l]) => `<option value="${v}" ${r.attendance_source === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label>Catatan / alasan koreksi</label><input class="input" name="notes" maxlength="500" value="${esc(r.notes || '')}" placeholder="Keterangan verifikasi"></div>
        <button class="btn btn-primary mt">${r.teacher_status ? 'Simpan Koreksi' : 'Catat Kehadiran'}</button>${r.session_id && r.student_attendance_confirmed ? `<button type="button" class="btn btn-outline mt" data-correct-session="${Number(r.session_id)}">Koreksi Absensi Siswa</button>` : ''}</form>`).join('')}</div>` : empty('Belum ada sesi absensi yang dibuat untuk hari ini. Kehadiran guru tidak akan otomatis diisi.')}</div>`;
  el.querySelectorAll('.teacher-attendance-form').forEach((form) => { form.onsubmit = (e) => { e.preventDefault(); withLoading(e.submitter, async () => {
    const body = { status: form.elements.status.value, source: form.elements.source.value, notes: form.elements.notes.value };
    try {
      let sessionId = Number(form.dataset.session);
      if (!sessionId) sessionId = Number((await api('/academics/teacher-attendance/ensure-session', { method: 'POST', body: { schedule_id: Number(form.dataset.schedule), date: today } })).data.id);
      if (rows.find((r) => String(r.session_id) === String(sessionId))?.teacher_status) body.correction_reason = form.elements.notes.value;
      const r = await api(`/academics/teacher-attendance/${sessionId}`, { method: 'POST', body }); toast(r.message); await teacherAttendanceAdminPage(el);
    }
    catch (err) { toast(err.message, 'error'); }
  }); } });  el.querySelectorAll('[data-correct-session]').forEach((button) => { button.onclick = () => openStudentAttendanceCorrections(el, Number(button.dataset.correctSession)); });
}

async function openStudentAttendanceCorrections(el, sessionId) {
  const r = await api(`/academics/sessions/${sessionId}/roster`); const students = r.data.students;
  const opts = [['present','Hadir'],['late','Terlambat'],['permission','Izin'],['sick','Sakit'],['absent','Alpa']];
  el.innerHTML = `${dashHead('Koreksi Absensi Siswa', 'Koreksi hanya untuk petugas berwenang. Setiap perubahan memerlukan alasan dan tercatat dalam audit log.', '<a class="btn btn-outline" href="/dashboard/kehadiran-guru">Kembali</a>')}<div class="card"><div class="table-wrap"><table class="data"><thead><tr><th>Nama</th><th>Status saat ini</th><th>Status baru</th><th>Aksi</th></tr></thead><tbody>${students.map((st) => `<tr><td>${esc(st.full_name)}</td><td>${esc(({present:'Hadir',late:'Terlambat',permission:'Izin',sick:'Sakit',absent:'Alpa'})[st.status] || st.status || 'Belum ada')}</td><td><select class="input" data-correct-status="${Number(st.student_record_id)}">${opts.map(([v,l]) => `<option value="${v}" ${st.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td><td><button class="btn btn-outline btn-sm" data-save-correction="${Number(st.student_record_id)}" ${!st.status ? 'disabled' : ''}>Simpan Koreksi</button></td></tr>`).join('')}</tbody></table></div></div>`;
  el.querySelectorAll('[data-save-correction]').forEach((button) => { button.onclick = () => withLoading(button, async () => {
    const studentId = Number(button.dataset.saveCorrection); const status = el.querySelector(`[data-correct-status="${studentId}"]`).value;
    const confirmed = await confirmDialog({ title: 'Koreksi absensi', message: 'Pastikan koreksi sesuai bukti dan prosedur sekolah. Perubahan akan masuk audit log.', confirmText: 'Simpan Koreksi', notes: 'Alasan koreksi', notesRequired: true });
    if (!confirmed) return;
    try { const saved = await api(`/academics/sessions/${sessionId}/correction`, { method: 'PUT', body: { student_record_id: studentId, status, reason: confirmed.notes } }); toast(saved.message); await openStudentAttendanceCorrections(el, sessionId); }
    catch (err) { toast(err.message, 'error'); }
  }); });
}

export const NOTIF_CATEGORY = { nilai: ['Nilai', 'file-check'], presensi: ['Presensi', 'calendar-check'], pkl: ['PKL', 'briefcase-business'], spmb: ['SPMB', 'user-plus'], honor: ['Honor', 'wallet'], akademik: ['Akademik', 'school'], administrasi: ['Administrasi', 'folder'], keuangan: ['Keuangan', 'receipt'], sarpras: ['Sarana & Prasarana', 'wrench'], pembinaan: ['Pembinaan Siswa', 'heart-handshake'], akun: ['Akun & Keamanan', 'shield-check'], umum: ['Umum', 'bell'] };
const WS_LABEL = { operator: 'Operator', tu: 'Tata Usaha', admin_ppdb: 'Admin SPMB' };
export const notifList = (rows) => (rows.length ? rows.map((n) => `<div class="mb" data-testid="notification-item"><strong>${n.is_read ? '' : '• '}${esc(n.title)}</strong><div class="muted">${esc(n.message)}</div><div class="subtle">${fmtDateTime(n.created_at)}</div></div>`).join('') : empty('Belum ada notifikasi.', 'bell-off'));

async function notificationsPage(el) {
  let filter = 'all'; let category = '';
  const load = async () => {
    const r = await api(`/notifications?limit=100${filter === 'unread' ? '&filter=unread' : ''}${category ? `&category=${category}` : ''}`);
    const cats = r.meta.categories || [];
    el.innerHTML = `${dashHead('Notifikasi', `${r.meta.unread} belum dibaca. Setiap notifikasi membawa tombol aksi menuju halaman tindak lanjut.`, `<button class="btn btn-outline" id="read-all" data-testid="notifications-read-all-btn" ${r.meta.unread ? '' : 'disabled'}>${icon('check-check')} Tandai semua dibaca</button>`)}
      <div class="row between wrap mb"><div class="segmented"><button data-f="all" class="${filter === 'all' ? 'active' : ''}">Semua</button><button data-f="unread" class="${filter === 'unread' ? 'active' : ''}">Belum dibaca</button></div>
      <div class="chips"><button class="chip-btn ${category ? '' : 'active'}" data-c="">Semua kategori</button>${cats.map((c) => `<button class="chip-btn ${category === c.category ? 'active' : ''}" data-c="${esc(c.category)}">${icon((NOTIF_CATEGORY[c.category] || NOTIF_CATEGORY.umum)[1])} ${esc((NOTIF_CATEGORY[c.category] || [c.category])[0])}${c.unread ? ` <b>${c.unread}</b>` : ''}</button>`).join('')}</div></div>
      <div class="notif-list" data-testid="notifications-table">${r.data.length ? r.data.map((n) => { const [cl, ic] = NOTIF_CATEGORY[n.category] || NOTIF_CATEGORY.umum; return `<article class="notif-item ${n.is_read ? '' : 'is-unread'}"><span class="notif-ic">${icon(ic)}</span><div class="notif-body"><div class="notif-meta"><span>${esc(cl)}</span>${n.workspace_code ? `<span class="ws-tag">${icon('briefcase')} ${esc(WS_LABEL[n.workspace_code] || n.workspace_code)}</span>` : ''}<span>${fmtDateTime(n.created_at)}</span></div><strong>${esc(n.title)}</strong><p>${esc(n.message)}</p>
        <div class="row wrap">${n.link ? `<button class="btn btn-primary btn-sm" data-go="${Number(n.id)}" data-link="${esc(n.link)}">${esc(n.action_label || 'Buka')} ${icon('arrow-right')}</button>` : ''}${n.is_read ? '' : `<button class="btn btn-ghost btn-sm" data-read="${Number(n.id)}">${icon('check')} Tandai dibaca</button>`}</div></div></article>`; }).join('') : empty(filter === 'unread' ? 'Tidak ada notifikasi yang belum dibaca.' : 'Belum ada notifikasi.', 'bell-off')}</div>`;
    el.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { filter = b.dataset.f; load(); }; });
    el.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { category = b.dataset.c; load(); }; });
    el.querySelectorAll('[data-read]').forEach((b) => { b.onclick = () => withLoading(b, async () => { await api(`/notifications/${b.dataset.read}/read`, { method: 'POST' }); await refreshUnread(); load(); }); });
    el.querySelectorAll('[data-go]').forEach((b) => { b.onclick = async () => { await api(`/notifications/${b.dataset.go}/read`, { method: 'POST' }).catch(() => {}); await refreshUnread(); navigate(b.dataset.link); }; });
    const ra = $('#read-all', el); if (ra) ra.onclick = (e) => withLoading(e.currentTarget, async () => { await api('/notifications/read-all', { method: 'POST' }); await refreshUnread(); toast('Semua notifikasi ditandai dibaca.'); load(); });
    icons();
  };
  await load();
}

async function accountPage(el) {
  const u = state.user;
  const pf = [{ name: 'full_name', label: 'Nama lengkap', required: true }, { name: 'phone', label: 'Nomor telepon' }];
  const pw = [{ name: 'current_password', label: 'Kata sandi saat ini', type: 'password', required: true, autocomplete: 'current-password' }, { name: 'new_password', label: 'Kata sandi baru', type: 'password', required: true, help: 'Minimal 8 karakter, kombinasi huruf dan angka.', autocomplete: 'new-password' }];
  el.innerHTML = `${dashHead('Pengaturan Akun', u.must_change_password ? 'Sandi sementara wajib diganti sebelum fitur lain dapat digunakan.' : 'Role akun ditetapkan oleh sekolah dan tidak dapat diubah sendiri.')}
    ${u.must_change_password ? '<div class="notice warn mb">Akun ini baru dibuat oleh administrator. Tetapkan sandi pribadi sebelum melanjutkan.</div>' : ''}
    <div class="grid ${u.must_change_password ? 'g-1' : 'g-2'}">${u.must_change_password ? '' : `<form class="card" id="pf" novalidate data-testid="account-profile-form"><h3>Profil akun</h3><dl class="kv mb"><dt>Email</dt><dd>${esc(u.email)}</dd><dt>Peran</dt><dd>${esc(displayRole(u))}</dd></dl>${formFields(pf, u)}<div class="form-actions"><button class="btn btn-primary" data-testid="account-profile-save-btn">Simpan</button></div></form>`}
    <form class="card" id="pw" novalidate data-testid="account-password-form"><h3>Ganti kata sandi</h3>${formFields(pw)}<div class="form-actions"><button class="btn btn-primary" data-testid="account-password-save-btn">Ganti Kata Sandi</button></div></form></div>`;
  attachPasswordToggles(el);
  const bind = (id, fields, path, done) => {
    const f = $(id, el);
    f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('button[data-testid$="save-btn"]'), async () => { try { const r = await api(path, { method: 'PUT', body: readForm(f, fields) }); toast(r.message); await loadMe(); done(f); } catch (err) { showErrors(f, err); } }); };
  };
  if (!u.must_change_password) bind('#pf', pf, '/auth/profile', () => rerender());
  bind('#pw', pw, '/auth/password', (f) => { f.reset(); rerender(); });
}

export { stat };
