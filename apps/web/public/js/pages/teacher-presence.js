// Presensi guru (revisi 2026-12)
// Guru: presensi masuk (sekali) -> foto kegiatan per jadwal roster -> presensi keluar (sekali).
// Operator: rekap presensi harian semua guru dan koreksi bila sistem gagal mendeteksi kehadiran.
import { api, state } from '../api.js';
import { esc, $, $$, icon, icons, toast, empty, withLoading, confirmDialog, fmtDate, fmtDateTime, openModal, chip, kpi, pageHead, todayJakarta } from '../ui.js';

const hm = (t) => String(t || '').slice(0, 5);
const timeOf = (dt) => (dt ? String(dt).slice(11, 16) : '—');
const rupiah = (n) => `Rp${Math.round(Number(n || 0)).toLocaleString('id-ID')}`;
const jp = (n) => `${Number(n || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })} JP`;
const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const longDate = (ymd) => { const d = new Date(`${ymd}T00:00:00`); return `${DAY_NAMES[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };

export const DAILY_STATUS = {
  present: ['Tepat waktu', 'ok', 'badge-check'], late: ['Terlambat', 'warn', 'alarm-clock'], permission: ['Izin', 'info', 'mail'],
  sick: ['Sakit', 'info', 'thermometer'], duty: ['Dinas luar', 'info', 'briefcase'], absent: ['Tidak hadir', 'bad', 'circle-x'],
};
const CORRECTION_CATEGORY = { network_failure: 'Gangguan jaringan', device_failure: 'Gangguan perangkat', system_error: 'Kesalahan sistem', official_duty: 'Tugas dinas', permission: 'Izin', sick: 'Sakit', other: 'Lainnya' };
const REVIEW = { pending: ['Menunggu verifikasi', 'warn', 'hourglass'], approved: ['Disetujui', 'ok', 'check'], returned: ['Ditolak', 'bad', 'x'], none: ['Foto belum lengkap', 'neutral', 'image'] };
const FLAG = { inside: ['Di area sekolah', 'ok'], outside: ['Di luar radius', 'warn'], low_accuracy: ['Akurasi GPS rendah', 'warn'], mock: ['Lokasi palsu terdeteksi', 'bad'], unavailable: ['Lokasi tidak tersedia', 'neutral'] };
const dailyChip = (d) => {
  if (!d) return chip('Belum presensi', 'neutral', 'circle-dashed');
  const [l, t, i] = DAILY_STATUS[d.status] || [d.status, 'neutral', 'circle'];
  return chip(d.status === 'late' && d.late_minutes ? `${l} ${d.late_minutes} menit` : l, t, i);
};

// ---------------------------------------------------------------------
// Kamera & lokasi
// ---------------------------------------------------------------------
const stopStream = (video) => { if (video?.srcObject) { video.srcObject.getTracks().forEach((t) => t.stop()); video.srcObject = null; } };
async function countCameras() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length; } catch { return 1; }
}
async function openCamera(video, facing = 'user') {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Browser tidak mendukung kamera. Gunakan browser modern melalui HTTPS.');
  stopStream(video);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }); }
  catch (err) {
    if (err?.name === 'NotAllowedError') throw new Error('Izin kamera ditolak. Izinkan akses kamera untuk situs ini lalu coba lagi.');
    if (err?.name === 'NotFoundError') throw new Error('Kamera tidak ditemukan pada perangkat ini.');
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
  video.srcObject = stream; video.hidden = false; await video.play();
  const setting = stream.getVideoTracks()[0]?.getSettings?.() || {};
  return setting.facingMode === 'environment' ? 'environment' : setting.facingMode === 'user' ? 'user' : facing;
}

// Bundle Capacitor selalu dimuat. Plugin native hanya dipakai di shell Android/iOS; browser memakai Geolocation API.
export async function getLocation() {
  const capacitor = window.Capacitor;
  const platform = capacitor?.getPlatform?.() || 'web';
  const isNative = platform !== 'web' || !!capacitor?.isNativePlatform?.();
  if (isNative) {
    const platformName = platform === 'ios' ? 'iOS' : platform === 'android' ? 'Android' : 'perangkat native';
    const native = capacitor?.Plugins?.LocationIntegrity;
    const available = typeof capacitor?.isPluginAvailable === 'function' ? capacitor.isPluginAvailable('LocationIntegrity') : !!native;
    if (!available || typeof native?.getCurrentLocation !== 'function') throw new Error(`Plugin pemeriksaan lokasi untuk ${platformName} belum terpasang. Bangun bridge Capacitor lalu sinkronkan proyek ${platformName} (npm run sync).`);
    const r = await native.getCurrentLocation();
    if (!Number.isFinite(Number(r.latitude)) || !Number.isFinite(Number(r.longitude)) || !Number.isFinite(Number(r.accuracy_m))) throw new Error(`Plugin lokasi ${platformName} mengembalikan koordinat yang tidak valid.`);
    return { ...r, location_source: 'capacitor', mock_location: r.nativeMockSignal === false ? 'unknown' : String(!!r.isMock) };
  }
  if (!navigator.geolocation) throw new Error('Lokasi tidak didukung browser.');
  const pos = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, (err) => {
    const messages = { 1: 'Izin lokasi ditolak browser. Izinkan akses lokasi untuk situs ini lalu coba lagi.', 2: 'Lokasi perangkat tidak tersedia. Aktifkan layanan lokasi/GPS lalu coba lagi.', 3: 'Waktu pengambilan lokasi habis. Pastikan GPS aktif dan sinyal memadai lalu coba lagi.' };
    reject(new Error(messages[err?.code] || err?.message || 'Gagal memperoleh lokasi dari browser.'));
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }));
  return { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy_m: pos.coords.accuracy, location_source: 'browser', mock_location: 'unknown' };
}
function appendLocation(form, loc) {
  if (!loc) return;
  form.append('latitude', String(loc.latitude)); form.append('longitude', String(loc.longitude)); form.append('accuracy_m', String(loc.accuracy_m));
  form.append('location_source', loc.location_source); form.append('mock_location', loc.mock_location);
  if (loc.networkLatitude != null) { form.append('network_latitude', String(loc.networkLatitude)); form.append('network_longitude', String(loc.networkLongitude)); form.append('network_accuracy_m', String(loc.networkAccuracy)); form.append('network_timestamp', String(loc.networkTimestamp)); }
}

// Gambar frame kamera ke kanvas. Kamera depan dicerminkan pada pratinjau, tetapi foto disimpan tidak terbalik.
function drawFrame(video, maxW = 1280) {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) throw new Error('Kamera belum siap. Tunggu sebentar lalu coba lagi.');
  const scale = Math.min(1, maxW / w);
  const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c;
}
// Cap foto kegiatan: tanggal, jam, lokasi, identitas pertemuan. Digambar langsung pada foto.
function stampCanvas(canvas, lines) {
  const ctx = canvas.getContext('2d');
  const pad = Math.round(canvas.width * 0.022); const size = Math.max(14, Math.round(canvas.width * 0.022)); const lh = Math.round(size * 1.38);
  const band = pad * 2 + lh * lines.length;
  const g = ctx.createLinearGradient(0, canvas.height - band - pad * 2, 0, canvas.height);
  g.addColorStop(0, 'rgba(8,20,40,0)'); g.addColorStop(0.35, 'rgba(8,20,40,.72)'); g.addColorStop(1, 'rgba(8,20,40,.9)');
  ctx.fillStyle = g; ctx.fillRect(0, canvas.height - band - pad * 2, canvas.width, band + pad * 2);
  ctx.fillStyle = '#F6D365'; ctx.fillRect(pad, canvas.height - band, Math.max(4, Math.round(size * 0.22)), lh * lines.length);
  lines.forEach((line, i) => {
    ctx.font = `${i === 0 ? '700' : '500'} ${i === 0 ? Math.round(size * 1.08) : size}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = i === 0 ? '#FFFFFF' : 'rgba(255,255,255,.9)';
    ctx.fillText(line, pad * 2, canvas.height - band + lh * (i + 0.78), canvas.width - pad * 3);
  });
}
const toBlob = (canvas, q = 0.88) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal memproses foto.'))), 'image/jpeg', q));
const stampTime = (date = new Date()) => {
  const f = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  return `${f.format(date).replace(/\./g, ':')} WIB`;
};

// Modal kamera bersama.
// - mode "daily": verifikasi wajah (pendaftaran / presensi masuk-keluar). Setelah foto diambil, frame terakhir
//   dibekukan sebagai pratinjau selama server memeriksa lokasi, liveness, dan kecocokan wajah, sehingga layar
//   tidak pernah kosong. Bila gagal, tombol "Ambil ulang" menyalakan kamera kembali.
// - mode "activity": foto kegiatan bercap tanggal, jam, dan lokasi.
// onCapture menerima { canvas, facing, status, dlg, ui }. ui: status(), step(), stage(), badge(), fail(), success().
const STEP_ICON = { pending: 'circle-dashed', active: 'loader-circle', done: 'circle-check', fail: 'circle-x' };
const FACE_TIPS = [['sun', 'Cahaya cukup'], ['glasses', 'Tanpa masker'], ['user-round', 'Satu wajah'], ['smartphone', 'Sejajar mata']];
function cameraModal({ title, intro, facing = 'user', allowSwitch = true, mode, steps = [], onCapture }) {
  const face = mode === 'daily';
  const dlg = openModal(title, `<div class="cam ${face ? 'cam-face' : ''}">
      <p class="subtle cam-intro">${intro}</p>
      ${steps.length ? `<ol class="cam-steps" aria-label="Tahapan verifikasi">${steps.map((s, i) => `<li data-cam-step="${i}" data-label="${esc(s)}">${icon(STEP_ICON.pending)}<span>${esc(s)}</span></li>`).join('')}</ol>` : ''}
      <div class="cam-stage ${face ? 'is-face' : ''}">
        <video class="cam-video" playsinline muted autoplay></video><canvas class="cam-preview" hidden></canvas>
        ${face ? '<div class="cam-oval" aria-hidden="true"></div><div class="cam-corners" aria-hidden="true"><i></i><i></i><i></i><i></i></div><div class="cam-scan" aria-hidden="true"></div>' : ''}
        <div class="cam-flash" aria-hidden="true"></div>
        <div class="cam-chip" data-cam-facing>${icon('camera')} Kamera</div>
        <div class="cam-badge" data-cam-badge aria-hidden="true"></div>
      </div>
      <p class="cam-status" role="status" aria-live="polite">Menyiapkan kamera…</p>
      ${face ? `<div class="cam-tips">${FACE_TIPS.map(([ic, t]) => `<span>${icon(ic)}${t}</span>`).join('')}</div>` : ''}
      <div class="cam-actions">
        <button type="button" class="btn btn-outline" data-cam-switch hidden>${icon('switch-camera')} Tukar kamera</button>
        <button type="button" class="btn btn-outline" data-cam-retake hidden>${icon('rotate-ccw')} Ambil ulang</button>
        <button type="button" class="btn btn-primary" data-cam-shoot disabled>${icon(face ? 'scan-face' : 'aperture')} ${face ? 'Ambil foto & verifikasi' : 'Ambil foto'}</button>
        <button type="button" class="btn btn-primary" data-cam-send hidden>${icon('send')} Kirim foto</button>
      </div></div>`, 'camera-modal');
  dlg.classList.add('modal-camera');
  const video = $('.cam-video', dlg), preview = $('.cam-preview', dlg), status = $('.cam-status', dlg), stage = $('.cam-stage', dlg), badgeEl = $('[data-cam-badge]', dlg), flash = $('.cam-flash', dlg);
  const btnShoot = $('[data-cam-shoot]', dlg), btnSwitch = $('[data-cam-switch]', dlg), btnRetake = $('[data-cam-retake]', dlg), btnSend = $('[data-cam-send]', dlg);
  let current = facing; let captured = null; let busy = false;

  let badgeKey = '';
  const ui = {
    status(text, tone = '') { status.textContent = text; status.classList.toggle('is-error', tone === 'error'); status.classList.toggle('is-ok', tone === 'ok'); },
    step(i, st) {
      const li = $(`[data-cam-step="${i}"]`, dlg); if (!li) return;
      li.className = st === 'pending' ? '' : `is-${st}`;
      li.innerHTML = `${icon(STEP_ICON[st] || STEP_ICON.pending)}<span>${esc(li.dataset.label)}</span>`; icons();
    },
    stage(st) { stage.classList.remove('is-verifying', 'is-success', 'is-error'); if (st) stage.classList.add(`is-${st}`); },
    badge(ic, text) {
      const key = ic ? `${ic}|${text}` : '';
      if (key === badgeKey) return; badgeKey = key;
      badgeEl.innerHTML = ic ? `${icon(ic)}${esc(text)}` : ''; if (ic) icons();
    },
    fail(message, stepIndex) {
      if (stepIndex != null) ui.step(stepIndex, 'fail');
      ui.stage('error'); ui.badge('circle-x', 'Belum berhasil'); ui.status(message, 'error'); toast(message, 'error');
      btnRetake.hidden = false; btnShoot.hidden = true; busy = false;
    },
    success(text) { ui.stage('success'); ui.badge('badge-check', text); ui.status(text, 'ok'); },
  };

  // Panduan langsung: kecerahan dihitung dari frame kamera; FaceDetector (bila browser mendukung) memeriksa jumlah
  // dan ukuran wajah. Hanya saran, keputusan tetap di server (liveness + CompreFace).
  const probe = document.createElement('canvas'); probe.width = 48; probe.height = 48;
  const probeCtx = probe.getContext('2d', { willReadFrequently: true });
  let detector = null;
  if (face && 'FaceDetector' in window) { try { detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 2 }); } catch { detector = null; } }
  let monitor = 0; let probing = false;
  const stopMonitor = () => { clearInterval(monitor); monitor = 0; stage.classList.remove('is-ready'); };
  const startMonitor = () => {
    stopMonitor(); if (!face) return;
    monitor = setInterval(async () => {
      if (probing || busy || video.hidden || !video.videoWidth) return;
      probing = true;
      try {
        const vw = video.videoWidth, vh = video.videoHeight, s = Math.min(vw, vh);
        probeCtx.drawImage(video, (vw - s) / 2, (vh - s) / 2, s, s, 0, 0, 48, 48);
        const px = probeCtx.getImageData(0, 0, 48, 48).data; let sum = 0;
        for (let i = 0; i < px.length; i += 4) sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
        const lum = sum / (px.length / 4);
        let hint = null;
        if (lum < 50) hint = ['sun-dim', 'Terlalu gelap, cari cahaya'];
        else if (lum > 220) hint = ['sun', 'Terlalu terang atau silau'];
        if (!hint && detector) {
          const faces = await detector.detect(video);
          if (!faces.length) hint = ['scan-face', 'Wajah belum terdeteksi'];
          else if (faces.length > 1) hint = ['users', 'Pastikan hanya satu wajah'];
          else if (faces[0].boundingBox.width / vw < 0.16) hint = ['zoom-in', 'Dekatkan wajah ke kamera'];
        }
        if (busy) return;
        stage.classList.toggle('is-ready', !hint);
        if (hint) ui.badge(...hint); else ui.badge('badge-check', detector ? 'Wajah siap dipindai' : 'Pencahayaan baik');
      } catch { /* frame belum siap */ } finally { probing = false; }
    }, 450);
  };

  const setFacing = (f) => {
    current = f; video.classList.toggle('is-mirrored', f === 'user');
    $('[data-cam-facing]', dlg).innerHTML = `${icon('camera')} ${f === 'environment' ? 'Kamera belakang' : 'Kamera depan'}`; icons();
  };
  const start = async () => {
    try {
      ui.status('Meminta izin kamera…'); btnShoot.disabled = true;
      setFacing(await openCamera(video, current));
      ui.status(face ? 'Posisikan wajah di dalam oval, lalu tekan verifikasi.' : 'Arahkan kamera lalu ambil foto. Foto galeri tidak dapat digunakan.');
      btnShoot.disabled = false;
      startMonitor();
      if (allowSwitch && (await countCameras()) > 1) btnSwitch.hidden = false;
    } catch (err) { ui.status(err.message, 'error'); ui.badge('camera-off', 'Kamera tidak aktif'); toast(err.message, 'error'); }
  };
  // Bekukan frame: tampilkan hasil jepretan pada kanvas pratinjau (dicerminkan sama seperti video) lalu matikan kamera.
  const freeze = (canvas) => {
    preview.width = canvas.width; preview.height = canvas.height; preview.getContext('2d').drawImage(canvas, 0, 0);
    preview.classList.toggle('is-mirrored', current === 'user');
    preview.hidden = false; video.hidden = true; stopMonitor(); stopStream(video);
    flash.classList.remove('is-on'); void flash.offsetWidth; flash.classList.add('is-on');
  };
  const showLive = () => {
    captured = null; busy = false; preview.hidden = true; video.hidden = false;
    btnShoot.hidden = false; btnRetake.hidden = true; btnSend.hidden = true; btnSwitch.hidden = true;
    steps.forEach((_, i) => ui.step(i, 'pending')); ui.stage(''); ui.badge('', '');
  };
  btnSwitch.onclick = () => { current = current === 'user' ? 'environment' : 'user'; start(); };
  // start() menampilkan kembali tombol tukar kamera bila perangkat memiliki lebih dari satu kamera.
  btnRetake.onclick = () => { showLive(); start(); };
  btnShoot.onclick = () => withLoading(btnShoot, async () => {
    let canvas;
    try { canvas = drawFrame(video); } catch (err) { ui.status(err.message, 'error'); return; }
    if (face) {
      busy = true; freeze(canvas);
      btnShoot.hidden = true; btnSwitch.hidden = true;
      ui.stage('verifying'); ui.badge('loader-circle', 'Memverifikasi…');
      try { await onCapture({ canvas, facing: current, status, dlg, ui }); }
      catch (err) { ui.fail(err.message); }
      return;
    }
    try {
      // Mode foto kegiatan: ambil lokasi lalu tampilkan pratinjau bercap sebelum dikirim.
      ui.status('Mengambil lokasi untuk cap foto…');
      let loc = null; let locError = '';
      try { loc = await getLocation(); } catch (err) { locError = err.message; }
      const capturedAt = new Date();
      captured = { canvas, loc, locError, capturedAt, facing: current };
      captured.lines = await onCapture({ ...captured, preview: true });
      stampCanvas(canvas, captured.lines);
      freeze(canvas); preview.classList.remove('is-mirrored');
      btnShoot.hidden = true; btnSwitch.hidden = true; btnRetake.hidden = false; btnSend.hidden = false;
      ui.status(locError ? `Lokasi tidak diperoleh (${locError}). Foto tetap dapat dikirim dan akan ditandai untuk diperiksa Operator.` : 'Periksa cap waktu dan lokasi pada foto, lalu kirim.', locError ? 'error' : '');
    } catch (err) { ui.status(err.message, 'error'); toast(err.message, 'error'); }
  });
  btnSend.onclick = () => withLoading(btnSend, async () => {
    if (!captured) return;
    try { await onCapture({ ...captured, preview: false, status, dlg, ui }); } catch (err) { ui.status(err.message, 'error'); toast(err.message, 'error'); }
  });
  // #modal dipakai bersama semua dialog; lepaskan kelas khusus kamera saat ditutup.
  dlg.addEventListener('close', () => { stopMonitor(); stopStream(video); dlg.classList.remove('modal-camera'); }, { once: true });
  window.addEventListener('app:navigate', () => { stopMonitor(); stopStream(video); if (dlg.open) dlg.close(); }, { once: true });
  start();
  return dlg;
}
// Tahap mana yang gagal, berdasarkan kode galat server (lokasi diperiksa sebelum liveness dan wajah).
const failedStep = (err) => (/^(LOCATION|SCHOOL_GEOFENCE)/.test(err?.code || '') ? 0 : 1);

// ---------------------------------------------------------------------
// GURU · Halaman presensi
// ---------------------------------------------------------------------
export async function teacherPresencePage(el) {
  let data;
  try { data = (await api('/teacher-attendance/today')).data; }
  catch (err) { el.innerHTML = `${pageHead('Presensi Guru', '', '', 'Mengajar')}<div class="form-error">${esc(err.message)}</div>`; return; }
  const { daily, schedules, policy, enrollment, honor_today: honorToday } = data;
  const checkedIn = !!daily && (!!daily.check_in_at || daily.source === 'operator') && ['present', 'late'].includes(daily.status);
  const checkedOut = !!daily?.check_out_at;
  const leave = !!daily && !['present', 'late'].includes(daily.status);
  const photoDone = schedules.filter((s) => s.photos.teacher && s.photos.activity).length;
  const missingPhotos = schedules.filter((s) => !(s.photos.teacher && s.photos.activity) && !['decided'].includes(s.photo_window));
  const scheduledJp = schedules.reduce((n, s) => n + Number(s.jp || 0), 0);
  const step = (n, label, done, active, detail) => `<li class="pstep ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}"><span class="pstep-dot">${done ? icon('check') : n}</span><div><strong>${label}</strong><span>${detail}</span></div></li>`;
  const inEvent = daily?.events?.find((e) => e.event_type === 'check_in');
  const cta = !enrollment ? '' : leave ? '' : !checkedIn
    ? `<button class="btn btn-primary btn-lg" data-daily="check-in" ${!policy.geofence_configured ? 'disabled' : ''}>${icon('scan-face')} Presensi masuk</button>`
    : !checkedOut ? `<button class="btn btn-primary btn-lg" data-daily="check-out">${icon('log-out')} Presensi keluar</button>` : '';
  el.innerHTML = `${pageHead('Presensi Guru', `Presensi masuk dan keluar dilakukan sekali sehari dengan verifikasi wajah, liveness, dan lokasi sehingga langsung berstatus otomatis. Foto kegiatan dikirim untuk setiap jadwal mengajar dan diverifikasi Operator.`, `<span class="clock-chip">${icon('clock')} <span data-live-clock>—</span> WIB</span>`, 'Mengajar')}
    ${!policy.geofence_configured ? `<div class="notice warn mb">${icon('map-pin-off')}<span>Titik lokasi sekolah belum dikonfigurasi Operator. Presensi masuk belum dapat dilakukan.</span></div>` : ''}
    ${!enrollment ? `<section class="card mb enroll-card"><div class="enroll-ic">${icon('scan-face')}</div><div><h3>Daftarkan wajah terlebih dahulu</h3><p class="subtle">Presensi masuk dan keluar memerlukan template wajah. Foto pendaftaran diperiksa liveness sebelum disimpan di CompreFace.</p><label class="check-row"><input type="checkbox" id="face-consent"> Saya menyetujui pemrosesan data biometrik wajah untuk verifikasi presensi sesuai kebijakan sekolah.</label><button class="btn btn-primary mt" id="start-face-enroll">${icon('camera')} Buka kamera & daftarkan wajah</button></div></section>` : ''}
    <section class="card presence-hero mb">
      <div class="presence-hero-main">
        <div class="presence-date"><span class="eyebrow">Hari ini</span><h2>${esc(longDate(data.date))}</h2><div class="row wrap">${dailyChip(daily)}${daily?.source === 'operator' ? chip('Dikoreksi Operator', 'info', 'shield-check') : ''}${checkedOut ? chip(`Keluar ${timeOf(daily.check_out_at)}`, 'neutral', 'log-out') : ''}</div></div>
        <ol class="pstepper">
          ${step(1, 'Presensi masuk', checkedIn || leave, !checkedIn && !leave, daily?.check_in_at ? `${timeOf(daily.check_in_at)} WIB${inEvent ? ' · berhasil diverifikasi sistem' : ''}` : leave ? DAILY_STATUS[daily.status]?.[0] || '' : `Tepat waktu s.d. ${policy.check_in_deadline} WIB`)}
          ${step(2, 'Foto kegiatan', schedules.length > 0 && photoDone === schedules.length, checkedIn && !checkedOut, schedules.length ? `${photoDone}/${schedules.length} pertemuan lengkap` : 'Tidak ada jadwal hari ini')}
          ${step(3, 'Presensi keluar', checkedOut, checkedIn && !checkedOut, checkedOut ? `${timeOf(daily.check_out_at)} WIB${daily.early_checkout ? ' · sebelum jadwal terakhir' : ''}` : 'Setelah tugas hari ini selesai')}
        </ol>
        <div class="presence-cta">${cta}${daily?.status === 'late' ? `<p class="subtle">Terlambat ${daily.late_minutes} menit dari batas ${policy.check_in_deadline} WIB · honor dipotong ${jp(policy.late_deduction_jp)}.</p>` : ''}${daily?.source === 'operator' && daily.correction_reason ? `<p class="subtle">Koreksi Operator (${esc(CORRECTION_CATEGORY[daily.correction_category] || '—')}): ${esc(daily.correction_reason)}</p>` : ''}</div>
      </div>
      <div class="presence-hero-side">
        ${kpi('calendar-clock', 'JP terjadwal', jp(scheduledJp), `${schedules.length} pertemuan`)}
        ${kpi('badge-check', 'JP disetujui', jp(honorToday?.approved_jp || 0), honorToday?.pending_jp ? `${jp(honorToday.pending_jp)} menunggu verifikasi` : 'diverifikasi Operator', 'ok')}
        ${kpi('wallet', 'Perkiraan honor hari ini', honorToday ? rupiah(honorToday.amount) : '—', honorToday?.rate_missing ? 'tarif per JP belum diterbitkan' : honorToday?.status === 'final' ? 'final' : 'sementara, menunggu verifikasi', honorToday?.status === 'final' ? 'ok' : '')}
      </div>
    </section>
    <section class="card mb"><div class="row between wrap"><div><h3>${icon('camera')} Foto kegiatan per jadwal</h3><p class="subtle">Setiap pertemuan memerlukan dua foto langsung dari kamera: <strong>foto diri saat mengajar</strong> dan <strong>foto kegiatan kelas</strong>. Foto otomatis diberi cap tanggal, jam, dan lokasi. Dibuka ${policy.activity_photo_lead_minutes} menit sebelum jam pelajaran dan terkunci setelah presensi keluar.</p></div></div>
      ${schedules.length ? `<div class="lesson-grid">${schedules.map((s) => lessonCard(s)).join('')}</div>` : empty('Tidak ada jadwal mengajar hari ini pada roster yang terbit.', 'calendar-x')}
    </section>
    <section class="card"><div class="row between wrap mb"><div><h3>${icon('calendar-days')} Kalender presensi</h3><p class="subtle">Pilih tanggal untuk melihat presensi harian, keputusan Operator atas foto kegiatan, koreksi, dan honor harian.</p></div><div class="row wrap"><input class="input" type="month" id="pc-month" value="${data.date.slice(0, 7)}" aria-label="Bulan kalender"></div></div>
      <div id="pc-summary" class="cal-summary mb"></div><div class="presence-cal-wrap"><div id="pc-calendar"></div><div id="pc-detail" class="presence-day" aria-live="polite"></div></div></section>
    ${enrollment ? `<p class="subtle mt presence-foot">${icon('scan-face')} Wajah terdaftar sejak ${fmtDateTime(enrollment.enrolled_at)}. <button class="btn btn-ghost btn-sm" id="revoke-own-face">Cabut & daftar ulang wajah</button></p>` : ''}`;

  // Jam langsung (WIB).
  const clock = $('[data-live-clock]', el);
  const tick = () => { if (clock) clock.textContent = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date()).replace(/\./g, ':'); };
  tick(); const timer = setInterval(tick, 1000);
  window.addEventListener('app:navigate', () => clearInterval(timer), { once: true });

  // Pendaftaran wajah.
  $('#start-face-enroll', el)?.addEventListener('click', () => {
    if (!$('#face-consent', el).checked) { toast('Persetujuan biometrik wajib diberikan.', 'error'); return; }
    cameraModal({ title: 'Pendaftaran wajah', intro: 'Foto diperiksa anti-spoofing (liveness) lalu disimpan sebagai template wajah di CompreFace. Gunakan wajah langsung.', facing: 'user', allowSwitch: false, mode: 'daily',
      steps: ['Foto wajah', 'Liveness', 'Simpan template'], onCapture: async ({ canvas, ui, dlg }) => {
        ui.step(0, 'done'); ui.step(1, 'active'); ui.status('Memeriksa keaslian wajah (anti-spoofing)…');
        const form = new FormData(); form.append('file', await toBlob(canvas), 'face-enrollment.jpg'); form.append('biometric_consent', 'true');
        try {
          const r = await api('/teacher-attendance/face-enrollment', { method: 'POST', form });
          ui.step(1, 'done'); ui.step(2, 'done'); ui.success('Wajah terdaftar'); toast(r.message);
          setTimeout(() => { if (dlg.open) dlg.close(); teacherPresencePage(el); }, 900);
        } catch (err) { ui.fail(`Pendaftaran gagal: ${err.message}`, /^(COMPREFACE|FACE_ENROLLMENT)/.test(err.code || '') ? 2 : 1); }
      } });
  });

  $('#revoke-own-face', el)?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const ok = await confirmDialog({ title: 'Cabut pendaftaran wajah?', message: 'Template biometrik pada CompreFace akan dihapus. Anda harus mendaftar ulang sebelum dapat melakukan presensi masuk/keluar.', confirmText: 'Cabut pendaftaran', danger: true });
    if (!ok) return;
    withLoading(btn, async () => { try { const r = await api('/teacher-attendance/face-enrollment', { method: 'DELETE' }); toast(r.message); teacherPresencePage(el); } catch (err) { toast(err.message, 'error'); } });
  });

  // Presensi harian masuk/keluar.
  $$('[data-daily]', el).forEach((btn) => { btn.onclick = async () => {
    const type = btn.dataset.daily;
    if (type === 'check-out' && missingPhotos.length) {
      const ok = await confirmDialog({ title: 'Presensi keluar sekarang?', message: `${missingPhotos.length} pertemuan belum memiliki foto kegiatan lengkap (${missingPhotos.map((s) => `${hm(s.starts_at)} ${s.subject_name}`).join(', ')}). Setelah presensi keluar, foto kegiatan hari ini terkunci dan pertemuan tanpa foto tidak dihitung honor.`, confirmText: 'Tetap presensi keluar', danger: true });
      if (!ok) return;
    }
    cameraModal({ title: type === 'check-in' ? 'Presensi masuk' : 'Presensi keluar', intro: 'Lokasi, liveness (anti-spoofing), dan kecocokan wajah diperiksa otomatis. Hasil yang lolos langsung tercatat.', facing: 'user', allowSwitch: false, mode: 'daily',
      steps: ['Lokasi & GPS', 'Liveness & wajah', 'Tercatat'], onCapture: async ({ canvas, ui, dlg }) => {
        ui.step(0, 'active'); ui.status('Memeriksa GPS dan integritas lokasi…');
        let loc;
        try { loc = await getLocation(); } catch (err) { ui.fail(`Lokasi belum diperoleh: ${err.message}`, 0); return; }
        ui.step(0, 'done'); ui.step(1, 'active'); ui.status(`Lokasi diperoleh (akurasi ±${Math.round(Number(loc.accuracy_m))} m). Memeriksa liveness dan kecocokan wajah…`);
        const form = new FormData(); form.append('file', await toBlob(canvas), `${type}.jpg`); appendLocation(form, loc);
        try {
          const r = await api(`/teacher-attendance/daily/${type}`, { method: 'POST', form });
          ui.step(1, 'done'); ui.step(2, 'done'); ui.success(type === 'check-in' ? 'Presensi masuk tercatat' : 'Presensi keluar tercatat'); toast(r.message);
          setTimeout(() => { if (dlg.open) dlg.close(); teacherPresencePage(el); }, 900);
        } catch (err) {
          const at = failedStep(err);
          if (at === 0) ui.step(1, 'pending');
          ui.fail(`Belum berhasil: ${err.message}`, at);
        }
      } });
  }; });

  // Foto kegiatan per pertemuan.
  $$('[data-photo]', el).forEach((btn) => { btn.onclick = async () => {
    const s = schedules.find((x) => Number(x.schedule_id) === Number(btn.dataset.schedule)); if (!s) return;
    const kind = btn.dataset.photo;
    let sessionId = Number(s.session_id || 0);
    if (!sessionId) {
      try { sessionId = Number((await api('/teacher-attendance/sessions/ensure', { method: 'POST', body: { schedule_id: s.schedule_id, date: data.date } })).data.id); }
      catch (err) { toast(err.message, 'error'); return; }
    }
    const label = kind === 'teacher' ? 'Foto diri saat mengajar' : 'Foto kegiatan kelas';
    cameraModal({ title: `${label} · ${s.subject_name}`, intro: `${esc(s.class_name)} · ${hm(s.starts_at)}–${hm(s.ends_at)}. ${kind === 'teacher' ? 'Pastikan wajah Anda dan suasana kelas terlihat.' : 'Gunakan kamera belakang untuk memotret kegiatan belajar.'}`,
      facing: kind === 'teacher' ? 'user' : 'environment', allowSwitch: true, mode: 'activity', onCapture: async (cap) => {
        if (cap.preview) {
          const locLine = cap.loc ? `Lokasi ${Number(cap.loc.latitude).toFixed(6)}, ${Number(cap.loc.longitude).toFixed(6)} · akurasi ±${Math.round(Number(cap.loc.accuracy_m))} m` : 'Lokasi tidak tersedia';
          return [`${label} · ${s.subject_name}`, `${s.class_name}${s.room ? ` · ${s.room}` : ''} · ${hm(s.starts_at)}–${hm(s.ends_at)} · ${state.user?.full_name || ''}`, stampTime(cap.capturedAt), locLine];
        }
        cap.status.textContent = 'Mengunggah foto…';
        const form = new FormData();
        form.append('file', await toBlob(cap.canvas), `${kind}.jpg`); form.append('photo_kind', kind); form.append('capture_source', 'live_camera');
        form.append('camera_facing', cap.facing); form.append('client_captured_at', cap.capturedAt.toISOString()); form.append('stamp_text', cap.lines.join(' | ').slice(0, 400));
        appendLocation(form, cap.loc);
        const r = await api(`/teacher-attendance/${sessionId}/activity-photo`, { method: 'POST', form });
        toast(r.message); cap.dlg.close(); teacherPresencePage(el);
      } });
  }; });
  $$('[data-view-photo]', el).forEach((a) => { a.onclick = (e) => { e.preventDefault(); openModal(a.dataset.title || 'Foto kegiatan', `<img class="photo-full" src="${esc(a.getAttribute('href'))}" alt="${esc(a.dataset.title || 'Foto kegiatan')}">`); }; });

  await mountCalendar(el, data.date);
  icons();
}

function photoSlot(s, kind) {
  const p = s.photos[kind]; const label = kind === 'teacher' ? 'Foto diri' : 'Foto kegiatan';
  const canShoot = s.photo_window === 'open';
  if (p) {
    const [fl, ft] = FLAG[p.location_flag] || FLAG.unavailable;
    return `<div class="photo-slot has-photo">${p.evidence_available ? `<a href="/api/teacher-attendance/activity-photo/${Number(p.id)}" data-view-photo data-title="${esc(label)} · ${esc(s.subject_name)}"><img loading="lazy" src="/api/teacher-attendance/activity-photo/${Number(p.id)}" alt="${esc(label)}"></a>` : `<div class="photo-ph">${icon('image-off')}</div>`}
      <div class="photo-meta"><strong>${label}</strong><span>${timeOf(p.captured_at)} WIB</span>${chip(fl, ft)}</div>
      ${canShoot && s.review_status !== 'approved' ? `<button class="btn btn-ghost btn-sm" data-photo="${kind}" data-schedule="${Number(s.schedule_id)}">${icon('rotate-ccw')} Ganti</button>` : ''}</div>`;
  }
  return `<div class="photo-slot"><div class="photo-ph">${icon(kind === 'teacher' ? 'user-round' : 'users')}</div><div class="photo-meta"><strong>${label}</strong><span>${kind === 'teacher' ? 'Guru saat mengajar' : 'Suasana kegiatan kelas'}</span></div>
    <button class="btn ${canShoot ? 'btn-primary' : 'btn-outline'} btn-sm" data-photo="${kind}" data-schedule="${Number(s.schedule_id)}" ${canShoot ? '' : 'disabled'}>${icon('camera')} Ambil</button></div>`;
}
function lessonCard(s) {
  const windowInfo = { not_open: [`Dibuka ${s.photo_opens_at} WIB`, 'neutral', 'clock'], needs_check_in: ['Perlu presensi masuk', 'warn', 'lock'], locked: ['Terkunci (sudah presensi keluar)', 'neutral', 'lock'], open: ['Terbuka', 'info', 'camera'], decided: null }[s.photo_window];
  const review = s.review_status ? REVIEW[s.review_status] : null;
  const status = review ? chip(...review) : windowInfo ? chip(...windowInfo) : '';
  return `<article class="lesson-card ${s.review_status ? `is-${s.review_status}` : ''}">
    <header><div class="lesson-time"><strong>${hm(s.starts_at)}</strong><span>${hm(s.ends_at)}</span></div><div class="lesson-title"><strong>${esc(s.subject_name)}</strong><span>${esc(s.class_name)}${s.room ? ` · ${esc(s.room)}` : ''} · ${jp(s.jp)}</span></div>${status}</header>
    <div class="photo-pair">${photoSlot(s, 'teacher')}${photoSlot(s, 'activity')}</div></article>`;
}

// Kalender interaktif bulanan.
async function mountCalendar(el, today) {
  const monthInput = $('#pc-month', el);
  let selected = today;
  const load = async () => {
    const month = monthInput.value; if (!/^\d{4}-\d{2}$/.test(month)) return;
    const [y, m] = month.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    const from = `${month}-01`; const to = `${month}-${String(last).padStart(2, '0')}`;
    $('#pc-calendar', el).innerHTML = '<div class="skeleton"></div>';
    let res;
    try { res = await api(`/teacher-attendance/history?from=${from}&to=${to}`); } catch (err) { $('#pc-calendar', el).innerHTML = `<div class="form-error">${esc(err.message)}</div>`; return; }
    const days = new Map(res.data.map((d) => [d.date, d]));
    const all = res.data;
    const cnt = (fn) => all.filter(fn).length;
    const sessions = all.flatMap((d) => d.sessions);
    const honorSum = all.reduce((n, d) => n + Number(d.honor?.amount || 0), 0);
    $('#pc-summary', el).innerHTML = [
      ['badge-check', 'Tepat waktu', cnt((d) => d.daily?.status === 'present'), 'ok'], ['alarm-clock', 'Terlambat', cnt((d) => d.daily?.status === 'late'), 'warn'],
      ['calendar-x', 'Tanpa presensi', cnt((d) => d.derived === 'no_record' || d.daily?.status === 'absent'), 'bad'], ['shield-check', 'Dikoreksi Operator', cnt((d) => d.daily?.source === 'operator'), 'info'],
      ['images', 'Pertemuan disetujui', sessions.filter((s) => s.review_status === 'approved').length, 'ok'], ['wallet', 'Honor bulan ini', rupiah(honorSum), ''],
    ].map(([ic, l, v, t]) => `<div class="cal-stat ${t ? `tone-${t}` : ''}">${icon(ic)}<div><span>${l}</span><strong>${v}</strong></div></div>`).join('');
    const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    const cellState = (d) => {
      if (!d) return '';
      if (d.daily?.source === 'operator') return 'is-corrected';
      if (d.daily) return d.daily.status === 'present' ? (d.daily.check_out_at || d.date === res.meta.today ? 'is-present' : 'is-nocheckout') : d.daily.status === 'late' ? 'is-late' : d.daily.status === 'absent' ? 'is-absent' : 'is-leave';
      if (d.derived === 'no_record') return 'is-absent';
      return d.sessions.length ? 'is-sessions' : '';
    };
    const cells = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((x) => `<div class="pcal-wd">${x}</div>`).join('')
      + Array.from({ length: offset }, () => '<div class="pcal-day is-empty"></div>').join('')
      + Array.from({ length: last }, (_, i) => {
        const date = `${month}-${String(i + 1).padStart(2, '0')}`; const d = days.get(date);
        const pend = d ? d.sessions.filter((s) => s.review_status === 'pending').length : 0;
        const ok = d ? d.sessions.filter((s) => s.review_status === 'approved').length : 0;
        const bad = d ? d.sessions.filter((s) => s.review_status === 'returned').length : 0;
        return `<button type="button" class="pcal-day ${cellState(d)} ${date === res.meta.today ? 'is-today' : ''} ${date === selected ? 'is-selected' : ''}" data-day="${date}" aria-label="${longDate(date)}">
          <span class="pcal-num">${i + 1}</span>${d?.daily?.check_in_at ? `<span class="pcal-time">${timeOf(d.daily.check_in_at)}</span>` : ''}
          <span class="pcal-dots">${ok ? `<i class="dot-ok" title="${ok} disetujui"></i>` : ''}${pend ? `<i class="dot-warn" title="${pend} menunggu"></i>` : ''}${bad ? `<i class="dot-bad" title="${bad} ditolak"></i>` : ''}</span></button>`;
      }).join('');
    $('#pc-calendar', el).innerHTML = `<div class="pcal">${cells}</div><div class="pcal-legend"><span><i class="lg is-present"></i>Tepat waktu</span><span><i class="lg is-late"></i>Terlambat</span><span><i class="lg is-nocheckout"></i>Tanpa presensi keluar</span><span><i class="lg is-leave"></i>Izin/Sakit/Dinas</span><span><i class="lg is-absent"></i>Tidak ada presensi</span><span><i class="lg is-corrected"></i>Dikoreksi Operator</span></div>`;
    $$('[data-day]', el).forEach((b) => { b.onclick = () => { selected = b.dataset.day; $$('[data-day]', el).forEach((x) => x.classList.toggle('is-selected', x === b)); renderDay(days.get(selected), selected, res.meta); }; });
    if (selected.slice(0, 7) !== month) selected = `${month}-01`;
    renderDay(days.get(selected), selected, res.meta);
    icons();
  };
  const renderDay = (d, date, meta) => {
    const host = $('#pc-detail', el);
    const daily = d?.daily;
    const ev = (t) => daily?.events?.find((e) => e.event_type === t);
    const eventLine = (t, label) => { const e = ev(t); const at = t === 'check_in' ? daily?.check_in_at : daily?.check_out_at;
      return `<div class="pday-event"><span class="pday-ic">${icon(t === 'check_in' ? 'log-in' : 'log-out')}</span><div><strong>${label}</strong><span>${at ? `${timeOf(at)} WIB` : 'Belum tercatat'}</span>${e ? `<small>Berhasil diverifikasi sistem · wajah ${e.face_similarity == null ? '—' : `${Math.round(Number(e.face_similarity) * 100)}%`} · ${Math.round(Number(e.distance_m || 0))} m dari sekolah</small>` : at && daily?.source === 'operator' ? '<small>Ditetapkan Operator</small>' : ''}</div></div>`; };
    const sessions = d?.sessions || [];
    host.innerHTML = `<header class="pday-head"><div><span class="eyebrow">Detail</span><h3>${esc(longDate(date))}</h3></div>${daily ? dailyChip(daily) : d?.derived === 'no_record' ? chip('Tidak ada presensi', 'bad', 'calendar-x') : chip('Tidak ada catatan', 'neutral')}</header>
      ${daily ? `<div class="pday-events">${eventLine('check_in', 'Presensi masuk')}${eventLine('check_out', 'Presensi keluar')}</div>` : d?.derived === 'no_record' ? `<p class="subtle">Hari berjadwal tanpa presensi harian. Bila Anda hadir tetapi sistem/jaringan gagal, hubungi Operator untuk koreksi.</p>` : ''}
      ${daily?.source === 'operator' ? `<div class="notice info">${icon('shield-check')}<span><strong>Dikoreksi Operator</strong> · ${esc(CORRECTION_CATEGORY[daily.correction_category] || '—')}: ${esc(daily.correction_reason || '')}<br><small>${esc(daily.corrector_name || 'Operator')} · ${fmtDateTime(daily.corrected_at)}${daily.original_json?.status ? ` · sebelumnya: ${esc(DAILY_STATUS[daily.original_json.status]?.[0] || daily.original_json.status)}` : ''}</small></span></div>` : ''}
      <h4 class="mt">Pertemuan & foto kegiatan</h4>
      ${sessions.length ? sessions.map((s) => { const [l, t, i] = REVIEW[s.review_status] || REVIEW.none; return `<div class="pday-session"><div class="pday-session-head"><div><strong>${esc(s.subject_name || '—')}</strong><span>${esc(s.class_name || '')} · ${timeOf(s.starts_at)}–${timeOf(s.ends_at)}</span></div>${chip(l, t, i)}</div>
        <div class="pday-thumbs">${['teacher', 'activity'].map((k) => { const p = s.photos.find((x) => x.photo_kind === k); return p && p.evidence_available ? `<a href="/api/teacher-attendance/activity-photo/${Number(p.id)}" data-view-photo data-title="${k === 'teacher' ? 'Foto diri' : 'Foto kegiatan'}"><img loading="lazy" src="/api/teacher-attendance/activity-photo/${Number(p.id)}" alt="${k === 'teacher' ? 'Foto diri' : 'Foto kegiatan'}"></a>` : `<span class="thumb-empty">${icon(p ? 'image-off' : 'image')}<small>${k === 'teacher' ? 'Foto diri' : 'Foto kegiatan'}</small></span>`; }).join('')}</div>
        ${s.review_notes ? `<p class="subtle">Catatan Operator: ${esc(s.review_notes)}${s.reviewer_name ? ` — ${esc(s.reviewer_name)}` : ''}</p>` : ''}
        <div class="row wrap">${s.revision ? chip(`Revisi: ${({ pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', cancelled: 'Dibatalkan' })[s.revision.status] || s.revision.status}`, s.revision.status === 'approved' ? 'ok' : s.revision.status === 'pending' ? 'warn' : 'neutral') : ''}${s.can_request_revision ? `<button class="btn btn-ghost btn-sm" data-revise="${Number(s.session_id)}">${icon('history')} Ajukan revisi</button>` : ''}</div></div>`; }).join('') : `<p class="subtle">Tidak ada pertemuan tercatat.</p>`}
      ${d?.honor ? `<div class="pday-honor"><div><span>Honor harian</span><strong>${rupiah(d.honor.amount)}</strong></div><small>${jp(d.honor.payable_jp)} dibayar${Number(d.honor.deduction_jp) ? ` (potongan terlambat ${jp(d.honor.deduction_jp)})` : ''}${d.honor.rate_per_jp ? ` × ${rupiah(d.honor.rate_per_jp)}` : ''} · ${d.honor.status === 'final' ? 'final' : 'sementara'}${Number(d.honor.pending_jp) ? ` · ${jp(d.honor.pending_jp)} menunggu verifikasi` : ''}${Number(d.honor.rate_missing) ? ' · tarif belum diterbitkan' : ''}</small></div>` : ''}
      ${daily ? (daily.teacher_acknowledged_at ? `<p class="mt">${chip(`Divalidasi ${fmtDateTime(daily.teacher_acknowledged_at)}`, 'ok', 'check-check')}</p>` : `<div class="form-actions"><button class="btn btn-primary" data-ack-day="${date}" ${sessions.some((s) => s.review_status === 'pending') || (!daily.check_out_at && daily.source !== 'operator' && date >= meta.today) ? 'disabled' : ''}>${icon('check-check')} Validasi riwayat hari ini</button></div>`) : ''}`;
    $$('[data-view-photo]', host).forEach((a) => { a.onclick = (e) => { e.preventDefault(); openModal(a.dataset.title, `<img class="photo-full" src="${esc(a.getAttribute('href'))}" alt="${esc(a.dataset.title)}">`); }; });
    $('[data-ack-day]', host)?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const res = await confirmDialog({ title: 'Validasi riwayat presensi', message: 'Anda menyatakan presensi harian dan pertemuan yang disetujui pada tanggal ini sudah sesuai.', confirmText: 'Validasi', notes: 'Catatan (opsional)' });
      if (!res) return;
      withLoading(btn, async () => { try { const r = await api(`/teacher-attendance/daily/${btn.dataset.ackDay}/acknowledge`, { method: 'POST', body: { notes: res.notes } }); toast(r.message); load(); } catch (err) { toast(err.message, 'error'); } });
    });
    $$('[data-revise]', host).forEach((btn) => { btn.onclick = () => {
      const dlg = openModal('Ajukan revisi presensi mengajar', `<p class="subtle">Gunakan bila keputusan atas pertemuan ini tidak sesuai. Operator memutuskan dan Anda menerima notifikasi.</p><form id="tr-form"><div class="field"><label>Status yang benar</label><select class="input" name="requested_status"><option value="present">Hadir</option><option value="permission">Izin</option><option value="sick">Sakit</option><option value="absent">Tidak hadir</option></select></div><div class="field mt"><label>Alasan & bukti pendukung</label><textarea class="input" name="reason" rows="3" minlength="10" maxlength="1000" required></textarea></div><div class="form-actions"><button class="btn btn-primary">Kirim pengajuan</button></div></form>`);
      const f = dlg.querySelector('form'); f.onsubmit = (ev2) => { ev2.preventDefault(); withLoading(f.querySelector('button'), async () => { try { const r = await api(`/attendance-revisions/teacher-session/${Number(btn.dataset.revise)}`, { method: 'POST', body: { requested_status: f.requested_status.value, reason: f.reason.value.trim() } }); toast(r.message); dlg.close(); load(); } catch (err) { toast(err.message, 'error'); } }); };
    }; });
    icons();
  };
  monthInput.onchange = load;
  await load();
}

// ---------------------------------------------------------------------
// OPERATOR · Rekap & koreksi presensi harian guru
// ---------------------------------------------------------------------
export async function teacherDailyAdminPage(el) {
  let date = todayJakarta(); let filter = 'all';
  el.innerHTML = `${pageHead('Presensi Harian Guru', 'Presensi masuk dan keluar diverifikasi otomatis oleh sistem (CompreFace, liveness, geofence). Operator tidak perlu menyetujui; gunakan <strong>Koreksi</strong> bila sistem atau jaringan gagal mendeteksi kehadiran guru. Koreksi tampil di kalender guru.', `<a class="btn btn-outline" href="/dashboard/verifikasi-presensi-guru">${icon('images')} Verifikasi foto kegiatan</a>`, 'Operator · Presensi')}
    <div class="card mb toolbar"><label class="field"><span>Tanggal</span><input class="input" type="date" id="dm-date" value="${date}" max="${date}"></label>
      <div class="field"><span>Tampilkan</span><div class="segmented" id="dm-filter">${[['all', 'Semua'], ['attention', 'Perlu perhatian'], ['late', 'Terlambat'], ['corrected', 'Dikoreksi']].map(([k, l]) => `<button data-f="${k}" class="${k === filter ? 'active' : ''}">${l}</button>`).join('')}</div></div></div>
    <div id="dm-kpi" class="kpi-grid mb"></div><div id="dm-list"></div>`;
  const STATE = { present: ['Tepat waktu', 'ok'], working: ['Sedang bertugas', 'info'], late: ['Terlambat', 'warn'], no_checkout: ['Tanpa presensi keluar', 'warn'], no_record: ['Tidak ada presensi', 'bad'], not_yet: ['Belum presensi', 'neutral'], corrected: ['Dikoreksi Operator', 'info'], permission: ['Izin', 'info'], sick: ['Sakit', 'info'], duty: ['Dinas luar', 'info'], absent: ['Tidak hadir', 'bad'] };
  const load = async () => {
    const list = $('#dm-list', el); list.innerHTML = '<div class="skeleton"></div>';
    let res; try { res = await api(`/teacher-attendance/daily/monitor?date=${date}`); } catch (err) { list.innerHTML = `<div class="form-error">${esc(err.message)}</div>`; return; }
    const c = res.meta.counts;
    $('#dm-kpi', el).innerHTML = [kpi('badge-check', 'Hadir tepat waktu', c.present, `batas ${res.meta.policy.check_in_deadline} WIB`, 'ok'), kpi('alarm-clock', 'Terlambat', c.late, `potong ${jp(res.meta.policy.late_deduction_jp)} per hari`, c.late ? 'warn' : ''), kpi('log-out', 'Tanpa presensi keluar', c.no_checkout, 'hari sudah berlalu', c.no_checkout ? 'warn' : ''), kpi('calendar-x', 'Belum/tidak ada presensi', c.no_record, 'guru berjadwal', c.no_record ? 'bad' : ''), kpi('shield-check', 'Dikoreksi', c.corrected, 'oleh Operator', 'info')].join('');
    const rows = res.data.filter((r) => filter === 'all' || (filter === 'attention' ? ['no_checkout', 'no_record', 'not_yet', 'late'].includes(r.state) : filter === 'late' ? r.state === 'late' : r.state === 'corrected'));
    list.innerHTML = rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Guru</th><th>Jadwal</th><th>Masuk</th><th>Keluar</th><th>Status</th><th>Foto kegiatan</th><th class="num">Honor</th><th></th></tr></thead><tbody>${rows.map((r) => {
      const [sl, st] = STATE[r.state] || [r.state, 'neutral']; const d = r.daily; const inEv = d?.events?.find((e) => e.event_type === 'check_in');
      return `<tr><td><strong>${esc(r.full_name)}</strong><div class="subtle mono">${esc(r.teacher_code || '')}</div></td>
        <td>${r.lessons ? `${r.lessons.count} pertemuan · ${jp(r.lessons.jp)}<div class="subtle">${r.lessons.first_start}–${r.lessons.last_end}</div>` : '<span class="subtle">Tidak berjadwal</span>'}</td>
        <td>${d?.check_in_at ? `<strong>${timeOf(d.check_in_at)}</strong>${inEv ? `<div class="subtle">${Math.round(Number(inEv.distance_m || 0))} m · risiko ${esc(inEv.location_risk)}</div>` : ''}` : '—'}</td>
        <td>${d?.check_out_at ? `<strong>${timeOf(d.check_out_at)}</strong>${d.early_checkout ? '<div class="subtle">sebelum jadwal terakhir</div>' : ''}` : '—'}</td>
        <td>${chip(sl, st)}${d?.status === 'late' ? `<div class="subtle">${d.late_minutes} menit</div>` : ''}${d?.source === 'operator' ? `<div class="subtle">${esc(CORRECTION_CATEGORY[d.correction_category] || '')} · ${esc(DAILY_STATUS[d.status]?.[0] || d.status)}</div>` : ''}</td>
        <td>${r.lessons ? `${r.sessions_with_photos}/${r.lessons.count} berfoto<div class="subtle">${r.sessions.approved} disetujui · ${r.sessions.pending} menunggu</div>` : '—'}</td>
        <td class="num mono">${r.honor ? `${rupiah(r.honor.amount)}<div class="subtle">${r.honor.status === 'final' ? 'final' : 'sementara'}</div>` : '—'}</td>
        <td><button class="btn btn-outline btn-sm" data-correct="${Number(r.teacher_record_id)}">${icon('pencil-line')} Koreksi</button></td></tr>`; }).join('')}</tbody></table></div>` : `<div class="card">${empty('Tidak ada guru pada filter ini.', 'users')}</div>`;
    $$('[data-correct]', el).forEach((b) => { b.onclick = () => correctionDialog(res.data.find((r) => Number(r.teacher_record_id) === Number(b.dataset.correct)), date, res.meta.policy, load); });
    icons();
  };
  $('#dm-date', el).onchange = (e) => { date = e.target.value || todayJakarta(); load(); };
  $$('#dm-filter [data-f]', el).forEach((b) => { b.onclick = () => { filter = b.dataset.f; $$('#dm-filter button', el).forEach((x) => x.classList.toggle('active', x === b)); load(); }; });
  await load();
}

function correctionDialog(row, date, policy, done) {
  const d = row.daily || {};
  const dlg = openModal(`Koreksi presensi · ${row.full_name}`, `<p class="subtle">${esc(longDate(date))}. Gunakan koreksi bila sistem gagal mendeteksi kehadiran (jaringan, perangkat) atau guru bertugas di luar. Hasil sistem sebelumnya tetap tersimpan untuk audit, dan guru menerima notifikasi.</p>
    <form id="corr-form" class="form-grid">
      <div class="field"><label>Status hari ini</label><select class="input" name="status">${Object.entries(DAILY_STATUS).map(([k, [l]]) => `<option value="${k}" ${d.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Kategori</label><select class="input" name="category">${Object.entries(CORRECTION_CATEGORY).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
      <div class="field" data-times><label>Jam masuk</label><input class="input" type="time" name="check_in_time" value="${d.check_in_at ? timeOf(d.check_in_at) : ''}"><span class="help">Batas tepat waktu ${esc(policy.check_in_deadline)} WIB</span></div>
      <div class="field" data-times><label>Jam keluar</label><input class="input" type="time" name="check_out_time" value="${d.check_out_at ? timeOf(d.check_out_at) : ''}"></div>
      <div class="field full"><label>Alasan koreksi <span class="req">*</span></label><textarea class="input" name="reason" rows="3" minlength="10" maxlength="500" required placeholder="Contoh: jaringan sekolah terputus pukul 06.50–07.40; guru hadir sesuai daftar piket."></textarea></div>
      <div class="form-actions full"><button class="btn btn-primary" type="submit">${icon('save')} Simpan koreksi</button></div></form>`);
  const f = $('#corr-form', dlg);
  const sync = () => { const working = ['present', 'late'].includes(f.status.value); $$('[data-times]', f).forEach((x) => { x.hidden = !working; }); };
  f.status.onchange = () => { sync(); if (['permission', 'sick'].includes(f.status.value)) f.category.value = f.status.value; if (f.status.value === 'duty') f.category.value = 'official_duty'; };
  sync();
  f.onsubmit = (e) => { e.preventDefault(); withLoading(f.querySelector('button'), async () => {
    try { const r = await api('/teacher-attendance/daily/correction', { method: 'POST', body: { teacher_record_id: row.teacher_record_id, date, status: f.status.value, category: f.category.value, check_in_time: f.check_in_time.value, check_out_time: f.check_out_time.value, reason: f.reason.value.trim() } }); toast(r.message); dlg.close(); done(); }
    catch (err) { toast(err.message, 'error'); }
  }); };
}
