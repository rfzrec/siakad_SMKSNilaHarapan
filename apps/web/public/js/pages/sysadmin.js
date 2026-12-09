import { api, state } from "../api.js";
import {
  esc,
  icon,
  icons,
  $,
  $$,
  badge,
  fmtDateTime,
  empty,
  dataTable,
  formDialog,
  confirmDialog,
  withLoading,
  toast,
  openModal,
  chip,
  donut,
  legend,
  barList,
  stackBar,
  sparkline,
  miniStat,
} from "../ui.js";
import { dashHead, rerender } from "./dashboard.js";

const ROLE_OPTS = [
  ["superadmin", "Superadmin"],
  ["admin", "Admin Sekolah"],
].map(([value, label]) => ({ value, label }));
const okBadge = (s) =>
  s === "ok" || s === "configured"
    ? `<span class="badge b-ok">${icon("check-circle")} ${s === "ok" ? "Normal" : "Terkonfigurasi"}</span>`
    : s === "not_configured"
      ? `<span class="badge b-neutral">${icon("circle-dashed")} Belum dikonfigurasi</span>`
      : `<span class="badge b-bad">${icon("x-circle")} Gangguan</span>`;
const EMAIL_LABEL = {
  queued: "Dalam antrean",
  sent: "Terkirim",
  failed: "Gagal",
  not_configured: "Belum dikonfigurasi",
};
const kv = (rows) =>
  rows.length
    ? `<table class="data"><tbody>${rows.map((r) => `<tr><td>${esc(r.k)}</td><td class="mono" style="text-align:right">${esc(r.n)}</td></tr>`).join("")}</tbody></table>`
    : empty("Tidak ada data.");

// Panduan singkat di setiap halaman teknis: fungsi, sumber data, dan batasannya.
const guide = (items) => `<section class="page-guide mb" aria-label="Penjelasan halaman">${items.map(([ic, title, text]) => `<div class="pg-item"><span class="pg-ic">${icon(ic)}</span><div><strong>${esc(title)}</strong><p>${esc(text)}</p></div></div>`).join("")}</section>`;
const AUTH_LABEL = {
  "auth.login": "Login berhasil", "auth.login_failed": "Login gagal", "auth.logout": "Logout", "auth.captcha_failed": "Verifikasi bot gagal",
  "auth.password_changed": "Ganti kata sandi", "auth.password_reset_requested": "Permintaan reset sandi", "auth.register": "Registrasi akun",
  "auth.avatar_updated": "Foto profil diperbarui", "auth.avatar_removed": "Foto profil dihapus",
};
const SECURITY_LABEL = { "auth.login_failed": "Login gagal", "user.role_change": "Perubahan role", "user.deactivate": "Akun dinonaktifkan", "role.permissions_change": "Perubahan izin role", "report.export": "Ekspor laporan" };
const AUDIT_PREFIX = [
  ["auth", "Autentikasi"], ["user", "Akun pengguna"], ["role", "Role & izin"], ["system", "Sistem"], ["superadmin", "Superadmin"], ["admin", "Ruang kerja admin"], ["config", "Konfigurasi"],
  ["master", "Data master"], ["academic", "Akademik & roster"], ["student", "Data murid"], ["records", "Buku induk"], ["attendance", "Presensi"], ["assessment", "Penilaian"], ["erapor", "e-Rapor"],
  ["pkl", "PKL"], ["counseling", "Bimbingan konseling"], ["graduation", "Kelulusan"], ["payroll", "Penggajian"], ["finance", "Keuangan"], ["aid", "Bantuan siswa"], ["inventory", "Inventaris"],
  ["correspondence", "Persuratan"], ["staff", "Kepegawaian"], ["workprogram", "Program kerja KS"], ["cms", "Website/CMS"], ["application", "Pendaftaran SPMB"], ["verification", "Verifikasi SPMB"],
  ["selection", "Seleksi SPMB"], ["re_registration", "Daftar ulang"], ["integration", "Integrasi"], ["report", "Laporan"], ["document", "Dokumen"],
];
const PREFIX_LABEL = Object.fromEntries(AUDIT_PREFIX);
const ROLE_COLORS = ["var(--tone-1)", "var(--tone-2)", "var(--tone-3)", "var(--tone-4)", "var(--tone-5)", "var(--tone-6)", "var(--tone-7)", "var(--tone-8)"];
const BUG_STATUS = { new: ["Baru ditemukan", "var(--st-absent)"], analyzing: ["Sedang dianalisis", "var(--st-late)"], fixing: ["Sedang diperbaiki", "var(--st-permission)"], ready_for_test: ["Menunggu pengujian", "var(--st-pending)"], reopened: ["Dibuka kembali", "var(--st-sick)"], closed: ["Selesai", "var(--st-present)"] };

export async function overview(el) {
  const d = (await api("/system/overview")).data;
  const roles = (d.byRole || []).map((r, i) => ({ label: r.k, value: Number(r.n), color: ROLE_COLORS[i % ROLE_COLORS.length] }));
  const acc = d.accounts;
  const totalAccounts = acc ? Number(acc.total) : roles.reduce((n, r) => n + r.value, 0);
  const inactiveAccounts = acc ? Math.max(0, Number(acc.total) - Number(acc.active)) : 0;
  const auth = (d.authActivity || []).map((r) => ({ label: AUTH_LABEL[r.k] || r.k, value: Number(r.n) })).sort((a, b) => b.value - a.value);
  const failed = Number((d.authActivity || []).find((r) => r.k === "auth.login_failed")?.n || 0);
  const okLogin = Number((d.authActivity || []).find((r) => r.k === "auth.login")?.n || 0);
  const security = (d.auditSummary || []).map((r) => ({ label: SECURITY_LABEL[r.k] || r.k, value: Number(r.n) }));
  const bugs = Object.entries(BUG_STATUS).map(([k, [label, color]]) => ({ label, color, value: Number((d.bugSummary || []).find((x) => x.k === k)?.n || 0) }));
  const bugOpen = bugs.filter((b) => b.label !== "Selesai").reduce((n, b) => n + b.value, 0);
  const services = [
    ["server", "Aplikasi", d.app.status, `Node ${esc(d.app.node)} · aktif ${Math.round(d.app.uptime_seconds / 60)} mnt`, "sys-app-status"],
    ["database", "Database", d.database.status, `Latensi ${d.database.latency_ms} ms`, "sys-db-status"],
    ["mail", "Email", d.email.status, d.email.provider ? `Resend · ${esc(d.email.from)}${d.email.test_sender ? " (pengirim uji)" : ""}` : "Notifikasi in-app aktif", "sys-email-status"],
    ["plug", "SIAKAD eksternal", d.external_siakad.status, esc(d.external_siakad.note || "Integrasi ke data induk lokal"), "sys-siakad-status"],
  ];
  el.innerHTML = `${dashHead("Ringkasan Sistem", "Status layanan, keamanan, dan operasional teknis. Hak teknis tidak mencakup keputusan seleksi atau data akademik.")}
    <div class="svc-grid mb">${services.map(([ic, label, st, sub, tid]) => `<div class="svc-card is-${st === "ok" || st === "configured" ? "ok" : st === "not_configured" ? "idle" : "bad"}" data-testid="${tid}"><span class="svc-ic">${icon(ic)}</span><div><span class="svc-label">${label}</span>${okBadge(st)}<small${tid === "sys-email-status" ? ' data-testid="sys-email-sender"' : ""}>${sub}</small></div></div>`).join("")}</div>
    <div class="mini-stats mb">
      ${miniStat("users", "Sesi aktif", Number(d.active_sessions).toLocaleString("id-ID"), "sesi login yang belum kedaluwarsa", { testid: "sys-sessions" })}
      ${miniStat("archive", "Backup terakhir", d.backup ? fmtDateTime(d.backup.created_at) : "Belum tercatat", "dicatat oleh scripts/backup.sh", { tone: d.backup ? "" : "warn", testid: "sys-backup" })}
      ${miniStat("octagon-alert", "Error server terbaru", String(d.errors.length), d.errors.length ? `terakhir ${fmtDateTime(d.errors[0].created_at)}` : "tidak ada error 500 tercatat", { tone: d.errors.length ? "bad" : "ok", href: "/dashboard/log-error", testid: "sys-errors" })}
      ${miniStat("bug", "Temuan bug terbuka", String(bugOpen), `${bugs.reduce((n, b) => n + b.value, 0)} temuan tercatat`, { tone: bugOpen ? "warn" : "ok", href: "/dashboard/monitor-bug", testid: "sys-bug-summary" })}
    </div>
    <div class="grid g-3 mb">
      <section class="card viz-card"><h3>${icon("users-round")} Akun per role</h3><div class="viz-split">${donut(roles, { center: totalAccounts.toLocaleString("id-ID"), sub: "akun", label: "Akun per role" })}${legend(roles)}</div>${acc ? `<p class="viz-note">${Number(acc.active).toLocaleString("id-ID")} aktif · ${inactiveAccounts.toLocaleString("id-ID")} nonaktif. Angka per role mencakup akun nonaktif.</p>` : ""}</section>
      <section class="card viz-card"><h3>${icon("log-in")} Autentikasi 7 hari</h3>${auth.length ? `${stackBar([{ label: "Login berhasil", value: okLogin, color: "var(--st-present)" }, { label: "Login gagal", value: failed, color: "var(--st-absent)" }], "Rasio login berhasil dan gagal")}<p class="subtle">${okLogin + failed ? `${Math.round((failed / (okLogin + failed)) * 100)}% percobaan login gagal` : "Belum ada percobaan login"}</p>${barList(auth)}` : empty("Belum ada aktivitas autentikasi.", "log-in")}</section>
      <section class="card viz-card"><h3>${icon("shield-alert")} Audit keamanan 30 hari</h3>${security.length ? barList(security, { tone: "warn" }) : empty("Tidak ada kejadian keamanan penting.", "shield-check")}<a class="btn btn-ghost btn-sm mt" href="/dashboard/audit">${icon("history")} Buka audit log</a></section>
    </div>
    <div class="grid g-2 mb">
      <section class="card viz-card"><h3>${icon("bug")} Monitoring bug</h3><p class="subtle">Temuan dicatat manual oleh tim lalu dipantau sampai lulus uji.</p>${bugs.some((b) => b.value) ? `${stackBar(bugs, "Status penanganan bug")}${legend(bugs.filter((b) => b.value))}` : empty("Belum ada temuan bug tercatat.", "bug-off")}<a class="btn btn-outline btn-sm mt" href="/dashboard/monitor-bug">Buka monitoring bug & pengujian</a></section>
      <section class="card" data-testid="sys-email-queue"><h3>${icon("mail")} Email notifikasi</h3><p class="subtle">Dikirim otomatis saat dokumen/pengajuan perlu diperbaiki dan saat hasil seleksi diumumkan.</p>${kv(d.email.counts.map((c) => ({ k: EMAIL_LABEL[c.k] || c.k, n: c.n })))}
        ${d.email.recent.length ? `<details class="mt"><summary>${d.email.recent.length} email terbaru</summary>${d.email.recent.map((e) => `<div class="subtle mb" data-testid="sys-email-row-${e.id}"><span class="mono">${esc(e.email)}</span> · ${esc(e.type)} · <strong>${esc(EMAIL_LABEL[e.email_status] || e.email_status)}</strong>${e.email_error ? `<br>${esc(e.email_error)}` : ""}</div>`).join("")}</details>` : ""}</section>
    </div>
    <div class="grid g-3">
      <section class="card"><h3>${icon("git-merge")} Integrasi pendaftar → data induk</h3>${kv(d.integration)}<p class="subtle mt">${esc(d.external_siakad.note)}</p></section>
      <section class="card"><h3>${icon("heart-pulse")} Health check container</h3><p class="muted">Endpoint <span class="mono">/api/health</span> dipakai Docker healthcheck setiap layanan. Status database saat ini: ${okBadge(d.database.status)}</p><p class="subtle">Backup dicatat oleh skrip <span class="mono">scripts/backup.sh</span>.</p></section>
      <section class="card"><h3>${icon("octagon-alert")} Log kesalahan terbaru</h3>${d.errors.length ? d.errors.slice(0, 4).map((e) => `<div class="subtle mb"><span class="mono">${esc(e.method)} ${esc(e.path)}</span><br>${esc(e.message)} · ${fmtDateTime(e.created_at)}</div>`).join("") : empty("Tidak ada error tercatat.", "check-circle")}<a class="btn btn-ghost btn-sm" href="/dashboard/log-error">Lihat semua</a></section>
    </div>`;
}

export async function programs(el) {
  const reload = async () => {
    const rows = (await api("/masters/programs")).data;
    el.innerHTML = `${dashHead("Master Jurusan", "Superadmin mengatur daftar jurusan yang menjadi sumber data SPMB, kesiswaan, kelas, dan roster. Deskripsi publik dikelola Admin melalui CMS.", `<button class="btn btn-primary" id="new-program">${icon("plus")} Tambah Jurusan</button>`)}
      <div class="table-wrap"><table class="data program-table"><colgroup><col class="col-program-code"><col class="col-program-name"><col class="col-program-count"><col class="col-program-count"><col class="col-program-count"><col class="col-program-status"><col class="col-program-actions"></colgroup><thead><tr><th>Kode</th><th>Jurusan</th><th>Pendaftar</th><th>Siswa Aktif</th><th>Kelas Aktif</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows.length ? rows.map((r) => `<tr><td class="mono program-code-cell"><strong>${esc(r.code)}</strong></td><td class="program-name-cell"><strong>${esc(r.title)}</strong><div class="subtle">${esc(r.slug)}</div>${r.summary ? `<div class="program-summary">${esc(r.summary)}</div>` : ""}</td><td class="program-count-cell"><span class="metric-chip">${icon("users")} ${r.applicant_count}</span></td><td class="program-count-cell"><span class="metric-chip">${icon("graduation-cap")} ${r.student_count}</span></td><td class="program-count-cell"><span class="metric-chip">${icon("school")} ${r.class_count}</span></td><td class="program-status-cell">${badge("active", Number(r.is_active))}</td><td><div class="program-actions"><button class="btn btn-outline btn-sm program-edit-btn" data-edit-program="${Number(r.id)}" aria-label="Ubah jurusan" title="Ubah jurusan">${icon("pencil")}</button><button class="btn btn-outline btn-sm ${Number(r.is_active) ? "program-deactivate-btn" : ""}" data-program-active="${Number(r.id)}" data-active="${Number(r.is_active)}" ${Number(r.student_count) || Number(r.class_count) ? "disabled" : ""}>${Number(r.is_active) ? "Nonaktifkan" : "Aktifkan"}</button></div></td></tr>`).join("") : `<tr><td colspan="7">${empty("Belum ada jurusan.")}</td></tr>`}</tbody></table></div>
      <p class="subtle mt">Menonaktifkan jurusan tidak menghapus histori. Jurusan yang masih dipakai siswa atau kelas aktif tidak dapat dinonaktifkan.</p>`;
    icons();
    $("#new-program", el).onclick = () =>
      formDialog({
        title: "Tambah jurusan",
        fields: [
          {
            name: "code",
            label: "Kode unik",
            required: true,
            help: "Contoh: TKJ, TSM, TB.",
          },
          { name: "title", label: "Nama resmi jurusan", required: true },
          { name: "summary", label: "Ringkasan", type: "textarea" },
        ],
        onSubmit: async (v) => {
          const r = await api("/masters/programs", { method: "POST", body: v });
          toast(r.message);
          await reload();
        },
      });
    el.querySelectorAll("[data-edit-program]").forEach(
      (b) =>
        (b.onclick = () => {
          const row = rows.find(
            (x) => Number(x.id) === Number(b.dataset.editProgram),
          );
          formDialog({
            title: "Ubah master jurusan",
            values: row,
            fields: [
              { name: "code", label: "Kode unik", required: true },
              { name: "title", label: "Nama resmi jurusan", required: true },
              { name: "summary", label: "Ringkasan", type: "textarea" },
              {
                name: "is_active",
                label: "Jurusan aktif untuk SPMB/akademik",
                type: "checkbox",
              },
            ],
            onSubmit: async (v) => {
              v.is_active = !!v.is_active;
              const r = await api(`/masters/programs/${row.id}`, {
                method: "PUT",
                body: v,
              });
              toast(r.message);
              await reload();
            },
          });
        }),
    );
    el.querySelectorAll("[data-program-active]").forEach(
      (b) =>
        (b.onclick = async () => {
          const row = rows.find(
            (x) => Number(x.id) === Number(b.dataset.programActive),
          );
          const active = !Number(b.dataset.active);
          if (
            !(await confirmDialog({
              title: active ? "Aktifkan jurusan?" : "Nonaktifkan jurusan?",
              message: active
                ? "Jurusan tersedia untuk konfigurasi SPMB dan kelas."
                : "Jurusan hanya dapat dinonaktifkan jika belum dipakai siswa/kelas aktif.",
              danger: !active,
            }))
          )
            return;
          try {
            const r = await api(`/masters/programs/${row.id}`, {
              method: "PUT",
              body: {
                code: row.code,
                title: row.title,
                summary: row.summary || "",
                is_active: active,
              },
            });
            toast(r.message);
            await reload();
          } catch (e) {
            toast(e.message, "error");
          }
        }),
    );
  };
  await reload();
}

// Jabatan dipilih dari dropdown (tanpa jabatan utama terpisah/jabatan rangkap). Kepala Yayasan telah digabung
// ke Kepala Sekolah; jabatan Staff dihapus karena fungsi Staff dijalankan TU pada ruang kerja Admin Sekolah.
const POSITION_OPTS = [
  { value: "guru", label: "Guru" },
  { value: "kepala_sekolah", label: "Kepala Sekolah" },
];
const POSITION_LABELS = { ...Object.fromEntries(POSITION_OPTS.map((x) => [x.value, x.label])), kepala_yayasan: "Kepala Sekolah", staf: "Staf (nonaktif)" };
const EMPLOYMENT_OPTS = [
  { value: "gty", label: "GTY (Guru Tetap Yayasan)" },
  { value: "gtt", label: "GTT (Guru Tidak Tetap)" },
];

const teacherFields = [
  { name: "full_name", label: "Nama lengkap", required: true },
  { name: "email", label: "Email login", type: "email", required: true },
  { name: "phone", label: "Nomor telepon" },
  { name: "position_code", label: "Jabatan", type: "select", required: true, options: POSITION_OPTS, help: "Kepala Sekolah memakai dashboard Kepala Sekolah (pemantauan baca-saja dan program kerja)." },
  { name: "employment_type", label: "Status kepegawaian", type: "select", required: true, options: EMPLOYMENT_OPTS },
  { name: "employee_number", label: "Nomor pegawai" },
  { name: "nip", label: "NIP" },
  { name: "nuptk", label: "NUPTK" },
  {
    name: "gender",
    label: "Jenis kelamin",
    type: "select",
    required: true,
    options: [
      { value: "unspecified", label: "Belum ditentukan" },
      { value: "male", label: "Laki-laki" },
      { value: "female", label: "Perempuan" },
    ],
  },
  { name: "birth_date", label: "Tanggal lahir", type: "date" },
  { name: "address", label: "Alamat", type: "textarea" },
  { name: "education_level", label: "Pendidikan terakhir" },
  { name: "subject_specialization", label: "Bidang keahlian" },
  { name: "hired_on", label: "Tanggal mulai bekerja", type: "date" },
];

export async function teachers(el) {
  const temporaryPasswords = new Map();
  const showTeacherPassword = (data, title = "Akun pegawai berhasil dibuat") =>
    openModal(
      title,
      `<p>Simpan dan sampaikan kredensial melalui kanal aman. Sandi ini hanya ditampilkan selama halaman Master Akun Pegawai terbuka.</p><dl class="kv"><dt>Kode pegawai</dt><dd class="mono">${esc(data.employeeCode || data.employee_code || data.teacherCode || data.teacher_code || '—')}</dd><dt>Nama pegawai</dt><dd>${esc(data.full_name)}</dd><dt>Email login</dt><dd>${esc(data.email)}</dd><dt>Password</dt><dd class="mono" data-testid="teacher-reset-password">${esc(data.temporary_password)}</dd></dl>`,
    );

  const reload = async () => {
    const rows = (await api("/masters/teachers")).data;
    el.innerHTML = `${dashHead("Master Akun Pegawai", "Superadmin mengelola data pegawai, akun login, jabatan, dan status kepegawaian (GTY/GTT). Sandi sementara langsung tampil tersembunyi di bawah email setelah akun disimpan.", `<button class="btn btn-primary" id="new-teacher">${icon("user-plus")} Tambah Pegawai</button>`)}
      <div class="table-wrap"><table class="data teacher-table"><colgroup><col class="col-code"><col class="col-teacher"><col class="col-identity"><col class="col-login"><col class="col-assignment"><col class="col-status"><col class="col-actions"></colgroup><thead><tr><th>Kode Pegawai</th><th>Nama Pegawai</th><th>Jabatan</th><th>Login</th><th>Penugasan</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rows.length ? rows.map((r) => `<tr><td class="mono"><strong>${esc(r.employee_code || r.teacher_code || "—")}</strong></td><td><strong>${esc(r.full_name)}</strong><div class="subtle">${esc(r.role_name || "Pegawai")}</div></td><td><strong>${esc(POSITION_LABELS[r.position_code] || r.position_name || "—")}</strong>${r.employment_type ? `<div class="subtle">${esc({ gty: "GTY · Guru Tetap Yayasan", gtt: "GTT · Guru Tidak Tetap" }[r.employment_type] || r.employment_type)}</div>` : ""}</td><td>${esc(r.email)}${temporaryPasswords.has(Number(r.id)) ? `<div class="teacher-secret"><span class="teacher-secret-label">Sandi</span><span class="mono teacher-secret-value" data-secret-hidden="true" data-secret-value="${esc(temporaryPasswords.get(Number(r.id)))}">••••••••</span><button type="button" class="icon-btn icon-btn-sm" data-toggle-secret="${Number(r.id)}" aria-label="Tampilkan sandi">${icon("eye")}</button></div>` : ""}</td><td class="assignment-cell"><div class="assignment-summary"><span class="assignment-chip">${icon("briefcase-business")} ${r.assignment_count} penugasan</span><span class="assignment-chip">${icon("school")} ${r.active_homeroom_count} wali kelas</span></div></td><td>${badge("active", Number(r.is_active))}</td><td><div class="teacher-actions"><button class="btn btn-outline btn-sm teacher-edit-btn" data-edit-teacher="${Number(r.id)}" aria-label="Ubah data pegawai" title="Ubah data pegawai">${icon("pencil")}</button><button class="btn btn-outline btn-sm" data-reset-teacher="${Number(r.id)}" ${!Number(r.is_active) ? "disabled" : ""}>Reset sandi</button><button class="btn btn-outline btn-sm ${Number(r.is_active) ? "teacher-deactivate-btn" : ""}" data-toggle-teacher="${Number(r.id)}" data-active="${Number(r.is_active)}">${Number(r.is_active) ? "Nonaktifkan" : "Aktifkan"}</button></div></td></tr>`).join("") : `<tr><td colspan="7">${empty("Data pegawai belum tersedia.")}</td></tr>`}</tbody></table></div>
      <p class="subtle mt">Kode pegawai mengidentifikasi akun secara unik: KASEK- untuk Kepala Sekolah dan GURU- untuk Guru. Kode lama (KAYAS-/STAF-) tetap dipertahankan sebagai referensi historis.</p>`;
    icons();
    $("#new-teacher", el).onclick = () =>
      formDialog({
        title: "Tambah pegawai dan akun",
        intro:
          "<p>Data pegawai dan akun login dibuat secara terhubung; bila salah satu gagal, tidak ada yang tersimpan. Pilih satu jabatan: <strong>Guru</strong> atau <strong>Kepala Sekolah</strong>. Setelah disimpan, sandi sementara langsung tersedia (tersembunyi) di bawah email akun.</p>",
        fields: teacherFields,
        onSubmit: async (v) => {
          const r = await api("/masters/teachers", { method: "POST", body: v });
          // Kunci baris tabel = COALESCE(teacher_record_id, user_id); akun pegawai selalu memiliki teacher_record.
          const rowKey = Number(r.data.teacherId || r.data.userId || 0);
          temporaryPasswords.set(rowKey, r.data.temporary_password);
          await reload();
          toast("Akun pegawai dibuat. Sandi sementara tersedia di bawah email (klik ikon mata).");
          const row = el.querySelector(`[data-toggle-secret="${rowKey}"]`)?.closest("tr");
          if (row) { row.classList.add("row-highlight"); row.scrollIntoView({ behavior: "smooth", block: "center" }); }
          // Tidak membuka modal kedua: formDialog menutup #modal setelah onSubmit selesai,
          // sehingga sandi sementara cukup ditampilkan tersembunyi pada baris akun (ikon mata).
        },
      });
    el.querySelectorAll("[data-edit-teacher]").forEach(
      (b) =>
        (b.onclick = () => {
          const row = rows.find(
            (x) => Number(x.id) === Number(b.dataset.editTeacher),
          );
          const values = {
            ...row,
            position_code: row.position_code === "kepala_yayasan" ? "kepala_sekolah" : row.position_code === "staf" ? "guru" : row.position_code,
            birth_date: row.birth_date
              ? String(row.birth_date).slice(0, 10)
              : "",
            hired_on: row.hired_on ? String(row.hired_on).slice(0, 10) : "",
          };
          formDialog({
            title: `Ubah data pegawai · ${row.employee_code || row.teacher_code || "—"}`,
            values,
            fields: teacherFields,
            onSubmit: async (v) => {
              const r = await api(`/masters/teachers/${row.id}`, {
                method: "PUT",
                body: v,
              });
              toast(r.message);
              await reload();
            },
          });
        }),
    );
    el.querySelectorAll("[data-toggle-secret]").forEach((b) => b.onclick = () => { const row = b.closest(".teacher-secret"); const value = row?.querySelector(".teacher-secret-value"); if (!value) return; const hidden = value.dataset.secretHidden === "true"; value.dataset.secretHidden = String(!hidden); value.textContent = hidden ? value.dataset.secretValue : "••••••••"; b.innerHTML = hidden ? icon("eye-off") : icon("eye"); b.setAttribute("aria-label", hidden ? "Sembunyikan sandi" : "Tampilkan sandi"); icons(); });
    el.querySelectorAll("[data-reset-teacher]").forEach(
      (b) =>
        (b.onclick = async () => {
          if (
            !(await confirmDialog({
              title: "Reset sandi pegawai?",
              message:
                "Sandi lama akan dihapus, sesi login pegawai diakhiri, lalu sandi sementara baru dibuat. Pegawai wajib menggantinya saat login berikutnya.",
            }))
          )
            return;
          try {
            const r = await api(
              `/masters/teachers/${b.dataset.resetTeacher}/reset-password`,
              { method: "POST", body: {} },
            );
            temporaryPasswords.set(
              Number(b.dataset.resetTeacher),
              r.data.temporary_password,
            );
            await reload();
            showTeacherPassword(r.data, "Password sementara pegawai berhasil dibuat");
          } catch (e) {
            toast(e.message, "error");
          }
        }),
    );
    el.querySelectorAll("[data-toggle-teacher]").forEach(
      (b) =>
        (b.onclick = async () => {
          const active = !Number(b.dataset.active);
          if (
            !(await confirmDialog({
              title: active ? "Aktifkan akun pegawai?" : "Nonaktifkan akun pegawai?",
              message: active
                ? "Pegawai dapat login kembali."
                : "Akses login dicabut; data dan penugasan historis tetap tersimpan.",
              danger: !active,
            }))
          )
            return;
          try {
            const r = await api(
              `/masters/teachers/${b.dataset.toggleTeacher}/status`,
              { method: "POST", body: { is_active: active } },
            );
            toast(r.message);
            await reload();
          } catch (e) {
            toast(e.message, "error");
          }
        }),
    );
  };
  await reload();
}

export async function users(el) {
  el.innerHTML = `${dashHead("Akun Admin", "Subfitur ini hanya untuk akun Superadmin dan Admin Sekolah. Akun Guru serta Pimpinan Sekolah dikelola melalui Master Akun Pegawai.", `<button class="btn btn-primary" id="new-user" data-testid="user-create-btn">${icon("user-plus")} Tambah Akun Admin</button>`)}<div id="tbl"></div>`;
  const showPwd = (title, pwd) =>
    openModal(
      title,
      `<p>Sampaikan kata sandi sementara ini secara aman. Kata sandi hanya ditampilkan sekali.</p><p class="mono" style="font-size:1.2rem" data-testid="temp-password">${esc(pwd)}</p>`,
    );
  const t = dataTable({
    el: $("#tbl", el),
    endpoint: "/users",
    testid: "users-table",
    filters: [{ name: "role", label: "Role", options: ROLE_OPTS }],
    columns: [
      {
        label: "Nama",
        render: (r) =>
          `<strong>${esc(r.full_name)}</strong><div class="subtle">${esc(r.email)}</div>`,
      },
      { label: "Jabatan", render: (r) => esc(r.position_name || POSITION_LABELS[r.position_code] || "—") },
      { label: "Role", key: "role_name" },
      { label: "Status", render: (r) => badge("active", Number(r.is_active)) },
      { label: "Login terakhir", render: (r) => fmtDateTime(r.last_login_at) },
      {
        label: "",
        render: (r) =>
          `<div class="row"><button class="btn btn-outline btn-sm" data-edit='${esc(JSON.stringify(r))}' data-testid="user-edit-${r.id}" aria-label="Ubah akun ${esc(r.full_name || '')}" title="Ubah akun">${icon("pencil")}</button>${r.id !== state.user.id ? `<button class="btn btn-outline btn-sm" data-toggle="${r.id}" data-active="${r.is_active}" data-testid="user-toggle-${r.id}">${Number(r.is_active) ? "Nonaktifkan" : "Aktifkan"}</button>` : ""}<button class="btn btn-ghost btn-sm" data-reset="${r.id}" data-testid="user-reset-${r.id}">Reset sandi</button></div>`,
      },
    ],
  });
  $("#new-user", el).onclick = () =>
    formDialog({
      title: "Tambah akun admin",
      fields: [
        { name: "full_name", label: "Nama lengkap", required: true },
        { name: "email", label: "Email", type: "email", required: true },
        { name: "phone", label: "Telepon" },
        { name: "position_code", label: "Jabatan", type: "select", required: true, options: [{ value: "superadmin", label: "Superadmin" }, { value: "admin_sekolah", label: "Admin Sekolah" }] },
        { name: "position_name", label: "Nama jabatan utama" },
        { name: "role", label: "Role", type: "select", required: true, options: ROLE_OPTS },
      ],
      onSubmit: async (v) => {
        const r = await api("/users", { method: "POST", body: v });
        toast(r.message);
        t.reload();
        setTimeout(() => showPwd("Akun dibuat", r.data.temporary_password), 50);
      },
    });
  el.addEventListener("click", async (e) => {
    const b = e.target.closest(
      "[data-edit],[data-toggle],[data-reset],[data-delete]",
    );
    if (!b) return;
    if (b.dataset.edit) {
      const r = JSON.parse(b.dataset.edit);
      formDialog({
        title: "Ubah akun",
        values: r,
        fields: [
          { name: "full_name", label: "Nama lengkap", required: true },
          { name: "phone", label: "Telepon" },
        { name: "position_code", label: "Jabatan", type: "select", required: true, options: [{ value: "superadmin", label: "Superadmin" }, { value: "admin_sekolah", label: "Admin Sekolah" }, ...POSITION_OPTS] },
        { name: "position_name", label: "Nama jabatan utama" },
        { name: "role", label: "Role", type: "select", required: true, options: ROLE_OPTS },
        ],
        onSubmit: async (v) => {
          toast(
            (await api(`/users/${r.id}`, { method: "PUT", body: v })).message,
          );
          t.reload();
        },
      });
      return;
    }
    if (b.dataset.toggle) {
      const act = !Number(b.dataset.active);
      if (
        await confirmDialog({
          title: act ? "Aktifkan akun?" : "Nonaktifkan akun?",
          message: act
            ? "Pengguna dapat login kembali."
            : "Seluruh sesi aktif pengguna akan diakhiri.",
          danger: !act,
        })
      )
        withLoading(b, async () => {
          try {
            toast(
              (
                await api(`/users/${b.dataset.toggle}/status`, {
                  method: "POST",
                  body: { is_active: act },
                })
              ).message,
            );
            t.reload();
          } catch (er) {
            toast(er.message, "error");
          }
        });
      return;
    }
    if (b.dataset.delete) {
      if (
        await confirmDialog({
          title: "Hapus paksa akses akun?",
          message:
            "Akun tidak bisa login lagi dan disembunyikan dari daftar. Data/riwayat SPMB dan akademik tetap disimpan agar relasi sekolah tidak rusak. Tindakan ini tidak dapat dibatalkan.",
          danger: true,
        })
      ) {
        withLoading(b, async () => {
          try {
            toast(
              (await api(`/users/${b.dataset.delete}`, { method: "DELETE" }))
                .message,
            );
            t.reload();
          } catch (er) {
            toast(er.message, "error");
          }
        });
      }
      return;
    }
    if (
      await confirmDialog({
        title: "Reset kata sandi?",
        message: "Kata sandi sementara baru akan dibuat.",
      })
    )
      withLoading(b, async () => {
        try {
          const r = await api(`/users/${b.dataset.reset}/reset-password`, {
            method: "POST",
          });
          showPwd("Kata sandi sementara", r.data.temporary_password);
        } catch (er) {
          toast(er.message, "error");
        }
      });
  });
}

const SETTING_LABEL = {
  maintenance_notice: "Pemberitahuan pemeliharaan",
  external_siakad_endpoint: "Endpoint SIAKAD eksternal",
  support_contact_note: "Catatan kontak bantuan teknis",
};
const SETTING_HELP = {
  maintenance_notice: "Teks pemberitahuan yang tampil pada area publik. Ini bukan maintenance mode yang memblokir akses.",
  external_siakad_endpoint: "URL endpoint pemeriksaan integrasi eksternal. Kosongkan jika tidak digunakan. URL ini akan dipanggil saat monitoring sistem.",
  support_contact_note: "Informasi bantuan yang ditampilkan pada bagian antarmuka yang mendukungnya.",
};
const SETTING_DEFAULTS = { maintenance_notice: "", external_siakad_endpoint: "", support_contact_note: "" };

export async function settings(el) {
  const rows = (await api("/system/settings")).data;
  const values = Object.fromEntries(rows.map(r => [r.setting_key, r.setting_value || ""]));
  const fields = rows.map(r => ({ name: r.setting_key, label: SETTING_LABEL[r.setting_key] || r.setting_key, value: values[r.setting_key], updated: r.updated_at }));
  el.innerHTML = `${dashHead("Pengaturan Sistem", "Tiga pengaturan operasional yang benar-benar dipakai aplikasi. Rahasia deployment dan kredensial tetap dikelola di environment server, bukan melalui halaman ini.")}
    ${guide([
      ["megaphone", "Pemberitahuan pemeliharaan", "Teks ini tampil sebagai pita pengumuman di bagian atas semua halaman (publik dan portal). Hanya informasi; tidak mengunci akses."],
      ["plug", "Endpoint SIAKAD eksternal", "URL yang dipanggil (batas 3 detik) setiap kali Ringkasan Sistem dibuka, untuk menampilkan status integrasi. Kosongkan bila tidak dipakai."],
      ["life-buoy", "Kontak bantuan teknis", "Menggantikan teks bantuan di portal pendaftar. Setiap penyimpanan tercatat di audit log sebagai system.settings_update."],
    ])}
    <form class="card" id="st" novalidate data-testid="settings-form">
    ${fields.map(f => `<div class="field mb"><label for="s-${f.name}">${esc(f.label)}</label><input class="input" id="s-${f.name}" name="${f.name}" type="${f.name === 'external_siakad_endpoint' ? 'url' : 'text'}" maxlength="500" value="${esc(f.value)}" aria-describedby="help-${f.name}" data-testid="setting-${f.name.replace(/_/g, "-")}"><small id="help-${f.name}" class="subtle">${esc(SETTING_HELP[f.name] || "Pengaturan aplikasi.")}${f.updated ? ` Terakhir diubah ${esc(fmtDateTime(f.updated))}.` : ""}</small></div>`).join("")}
    <div class="settings-preview mb" aria-live="polite"><span class="eyebrow">Pratinjau pita pengumuman</span><div class="system-maintenance-notice" id="st-preview"></div></div>
    <details class="mt mb"><summary>Pengaturan lanjutan dan batasan</summary><p class="subtle mt">Koneksi database, session secret, kredensial email, kunci CompreFace/liveness, port, dan konfigurasi deployment tidak dapat diubah di sini. Tahun ajaran/semester aktif diatur Operator pada modul akademik.</p><p class="subtle">Nilai default ketiga pengaturan adalah kosong. Reset hanya mengosongkan isian ini; tidak mengubah data akademik.</p></details>
    <div class="form-actions"><button class="btn btn-primary" type="submit" data-testid="settings-save-btn">Simpan perubahan</button><button class="btn btn-outline" type="button" id="settings-cancel">Batal</button><button class="btn btn-ghost" type="button" id="settings-reset">Reset ke default</button></div></form>`;
  const f = $("#st", el);
  const preview = () => { const v = f.querySelector('[name="maintenance_notice"]')?.value.trim(); $("#st-preview", el).innerHTML = v ? `${icon("triangle-alert")}<span>${esc(v)}</span>` : '<span class="subtle">Kosong — pita tidak ditampilkan.</span>'; icons(); };
  f.querySelector('[name="maintenance_notice"]')?.addEventListener("input", preview); preview();
  const setValues = v => { fields.forEach(x => { const input=f.querySelector(`[name="${x.name}"]`); if(input) input.value=v[x.name] || ""; }); preview(); };
  $("#settings-cancel",el).onclick=()=>setValues(values);
  $("#settings-reset",el).onclick=async()=>{
    if(!(await confirmDialog({title:"Reset pengaturan ke default?",message:"Hanya tiga pengaturan yang ditampilkan akan dikosongkan. Perubahan belum tersimpan sampai tombol Simpan ditekan."}))) return;
    setValues(SETTING_DEFAULTS);
  };
  f.onsubmit = async e => {
    e.preventDefault();
    const payload = Object.fromEntries(fields.map(x => [x.name, f.querySelector(`[name="${x.name}"]`).value.trim()]));
    if(payload.external_siakad_endpoint && !/^https?:\/\/.+/i.test(payload.external_siakad_endpoint)) { toast("Endpoint harus menggunakan URL HTTP atau HTTPS yang valid.","error"); return; }
    await withLoading(f.querySelector('[type="submit"]'), async () => {
      try {
        toast((await api("/system/settings",{method:"PUT",body:{settings:payload}})).message);
        Object.assign(values,payload);
      } catch(er) { toast(er.message,"error"); }
    });
  };
}

export async function roleMonitoring(el) {
  el.innerHTML = `${dashHead("Monitoring Pengguna & Role", "Daftar role dan statistik akun diambil langsung dari database. Monitoring tidak memberikan kewenangan operasional tambahan.")}<div id="role-summary" class="grid g-3 mb"></div>
    <div class="card mb"><div class="grid g-3"><div class="field"><label for="role-q">Cari pengguna</label><input class="input" id="role-q" placeholder="Nama atau email"></div><div class="field"><label for="role-filter">Role</label><select class="input" id="role-filter"><option value="">Semua role</option></select></div><div class="field"><label for="role-status">Status akun</label><select class="input" id="role-status"><option value="">Semua status</option><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select></div></div><button class="btn btn-outline mt" id="role-refresh">Perbarui data</button></div><div id="role-users" class="card"></div>`;
  const load = async () => {
    try {
      const qs=new URLSearchParams({q:$("#role-q",el).value,role:$("#role-filter",el).value,status:$("#role-status",el).value});
      const d=(await api(`/system/role-monitoring?${qs}`)).data;
      $("#role-summary",el).innerHTML=d.roles.map(r=>`<div class="stat"><div class="k">${icon("users")} ${esc(r.name)}</div><h2>${r.total_accounts}</h2><div class="subtle">${r.active_accounts} aktif · ${r.inactive_accounts} nonaktif</div></div>`).join("");
      const sel=$("#role-filter",el), chosen=sel.value;
      sel.innerHTML='<option value="">Semua role</option>'+d.roles.map(r=>`<option value="${esc(r.code)}">${esc(r.name)}</option>`).join("");
      sel.value=chosen;
      $("#role-users",el).innerHTML=d.users.length?`<div class="table-wrap"><table class="data"><thead><tr><th>Pengguna</th><th>Role</th><th>Status</th><th>Login terakhir</th><th>Dibuat</th></tr></thead><tbody>${d.users.map(u=>`<tr><td><strong>${esc(u.full_name)}</strong><div class="subtle">${esc(u.email)}</div></td><td>${esc(u.role_name)}</td><td>${badge("active",Number(u.is_active))}</td><td>${fmtDateTime(u.last_login_at)}</td><td>${fmtDateTime(u.created_at)}</td></tr>`).join("")}</tbody></table></div>`:empty("Tidak ada pengguna yang cocok dengan filter.");
      icons();
    } catch(e) { $("#role-summary",el).innerHTML=empty("Data role gagal diambil. Periksa izin dan koneksi backend."); $("#role-users",el).innerHTML=`<p class="subtle">${esc(e.message)}</p>`; }
  };
  ["role-q","role-filter","role-status"].forEach(id=>$("#"+id,el).addEventListener(id==="role-q"?"change":"change",load));
  $("#role-refresh",el).onclick=load;
  await load();
}

const BUG_TEST = { not_tested: ["Belum diuji", "neutral", "circle-dashed"], passed: ["Lulus", "ok", "circle-check"], failed: ["Gagal", "bad", "circle-x"] };
const BUG_SEVERITY = { critical: ["Kritis", "bad"], high: ["Tinggi", "warn"], medium: ["Sedang", "info"], low: ["Rendah", "neutral"] };
const BUG_FIELDS = () => [{name:"title",label:"Judul",required:true},{name:"description",label:"Deskripsi",type:"textarea",required:true},{name:"module_name",label:"Modul terdampak",required:true},{name:"affected_role",label:"Role terdampak"},{name:"severity",label:"Prioritas",type:"select",required:true,options:Object.entries(BUG_SEVERITY).map(([value,[label]])=>({value,label}))},{name:"reproduction_steps",label:"Langkah reproduksi",type:"textarea"},{name:"implementation_status",label:"Status penanganan",type:"select",required:true,options:Object.entries(BUG_STATUS).map(([value,[label]])=>({value,label}))},{name:"test_status",label:"Status pengujian",type:"select",required:true,options:Object.entries(BUG_TEST).map(([value,[label]])=>({value,label}))},{name:"fix_summary",label:"Ringkasan perbaikan",type:"textarea"},{name:"test_notes",label:"Bukti/catatan pengujian",type:"textarea"}];
// Formulir temuan bug dipakai halaman Monitoring Bug dan tombol "Catat sebagai temuan" di Log Kesalahan.
function bugDialog(row, prefill, onDone) {
  formDialog({ title: row ? "Perbarui temuan" : "Catat temuan baru", values: row || { severity: "medium", implementation_status: "new", test_status: "not_tested", ...prefill }, fields: BUG_FIELDS(),
    onSubmit: async (v) => { const result = await api(row ? `/system/bug-findings/${row.id}` : "/system/bug-findings", { method: row ? "PUT" : "POST", body: v }); toast(result.message); await onDone?.(); } });
}

export async function bugMonitoring(el) {
  el.innerHTML=`${dashHead("Monitoring Bug & Pengujian","Register temuan bug internal: dicatat manual, ditangani, lalu dibuktikan dengan pengujian. Aplikasi tidak mengklaim mendeteksi seluruh bug secara otomatis.",`<button class="btn btn-primary" id="bug-new">${icon("plus")} Catat temuan</button>`)}
    ${guide([
      ["clipboard-list", "Siklus penanganan", "Baru ditemukan → Sedang dianalisis → Sedang diperbaiki → Menunggu pengujian → Selesai. Bila uji ulang gagal, ubah ke Dibuka kembali."],
      ["flask-conical", "Status pengujian", "Isi Lulus/Gagal hanya setelah tes benar-benar dijalankan, lengkap dengan bukti di catatan pengujian (perintah tes, tangkapan layar, atau langkah manual)."],
      ["octagon-alert", "Sumber temuan", "Dari laporan pengguna, hasil tes otomatis, atau Log Kesalahan (tombol \"Catat sebagai temuan\" mengisi formulir ini otomatis)."],
    ])}
    <div class="mini-stats mb" id="bug-stats"></div><div class="card mb" id="bug-chart"></div>
    <div class="card mb"><div class="grid g-3"><div class="field"><label for="bug-status">Status penanganan</label><select class="input" id="bug-status"><option value="">Semua</option>${Object.entries(BUG_STATUS).map(([v,[l]])=>`<option value="${v}">${l}</option>`).join("")}</select></div><div class="field"><label for="bug-severity">Prioritas</label><select class="input" id="bug-severity"><option value="">Semua</option>${Object.entries(BUG_SEVERITY).map(([v,[l]])=>`<option value="${v}">${l}</option>`).join("")}</select></div><div class="field"><label for="bug-module">Modul</label><input class="input" id="bug-module" placeholder="Nama modul"></div></div><button class="btn btn-outline mt" id="bug-refresh">${icon("refresh-cw")} Perbarui</button></div><div id="bug-list" class="card"></div>`;
  const load=async()=>{
    try {
      const q=new URLSearchParams({status:$("#bug-status",el).value,severity:$("#bug-severity",el).value,module:$("#bug-module",el).value});
      const rows=(await api(`/system/bug-findings?${q}`)).data;
      const total=rows.length, open=rows.filter(x=>x.implementation_status!=="closed").length, passed=rows.filter(x=>x.test_status==="passed").length, failed=rows.filter(x=>x.test_status==="failed").length, critical=rows.filter(x=>x.severity==="critical"&&x.implementation_status!=="closed").length;
      $("#bug-stats",el).innerHTML=[
        miniStat("bug","Total temuan",String(total),"sesuai filter"),
        miniStat("circle-dot","Masih terbuka",String(open),"belum berstatus Selesai",{tone:open?"warn":"ok"}),
        miniStat("circle-check","Pengujian lulus",String(passed),total?`${Math.round((passed/total)*100)}% dari temuan`:"—",{tone:"ok"}),
        miniStat("circle-x","Pengujian gagal",String(failed),"perlu perbaikan ulang",{tone:failed?"bad":""}),
        miniStat("siren","Kritis terbuka",String(critical),"prioritas tertinggi",{tone:critical?"bad":"ok"}),
      ].join("");
      const segs=Object.entries(BUG_STATUS).map(([k,[label,color]])=>({label,color,value:rows.filter(x=>x.implementation_status===k).length}));
      $("#bug-chart",el).innerHTML=`<h3>${icon("chart-bar-stacked")} Komposisi status penanganan</h3>${total?`${stackBar(segs,"Status penanganan bug")}${legend(segs.filter(s=>s.value))}`:empty("Belum ada temuan tercatat. Gunakan tombol Catat temuan saat menemukan masalah.","bug-off")}`;
      $("#bug-list",el).innerHTML=rows.length?`<div class="table-wrap"><table class="data"><thead><tr><th>Temuan</th><th>Modul / role</th><th class="center">Prioritas</th><th class="center">Penanganan</th><th>Pengujian</th><th class="actions"></th></tr></thead><tbody>${rows.map(x=>{const sev=BUG_SEVERITY[x.severity]||[x.severity,"neutral"];const t=BUG_TEST[x.test_status]||[x.test_status,"neutral","circle"];return `<tr><td><strong>${esc(x.title)}</strong><div class="subtle">${esc(x.description)}</div><small class="subtle">${fmtDateTime(x.updated_at)}</small></td><td>${esc(x.module_name)}<div class="subtle">${esc(x.affected_role||"Semua/Belum ditentukan")}</div></td><td class="center">${chip(sev[0],sev[1])}</td><td class="center">${esc(BUG_STATUS[x.implementation_status]?.[0]||x.implementation_status)}</td><td>${chip(t[0],t[1],t[2])}<div class="subtle">${esc(x.test_notes||"Belum ada catatan tes")}</div></td><td class="actions"><button class="btn btn-outline btn-sm" data-edit-bug="${x.id}">Perbarui</button></td></tr>`;}).join("")}</tbody></table></div>`:empty("Belum ada temuan untuk filter ini.");
      el.querySelectorAll("[data-edit-bug]").forEach(b=>b.onclick=()=>bugDialog(rows.find(x=>Number(x.id)===Number(b.dataset.editBug)),null,load));
      icons();
    } catch(e) { $("#bug-list",el).innerHTML=`${empty("Data monitoring gagal diambil.")}<p class="subtle">${esc(e.message)}</p>`; }
  };
  $("#bug-new",el).onclick=()=>bugDialog(null,{},load);
  $("#bug-refresh",el).onclick=load;
  ["bug-status","bug-severity","bug-module"].forEach(id=>$("#"+id,el).addEventListener("change",load));
  await load();
}

// Rincian audit dalam bentuk kunci: nilai yang mudah dibaca (bukan JSON mentah).
function auditDetails(raw) {
  let obj = raw;
  if (typeof raw === "string") { try { obj = JSON.parse(raw); } catch { return `<span class="subtle mono">${esc(raw.slice(0, 160))}</span>`; } }
  if (!obj || typeof obj !== "object") return '<span class="subtle">—</span>';
  const entries = Object.entries(obj).slice(0, 6);
  if (!entries.length) return '<span class="subtle">—</span>';
  const val = (v) => (v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));
  return `<dl class="audit-kv">${entries.map(([k, v]) => `<div><dt>${esc(k.replace(/_/g, " "))}</dt><dd>${esc(val(v).slice(0, 80))}</dd></div>`).join("")}${Object.keys(obj).length > 6 ? `<div><dt>…</dt><dd>${Object.keys(obj).length - 6} lainnya</dd></div>` : ""}</dl>`;
}

export async function audit(el) {
  el.innerHTML = `${dashHead("Audit Log", "Catatan hanya-baca setiap perubahan penting: siapa, kapan, dari IP mana, dan data apa. Tidak dapat diubah atau dihapus melalui aplikasi.")}
    ${guide([
      ["history", "Apa yang dicatat", "Login/logout dan percobaan gagal, perubahan akun & role, pengaturan sistem, data master, presensi, nilai/e-Rapor, penggajian, SPMB, dan aksi penting lain di semua layanan."],
      ["filter", "Cara membaca", "Kolom Tindakan berformat modul.aksi (mis. auth.login_failed). Pilih modul pada filter untuk mempersempit. Rincian menampilkan data yang diubah tanpa kata sandi atau token."],
      ["shield-check", "Integritas", "Baris audit hanya ditambahkan oleh server dan tidak memiliki endpoint ubah/hapus, sehingga dapat dipakai sebagai bukti penelusuran insiden."],
    ])}<div id="tbl"></div>`;
  dataTable({
    el: $("#tbl", el),
    endpoint: "/audit-logs",
    testid: "audit-table",
    search: false,
    pageSize: 20,
    filters: [{ name: "action", label: "Modul", options: AUDIT_PREFIX.map(([value, label]) => ({ value: `${value}.`, label })) }],
    columns: [
      { label: "Waktu", render: (r) => `<span class="nowrap">${fmtDateTime(r.created_at)}</span>` },
      { label: "Pengguna", render: (r) => `${esc(r.actor || "Sistem/Anonim")}${r.actor_email ? `<div class="subtle">${esc(r.actor_email)}</div>` : ""}` },
      { label: "Tindakan", render: (r) => { const p = String(r.action || "").split(".")[0]; return `<span class="badge b-${/failed|rejected|mismatch|deactivate|delete|removed/.test(r.action) ? "warn" : "neutral"}">${esc(PREFIX_LABEL[p] || p)}</span><div class="mono subtle">${esc(r.action)}</div>`; } },
      { label: "Entitas", render: (r) => `${esc(r.entity_type || "—")} <span class="mono">${esc(r.entity_id || "")}</span>` },
      { label: "Rincian", render: (r) => auditDetails(r.details_json) },
      { label: "IP", render: (r) => `<span class="mono subtle">${esc(r.ip_address || "")}</span>` },
    ],
  });
}

export async function errors(el) {
  const rows = (await api("/system/error-logs")).data;
  const now = Date.now(), day = 86400000;
  const ts = (r) => new Date(String(r.created_at).replace(" ", "T")).getTime();
  const last24 = rows.filter((r) => now - ts(r) <= day).length, last7 = rows.filter((r) => now - ts(r) <= 7 * day).length;
  const byPath = Object.entries(rows.reduce((m, r) => { const k = `${r.method} ${r.path}`; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => ({ label, value }));
  const days = Array.from({ length: 14 }, (_, i) => { const d0 = new Date(now - (13 - i) * day); return d0.toISOString().slice(0, 10); });
  const perDay = days.map((d0) => rows.filter((r) => String(r.created_at).slice(0, 10) === d0).length);
  el.innerHTML = `${dashHead("Log Kesalahan Teknis", "Error server tak terduga (HTTP 500) yang ditangkap penangan error pusat semua layanan. Hanya metode, alamat, dan pesan singkat; tanpa stack trace atau data rahasia.")}
    ${guide([
      ["octagon-alert", "Kapan baris tercatat", "Hanya bila server gagal memproses permintaan (bug, data tak valid yang lolos validasi, layanan terputus). Penolakan wajar seperti salah sandi atau validasi formulir (4xx) tidak dicatat di sini."],
      ["search", "Cara menindaklanjuti", "Lihat alamat yang paling sering gagal, reproduksi langkahnya, lalu tekan \"Catat sebagai temuan\" agar masuk ke Monitoring Bug & Tes sampai diperbaiki dan lulus uji."],
      ["database", "Penyimpanan", "200 baris terbaru ditampilkan. Pesan dipotong 500 karakter dan tidak memuat isi permintaan maupun data pribadi."],
    ])}
    <div class="mini-stats mb">${miniStat("clock-alert", "24 jam terakhir", String(last24), "error server", { tone: last24 ? "bad" : "ok" })}${miniStat("calendar-range", "7 hari terakhir", String(last7), "error server", { tone: last7 ? "warn" : "ok", extra: sparkline(perDay, { label: "Error per hari, 14 hari" }) })}${miniStat("list", "Total ditampilkan", String(rows.length), "maksimal 200 baris terbaru")}</div>
    ${byPath.length ? `<section class="card mb viz-card"><h3>${icon("route")} Alamat yang paling sering gagal</h3>${barList(byPath, { tone: "bad" })}</section>` : ""}
    <div class="table-wrap"><table class="data" data-testid="error-logs-table"><thead><tr><th>Waktu</th><th>Request</th><th>Pesan</th><th class="actions"></th></tr></thead><tbody>
    ${rows.length ? rows.map((r) => `<tr><td class="nowrap">${fmtDateTime(r.created_at)}</td><td class="mono">${esc(r.method)} ${esc(r.path)}</td><td>${esc(r.message)}</td><td class="actions"><button class="btn btn-ghost btn-sm" data-err-bug="${Number(r.id)}">${icon("bug")} Catat sebagai temuan</button></td></tr>`).join("") : `<tr><td colspan="4">${empty("Tidak ada error tercatat.", "check-circle")}</td></tr>`}</tbody></table></div>`;
  $$("[data-err-bug]", el).forEach((b) => { b.onclick = () => { const r = rows.find((x) => Number(x.id) === Number(b.dataset.errBug)); if (!r) return;
    const mod = String(r.path).split("/")[2] || "umum";
    bugDialog(null, { title: `Error 500 pada ${r.method} ${r.path}`.slice(0, 180), description: r.message, module_name: mod, severity: "high", reproduction_steps: `Tercatat di Log Kesalahan pada ${fmtDateTime(r.created_at)}. Permintaan: ${r.method} ${r.path}.` }, null); }; });
  icons();
}
