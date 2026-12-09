// Penjaga awal aplikasi (skrip klasik, dimuat sebelum /js/main.js).
// main.js mengimpor semua halaman secara statis: bila satu berkas modul gagal diunduh atau gagal
// dievaluasi, seluruh aplikasi tidak berjalan dan layar tetap kosong tanpa pesan. Skrip ini:
//   1. mendeteksi kegagalan modul (event "error" pada <script type="module"> atau galat sebelum aplikasi siap);
//   2. memuat ulang halaman satu kali secara otomatis (kegagalan jaringan sesaat biasanya pulih);
//   3. bila tetap gagal, atau aplikasi belum siap setelah batas waktu, menampilkan pesan dan tombol muat ulang.
// main.js memanggil window.SiakadBoot.ready() setelah semua modul termuat.
(function () {
  var RETRY_KEY = 'siakad-boot-retry';
  var RETRY_WINDOW_MS = 60000;
  var TIMEOUT_MS = 12000;
  var booted = false;
  var shown = false;
  var timer = null;

  function now() { return Date.now(); }
  function recentRetry() {
    try { var t = Number(sessionStorage.getItem(RETRY_KEY) || 0); return t && now() - t < RETRY_WINDOW_MS; } catch (e) { return true; }
  }
  function markRetry() { try { sessionStorage.setItem(RETRY_KEY, String(now())); } catch (e) { /* mode privat */ } }
  function clearRetry() { try { sessionStorage.removeItem(RETRY_KEY); } catch (e) { /* mode privat */ } }

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, attrs[k]);
    if (text) n.textContent = text;
    return n;
  }

  function showFallback(reason) {
    if (booted || shown) return;
    shown = true;
    var main = document.getElementById('main') || document.body;
    var box = el('section', { id: 'boot-fallback', role: 'alert', 'data-testid': 'boot-fallback', style: 'max-width:520px;margin:12vh auto;padding:28px;text-align:center;border:1px solid var(--border, #cbd5e1);border-radius:16px;background:var(--surface, #fff);color:var(--text, #0f172a)' });
    box.appendChild(el('h1', { style: 'font-size:1.35rem;margin:0 0 8px' }, 'Aplikasi belum termuat'));
    box.appendChild(el('p', { style: 'margin:0 0 18px;line-height:1.55;color:var(--muted, #475569)' }, reason === 'timeout'
      ? 'Halaman membutuhkan waktu lebih lama dari biasanya. Periksa koneksi internet, lalu muat ulang halaman.'
      : 'Sebagian berkas aplikasi gagal diunduh. Periksa koneksi internet, lalu muat ulang halaman.'));
    var btn = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'boot-reload' }, 'Muat ulang');
    btn.addEventListener('click', function () { clearRetry(); location.reload(); });
    box.appendChild(btn);
    main.appendChild(box);
  }

  function fail(reason) {
    if (booted || shown) return;
    if (reason !== 'timeout' && !recentRetry()) { markRetry(); location.reload(); return; }
    showFallback(reason);
  }

  // Kegagalan unduh modul: event "error" pada elemen <script> (tidak menggelembung, jadi pakai fase capture).
  window.addEventListener('error', function (e) {
    if (booted) return;
    var t = e && e.target;
    // Elemen lain yang gagal (gambar, font, stylesheet) tidak menghentikan aplikasi; abaikan.
    if (t && t !== window && t.nodeType === 1) { if (t.tagName === 'SCRIPT' && t.type === 'module') fail('load'); return; }
    // Galat saat evaluasi modul sebelum aplikasi siap: beri jeda singkat, lalu periksa apakah aplikasi tetap berjalan.
    setTimeout(function () { if (!booted) fail('error'); }, 1500);
  }, true);

  timer = setTimeout(function () { if (!booted) fail('timeout'); }, TIMEOUT_MS);

  window.SiakadBoot = {
    ready: function () {
      if (booted) return;
      booted = true;
      clearTimeout(timer);
      clearRetry();
      var fb = document.getElementById('boot-fallback');
      if (fb && fb.parentNode) fb.parentNode.removeChild(fb);
    },
  };
})();
