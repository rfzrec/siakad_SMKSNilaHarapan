// Sistem gerak (animasi) SIAKAD — revisi Des 2026.
// Isi: transisi antar-halaman (keluar cepat, masuk halus), bilah progres navigasi, reveal saat digulir,
// judul yang muncul per kata, penghitung angka, sorotan kursor pada kartu, paralaks halus, penanda bagian
// aktif (scrollspy), dan transisi tema melingkar. Tanpa pustaka luar; hanya transform/opacity agar ringan.
// Semua efek dimatikan bila pengguna memilih "kurangi gerakan" (prefers-reduced-motion) di perangkatnya.

const root = document.documentElement;
const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reduced = () => !!(mq && mq.matches);
const syncMotionClass = () => root.classList.toggle('motion', !reduced());
syncMotionClass();
if (mq) (mq.addEventListener ? mq.addEventListener('change', syncMotionClass) : mq.addListener(syncMotionClass));

// ---------- Bilah progres navigasi (muncul hanya bila memuat > 120 ms) ----------
let bar = null; let showTimer = 0; let hideTimer = 0;
function ensureBar() {
  if (!bar) { bar = document.createElement('div'); bar.className = 'route-progress'; bar.setAttribute('aria-hidden', 'true'); document.body.appendChild(bar); }
  return bar;
}
export function progressStart() {
  const b = ensureBar();
  clearTimeout(showTimer); clearTimeout(hideTimer);
  b.classList.remove('is-active', 'is-done');
  showTimer = setTimeout(() => { b.classList.add('is-active'); }, 120);
}
export function progressDone() {
  const b = ensureBar();
  clearTimeout(showTimer);
  if (!b.classList.contains('is-active')) return;
  b.classList.add('is-done');
  hideTimer = setTimeout(() => b.classList.remove('is-active', 'is-done'), 420);
}

// ---------- Transisi halaman ----------
// Keluar ±140 ms (lebih cepat dari masuk ±420 ms) agar terasa responsif. Status akhir selalu ditetapkan
// langsung lewat kelas; tidak bergantung pada event animationend untuk kebenaran tampilan.
const LEAVE_MS = 140;
export function leave(el) {
  if (!el || reduced()) return Promise.resolve();
  el.classList.remove('page-enter');
  el.classList.add('page-leave');
  return new Promise((resolve) => setTimeout(resolve, LEAVE_MS));
}
export function hold(el) { if (el) el.classList.add('page-pending'); }
export function enter(el) {
  if (!el) return;
  el.classList.remove('page-pending', 'page-leave');
  if (reduced()) return;
  el.classList.remove('page-enter');
  void el.offsetWidth; // mulai ulang animasi
  el.classList.add('page-enter');
  setTimeout(() => el.classList.remove('page-enter'), 700);
}

// ---------- Reveal saat digulir ----------
let io = null;
function observer() {
  if (!io) {
    io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
  }
  return io;
}
const escText = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Judul dipecah per kata (hanya teks polos). Teks utuh tetap terbaca pembaca layar lewat aria-label.
function splitWords(el) {
  el.setAttribute('data-split-done', '');
  if (el.children.length) return;
  const text = el.textContent.trim().replace(/\s+/g, ' ');
  if (!text) return;
  el.setAttribute('aria-label', text);
  el.innerHTML = text.split(' ').map((w, i) => `<span class="sw" aria-hidden="true"><span style="--i:${i}">${escText(w)}</span></span>`).join(' ');
}
export function scan(scope = document) {
  scope.querySelectorAll('[data-split]:not([data-split-done])').forEach(splitWords);
  scope.querySelectorAll('[data-stagger]').forEach((p) => {
    let i = 0;
    for (const c of p.children) if (c.hasAttribute('data-reveal')) c.style.setProperty('--i', String(i++));
  });
  const items = scope.querySelectorAll('[data-reveal]:not(.is-in), [data-split]:not(.is-in)');
  if (reduced() || !('IntersectionObserver' in window)) items.forEach((el) => el.classList.add('is-in'));
  else items.forEach((el) => observer().observe(el));
  scope.querySelectorAll('[data-count]:not([data-count-done])').forEach(countUp);
  bindParallax(scope);
  bindSpy(scope);
}

// ---------- Penghitung angka ----------
function countUp(el) {
  el.setAttribute('data-count-done', '');
  const target = Number(el.dataset.count);
  if (!Number.isFinite(target)) return;
  const from = Number(el.dataset.countFrom || 0);
  const show = (n) => { el.textContent = String(Math.round(n)); };
  if (reduced() || !('IntersectionObserver' in window)) { show(target); return; }
  show(from);
  const ob = new IntersectionObserver(([e]) => {
    if (!e || !e.isIntersecting) return;
    ob.disconnect();
    const t0 = performance.now(); const dur = 1300;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      show(from + (target - from) * (1 - (1 - p) ** 3));
      if (p < 1 && el.isConnected) requestAnimationFrame(step); else show(target);
    };
    requestAnimationFrame(step);
  }, { threshold: 0.4 });
  ob.observe(el);
}

// ---------- Sorotan kursor pada kartu (.spotlight) ----------
let spotRaf = 0; let spotEv = null;
document.addEventListener('pointermove', (e) => {
  if (e.pointerType && e.pointerType !== 'mouse') return;
  spotEv = e;
  if (spotRaf) return;
  spotRaf = requestAnimationFrame(() => {
    spotRaf = 0;
    const t = spotEv && spotEv.target && spotEv.target.closest ? spotEv.target.closest('.spotlight') : null;
    if (!t) return;
    const r = t.getBoundingClientRect();
    t.style.setProperty('--mx', `${Math.round(spotEv.clientX - r.left)}px`);
    t.style.setProperty('--my', `${Math.round(spotEv.clientY - r.top)}px`);
  });
}, { passive: true });

// ---------- Paralaks halus (hanya di area hero) ----------
// Utama: animasi berbasis gulir CSS (animation-timeline) yang berjalan di thread compositor, sehingga gambar
// latar tidak "patah" atau tertinggal satu frame saat digulir cepat. Cadangan untuk browser lama: rAF dengan
// translate3d yang dibatasi pada area hero.
const cssScrollTimeline = typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline: scroll()');
const parallaxEls = new Set(); let pxRaf = 0;
function updateParallax() {
  pxRaf = 0;
  const y = window.scrollY; const limit = window.innerHeight * 1.2;
  for (const el of parallaxEls) {
    if (!el.isConnected) { parallaxEls.delete(el); continue; }
    const v = Math.min(y, limit) * (Number(el.dataset.parallax) || 0);
    if (el._px === v) continue;
    el._px = v;
    el.style.transform = `translate3d(0, ${v.toFixed(1)}px, 0)`;
  }
}
function bindParallax(scope) {
  if (reduced()) return;
  scope.querySelectorAll('[data-parallax]').forEach((el) => {
    el.style.setProperty('--pf', String(Number(el.dataset.parallax) || 0));
    if (cssScrollTimeline) el.classList.add('px-css'); else parallaxEls.add(el);
  });
  if (parallaxEls.size) updateParallax();
}
window.addEventListener('scroll', () => { if (parallaxEls.size && !pxRaf) pxRaf = requestAnimationFrame(updateParallax); }, { passive: true });

// ---------- Gulir halus area menu (drawer) ----------
// Roda mouse di Windows melompat ±100 px per putaran, sehingga daftar menu yang pendek terasa "patah-patah".
// Untuk roda mouse, jarak gulir dikumpulkan sebagai posisi tujuan lalu didekati secara eksponensial per frame
// (berbasis waktu, sama halusnya di layar 60 Hz maupun 144 Hz). Trackpad presisi dan layar sentuh sudah halus
// dan berinersia, jadi dibiarkan native; begitu pula Ctrl+roda (zoom) dan pilihan "kurangi gerakan".
// Selama digulir, kelas .is-scrolling mematikan efek hover agar item tidak berganti warna saat lewat di bawah kursor.
export function smoothWheel(el, { tau = 110 } = {}) {
  if (!el || el.dataset.smoothWheel) return;
  el.dataset.smoothWheel = '1';
  let pos = 0; let target = 0; let raf = 0; let last = 0; let idle = 0;
  const max = () => Math.max(0, el.scrollHeight - el.clientHeight);
  const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; pos = target = el.scrollTop; };
  const tick = (now) => {
    const dt = Math.min(64, Math.max(1, now - last)); last = now;
    pos += (target - pos) * (1 - Math.exp(-dt / tau));
    if (Math.abs(target - pos) < 0.5) { el.scrollTop = target; raf = 0; return; }
    el.scrollTop = pos;
    raf = requestAnimationFrame(tick);
  };
  el.addEventListener('wheel', (e) => {
    if (e.ctrlKey || reduced()) return;
    const m = max(); if (!m) return;
    const dy = e.deltaMode === 2 ? e.deltaY * el.clientHeight : e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    // Trackpad mengirim delta kecil beruntun; roda mouse mengirim langkah besar (>= 50 px) atau satuan baris/halaman.
    const wheelLike = e.deltaMode !== 0 || Math.abs(dy) >= 50;
    if (!raf && (!wheelLike || Math.abs(e.deltaX) > Math.abs(e.deltaY))) return;
    e.preventDefault();
    if (!raf) { pos = target = el.scrollTop; last = performance.now() - 16; }
    target = Math.max(0, Math.min(m, target + dy));
    if (!raf && target !== pos) raf = requestAnimationFrame(tick);
  }, { passive: false });
  el.addEventListener('scroll', () => {
    if (!raf) pos = target = el.scrollTop;
    el.classList.add('is-scrolling');
    clearTimeout(idle); idle = setTimeout(() => el.classList.remove('is-scrolling'), 160);
  }, { passive: true });
  // Seret scrollbar, sentuh, atau tombol keyboard mengambil alih: hentikan animasi agar tidak saling tarik.
  ['pointerdown', 'touchstart', 'keydown'].forEach((type) => el.addEventListener(type, () => { if (raf) stop(); }, { passive: true }));
}

// ---------- Penanda bagian aktif (scrollspy) untuk navigasi bab di beranda ----------
function bindSpy(scope) {
  scope.querySelectorAll('[data-spy]:not([data-spy-done])').forEach((nav) => {
    nav.setAttribute('data-spy-done', '');
    if (!('IntersectionObserver' in window)) return;
    const links = [...nav.querySelectorAll('a[href^="#"]')];
    const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
    const ob = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        links.forEach((l) => { l.classList.remove('is-active'); l.removeAttribute('aria-current'); });
        const a = byId.get(e.target.id);
        if (a) { a.classList.add('is-active'); a.setAttribute('aria-current', 'true'); }
      });
    }, { rootMargin: '-42% 0px -52% 0px' });
    byId.forEach((_, id) => { const s = document.getElementById(id); if (s) ob.observe(s); });
    window.addEventListener('app:navigate', () => ob.disconnect(), { once: true });
    window.addEventListener('popstate', () => ob.disconnect(), { once: true });
  });
}

// ---------- Transisi tema melingkar dari tombol tema (View Transitions API) ----------
export function themeTransition(apply, originEl) {
  if (reduced() || typeof document.startViewTransition !== 'function') { apply(); return; }
  const r = originEl ? originEl.getBoundingClientRect() : null;
  const x = r ? r.left + r.width / 2 : window.innerWidth - 48;
  const y = r ? r.top + r.height / 2 : 32;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.style.setProperty('--vt-x', `${x}px`);
  root.style.setProperty('--vt-y', `${y}px`);
  root.style.setProperty('--vt-r', `${Math.ceil(radius)}px`);
  root.classList.add('theme-vt');
  try {
    const vt = document.startViewTransition(() => apply());
    vt.finished.finally(() => root.classList.remove('theme-vt'));
  } catch { root.classList.remove('theme-vt'); apply(); }
}

// Gulir halus ke elemen (instan bila gerakan dikurangi).
export function scrollToEl(el) {
  if (!el) return;
  el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
}
