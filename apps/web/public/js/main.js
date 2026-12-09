import { api, state, loadMe } from './api.js';
import { esc, icon, icons, $, $$, toast, fmtDateTime, applyChartTheme } from './ui.js';
import * as motion from './motion.js';
import * as company from './pages/company.js';
import * as ppdb from './pages/ppdb.js';
import * as auth from './pages/auth.js';
import { renderDashboard, dashShellReusable } from './pages/dashboard.js';

// Sub-fitur tiap fitur utama dikelompokkan dalam satu menu (drawer) agar mudah dijangkau di ponsel,
// tanpa bilah tab yang digulir ke samping. Format tautan: [href, label, ikon, keterangan singkat].
const COMPANY_MENU = [
  ['Tentang Sekolah', [
    ['/', 'Beranda', 'house', 'Sorotan & ringkasan sekolah'], ['/identitas', 'Identitas Sekolah', 'landmark', 'Profil, sejarah, dan data resmi'],
    ['/visi-misi', 'Visi & Misi', 'target', 'Arah dan tujuan pendidikan'], ['/guru-staf', 'Kepala Sekolah / Guru', 'users', 'Pimpinan, pendidik, dan staf'],
    ['/yayasan', 'Yayasan', 'building-2', 'Yayasan Perguruan Nila Harapan']]],
  ['Akademik & Kesiswaan', [
    ['/program-keahlian', 'Program Keahlian', 'graduation-cap', 'Jurusan dan kompetensi'], ['/ekstrakurikuler', 'Ekstrakurikuler', 'medal', 'Pengembangan minat & bakat'],
    ['/prestasi', 'Prestasi', 'award', 'Capaian murid dan sekolah'], ['/fasilitas', 'Fasilitas', 'building', 'Sarana dan prasarana']]],
  ['Informasi & Media', [
    ['/berita', 'Berita & Artikel', 'newspaper', 'Kabar terbaru sekolah'], ['/pengumuman', 'Pengumuman', 'megaphone', 'Informasi resmi untuk umum'],
    ['/kegiatan', 'Kegiatan', 'calendar-days', 'Agenda dan acara sekolah'], ['/galeri', 'Galeri', 'images', 'Dokumentasi foto kegiatan']]],
  ['Hubungi Kami', [['/kontak', 'Kontak', 'phone', 'Telepon, email, dan media sosial'], ['/lokasi', 'Lokasi', 'map-pin', 'Peta dan petunjuk arah']]],
];
const SPMB_MENU = [
  ['Informasi Pendaftaran', [
    ['/spmb', 'Beranda SPMB', 'house', 'Ringkasan & statistik penerimaan'], ['/spmb/informasi', 'Informasi SPMB', 'info', 'Ketentuan umum penerimaan'],
    ['/spmb/jalur', 'Jalur Pendaftaran', 'git-branch', 'Pilihan jalur seleksi'], ['/spmb/persyaratan', 'Persyaratan', 'file-check', 'Dokumen yang perlu disiapkan'],
    ['/spmb/jadwal', 'Jadwal', 'calendar-days', 'Tahapan dan tanggal penting'], ['/spmb/kuota', 'Kuota Penerimaan', 'users', 'Daya tampung per program'], ['/spmb/statistik', 'Statistik Penerimaan', 'bar-chart-3', 'Murid diterima per tahun']]],
  ['Proses & Bantuan', [
    ['/spmb/alur', 'Alur Pendaftaran', 'route', 'Langkah dari daftar hingga diterima'], ['/spmb/faq', 'FAQ', 'circle-help', 'Pertanyaan yang sering diajukan'],
    ['/spmb/pengumuman', 'Pengumuman', 'megaphone', 'Hasil seleksi & informasi terbaru'], ['/spmb/kontak', 'Kontak SPMB', 'phone', 'Panitia penerimaan']]],
  ['Akun Pendaftar', [['/portal?from=spmb', 'Login Pendaftar', 'log-in', 'Lanjutkan pendaftaran Anda'], ['/portal/daftar', 'Registrasi Pendaftar', 'user-plus', 'Buat akun pendaftar baru']]],
];
const AREA_MENU = { company: { title: 'Profil Sekolah', menu: COMPANY_MENU, icon: 'school' }, ppdb: { title: 'SPMB', menu: SPMB_MENU, icon: 'user-plus' } };
export const SPMB_LINKS = SPMB_MENU.flatMap(([, links]) => links);
const menuTestId = (area, h) => (area === 'ppdb'
  ? `ppdb-menu-${h === '/spmb' ? 'beranda' : h.includes('from=spmb') ? 'login' : h.includes('/daftar') ? 'registrasi' : h.split('/').pop()}`
  : `company-subnav-${h === '/' ? 'beranda' : h.slice(1)}`);

const ROUTES = [
  ['/', company.home], ['/identitas', company.identity], ['/profil', company.identity], ['/sejarah', company.identity], ['/visi-misi', company.section('visi_misi')], ['/yayasan', company.section('yayasan')], ['/kontak', company.contact], ['/lokasi', company.location],
  ['/guru-staf', company.list('staff_profiles')], ['/program-keahlian', company.list('programs')], ['/ekstrakurikuler', company.list('extracurriculars')], ['/kegiatan', company.list('events')], ['/fasilitas', company.list('facilities')], ['/berita', company.list('news')],
  ['/pengumuman', company.list('announcements')], ['/galeri', company.list('gallery')], ['/prestasi', company.list('achievements')],
  ['/guru-staf/:slug', company.detail('staff_profiles')], ['/program-keahlian/:slug', company.detail('programs')], ['/ekstrakurikuler/:slug', company.detail('extracurriculars')], ['/kegiatan/:slug', company.detail('events')], ['/fasilitas/:slug', company.detail('facilities')], ['/berita/:slug', company.detail('news')],
  ['/pengumuman/:slug', company.detail('announcements')], ['/prestasi/:slug', company.detail('achievements')], ['/galeri/:slug', company.detail('gallery')],
  ['/spmb', ppdb.home], ['/spmb/:page', ppdb.page], ['/ppdb', ppdb.home], ['/ppdb/:page', ppdb.page],
  ['/portal', auth.login], ['/portal/daftar', auth.register], ['/portal/lupa-sandi', auth.forgot], ['/portal/reset-sandi', auth.reset],
  ['/dashboard', renderDashboard], ['/dashboard/:section', renderDashboard], ['/dashboard/:section/:id', renderDashboard],
];

function match(pathname) {
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  for (const [pattern, handler] of ROUTES) {
    const pp = pattern.split('/').filter(Boolean);
    if (pp.length !== parts.length) continue;
    const params = {};
    if (pp.every((p, i) => (p.startsWith(':') ? (params[p.slice(1)] = decodeURIComponent(parts[i])) : p === parts[i]))) return { handler, params };
  }
  return null;
}

const areaOf = (p) => (p.startsWith('/ppdb') || p.startsWith('/spmb') ? 'ppdb' : p.startsWith('/portal') || p.startsWith('/dashboard') ? 'portal' : 'company');

async function ensureSystemConfig() {
  if (state.systemConfig) return state.systemConfig;
  try { state.systemConfig = (await api('/system/public-config')).data || {}; } catch { state.systemConfig = {}; }
  return state.systemConfig;
}
async function ensureBranding(force = false) {
  if (state.branding && !force) return state.branding;
  try {
    state.branding = (await api('/public/branding')).data || {};
  } catch {
    state.branding = { school_name: 'SMK SWASTA NILA HARAPAN', short_name: 'SMK SWASTA NILA HARAPAN' };
  }
  const b = state.branding;
  const primary = /^#[0-9a-f]{6}$/i.test(b.primary_color || '') ? b.primary_color : '#174A8B';
  const secondary = /^#[0-9a-f]{6}$/i.test(b.secondary_color || '') ? b.secondary_color : '#102D52';
  // Warna merek menjadi sumber token --g*; mode gelap menurunkan varian terangnya di CSS.
  document.documentElement.style.setProperty('--brand-primary', primary);
  document.documentElement.style.setProperty('--brand-secondary', secondary);
  const name = 'SMK SWASTA NILA HARAPAN';
  document.title = `${name} — Sistem Informasi Sekolah`;
  let favicon = document.querySelector('link[rel="icon"]');
  if (!favicon) { favicon = document.createElement('link'); favicon.rel = 'icon'; document.head.appendChild(favicon); }
  favicon.href = b.logo_path || b.favicon_path || '/assets/logo-sekolah.jpeg';
  return b;
}

// Pengumuman pemeliharaan & kontak bantuan dari konfigurasi sistem.
function applySystemConfig() {
  const systemNotice = state.systemConfig?.maintenance_notice;
  const systemSupport = state.systemConfig?.support_contact_note;
  const notice = document.getElementById('system-maintenance-notice');
  if (notice) {
    const html = systemNotice ? `${icon('triangle-alert')}<span>${esc(systemNotice)}</span>` : '';
    if (notice.dataset.html !== html) { notice.dataset.html = html; notice.innerHTML = html; icons(); }
  }
  const help = document.querySelector('[data-testid="portal-help"] p');
  if (help && systemSupport) help.textContent = systemSupport;
}

// Pemilih tema di navbar (tersedia sebelum dan sesudah login).
const THEMES = [['light', 'Terang', 'sun'], ['dark', 'Gelap', 'moon'], ['system', 'Ikuti sistem', 'monitor']];
function themeMenu() {
  const pref = window.SiakadTheme?.get() || 'system';
  const resolved = window.SiakadTheme?.resolved() || 'light';
  const label = THEMES.find(([k]) => k === pref)?.[1] || 'Ikuti sistem';
  return `<div class="theme-menu" id="theme-menu"><button type="button" class="icon-btn" id="theme-btn" aria-haspopup="true" aria-expanded="false" aria-label="Tema tampilan: ${label}" title="Tema: ${label}" data-testid="nav-theme-btn">${icon(pref === 'system' ? 'monitor' : resolved === 'dark' ? 'moon' : 'sun')}</button>
    <div class="menu theme-panel" role="menu" aria-label="Pilih tema tampilan"><div class="theme-panel-head">Tampilan</div>${THEMES.map(([k, l, ic]) => `<button type="button" role="menuitemradio" aria-checked="${pref === k}" class="${pref === k ? 'is-active' : ''}" data-theme-set="${k}">${icon(ic)}<span>${l}</span>${pref === k ? icon('check') : ''}</button>`).join('')}</div></div>`;
}
function bindThemeMenu() {
  const tm = $('#theme-menu'); if (!tm) return;
  $('#theme-btn').onclick = (e) => { e.stopPropagation(); $('#notif-menu')?.classList.remove('open'); $('#user-menu')?.classList.remove('open'); const open = !tm.classList.contains('open'); tm.classList.toggle('open', open); $('#theme-btn').setAttribute('aria-expanded', String(open)); };
  $$('[data-theme-set]', tm).forEach((b) => {
    b.onclick = () => {
      const next = b.dataset.themeSet;
      const current = window.SiakadTheme?.resolved();
      const target = next === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : next;
      tm.classList.remove('open');
      // Transisi melingkar hanya bila tampilan benar-benar berganti terang ↔ gelap.
      if (target !== current) motion.themeTransition(() => window.SiakadTheme?.set(next), $('#theme-btn'));
      else window.SiakadTheme?.set(next);
    };
  });
}
// Perbarui ikon/centang pemilih tanpa merender ulang seluruh header.
function syncThemeMenu() {
  const host = $('#theme-menu'); if (!host) return;
  const tmp = document.createElement('div'); tmp.innerHTML = themeMenu();
  host.replaceWith(tmp.firstElementChild);
  bindThemeMenu(); icons();
}
window.addEventListener('app:themechange', () => { syncThemeMenu(); applyChartTheme(); });

// ===== Kerangka (header, subnav, footer) =====
// Kerangka hanya dibangun ulang bila isinya berubah (pengguna, area). Perpindahan halaman biasa cukup
// memperbarui status aktif sehingga navbar tidak berkedip dan ikon tidak hilang sesaat.
const chrome = { header: '', subnav: '', footer: '', drawer: '' };

function headerSig() {
  const u = state.user;
  return `${u ? `${u.id}|${u.full_name}|${u.role_name}` : 'guest'}|${state.branding?.logo_path || ''}`;
}
function moveNavIndicator(instant) {
  const nav = $('#nav-main'); const ind = nav?.querySelector('.nav-indicator');
  if (!nav || !ind) return;
  const a = nav.querySelector('a.active');
  if (!a || getComputedStyle(nav).flexDirection === 'column') { ind.style.opacity = '0'; return; }
  const nr = nav.getBoundingClientRect(); const ar = a.getBoundingClientRect();
  if (instant || motion.reduced()) ind.style.transition = 'none';
  ind.style.opacity = '1';
  ind.style.width = `${ar.width}px`;
  ind.style.transform = `translateX(${ar.left - nr.left}px)`;
  if (instant || motion.reduced()) { void ind.offsetWidth; ind.style.transition = ''; }
}
function setNavActive(area, instant) {
  const nav = $('#nav-main'); if (!nav) return;
  $$('a[data-area]', nav).forEach((a) => {
    const on = a.dataset.area === area;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  moveNavIndicator(instant);
}

function renderHeader(area) {
  const u = state.user;
  const sig = headerSig();
  if (chrome.header === sig && $('#site-header .navbar')) { setNavActive(area); updateUnreadBadge(); return; }
  chrome.header = sig;
  const nav = [['/', 'Profil Sekolah', 'company', 'school', 'Profil, berita, dan informasi sekolah'], ['/spmb', 'SPMB', 'ppdb', 'user-plus', 'Penerimaan murid baru'], ['/portal', 'Portal', 'portal', 'layout-dashboard', 'SIAKAD untuk murid, guru, dan staf']];
  $('#site-header').innerHTML = `<nav class="navbar" aria-label="Navigasi utama"><div class="container container-wide navbar-inner">
    <a href="/" class="brand brand-mark" aria-label="Kembali ke beranda" data-testid="nav-brand-logo">${`<img class="brand-logo" src="${esc(state.branding?.logo_path || '/assets/logo-sekolah.jpeg')}" alt="Logo SMK Swasta Nila Harapan" loading="eager">`}<span class="brand"><span class="brand-title">${esc('SMK SWASTA NILA HARAPAN')}</span><span class="brand-subtitle">Sekolah Menengah Kejuruan</span></span></a>
    <div class="nav-main" id="nav-main"><span class="nav-indicator" aria-hidden="true"></span>${nav.map(([h, l, a, ic, hint]) => `<a href="${h}" data-area="${a}" class="${area === a ? 'active' : ''}" data-testid="nav-${a}-link"><span class="nav-ic" aria-hidden="true">${icon(ic)}</span><span class="nav-text"><span class="nav-label">${l}</span><span class="nav-hint">${hint}</span></span></a>`).join('')}</div>
    <div class="nav-actions">${themeMenu()}${u ? `
      <div class="notif-menu" id="notif-menu"><button type="button" class="icon-btn" id="notif-btn" aria-label="Notifikasi${state.unread ? `, ${state.unread} belum dibaca` : ''}" aria-haspopup="true" aria-expanded="false" data-testid="nav-notifications-btn">${icon(state.unread ? 'bell-ring' : 'bell')}<span class="dot" data-testid="nav-unread-count" ${state.unread ? '' : 'hidden'}>${state.unread > 99 ? '99+' : state.unread}</span></button>
        <div class="notif-panel" role="dialog" aria-label="Notifikasi terbaru"><div class="notif-panel-head"><strong>Notifikasi</strong><button type="button" class="btn btn-ghost btn-sm" id="notif-read-all">Tandai dibaca</button></div><div class="notif-panel-list" id="notif-panel-list"><div class="skeleton"></div></div><a class="notif-panel-foot" href="/dashboard/notifikasi">Lihat semua notifikasi ${icon('arrow-right')}</a></div></div>
      <div class="user-menu" id="user-menu"><button class="btn btn-outline" id="user-menu-btn" aria-haspopup="true" aria-expanded="false" data-testid="nav-user-menu-btn">${icon('user-circle')}<span class="btn-label">${esc(u.full_name.split(' ')[0].replace(/[,.;]+$/, ''))}</span></button>
        <div class="menu" role="menu"><div class="who"><strong>${esc(u.full_name)}</strong><div class="subtle">${esc(u.role_name)}</div></div>
        <a href="/dashboard" data-testid="nav-dashboard-link">${icon('layout-dashboard')} Dashboard</a><a href="/dashboard/akun" data-testid="nav-account-link">${icon('settings')} Pengaturan Akun</a>
        <button id="logout-btn" data-testid="nav-logout-btn">${icon('log-out')} Keluar</button></div></div>`
    : `<a href="/portal" class="btn btn-primary" data-testid="nav-login-btn">${icon('log-in')}<span class="btn-label">Login</span></a>`}
      <button class="icon-btn nav-toggle" id="nav-toggle" aria-label="Buka menu utama" aria-controls="nav-main" aria-expanded="false" data-testid="nav-mobile-toggle">${icon('menu')}</button></div></div></nav>`;
  const setNavOpen = (open) => {
    $('#nav-main').classList.toggle('open', open); document.body.classList.toggle('nav-open', open);
    $('#nav-toggle').setAttribute('aria-expanded', String(open)); $('#nav-toggle').setAttribute('aria-label', open ? 'Tutup menu utama' : 'Buka menu utama');
    $('#nav-toggle').innerHTML = icon(open ? 'x' : 'menu'); icons(); moveNavIndicator(true);
  };
  $('#nav-toggle').onclick = (e) => { e.stopPropagation(); setNavOpen(!$('#nav-main').classList.contains('open')); };
  $$('#nav-main a').forEach((a) => a.addEventListener('click', () => setNavOpen(false)));
  const nm = $('#notif-menu');
  if (nm) {
    $('#notif-btn').onclick = async (e) => {
      e.stopPropagation(); $('#user-menu')?.classList.remove('open'); $('#theme-menu')?.classList.remove('open');
      const open = !nm.classList.contains('open'); nm.classList.toggle('open', open); $('#notif-btn').setAttribute('aria-expanded', String(open));
      if (!open) return;
      try {
        const r = await api('/notifications?limit=8');
        $('#notif-panel-list').innerHTML = r.data.length ? r.data.map((n) => `<button type="button" class="notif-row ${n.is_read ? '' : 'is-unread'}" data-nid="${Number(n.id)}" data-link="${esc(n.link || '/dashboard/notifikasi')}"><strong>${esc(n.title)}</strong><span>${esc(n.message)}</span><small>${fmtDateTime(n.created_at)}${n.action_label ? ` · ${esc(n.action_label)} →` : ''}</small></button>`).join('') : '<p class="subtle notif-empty">Belum ada notifikasi.</p>';
        $$('#notif-panel-list [data-nid]').forEach((b) => { b.onclick = async () => { nm.classList.remove('open'); await api(`/notifications/${b.dataset.nid}/read`, { method: 'POST' }).catch(() => {}); navigate(b.dataset.link); }; });
      } catch (err) { $('#notif-panel-list').innerHTML = `<p class="subtle notif-empty">${esc(err.message)}</p>`; }
    };
    $('#notif-read-all').onclick = async (e) => { e.stopPropagation(); await api('/notifications/read-all', { method: 'POST' }).catch(() => {}); state.unread = 0; updateUnreadBadge(); nm.classList.remove('open'); };
  }
  bindThemeMenu();
  const um = $('#user-menu');
  if (um) {
    $('#user-menu-btn').onclick = (e) => { e.stopPropagation(); $('#notif-menu')?.classList.remove('open'); $('#theme-menu')?.classList.remove('open'); um.classList.toggle('open'); $('#user-menu-btn').setAttribute('aria-expanded', um.classList.contains('open')); };
    $('#logout-btn').onclick = async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); state.user = null; state.csrf = null; toast('Anda telah keluar.'); navigate('/portal'); };
  }
  icons();
  setNavActive(area, true);
  // Lebar tautan baru final setelah font termuat.
  document.fonts?.ready?.then(() => moveNavIndicator(true));
}

// Tautan menu yang cocok dengan halaman aktif (detail /berita/slug tetap menandai "Berita & Artikel").
function activeLink(area, path) {
  const links = (AREA_MENU[area]?.menu || []).flatMap(([, l]) => l);
  return links.find(([h]) => h === path) || links.filter(([h]) => h !== '/' && h !== '/spmb' && !h.includes('?') && path.startsWith(`${h}/`)).sort((a, b) => b[0].length - a[0].length)[0] || null;
}
function subnavActive(area, path) {
  const cur = activeLink(area, path);
  const label = $('#section-current');
  if (label) label.textContent = cur ? cur[1] : 'Halaman';
  $$('#ppdb-drawer .menu-link').forEach((a) => {
    const on = !!cur && a.getAttribute('href') === cur[0];
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

// Bilah sub-fitur: satu tombol menu + posisi halaman saat ini + aksi cepat. Tidak ada tab yang digulir ke samping.
function renderSubnav(area, path, animate) {
  const el = $('#subnav');
  const spmbPath = path.replace(/^\/ppdb/, '/spmb');
  const p = area === 'ppdb' ? spmbPath : path;
  if (chrome.subnav === area && (area === 'portal' || el.firstElementChild)) { subnavActive(area, p); return; }
  chrome.subnav = area;
  const cfg = AREA_MENU[area];
  if (cfg) {
    const quick = area === 'ppdb'
      ? `<a class="btn btn-ghost btn-sm" href="/portal?from=spmb">${icon('log-in')}<span>Login pendaftar</span></a><a class="btn btn-primary btn-sm" href="/portal/daftar">${icon('user-plus')}<span>Daftar sekarang</span></a>`
      : `<a class="btn btn-ghost btn-sm" href="/kontak">${icon('phone')}<span>Kontak</span></a><a class="btn btn-outline btn-sm" href="/spmb">${icon('user-plus')}<span>Info SPMB</span></a>`;
    el.innerHTML = `<nav class="subnav section-bar ${area === 'ppdb' ? 'spmb-subnav' : 'company-subnav'}" aria-label="Menu ${cfg.title}"><div class="container container-wide section-bar-inner">
      <button type="button" class="section-menu-btn" id="section-menu-btn" aria-controls="ppdb-drawer" aria-expanded="false" aria-haspopup="dialog" data-testid="${area === 'ppdb' ? 'ppdb-hamburger-btn' : 'company-menu-btn'}">
        <span class="smb-ic" aria-hidden="true">${icon('layout-grid')}</span><span class="smb-text"><small>Menu</small><strong>${cfg.title}</strong></span>${icon('chevron-down')}</button>
      <div class="section-crumb"><span class="sc-area">${cfg.title}</span>${icon('chevron-right')}<span class="sc-page" id="section-current" aria-live="polite">—</span></div>
      <div class="section-quick">${quick}</div></div></nav>`;
    $('#section-menu-btn').onclick = openDrawer;
  } else el.innerHTML = '';
  subnavActive(area, p);
  icons();
  const nav = el.firstElementChild;
  if (nav && animate && !motion.reduced()) { nav.classList.add('subnav-in'); setTimeout(() => nav.classList.remove('subnav-in'), 500); }
}

// Isi drawer menu (Profil Sekolah atau SPMB): grup tautan berikon + keterangan, pencarian cepat, dan aksi.
async function renderDrawerContent(area, path) {
  const p = path.replace(/^\/ppdb/, '/spmb');
  const drawer = $('#ppdb-drawer');
  const cfg = AREA_MENU[area];
  if (!cfg) { chrome.drawer = ''; return; }
  if (chrome.drawer === area && drawer.querySelector('.drawer-body')) { subnavActive(area, p); return; }
  chrome.drawer = area;
  drawer.setAttribute('aria-label', `Menu ${cfg.title}`);
  drawer.setAttribute('role', 'dialog');
  const logo = esc(state.branding?.logo_path || '/assets/logo-sekolah.jpeg');
  const groups = cfg.menu.map(([g, links]) => `<section class="menu-group" data-menu-group><h4>${esc(g)}</h4><div class="menu-links">${links.map(([h, l, ic, d]) => `<a href="${h}" class="menu-link" data-testid="${menuTestId(area, h)}" data-search="${esc(`${l} ${d}`.toLowerCase())}"><span class="menu-ic" aria-hidden="true">${icon(ic)}</span><span class="menu-txt"><strong>${esc(l)}</strong><small>${esc(d)}</small></span>${icon('chevron-right')}</a>`).join('')}</div></section>`).join('');
  const foot = area === 'ppdb'
    ? `<a class="menu-cta" href="/portal/daftar"><span>${icon('user-plus')}</span><div><strong>Daftar sebagai calon murid</strong><small>Buat akun lalu lengkapi formulir</small></div></a>`
    : `<a class="menu-cta" href="/spmb"><span>${icon('user-plus')}</span><div><strong>Penerimaan Murid Baru</strong><small>Informasi SPMB & pendaftaran daring</small></div></a><a class="menu-cta is-alt" href="/portal"><span>${icon('log-in')}</span><div><strong>Portal SIAKAD</strong><small>Masuk untuk murid, guru, dan staf</small></div></a>`;
  drawer.innerHTML = `<div class="drawer-head"><div class="drawer-brand"><img src="${logo}" alt=""><div><small>Menu</small><strong>${cfg.title}</strong></div></div><button class="icon-btn" id="drawer-close" aria-label="Tutup menu ${cfg.title}" data-testid="ppdb-drawer-close-btn">${icon('x')}</button></div>
    <div class="drawer-search"><label class="sr-only" for="drawer-q">Cari menu</label>${icon('search')}<input id="drawer-q" type="search" class="input" placeholder="Cari menu ${cfg.title}…" autocomplete="off"></div>
    <div class="drawer-body">${area === 'ppdb' ? '<div class="drawer-status" data-testid="ppdb-drawer-status"><strong>Memuat status pendaftaran…</strong></div>' : ''}${groups}<p class="subtle menu-empty" hidden>Menu tidak ditemukan.</p></div>
    <div class="drawer-foot">${foot}</div>`;
  $('#drawer-close').onclick = () => closeDrawer();
  motion.smoothWheel(drawer.querySelector('.drawer-body'));
  $$('a', drawer).forEach((a) => a.addEventListener('click', () => { if (drawer.classList.contains('open')) closeDrawer(true); }));
  $('#drawer-q').oninput = (e) => {
    const q = e.target.value.trim().toLowerCase(); let shown = 0;
    $$('[data-menu-group]', drawer).forEach((g) => { let n = 0; $$('.menu-link', g).forEach((a) => { const on = !q || a.dataset.search.includes(q); a.hidden = !on; if (on) n += 1; }); g.hidden = !n; shown += n; });
    $('.menu-empty', drawer).hidden = shown > 0;
  };
  subnavActive(area, p);
  applySystemConfig();
  icons();
  if (area === 'ppdb') {
    let status = '';
    try {
      const d = (await api('/admissions/public')).data;
      status = d.period ? `<div class="caption">Tahun Ajaran ${esc(d.period.academic_year)}</div><strong><span class="live-dot ${d.registration_open ? 'is-on' : ''}"></span>${d.registration_open ? 'Pendaftaran sedang dibuka' : 'Pendaftaran belum/tidak dibuka'}</strong>` : '<strong>Belum ada periode penerimaan</strong>';
    } catch { status = '<strong>Status pendaftaran tidak tersedia</strong>'; }
    const box = drawer.querySelector('[data-testid="ppdb-drawer-status"]'); if (box) box.innerHTML = status;
  }
}

let lastFocus = null;
function openDrawer() {
  lastFocus = document.activeElement;
  const d = $('#ppdb-drawer');
  d.classList.add('open'); d.setAttribute('aria-hidden', 'false'); d.removeAttribute('inert'); $('#overlay').classList.add('open');
  document.body.classList.add('drawer-open');
  const b = $('#section-menu-btn'); if (b) b.setAttribute('aria-expanded', 'true');
  setTimeout(() => { const f = d.querySelector('.menu-link.active') || d.querySelector('#drawer-q') || d.querySelector('a, button'); if (f) f.focus({ preventScroll: true }); f?.scrollIntoView?.({ block: 'nearest' }); }, 60);
}
export function closeDrawer(skipFocus) {
  const d = $('#ppdb-drawer');
  d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); d.setAttribute('inert', ''); $('#overlay').classList.remove('open');
  document.body.classList.remove('drawer-open');
  const b = $('#section-menu-btn'); if (b) b.setAttribute('aria-expanded', 'false');
  if (lastFocus && skipFocus !== true) lastFocus.focus();
}
// Fokus tetap di dalam drawer saat terbuka (Tab/Shift+Tab berputar).
document.addEventListener('keydown', (e) => {
  const d = $('#ppdb-drawer');
  if (e.key !== 'Tab' || !d?.classList.contains('open')) return;
  const items = [...d.querySelectorAll('a:not([hidden]), button, input')].filter((x) => x.offsetParent !== null);
  if (!items.length) return;
  const first = items[0]; const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

function renderFooter(path) {
  const sig = path.startsWith('/dashboard') ? 'none' : `full|${state.branding?.updated_at || ''}`;
  if (chrome.footer === sig) return;
  chrome.footer = sig;
  if (sig === 'none') { $('#site-footer').innerHTML = ''; return; }
  const b = state.branding || {};
  const statement = b.tagline || 'Membangun generasi terampil, berkarakter, dan siap menghadapi dunia kerja serta perkembangan teknologi.';
  $('#site-footer').innerHTML = `<div class="footer"><div class="container">
    <div class="footer-top"><a class="brand brand-mark footer-brand" href="/" aria-label="Kembali ke beranda"><img class="brand-logo footer-logo" src="${esc(b.logo_path || '/assets/logo-sekolah.jpeg')}" alt="Logo ${esc(b.short_name || 'sekolah')}"><span class="brand"><span class="brand-title">${esc('SMK SWASTA NILA HARAPAN')}</span><span class="brand-subtitle">Sekolah Menengah Kejuruan</span></span></a>
      <p class="footer-statement">${esc(statement)}</p></div>
    <div class="cols">
      <div class="footer-contact"><h4>Kontak Sekolah</h4><p>${icon('map-pin')}<span>${esc(b.address || 'Jl. Binjai Km 11,2, Mulyorejo, Sunggal, Deli Serdang, Sumatera Utara')}</span></p>${b.phone ? `<p>${icon('phone')}<span>Telepon: ${esc(b.phone)}</span></p>` : ''}${b.email ? `<p>${icon('mail')}<span>Email: ${esc(b.email)}</span></p>` : ''}</div>
      <div><h4>Profil Sekolah</h4><ul><li><a href="/identitas">Identitas Sekolah</a></li><li><a href="/program-keahlian">Program Keahlian</a></li><li><a href="/berita">Berita</a></li><li><a href="/kontak">Kontak</a></li></ul></div>
      <div><h4>SPMB</h4><ul><li><a href="/spmb">Beranda SPMB</a></li><li><a href="/spmb/persyaratan">Persyaratan</a></li><li><a href="/spmb/jadwal">Jadwal</a></li><li><a href="/portal/daftar">Registrasi</a></li></ul></div>
      <div><h4>Portal</h4><ul><li><a href="/portal">Login</a></li><li><a href="/portal/lupa-sandi">Pemulihan Kata Sandi</a></li><li><a href="/portal#bantuan">Bantuan Akses</a></li></ul></div>
    </div><div class="bottom"><span>© ${new Date().getFullYear()} ${esc('SMK SWASTA NILA HARAPAN')}</span><span>${esc(b.footer_text || 'Data pribadi dikelola sesuai ketentuan perlindungan data pribadi yang berlaku di Indonesia.')}</span></div></div></div>`;
  icons();
}

export function errorPage(code) {
  const t = { 401: ['Perlu Login', 'Silakan login untuk mengakses halaman ini.', 'lock-keyhole'], 403: ['Akses Ditolak', 'Akun Anda tidak memiliki izin untuk halaman ini.', 'shield-x'], 404: ['Halaman Tidak Ditemukan', 'Halaman yang Anda cari tidak tersedia atau telah dipindahkan.', 'compass'] }[code];
  return `<div class="error-page" data-testid="error-page-${code}"><div class="error-ic">${icon(t[2])}</div><div class="code">${code}</div><h2>${t[0]}</h2><p class="muted">${t[1]}</p><div class="row" style="justify-content:center"><a class="btn btn-primary" href="/">${icon('home')} Ke Beranda</a>${code === 401 ? `<a class="btn btn-outline" href="/portal">${icon('log-in')} Login</a>` : ''}</div></div>`;
}

export async function refreshUnread() {
  if (!state.user) { state.unread = 0; return; }
  try { state.unread = (await api('/notifications/unread-count')).data.unread; } catch { state.unread = 0; }
  updateUnreadBadge();
}
function updateUnreadBadge() {
  const dot = document.querySelector('[data-testid="nav-unread-count"]');
  if (dot) { dot.hidden = !state.unread; dot.textContent = state.unread > 99 ? '99+' : String(state.unread || 0); }
  const btn = document.getElementById('notif-btn');
  if (btn) {
    btn.setAttribute('aria-label', `Notifikasi${state.unread ? `, ${state.unread} belum dibaca` : ''}`);
    const want = state.unread ? 'bell-ring' : 'bell';
    const cur = btn.querySelector('svg[data-lucide], i[data-lucide]');
    if (cur && cur.getAttribute('data-lucide') !== want) { cur.outerHTML = icon(want); icons(); }
  }
  const side = document.querySelector('[data-testid="sidebar-notifikasi-link"] .side-count');
  if (side) side.textContent = String(state.unread || '');
}
// Polling ringan agar notifikasi alur kerja (misal nilai menunggu verifikasi) segera terlihat.
let lastUnread = null;
setInterval(async () => {
  if (!state.user || document.hidden) return;
  const before = state.unread;
  await refreshUnread();
  if (lastUnread !== null && state.unread > before) toast(`Ada ${state.unread - before} notifikasi baru.`);
  lastUnread = state.unread;
}, 60000);

// ===== Render & transisi halaman =====
// Urutan: konten lama memudar (±140 ms) → kerangka diperbarui saat konten tak terlihat → halaman baru
// dimuat → konten masuk dengan animasi halus. Di dashboard, sidebar dipertahankan dan hanya area konten
// yang bertransisi. Token navigasi mencegah render yang sudah usang menimpa halaman terbaru.
let navToken = 0;
let firstRender = true;
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

export async function render() {
  const token = ++navToken;
  const initial = firstRender; firstRender = false;
  motion.progressStart();
  await ensureSystemConfig();
  await ensureBranding();
  if (token !== navToken) return;
  applySystemConfig();

  const path = location.pathname;
  const area = areaOf(path);
  const main = $('#main');
  const contentOnly = path.startsWith('/dashboard') && dashShellReusable();
  const scopeOf = () => (contentOnly ? $('#dash-content') : null) || main;
  const scope = scopeOf();

  if (!initial) await motion.leave(scope);
  if (token !== navToken) return;
  motion.hold(scope);
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

  const areaChanged = document.body.dataset.area !== area;
  document.body.classList.toggle('area-spmb', area === 'ppdb');
  document.body.dataset.area = area;
  renderHeader(area);
  renderSubnav(area, path, !initial && areaChanged);
  renderFooter(path);
  if (AREA_MENU[area]) renderDrawerContent(area, path); else chrome.drawer = '';
  if ($('#ppdb-drawer').classList.contains('open')) closeDrawer(true);
  refreshUnread();

  let revealed = false;
  const reveal = () => {
    if (revealed || token !== navToken) return;
    revealed = true;
    [main, ...main.querySelectorAll('.page-pending, .page-leave')].forEach((el) => el.classList.remove('page-pending', 'page-leave'));
    motion.enter(scopeOf());
  };
  // Halaman yang lama memuat data tetap ditampilkan (kerangka/skeleton) setelah 700 ms.
  const early = setTimeout(() => { icons(); reveal(); }, 700);

  const m = match(path);
  if (!m) main.innerHTML = errorPage(404);
  else {
    try { await m.handler(main, m.params, new URLSearchParams(location.search)); } catch (e) {
      if (token === navToken) main.innerHTML = e.status === 401 ? errorPage(401) : e.status === 403 ? errorPage(403) : e.status === 404 ? errorPage(404) : `<div class="container section"><div class="form-error">${esc(e.message)}</div></div>`;
    }
  }
  clearTimeout(early);
  if (token !== navToken) return;
  applySystemConfig();
  icons();
  reveal();
  motion.scan(main);
  motion.progressDone();
  if (location.hash) {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target) setTimeout(() => motion.scrollToEl(target), 80);
  }
}

export function navigate(to, replace) {
  window.dispatchEvent(new Event('app:navigate'));
  if (replace) history.replaceState({}, '', to); else history.pushState({}, '', to);
  render();
}

document.addEventListener('click', (e) => {
  const um = $('#user-menu'); if (um && !um.contains(e.target)) um.classList.remove('open');
  const nm = $('#notif-menu'); if (nm && !nm.contains(e.target)) nm.classList.remove('open');
  const tm = $('#theme-menu'); if (tm && !tm.contains(e.target)) tm.classList.remove('open');
  const nmain = $('#nav-main'); if (nmain?.classList.contains('open') && !nmain.contains(e.target) && !e.target.closest('#nav-toggle')) $('#nav-toggle')?.click();
  const a = e.target.closest('a');
  if (!a || a.target || a.hasAttribute('download') || e.metaKey || e.ctrlKey || e.shiftKey || e.defaultPrevented) return;
  const href = a.getAttribute('href');
  if (!href) return;
  // Tautan bagian di halaman yang sama (#id): gulir halus tanpa merender ulang halaman.
  if (href.startsWith('#') && href.length > 1) {
    const t = document.getElementById(decodeURIComponent(href.slice(1)));
    if (t) { e.preventDefault(); motion.scrollToEl(t); history.replaceState(history.state, '', href); }
    return;
  }
  if (!href.startsWith('/') || href.startsWith('/api') || href.startsWith('/uploads')) return;
  e.preventDefault();
  const url = new URL(href, location.origin);
  if (url.pathname === location.pathname && url.search === location.search && url.hash) { const t = document.getElementById(url.hash.slice(1)); if (t) { motion.scrollToEl(t); return; } }
  navigate(href);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ($('#ppdb-drawer').classList.contains('open')) closeDrawer();
  if ($('#nav-main')?.classList.contains('open')) $('#nav-toggle')?.click();
  $('#notif-menu')?.classList.remove('open'); $('#user-menu')?.classList.remove('open'); $('#theme-menu')?.classList.remove('open');
});
// Header tetap terlihat saat menggulir; bayangan halus muncul setelah halaman digulir.
window.addEventListener('scroll', () => { document.body.classList.toggle('is-scrolled', window.scrollY > 8); }, { passive: true });
let resizeRaf = 0;
window.addEventListener('resize', () => { if (!resizeRaf) resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; moveNavIndicator(true); }); });
$('#overlay').addEventListener('click', () => closeDrawer());
window.addEventListener('popstate', render);

// Semua modul sudah termuat dan dievaluasi: matikan penjaga layar kosong (lihat /js/boot-guard.js).
window.SiakadBoot?.ready();
loadMe().then(render);

// Tombol cetak halaman (pengganti onclick inline yang diblokir Content-Security-Policy).
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-print-page]')) { e.preventDefault(); window.print(); } });
