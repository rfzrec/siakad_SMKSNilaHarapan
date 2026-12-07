// Tema tampilan (terang / gelap / ikuti sistem). Dimuat di <head> sebelum CSS agar tidak berkedip.
// Skrip eksternal karena CSP memblokir skrip inline. Preferensi disimpan per perangkat.
(function () {
  var KEY = 'siakad-theme';
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function pref() { try { var v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch (e) { return 'system'; } }
  function resolve(p) { return p === 'system' ? (mq && mq.matches ? 'dark' : 'light') : p; }
  function apply(p) {
    var t = resolve(p);
    root.setAttribute('data-theme', t);
    root.setAttribute('data-theme-pref', p);
    root.style.colorScheme = t;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0b1220' : '#ffffff');
    return t;
  }
  function emit(p, t) { try { window.dispatchEvent(new CustomEvent('app:themechange', { detail: { pref: p, theme: t } })); } catch (e) { /* browser lama */ } }
  apply(pref());
  window.SiakadTheme = {
    get: pref,
    resolved: function () { return resolve(pref()); },
    set: function (p) {
      if (p !== 'light' && p !== 'dark') p = 'system';
      try { if (p === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, p); } catch (e) { /* mode privat */ }
      var t = apply(p); emit(p, t); return t;
    },
  };
  if (mq) {
    var onChange = function () { if (pref() === 'system') emit('system', apply('system')); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }
  // Sinkron antar-tab.
  window.addEventListener('storage', function (e) { if (e.key === KEY) emit(pref(), apply(pref())); });
})();
