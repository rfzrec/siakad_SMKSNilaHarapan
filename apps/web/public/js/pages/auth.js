import { api, state, loadMe } from "../api.js";
import {
  esc,
  icon,
  formFields,
  readForm,
  showErrors,
  withLoading,
  toast,
  attachPasswordToggles,
} from "../ui.js";
import { navigate } from "../main.js";

// Panel samping portal: latar foto sekolah berlapis biru tua (bahasa visual yang sama dengan hero beranda).
const SIDE_ICONS = ["key-round", "layout-dashboard", "shield-check", "file-check", "bell"];
const side = (title, items) => `
  <div class="auth-side">
    <div class="auth-side-media" aria-hidden="true"><img src="/assets/company-profile-banner.jpg" alt="" decoding="async"></div>
    <div class="auth-side-inner">
      <a class="auth-brand" href="/" aria-label="Kembali ke beranda"><img src="${esc(state.branding?.logo_path || "/assets/logo-sekolah.jpeg")}" alt=""><span><strong>SMK SWASTA NILA HARAPAN</strong><small>Sistem Informasi Akademik</small></span></a>
      <div class="auth-side-body">
        <div class="caption auth-cap" data-reveal>Portal</div>
        <h2 data-split>${esc(title)}</h2>
        <ul class="auth-points" data-stagger>
          ${items.map((i, k) => `<li data-reveal><span class="auth-point-ic">${icon(SIDE_ICONS[k] || "check")}</span><span>${esc(i)}</span></li>`).join("")}
        </ul>
      </div>
      <div class="auth-help" id="bantuan" data-testid="portal-help" data-reveal>
        <h3>${icon("life-buoy")} Bantuan akses</h3>
        <p>
          Akun staf dibuat oleh Superadmin. Pendaftar dapat membuat akun
          sendiri melalui Registrasi. Jika lupa kata sandi, gunakan
          Pemulihan Kata Sandi atau hubungi Admin Sekolah.
        </p>
      </div>
    </div>
  </div>
`;
const FORM_ICON = { "login-form": "log-in", "register-form": "user-plus", "forgot-form": "key-round", "reset-form": "lock-keyhole" };

// ======================================================
// CLOUDFLARE TURNSTILE (khusus form login)
// ======================================================
// Penyebab macet yang ditangani di sini:
// 1. turnstile.ready() pada skrip yang disisipkan dinamis tidak dijamin terpanggil; diganti pola resmi
//    render=explicit&onload=<callback> sehingga widget dirender tepat setelah API siap.
// 2. Pemuatan api.js tidak memiliki batas waktu, dan tag skrip yang gagal tertinggal di DOM sehingga
//    percobaan berikutnya menunggu event "load" yang tidak akan pernah terjadi.
// 3. Widget lama tidak pernah di-remove saat halaman login diganti (SPA), sehingga widget yatim tetap
//    berjalan dan dapat mengganggu widget baru.
// 4. Tidak ada pemulihan bila widget berhenti di status "memverifikasi"; kini ada watchdog, status
//    yang terlihat pengguna, tombol "Coba lagi", dan tombol Masuk menunggu token alih-alih langsung gagal.
const TURNSTILE_ONLOAD = "__siakadTurnstileOnload";
const TURNSTILE_SRC = `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=${TURNSTILE_ONLOAD}`;
const TURNSTILE_LOAD_TIMEOUT_MS = 15000; // batas memuat api.js
const TURNSTILE_STALL_MS = 30000; // batas widget tanpa hasil (di luar tantangan interaktif)
const TURNSTILE_SUBMIT_WAIT_MS = 20000; // lama tombol Masuk menunggu token verifikasi

let turnstileLoad = null; // { promise, resolve, reject, timer }
let activeTurnstile = null; // pengendali widget yang sedang tampil
let authNavSeq = 0; // bertambah setiap navigasi; mencegah render login yang sudah usang

// Dipanggil oleh api.js Cloudflare (parameter onload) setelah window.turnstile siap.
// Fungsi global ini sengaja permanen agar skrip yang terlambat dimuat tidak memicu galat.
window[TURNSTILE_ONLOAD] = () => {
  if (!turnstileLoad) return;
  const pending = turnstileLoad;
  clearTimeout(pending.timer);
  if (window.turnstile?.render) pending.resolve(window.turnstile);
  else {
    turnstileLoad = null;
    pending.reject(Object.assign(new Error("API Cloudflare Turnstile tidak tersedia."), { kind: "load-error" }));
  }
};

function loadTurnstile() {
  if (window.turnstile?.render) return Promise.resolve(window.turnstile);
  if (turnstileLoad) return turnstileLoad.promise;

  // Tag skrip Turnstile lama yang gagal dimuat harus dibuang; jika dibiarkan, event load/error
  // tidak akan terpanggil lagi dan pemuatan berikutnya menunggu tanpa akhir.
  document
    .querySelectorAll('script[data-turnstile], script[src*="challenges.cloudflare.com/turnstile/v0/api.js"]')
    .forEach((s) => s.remove());

  const pending = {};
  pending.promise = new Promise((resolve, reject) => {
    pending.resolve = resolve;
    pending.reject = reject;
  });
  const fail = (message, kind, script) => {
    if (turnstileLoad !== pending) return;
    turnstileLoad = null;
    clearTimeout(pending.timer);
    // Skrip yang gagal (onerror) dibuang agar "Coba lagi" mengunduh ulang. Skrip yang hanya lambat
    // dibiarkan: bila akhirnya selesai, window.turnstile tersedia dan langsung dipakai.
    if (kind === "load-error") script.remove();
    pending.reject(Object.assign(new Error(message), { kind }));
  };

  const script = document.createElement("script");
  script.src = TURNSTILE_SRC;
  script.async = true;
  script.defer = true;
  script.dataset.turnstile = "true";
  script.onerror = () => fail("Skrip verifikasi Cloudflare gagal dimuat.", "load-error", script);
  pending.timer = setTimeout(
    () => fail("Skrip verifikasi Cloudflare terlalu lama dimuat.", "load-timeout", script),
    TURNSTILE_LOAD_TIMEOUT_MS,
  );
  turnstileLoad = pending;
  document.head.appendChild(script);
  return pending.promise;
}

function destroyActiveTurnstile() {
  if (activeTurnstile) {
    activeTurnstile.destroy();
    activeTurnstile = null;
  }
}

// Setiap perpindahan halaman SPA menutup widget login yang masih aktif.
const onAuthNavigate = () => {
  authNavSeq += 1;
  destroyActiveTurnstile();
};
window.addEventListener("app:navigate", onAuthNavigate);
window.addEventListener("popstate", onAuthNavigate);

// Kode galat yang tidak pulih dengan percobaan ulang (Cloudflare Turnstile client-side error codes).
function turnstileErrorInfo(code) {
  const c = String(code || "");
  if (c === "110200")
    return { fatal: true, text: `Domain ini belum diizinkan pada widget Cloudflare Turnstile (kode ${c}). Administrator perlu menambahkan hostname pada dasbor Cloudflare.` };
  if (c === "110100" || c === "110110")
    return { fatal: true, text: `Site Key Cloudflare Turnstile tidak valid atau tidak aktif (kode ${c}). Hubungi administrator.` };
  if (c === "110500")
    return { fatal: true, text: `Browser ini tidak didukung Cloudflare Turnstile (kode ${c}). Perbarui browser atau gunakan browser lain.` };
  if (c === "110510")
    return { fatal: true, text: `User-agent browser berubah selama verifikasi (kode ${c}). Nonaktifkan ekstensi pengubah user-agent, lalu coba lagi.` };
  if (c === "200100")
    return { fatal: true, text: `Jam atau tanggal perangkat tidak sesuai (kode ${c}). Atur waktu perangkat secara otomatis, lalu coba lagi.` };
  if (c === "200010" || c.startsWith("105"))
    return { fatal: true, reload: true, text: `Skrip verifikasi tersimpan tidak valid (kode ${c}). Bersihkan cache browser lalu muat ulang halaman.` };
  return { fatal: false, text: `Verifikasi Cloudflare gagal${c ? ` (kode ${c})` : ""}. Sistem mencoba ulang otomatis.` };
}

// Pengendali widget Turnstile pada satu form login.
function createTurnstile(form, siteKey) {
  const box = form.querySelector(".turnstile-container");
  const statusEl = form.querySelector(".turnstile-status");
  const tokenInput = form.querySelector('[name="turnstile_token"]');
  const waiters = [];
  let ts = null;
  let widgetId = null;
  let phase = "loading"; // loading | pending | ready | error | fatal | load-error | load-timeout | config-error
  let statusText = "";
  let destroyed = false;
  let interactive = false;
  let stallTimer = null;
  let stallResets = 0;

  const setStatus = (kind, text, action) => {
    statusText = text;
    if (!statusEl) return;
    statusEl.dataset.state = kind;
    statusEl.innerHTML = `<span>${esc(text)}</span>${
      action ? `<button type="button" class="btn btn-ghost btn-sm" data-turnstile-retry data-testid="turnstile-retry-btn">${esc(action)}</button>` : ""
    }`;
  };
  const setToken = (token) => {
    tokenInput.value = token || "";
    if (token) waiters.splice(0).forEach((w) => w.resolve(token));
  };
  const failWaiters = (message) => waiters.splice(0).forEach((w) => w.reject(new Error(message)));
  const clearStall = () => {
    clearTimeout(stallTimer);
    stallTimer = null;
  };
  const removeWidget = () => {
    if (ts && widgetId !== null && widgetId !== undefined) {
      try { ts.remove(widgetId); } catch { /* widget sudah tidak ada */ }
    }
    widgetId = null;
  };

  const armStall = () => {
    clearStall();
    stallTimer = setTimeout(() => {
      if (destroyed || tokenInput.value || interactive) return;
      if (stallResets < 1) {
        stallResets += 1;
        setStatus("loading", "Verifikasi lebih lama dari biasanya, memulai ulang verifikasi…");
        renderFresh(false);
      } else {
        phase = "error";
        setStatus("error", "Verifikasi Cloudflare belum merespons. Periksa koneksi internet, lalu coba lagi.", "Coba lagi");
        failWaiters(statusText);
      }
    }, TURNSTILE_STALL_MS);
  };

  const options = () => ({
    sitekey: siteKey,
    retry: "auto",
    "retry-interval": 5000,
    "refresh-expired": "auto",
    "refresh-timeout": "auto",
    callback: (token) => {
      if (destroyed) return;
      clearStall();
      interactive = false;
      stallResets = 0;
      phase = "ready";
      setToken(token);
      setStatus("ok", "Verifikasi berhasil. Silakan masuk.");
    },
    "expired-callback": () => {
      if (destroyed) return;
      setToken("");
      phase = "pending";
      setStatus("loading", "Token verifikasi kedaluwarsa, sedang diperbarui otomatis…");
      armStall();
    },
    "timeout-callback": () => {
      if (destroyed) return;
      setToken("");
      interactive = false;
      phase = "pending";
      setStatus("loading", "Waktu tantangan habis, verifikasi diperbarui otomatis…");
      armStall();
    },
    "before-interactive-callback": () => {
      if (destroyed) return;
      interactive = true;
      clearStall();
      setStatus("loading", "Selesaikan tantangan pada kotak verifikasi di atas.");
    },
    "after-interactive-callback": () => {
      if (destroyed) return;
      interactive = false;
      armStall();
    },
    "unsupported-callback": () => {
      if (destroyed) return;
      clearStall();
      phase = "fatal";
      setStatus("error", "Browser ini tidak didukung Cloudflare Turnstile. Gunakan browser lain yang lebih baru.");
      failWaiters(statusText);
    },
    "error-callback": (code) => {
      if (destroyed) return true;
      setToken("");
      clearStall();
      console.warn("[Turnstile] error-callback:", code);
      const info = turnstileErrorInfo(code);
      if (info.fatal) {
        phase = info.reload ? "load-timeout" : "fatal";
        setStatus("error", info.text, info.reload ? "Muat ulang halaman" : null);
        failWaiters(info.text);
      } else {
        // retry:auto tetap berjalan; watchdog memastikan pengguna mendapat tombol bila tidak pulih.
        phase = "error";
        setStatus("error", info.text, "Coba lagi");
        armStall();
      }
      return true; // galat sudah ditangani dan dicatat di atas
    },
  });

  function renderFresh(resetStallCount = true) {
    if (destroyed || !ts || !box.isConnected) return;
    if (resetStallCount) stallResets = 0;
    clearStall();
    removeWidget();
    box.innerHTML = "";
    setToken("");
    interactive = false;
    phase = "pending";
    if (resetStallCount) setStatus("loading", "Memverifikasi bahwa Anda bukan robot…");
    try {
      widgetId = ts.render(box, options());
    } catch (err) {
      console.error("[Turnstile] render gagal:", err);
      widgetId = null;
    }
    if (widgetId === null || widgetId === undefined) {
      phase = "error";
      setStatus("error", "Kotak verifikasi Cloudflare gagal ditampilkan.", "Coba lagi");
      failWaiters(statusText);
      return;
    }
    armStall();
  }

  async function start() {
    phase = "loading";
    setStatus("loading", "Memuat verifikasi Cloudflare…");
    try {
      ts = await loadTurnstile();
    } catch (err) {
      if (destroyed) return;
      console.error("[Turnstile] pemuatan gagal:", err);
      phase = err.kind === "load-timeout" ? "load-timeout" : "load-error";
      setStatus(
        "error",
        `${err.message} Periksa koneksi internet atau ekstensi pemblokir skrip, lalu coba lagi.`,
        phase === "load-timeout" ? "Muat ulang halaman" : "Coba lagi",
      );
      failWaiters(statusText);
      return;
    }
    if (destroyed) return;
    renderFresh();
  }

  const retry = () => {
    if (destroyed) return;
    if (phase === "load-timeout" || phase === "config-error") {
      location.reload();
      return;
    }
    if (!ts) {
      // Lihat apakah skrip yang lambat ternyata sudah selesai; jika belum, muat ulang skrip.
      if (window.turnstile?.render) {
        ts = window.turnstile;
        renderFresh();
      } else start();
      return;
    }
    renderFresh();
  };

  statusEl?.addEventListener("click", (e) => {
    if (e.target.closest("[data-turnstile-retry]")) retry();
  });

  // Halaman yang dipulihkan dari back-forward cache membawa token lama yang mungkin sudah kedaluwarsa.
  const onPageShow = (e) => {
    if (e.persisted && !destroyed && ts) renderFresh();
  };
  window.addEventListener("pageshow", onPageShow);

  return {
    start,
    configError(message) {
      phase = "config-error";
      setStatus("error", message, "Muat ulang halaman");
    },
    // Menunggu token tersedia (mis. pengguna menekan Masuk saat widget masih memverifikasi).
    waitForToken(ms = TURNSTILE_SUBMIT_WAIT_MS) {
      if (tokenInput.value) return Promise.resolve(tokenInput.value);
      if (["fatal", "load-timeout", "config-error"].includes(phase)) return Promise.reject(new Error(statusText));
      if (phase === "error") renderFresh();
      else if (phase === "load-error") start();
      return new Promise((resolve, reject) => {
        const waiter = {};
        const timer = setTimeout(() => {
          const i = waiters.indexOf(waiter);
          if (i >= 0) waiters.splice(i, 1);
          reject(new Error(interactive
            ? "Selesaikan tantangan pada kotak verifikasi Cloudflare, lalu klik Masuk lagi."
            : "Verifikasi Cloudflare belum selesai. Tunggu hingga kotak verifikasi menyatakan berhasil, lalu klik Masuk lagi."));
        }, ms);
        waiter.resolve = (t) => { clearTimeout(timer); resolve(t); };
        waiter.reject = (err) => { clearTimeout(timer); reject(err); };
        waiters.push(waiter);
      });
    },
    // Token Turnstile hanya sah untuk satu kali Siteverify. Setelah login gagal, minta token baru.
    consumed(success) {
      setToken("");
      if (!success && !destroyed) renderFresh();
    },
    destroy() {
      destroyed = true;
      clearStall();
      removeWidget();
      window.removeEventListener("pageshow", onPageShow);
      failWaiters("Halaman login sudah ditutup.");
    },
  };
}

// Membuat form autentikasi.
function mountForm(
  main,
  {
    title,
    sub,
    fields,
    submit,
    testid,
    onSubmit,
    footer,
    sideTitle,
    sideItems,
  },
) {
  main.innerHTML = `
    <div class="auth-wrap">
      ${side(sideTitle, sideItems)}

      <div class="auth-main">
        <div class="auth-card" data-reveal>
          <div class="auth-card-head">
            <span class="auth-card-ic" aria-hidden="true">${icon(FORM_ICON[testid] || "log-in")}</span>
            <div>
              <h1 data-testid="page-title">${esc(title)}</h1>
              <p class="muted">${sub}</p>
            </div>
          </div>

          <form novalidate data-testid="${testid}">
            ${formFields(fields)}

            ${
              testid === "login-form"
                ? `<div class="turnstile-block mt" data-testid="turnstile-block">
                    <div class="turnstile-container"></div>
                    <div class="turnstile-status" role="status" aria-live="polite" data-testid="turnstile-status"></div>
                  </div>`
                : ""
            }

            <button
              class="btn btn-primary mt"
              style="width:100%"
              type="submit"
              data-testid="${testid}-submit"
            >
              ${esc(submit)}
            </button>
          </form>

          <div class="mt subtle">${footer}</div>
        </div>
      </div>
    </div>
  `;

  const form = main.querySelector("form");

  // Hidden input untuk menyimpan token Turnstile.
  if (testid === "login-form") {
    const hidden = document.createElement("input");
    hidden.type = "hidden";
    hidden.name = "turnstile_token";
    form.appendChild(hidden);
  }

  // Ikon mata di dalam kolom kata sandi untuk menampilkan/menyembunyikan isi.
  attachPasswordToggles(form);

  // Proses submit form.
  form.onsubmit = (e) => {
    e.preventDefault();

    withLoading(form.querySelector("[type=submit]"), async () => {
      try {
        await onSubmit(readForm(form, fields), form);
      } catch (err) {
        showErrors(form, err);
      }
    });
  };

  return form;
}

const PORTAL_INFO = [
  "Satu akun untuk SPMB dan layanan internal sekolah.",
  "Dashboard menyesuaikan peran yang ditetapkan sekolah.",
  "Data pribadi dilindungi dan hanya dapat diakses pihak berwenang.",
];

// ======================================================
// LOGIN
// ======================================================

export async function login(main, params, query) {
  if (state.user) {
    navigate("/dashboard", true);
    return;
  }

  // Widget dari kunjungan sebelumnya (mis. kembali ke /portal) ditutup sebelum membuat yang baru.
  destroyActiveTurnstile();
  const navSeq = authNavSeq;

  // Mengambil konfigurasi Site Key dari backend. Kegagalan tidak membuat halaman login kosong.
  let siteKey = "";
  let configError = null;
  try {
    siteKey = (await api("/auth/turnstile-config"))?.siteKey || "";
  } catch (err) {
    configError = err;
  }

  // Pengguna sudah berpindah halaman selama menunggu konfigurasi; jangan timpa halaman baru.
  if (navSeq !== authNavSeq) return;
  // Render login ganda tanpa navigasi (jarang): pastikan hanya satu widget yang hidup.
  destroyActiveTurnstile();

  let turnstile = null; // pengendali widget (createTurnstile)

  const form = mountForm(main, {
    title:
      ["ppdb", "spmb"].includes(query.get("from")) ? "Login Pendaftar" : "Masuk Portal",

    sub: "Gunakan email dan kata sandi akun Anda.",
    testid: "login-form",
    submit: "Masuk",

    sideTitle: "Layanan internal sekolah",
    sideItems: PORTAL_INFO,

    fields: [
      {
        name: "email",
        label: "Email",
        type: "email",
        required: true,
        full: true,
        autocomplete: "username",
      },
      {
        name: "password",
        label: "Kata sandi",
        type: "password",
        required: true,
        full: true,
        autocomplete: "current-password",
      },
    ],

    footer: `
      <div class="auth-footer-line">Belum punya akun pendaftar SPMB?
      <a href="/portal/daftar" data-testid="register-link">
        Registrasi sekarang
      </a></div>
    `,

    onSubmit: async (v) => {
      if (configError) {
        throw new Error("Konfigurasi verifikasi Cloudflare gagal diambil dari server. Muat ulang halaman.");
      }
      if (!siteKey || !turnstile) {
        throw new Error("Cloudflare Turnstile belum dikonfigurasi. Administrator perlu mengisi Site Key.");
      }

      // Bila widget masih memverifikasi, tombol Masuk menunggu token (dengan batas waktu)
      // alih-alih langsung menolak; bila widget dalam keadaan gagal, verifikasi diulang otomatis.
      const token = await turnstile.waitForToken();

      try {
        // Proses login tetap menggunakan endpoint backend lama.
        await api("/auth/login", {
          method: "POST",
          body: {
            email: v.email,
            password: v.password,
            turnstile_token: token,
          },
        });
      } catch (err) {
        // Token sudah terpakai (sekali pakai): minta token baru tanpa memuat ulang halaman.
        turnstile.consumed(false);
        // Pesan error tetap ditampilkan oleh showErrors().
        throw err;
      }
      turnstile.consumed(true);

      await loadMe();

      toast(`Selamat datang, ${state.user.full_name}.`);

      navigate("/dashboard");
    },
  });

  // Tautan "Lupa kata sandi?" diletakkan sejajar label kata sandi (pola umum aplikasi profesional).
  const pwLabel = form.querySelector('label[for="f-password"]');
  if (pwLabel) {
    const row = document.createElement("div");
    row.className = "label-row";
    pwLabel.replaceWith(row);
    row.appendChild(pwLabel);
    row.insertAdjacentHTML("beforeend", '<a href="/portal/lupa-sandi" class="forgot-link" data-testid="forgot-password-link">Lupa kata sandi?</a>');
  }

  turnstile = createTurnstile(form, siteKey);
  activeTurnstile = turnstile;

  if (configError) {
    console.error("[Turnstile] konfigurasi gagal diambil:", configError);
    turnstile.configError("Konfigurasi verifikasi Cloudflare gagal diambil dari server.");
    return;
  }

  // Site Key belum tersedia.
  if (!siteKey) {
    const statusEl = form.querySelector(".turnstile-status");
    statusEl.dataset.state = "error";
    statusEl.textContent = "Cloudflare Turnstile belum dikonfigurasi. Administrator perlu mengisi Site Key.";
    return;
  }

  // Memuat API Cloudflare lalu merender widget (tanpa menahan tampilan form).
  turnstile.start();
}

// ======================================================
// REGISTRASI
// ======================================================

export async function register(main) {
  if (state.user) {
    navigate("/dashboard", true);
    return;
  }

  mountForm(main, {
    title: "Registrasi Pendaftar",

    sub: "Akun ini khusus untuk calon peserta didik. Akun staf dibuat oleh sekolah.",

    testid: "register-form",
    submit: "Buat Akun",

    sideTitle: "SPMB Online",

    sideItems: [
      "Simpan formulir sebagai draf dan lanjutkan kapan saja.",
      "Unggah dokumen dan pantau status verifikasi.",
      "Lihat hasil seleksi resmi dan lakukan daftar ulang.",
    ],

    fields: [
      {
        name: "full_name",
        label: "Nama lengkap calon peserta didik",
        required: true,
        full: true,
      },
      {
        name: "email",
        label: "Email",
        type: "email",
        required: true,
        full: true,
        autocomplete: "email",
      },
      {
        name: "password",
        label: "Kata sandi",
        type: "password",
        required: true,
        full: true,
        help: "Minimal 8 karakter, mengandung huruf dan angka.",
        autocomplete: "new-password",
      },
      {
        name: "password2",
        label: "Ulangi kata sandi",
        type: "password",
        required: true,
        full: true,
        autocomplete: "new-password",
      },
    ],

    footer: `
      Sudah punya akun?
      <a href="/portal?from=spmb">Login Pendaftar</a>
    `,

    onSubmit: async (v, form) => {
      if (v.password !== v.password2) {
        showErrors(form, {
          message: "Konfirmasi kata sandi tidak sama.",
          details: [
            {
              field: "password2",
              message: "Tidak sama dengan kata sandi.",
            },
          ],
        });

        return;
      }

      await api("/auth/register", {
        method: "POST",
        body: {
          full_name: v.full_name,
          email: v.email,
          password: v.password,
        },
      });

      await loadMe();

      toast("Registrasi berhasil. Silakan lengkapi formulir pendaftaran.");

      navigate("/dashboard/formulir");
    },
  });
}

// ======================================================
// LUPA KATA SANDI
// ======================================================

export async function forgot(main) {
  mountForm(main, {
    title: "Pemulihan Kata Sandi",

    sub: "Masukkan email akun Anda. Bila terdaftar, instruksi pemulihan akan dikirim.",

    testid: "forgot-form",
    submit: "Kirim Instruksi",

    sideTitle: "Pemulihan akun",

    sideItems: [
      "Tautan pemulihan berlaku 60 menit dan hanya dapat dipakai sekali.",
      "Layanan email sekolah belum dikonfigurasi; hubungi Admin Sekolah bila tidak menerima tautan.",
    ],

    fields: [
      {
        name: "email",
        label: "Email",
        type: "email",
        required: true,
        full: true,
      },
    ],

    footer: `
      <a href="/portal">Kembali ke login</a>
    `,

    onSubmit: async (v, form) => {
      const r = await api("/auth/forgot-password", {
        method: "POST",
        body: v,
      });

      form.innerHTML = `
        <div class="notice" data-testid="forgot-success">
          ${icon("mail-check")}
          <span>${esc(r.message)}</span>
        </div>
      `;

      window.lucide?.createIcons();
    },
  });
}

// ======================================================
// RESET KATA SANDI
// ======================================================

export async function reset(main, params, query) {
  mountForm(main, {
    title: "Atur Kata Sandi Baru",

    sub: "Buat kata sandi baru untuk akun Anda.",

    testid: "reset-form",
    submit: "Simpan Kata Sandi",

    sideTitle: "Pemulihan akun",

    sideItems: [
      "Seluruh sesi login lama akan diakhiri setelah kata sandi diganti.",
    ],

    fields: [
      {
        name: "password",
        label: "Kata sandi baru",
        type: "password",
        required: true,
        full: true,
        help: "Minimal 8 karakter, huruf dan angka.",
      },
    ],

    footer: `
      <a href="/portal">Kembali ke login</a>
    `,

    onSubmit: async (v) => {
      await api("/auth/reset-password", {
        method: "POST",
        body: {
          token: query.get("token") || "",
          password: v.password,
        },
      });

      toast("Kata sandi diperbarui. Silakan login.");

      navigate("/portal");
    },
  });
}
