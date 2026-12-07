# Struktur Proyek & Batas Layanan

Dokumen ini menjelaskan **di mana setiap kode berada**, **aturan menaruh kode baru**, dan **bagaimana layanan
dijaga tetap independen**. Restrukturisasi 5 Desember 2026 memindahkan kode dari satu folder `backend/src`
(dulu semua layanan dibangun dari satu image dan dibedakan env `SERVICE_DOMAIN`) menjadi monorepo dengan
satu folder, satu entrypoint, dan satu image per layanan. URL, endpoint API, skema database, dan tampilan **tidak berubah**.

## 1. Pohon folder

```
smksnilaharapan_siakad/
├── apps/
│   ├── web/public/              Frontend SPA (HTML/CSS/ES modules). Disajikan gateway nginx apa adanya.
│   └── mobile/                  Pembungkus Capacitor (Android/iOS) + plugin LocationIntegrity.
├── services/                    SATU FOLDER = SATU CONTAINER = SATU IMAGE. Nama folder = nama di docker-compose & nginx.
│   ├── identity-service/        Login, sesi, akun & peran, ruang kerja admin, sistem, audit, notifikasi, /vendor.
│   ├── cms-service/             Website publik & branding.
│   ├── admissions-service/      SPMB: pendaftar, berkas, verifikasi, seleksi, daftar ulang, integrasi.
│   ├── academic-service/        Master akademik, kelas, roster, presensi murid & guru (wajah/liveness), PKL, BK.
│   ├── assessment-service/      Penilaian & e-Rapor.
│   ├── payroll-service/         Honor guru.
│   ├── administration-service/  Keuangan murid, inventaris, surat, rapat, bantuan, kelulusan.
│   ├── notification-worker/     Job latar: publikasi seleksi terjadwal, antrean email, retensi bukti presensi.
│   └── liveness-service/        Python (FastAPI) Silent-Face-Anti-Spoofing.
│       (tiap layanan Node: src/index.js = definisi rute, src/server.js = entrypoint, src/routes|services|lib|jobs,
│        src/internal = handler RPC internal yang dipanggil layanan lain, README.md)
├── packages/                    Kode bersama, diimpor lewat alias — tidak pernah lewat ../../
│   ├── core/src/   (#core/*)    Platform: config (env, db), middleware, utils, mail,
│   │                            http (createServiceApp, startService, internalRpc = RPC antar-layanan).
│   └── domain/src/ (#domain/*)  Aturan bisnis yang dipakai >1 layanan: authService, integrationService,
│                                selectionService, teacherHonorService.
├── database/
│   ├── migrations/              Skema SQL berurutan (001_… dst.), dijalankan job `migrate`.
│   ├── scripts/                 migrate.js, seed.js.
│   └── table-ownership.json     Peta kepemilikan tabel (satu pemilik per tabel), dicek check:boundaries (§6).
├── infra/
│   ├── docker/node-service.Dockerfile   Satu Dockerfile multi-stage: target `service` (ARG SERVICE) & `migrator`.
│   ├── gateway/                 nginx: default.conf (routing /api/<prefix> → layanan), proxy_params, Dockerfile.
│   └── compreface/              Catatan & distribusi upstream CompreFace 1.2.0.
├── tools/
│   ├── dev-server/              Semua layanan dalam satu proses (npm start) — untuk lokal tanpa Docker & tes integrasi.
│   └── check-boundaries.js      Penjaga batas antar-layanan (npm run check:boundaries).
├── tests/
│   ├── unit/                    Tanpa database (node --test).
│   └── integration/             Butuh database uji terpisah (<DB_NAME>_test).
├── scripts/                     backup.sh, restore.sh, run-tests.sh, preview-start.sh.
├── docs/
│   ├── architecture/            Arsitektur, struktur proyek (dokumen ini), model keamanan, model peran & alur.
│   ├── deployment/              Panduan deploy presensi wajah/liveness, Docker, Android, desktop.
│   ├── product/                 PRD, penyesuaian BAB I, keterbatasan yang diketahui.
│   ├── revisions/               Catatan revisi/changelog per periode.
│   └── testing/                 Status pengujian.
├── docker-compose.yml           Topologi container (anchor x-node-* untuk pengaturan bersama).
├── package.json / yarn.lock     Satu set dependensi + alias #core/#domain (field "imports").
└── .env.example                 Contoh konfigurasi (salin ke .env).
```

## 2. Alur sebuah request

```
Browser ──► gateway (infra/gateway/default.conf)
              │  location ^~ /api/payroll → http://$payroll_service   (DNS Docker di-resolve ulang tiap 10 dtk)
              ▼
         payroll-service container  ──  services/payroll-service/src/server.js
              │  startService() → createServiceApp(): helmet, sesi MySQL, /api/health, guard ruang kerja
              ▼
         src/index.js mount()  →  src/routes/payroll.routes.js
              │  #core/middleware/auth (izin), #core/utils/*, #domain/teacherHonorService
              ▼
         MySQL (satu skema bersama; tabel milik payroll lihat §6)
```

Untuk mencari kode sebuah endpoint: ambil prefix URL-nya (mis. `/api/erapor/...`), cari prefix itu di
`infra/gateway/default.conf` untuk tahu layanannya, lalu buka `services/<layanan>/src/index.js` untuk tahu file rutenya.

## 3. Kode baru ditaruh di mana

| Kebutuhan | Lokasi |
|---|---|
| Endpoint baru pada fitur yang sudah ada | `services/<layanan>/src/routes/<fitur>.routes.js` |
| Prefix API baru | Pasang di `services/<layanan>/src/index.js` **dan** tambah `location` di `infra/gateway/default.conf` |
| Logika bisnis yang hanya dipakai satu layanan | `services/<layanan>/src/services/` |
| Helper kecil satu layanan | `services/<layanan>/src/lib/` |
| Aturan bisnis yang dibutuhkan ≥ 2 layanan | `packages/domain/src/` → `require('#domain/<nama>')` |
| Infrastruktur umum (middleware, util, konfigurasi, email) | `packages/core/src/` → `require('#core/<path>')` |
| Job terjadwal / latar | `services/notification-worker/src/jobs/` lalu daftarkan di `scheduler.js` |
| Mengubah data milik layanan lain | Panggil RPC pemiliknya: `callService('<pemilik>', '<metode>', payload)` dari `#core/http/internalRpc`, di luar transaksi lokal + kompensasi (§6.1). Metode baru ditulis di `services/<pemilik>/src/internal/` |
| Perubahan skema | `database/migrations/NNN_deskripsi.sql` (nomor berikutnya; jangan ubah migrasi lama); tabel baru wajib didaftarkan pemiliknya di `database/table-ownership.json` |
| Halaman / komponen UI | `apps/web/public/js/pages/`, `apps/web/public/css/app.css` |
| Dokumen revisi | `docs/revisions/REVISI_<tahun>-<bulan>_<topik>.md` |

## 4. Aturan batas (dicek otomatis)

`npm run check:boundaries` (`tools/check-boundaries.js`, tanpa dependensi) gagal bila:

1. `services/A` mengimpor `services/B` — layanan berkomunikasi lewat HTTP (RPC internal), bukan berbagi kode internal;
2. layanan mengakses `packages/` lewat path relatif — wajib alias `#core/*` / `#domain/*`;
3. `packages/*` atau `database/*` mengimpor `services/*`, `tools/*`, atau `tests/*`;
4. `packages/core` (platform) mengimpor `packages/domain` (aturan bisnis);
5. ada `require` relatif/alias yang menunjuk berkas tidak ada;
6. kode di `services/A` **menulis** (`INSERT`/`UPDATE`/`DELETE`/`REPLACE`) tabel yang pemiliknya bukan A menurut
   `database/table-ownership.json` (kecuali tabel platform `audit_logs`, `notifications`, `system_error_logs`).
   Pesan galatnya menunjuk berkas:baris dan layanan pemilik yang RPC-nya harus dipakai;
7. ada tabel di `database/migrations` yang belum punya pemilik (atau punya dua) di `database/table-ownership.json`.

Aturan 6 tidak berlaku untuk `packages/domain` (penulisan lewat aturan bisnis bersama, §6.2).

`npm run check:boundaries -- --graph` mencetak modul `#domain` yang dipakai tiap layanan.

**Catatan teknis alias:** `#core/*` dan `#domain/*` adalah *subpath imports* Node (field `"imports"` di
`package.json` root). Karena itu **jangan menambah `package.json` di dalam folder layanan** — Node akan
memakai package.json terdekat dan alias tidak lagi ter-resolve.

## 5. Independensi layanan

| Lapisan | Mekanisme | Bukti (uji 5 Des 2026) |
|---|---|---|
| Kode | Folder per layanan + penjaga batas | `check:boundaries` lulus; uji negatif (impor lintas layanan, impor relatif ke packages, core→domain) tertangkap 3/3 |
| Build | Image per layanan: hanya `packages/` + `services/<SERVICE>` | Isi image payroll hanya `services/payroll-service`; mengubah payroll lalu `docker compose build` semua → hanya image payroll yang dibangun ulang, 7 lainnya dari cache |
| Deploy | `docker compose up -d --no-deps --build <layanan>` | Hanya container payroll yang di-restart; 15 container lain tetap berjalan |
| Runtime | Container terpisah + gateway dengan DNS dinamis | `payroll-service` dihentikan → `/api/payroll` 502 (±3 dtk), rute lain tetap 200/401 (±12 ms); container yang di-recreate berganti IP → rute tetap benar tanpa restart gateway |

**Perbaikan gateway (ditemukan saat uji):** sebelumnya nginx me-resolve nama layanan **sekali saat start**.
Ketika satu layanan di-recreate dan IP container bertukar, request ke layanan lain ikut salah alamat sampai
gateway di-restart. Kini `default.conf` memakai `resolver 127.0.0.11 valid=10s` dan variabel di `proxy_pass`,
sehingga deploy ulang satu layanan tidak mengganggu layanan lain.

## 6. Kepemilikan data

Semua layanan masih memakai **satu skema MySQL** (119 tabel). Setiap tabel punya tepat **satu layanan pemilik**,
satu-satunya yang boleh menulisnya langsung. Peta resminya ada di `database/table-ownership.json` dan ditegakkan
oleh `npm run check:boundaries` (aturan 6 & 7, §4). Daftar tabel per layanan juga ada di README masing-masing layanan.

| Layanan | Jumlah tabel | Contoh |
|---|---|---|
| `identity-service` | 15 | `admin_workspace_credentials`, `admin_workspace_recovery`, `audit_logs`, `backup_records`, `notifications`, `password_reset_tokens`, … |
| `cms-service` | 11 | `announcements`, `news_articles`, `school_achievements`, `school_branding`, `school_events`, `school_extracurriculars`, … |
| `admissions-service` | 19 | `admission_paths`, `admission_periods`, `admission_quotas`, `admission_stages`, `applicant_education`, `applicant_guardians`, … |
| `academic-service` | 40 | `academic_years`, `attendance_records`, `attendance_revision_requests`, `attendance_sessions`, `class_homeroom_assignments`, `class_schedules`, … |
| `assessment-service` | 14 | `assessment_periods`, `assessment_scores`, `assessment_submissions`, `erapor_objectives`, `erapor_period_settings`, `erapor_results`, … |
| `payroll-service` | 8 | `employee_pay_rates`, `payroll_components`, `teacher_daily_honor`, `teacher_honor_details`, `teacher_honor_periods`, `teacher_hourly_rates`, … |
| `administration-service` | 12 | `education_aid_applications`, `education_aid_programs`, `fee_types`, `graduation_reviews`, `inventory_items`, `inventory_loans`, … |
| `notification-worker` | 0 | memproses antrean milik identity/admissions |

Tabel platform `audit_logs`, `notifications`, dan `system_error_logs` ditulis oleh semua layanan lewat
`#core` (pencatatan audit/notifikasi/galat) dan dimiliki `identity-service` untuk tampilan & administrasinya.
`student_accounts` (penaut akun login ↔ data induk murid) dimiliki `academic-service`.

### 6.1 RPC internal: pengganti penulisan tabel lintas layanan

Sampai 5 Desember 2026 ada enam tabel yang ditulis langsung oleh layanan bukan pemiliknya. Semuanya kini
diubah lewat **RPC internal** milik layanan pemilik; `check:boundaries` menolak bila penulisan langsung muncul lagi.

| Tabel (pemilik) | Dulu ditulis langsung oleh | Kini lewat metode RPC |
|---|---|---|
| `users`, `user_roles`, `sessions` (`identity-service`) | `academic-service`: pegawai, impor murid, ubah data induk murid | `users.createStaff`, `users.updateStaff`, `users.resetPassword`, `users.setActive`, `users.createStudentsBatch`, `users.updateProfile`, `users.deleteNew` |
| `applicants` (`admissions-service`) | `academic-service`: impor murid, ubah data induk murid | `applicants.createBatch`, `applicants.updateProfile`, `applicants.deleteNew` |
| `school_programs` (`cms-service`) | `academic-service`: menu Master Jurusan | `programs.create`, `programs.update` |
| `subjects` (`academic-service`) | `assessment-service`: metadata leger e-Rapor | `subjects.setRaporMapping` |

**Kontrak** (`packages/core/src/http/internalRpc.js`)

- Pemanggil: `await callService('<layanan>', '<metode>', payload, { timeoutMs })`. Hasilnya `data` milik pemilik;
  galat pemilik dilempar ulang sebagai `HttpError` dengan status, `code`, pesan, dan `details` yang **sama**,
  sehingga respons API publik tidak berubah.
- Pemilik: handler `async '<metode>'(payload)` di `services/<pemilik>/src/internal/`, diekspor sebagai `internal`
  di `src/index.js`; `createServiceApp` memasang `POST /internal/rpc/<layanan>/<metode>` sebelum middleware sesi.
- Di Docker: HTTP ke `http://<layanan>:3000` (bisa diganti `INTERNAL_URL_<NAMA_LAYANAN>`), header
  `X-Internal-Token` = `INTERNAL_SERVICE_TOKEN` (dibandingkan *timing-safe*; token kosong → semua ditolak 401).
  Gateway mengembalikan 404 untuk `/internal` dan `/internal/*`, jadi RPC hanya bisa dipanggil dari jaringan Docker.
  Sandi sementara (pegawai baru, reset sandi, impor murid) dikirim ke identity-service karena hanya pemilik akun
  yang meng-hash sandi; lalu lintas ini berada di jaringan Docker internal satu host tanpa TLS. Bila layanan kelak
  dipisah ke host berbeda, wajib TLS/mTLS antar-layanan dan token yang dirotasi.
- Di dev-server/tes (semua layanan satu proses): handler dipanggil langsung in-process, payload & hasil
  diserialisasi JSON agar perilakunya sama dengan jalur HTTP.
- Batas waktu bawaan 10 dtk (impor murid: 180 dtk untuk akun, 60 dtk untuk profil pendaftar). Percobaan ulang
  (maks. 3×, jeda 300/600 ms) **hanya** untuk galat sebelum request terkirim (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`);
  request yang sudah terkirim tidak pernah diulang agar tidak berefek ganda. Layanan tak terjangkau → 503
  `SERVICE_UNAVAILABLE` / `SERVICE_TIMEOUT`; respons tak dikenali → 502 `SERVICE_BAD_RESPONSE`.

**Transaksi, kompensasi, dan konsistensi**

- Panggilan RPC **tidak pernah** dilakukan di dalam `withTransaction` lokal: menahan kunci baris selama panggilan
  jaringan berisiko *deadlock* dengan transaksi layanan pemilik pada MySQL yang sama.
- Urutan baku: validasi & pra-cek (baca) → RPC ke pemilik (atomik dalam transaksi pemilik) → transaksi lokal.
  Bila transaksi lokal gagal, langkah RPC dibatalkan dengan **kompensasi**: metode pengubah mengembalikan
  `previous` untuk dipulihkan, metode pembuat dibatalkan dengan `*.deleteNew`. `deleteNew` hanya menghapus data
  yang baru dibuat (akun belum pernah login dan berumur < 1 hari; profil pendaftar tanpa pengajuan), sehingga tidak
  bisa dipakai menghapus data lama.
- Kompensasi yang gagal tidak menutupi galat asli; ia dicatat ke `system_error_logs` dengan path
  `compensate:<metode>` sehingga terlihat di Monitoring Bug Superadmin untuk ditindaklanjuti manual.
- **Konsistensi akhir (eventual):** di antara commit pemilik dan commit lokal (biasanya beberapa milidetik) pembaca
  lain bisa melihat keadaan antara, mis. akun guru baru yang belum punya `teacher_records`, atau nama akun murid
  yang sudah berubah sementara data induk belum. Bila proses mati tepat di antara keduanya dan kompensasi tidak
  sempat berjalan, keadaan antara itu tertinggal dan perlu dirapikan manual (tahap berikutnya: *outbox*, §6.3).

| Alur (endpoint) | Urutan | Bila langkah lokal gagal |
|---|---|---|
| Tambah pegawai `POST /api/masters/teachers` | `users.createStaff` → transaksi lokal `teacher_records` + `employee_positions` | `users.deleteNew` |
| Ubah pegawai `PUT /api/masters/teachers/:id` | `users.updateStaff` → transaksi lokal jabatan & `teacher_records` | `users.updateStaff(previous)` |
| Reset sandi `POST /api/masters/teachers/:id/reset-password` | `users.resetPassword` (sandi sementara + akhiri sesi) → audit | — (satu penulisan) |
| Status pegawai `POST /api/masters/teachers/:id/status` | `users.setActive` → transaksi lokal `employment_status` | `users.setActive(previous)` |
| Impor murid `POST /api/academics/students/import` | pra-cek email/NIK → `users.createStudentsBatch` → `applicants.createBatch` → transaksi lokal `student_records` + `student_accounts` | `applicants.deleteNew` lalu `users.deleteNew` |
| Ubah data induk murid `PUT /api/academics/students/:id/profile` | pra-cek NIK → `applicants.updateProfile` (bila dari SPMB) → `users.updateProfile` → transaksi lokal `student_records` | keduanya dipulihkan ke `previous` (urutan terbalik) |
| Status murid / keluar / pindah sekolah `POST /api/academics/students/:id/status` (fitur baru, 5 Des 2026) | validasi → `users.setActive` (+ akhiri sesi) → transaksi lokal `student_accounts.status`, (bila keluar/pindah) tutup penempatan kelas + isi Buku Induk, (bila aktifkan + pulihkan) buka kembali penempatan + pulihkan Buku Induk, audit | `users.setActive(previous)` |
| Tambah jurusan `POST /api/masters/programs` | `programs.create` → audit | — (satu penulisan) |
| Ubah jurusan `PUT /api/masters/programs/:id` | `programs.update` → transaksi lokal label kelas/mapel | `programs.update(previous)` |
| Metadata leger mapel `PUT /api/erapor/subjects/:id/meta` | `subjects.setRaporMapping` → audit | — (satu penulisan) |

Menambah metode RPC: tulis handler di `services/<pemilik>/src/internal/<topik>.js` (validasi & galat `HttpError`
di sisi pemilik, kembalikan `previous` bila mengubah data), gabungkan di `src/internal/index.js`, lalu panggil
dengan `callService`. Tidak perlu `location` baru di gateway.

### 6.2 Penulisan lewat aturan bisnis bersama

Modul `packages/domain` menulis tabel atas nama layanan yang memanggilnya. Ini disengaja (satu sumber aturan),
tetapi menjadi titik yang harus diganti API/event saat database dipisah. Aturan 6 `check:boundaries` tidak
memeriksa modul ini.

| Modul | Dipakai oleh | Tabel yang ditulis |
|---|---|---|
| `#domain/authService` | `identity-service` | `applicants`, `password_reset_tokens`, `sessions`, `teacher_records`, `user_roles`, `users` |
| `#domain/integrationService` | `admissions-service`, `identity-service` | `applications`, `integration_logs`, `student_accounts`, `student_records`, `users` |
| `#domain/selectionService` | `admissions-service`, `notification-worker` | `applications`, `selection_approvals`, `selection_results` |
| `#domain/teacherHonorService` | `academic-service`, `payroll-service` | `teacher_daily_honor` |

Selain itu 54 tabel **dibaca** oleh layanan yang bukan pemiliknya (mis. data guru/murid/kelas untuk tampilan).

### 6.3 Tahap berikutnya menuju database per layanan

1. ✓ **Selesai (5 Des 2026):** penulisan langsung lintas layanan diganti RPC internal ke layanan pemilik (§6.1).
2. Untuk §6.2, tambahkan *outbox* + event idempoten (mis. "pendaftar diterima" → identity & academic membuat
   datanya sendiri); pola yang sama menghilangkan keadaan antara pada kompensasi §6.1.
3. Sediakan API baca atau *read model* untuk bacaan lintas layanan.
4. Beri setiap layanan user MySQL *least-privilege* yang hanya boleh menulis tabel miliknya (daftar tabelnya
   langsung dari `database/table-ownership.json`); setelah stabil, pindahkan tabel ke skema/server terpisah.

## 7. Perintah sehari-hari

| Tujuan | Perintah |
|---|---|
| Jalankan seluruh sistem (Docker) | `docker compose --profile ai up -d --build` |
| Deploy ulang satu layanan saja | `docker compose up -d --no-deps --build payroll-service` |
| Log satu layanan | `docker compose logs -f payroll-service` |
| Jalankan tanpa Docker (semua layanan satu proses) | `npm start` (butuh MySQL & `.env`) |
| Migrasi / seed | `npm run migrate` / `npm run seed` (Docker: job `migrate` otomatis) |
| Cek batas antar-layanan | `npm run check:boundaries` |
| Tes unit / integrasi | `npm run test:unit` (butuh `node_modules` di host) atau `npm run test:unit:docker` (di dalam image identity-service, tanpa database) / `npm test` (butuh `.env.test` + database uji) |

## 8. Menambah layanan baru

1. Buat `services/<nama>-service/src/` berisi `index.js` (`{ name, mount(app) }`), `server.js`
   (`startService(require('./index'))`), `routes/`, dan `README.md`.
2. Tambahkan blok layanan di `docker-compose.yml` (salin pola `<<: *node-service`, `build.args.SERVICE`, `environment`).
3. Tambahkan `set $<nama>_service <nama>-service:3000;` dan `location ^~ /api/<prefix>` di `infra/gateway/default.conf`,
   serta `depends_on` gateway bila perlu.
4. Tambahkan nama layanan ke `SERVICE_NAMES` di `tools/dev-server/app.js` agar ikut di mode lokal & tes.
5. Jika endpoint perlu guard ruang kerja Admin Sekolah, petakan prefix-nya di `workspacesFor()`
   (`packages/core/src/http/createServiceApp.js`).
6. Daftarkan tabel-tabel milik layanan baru di `database/table-ownership.json`; bila layanan lain perlu
   mengubahnya, sediakan metode di `src/internal/` dan ekspor `internal` di `src/index.js` (§6.1).
7. Jalankan `npm run check:boundaries`, lalu `docker compose up -d --build <nama>-service`.

## 9. Lokasi lama → baru

**Rute HTTP**

| Lama | Baru |
|---|---|
| `backend/src/routes/auth.routes.js` | `services/identity-service/src/routes/auth.routes.js` |
| `backend/src/routes/admin.routes.js` | `services/identity-service/src/routes/admin.routes.js` |
| `backend/src/routes/admin-workspaces.routes.js` | `services/identity-service/src/routes/admin-workspaces.routes.js` |
| `backend/src/routes/cms.routes.js` | `services/cms-service/src/routes/cms.routes.js` |
| `backend/src/routes/applicant.routes.js` | `services/admissions-service/src/routes/applicant.routes.js` |
| `backend/src/routes/applications.routes.js` | `services/admissions-service/src/routes/applications.routes.js` |
| `backend/src/routes/selections.routes.js` | `services/admissions-service/src/routes/selections.routes.js` |
| `backend/src/routes/operations.routes.js` | `services/admissions-service/src/routes/operations.routes.js` |
| `backend/src/routes/admissions.routes.js` | `services/admissions-service/src/routes/admissions.routes.js` |
| `backend/src/routes/dashboard.routes.js` | `services/academic-service/src/routes/dashboard.routes.js` |
| `backend/src/routes/academics.routes.js` | `services/academic-service/src/routes/academics.routes.js` |
| `backend/src/routes/teacher-attendance.routes.js` | `services/academic-service/src/routes/teacher-attendance.routes.js` |
| `backend/src/routes/masters.routes.js` | `services/academic-service/src/routes/masters.routes.js` |
| `backend/src/routes/attendance-revisions.routes.js` | `services/academic-service/src/routes/attendance-revisions.routes.js` |
| `backend/src/routes/pkl.routes.js` | `services/academic-service/src/routes/pkl.routes.js` |
| `backend/src/routes/records.routes.js` | `services/academic-service/src/routes/records.routes.js` |
| `backend/src/routes/counseling.routes.js` | `services/academic-service/src/routes/counseling.routes.js` |
| `backend/src/routes/assessments.routes.js` | `services/assessment-service/src/routes/assessments.routes.js` |
| `backend/src/routes/erapor.routes.js` | `services/assessment-service/src/routes/erapor.routes.js` |
| `backend/src/routes/payroll.routes.js` | `services/payroll-service/src/routes/payroll.routes.js` |
| `backend/src/routes/administration.routes.js` | `services/administration-service/src/routes/administration.routes.js` |
| `backend/src/routes/finance.routes.js` | `services/administration-service/src/routes/finance.routes.js` |
| `backend/src/routes/inventory.routes.js` | `services/administration-service/src/routes/inventory.routes.js` |
| `backend/src/routes/correspondence.routes.js` | `services/administration-service/src/routes/correspondence.routes.js` |

**Kode khusus layanan**

| Lama | Baru |
|---|---|
| `backend/src/utils/turnstile.js` | `services/identity-service/src/lib/turnstile.js` |
| `backend/src/services/applicationService.js` | `services/admissions-service/src/services/applicationService.js` |
| `backend/src/services/faceAttendanceService.js` | `services/academic-service/src/services/faceAttendanceService.js` |
| `backend/src/utils/attendancePolicy.js` | `services/academic-service/src/lib/attendancePolicy.js` |
| `backend/src/services/eraporFormats.js` | `services/assessment-service/src/services/eraporFormats.js` |
| `backend/src/jobs/scheduler.js` | `services/notification-worker/src/jobs/scheduler.js` |
| `backend/src/services/attendanceEvidenceRetentionService.js` | `services/notification-worker/src/jobs/attendanceEvidenceRetention.js` |

**Platform bersama (`packages/core`)**

| Lama | Baru |
|---|---|
| `backend/src/config/env.js` | `packages/core/src/config/env.js` |
| `backend/src/config/db.js` | `packages/core/src/config/db.js` |
| `backend/src/middleware/auth.js` | `packages/core/src/middleware/auth.js` |
| `backend/src/middleware/errorHandler.js` | `packages/core/src/middleware/errorHandler.js` |
| `backend/src/middleware/security.js` | `packages/core/src/middleware/security.js` |
| `backend/src/middleware/upload.js` | `packages/core/src/middleware/upload.js` |
| `backend/src/middleware/validate.js` | `packages/core/src/middleware/validate.js` |
| `backend/src/utils/audit.js` | `packages/core/src/utils/audit.js` |
| `backend/src/utils/csv.js` | `packages/core/src/utils/csv.js` |
| `backend/src/utils/http.js` | `packages/core/src/utils/http.js` |
| `backend/src/utils/notify.js` | `packages/core/src/utils/notify.js` |
| `backend/src/utils/tableExport.js` | `packages/core/src/utils/tableExport.js` |
| `backend/src/utils/workspaceCredentials.js` | `packages/core/src/utils/workspaceCredentials.js` |
| `backend/src/utils/xlsx.js` | `packages/core/src/utils/xlsx.js` |
| `backend/src/utils/xlsxWriter.js` | `packages/core/src/utils/xlsxWriter.js` |
| `backend/src/services/emailService.js` | `packages/core/src/mail/emailService.js` |
| `backend/src/app.js` | `packages/core/src/http/createServiceApp.js` |
| `backend/src/server.js` | `packages/core/src/http/startService.js` |

**Aturan bisnis bersama (`packages/domain`)**

| Lama | Baru |
|---|---|
| `backend/src/services/authService.js` | `packages/domain/src/authService.js` |
| `backend/src/services/teacherHonorService.js` | `packages/domain/src/teacherHonorService.js` |
| `backend/src/services/integrationService.js` | `packages/domain/src/integrationService.js` |
| `backend/src/services/selectionService.js` | `packages/domain/src/selectionService.js` |

**Database, infra, tes**

| Lama | Baru |
|---|---|
| `backend/src/scripts/migrate.js` | `database/scripts/migrate.js` |
| `backend/src/scripts/seed.js` | `database/scripts/seed.js` |
| `Dockerfile` | `infra/docker/node-service.Dockerfile` |
| `tests/api.test.js` | `tests/integration/api.test.js` |
| `tests/email.test.js` | `tests/integration/email.test.js` |
| `tests/turnstile.test.js` | `tests/unit/turnstile.test.js` |

**Dokumen**

| Lama | Baru |
|---|---|
| `CHANGELOG_OPTIMASI.md` | `docs/revisions/CHANGELOG_OPTIMASI.md` |
| `MODIFIKASI_SEKOLAH.md` | `docs/revisions/MODIFIKASI_SEKOLAH.md` |
| `PENYESUAIAN_BAB_I.md` | `docs/product/PENYESUAIAN_BAB_I.md` |
| `docs/ARCHITECTURE.md` | `docs/architecture/ARCHITECTURE.md` |
| `docs/SECURITY_MODEL.md` | `docs/architecture/SECURITY_MODEL.md` |
| `docs/ROLE_AND_WORKFLOW_MODEL.md` | `docs/architecture/ROLE_AND_WORKFLOW_MODEL.md` |
| `docs/ATTENDANCE_DEPLOYMENT_DOCKER_ANDROID_DESKTOP.md` | `docs/deployment/ATTENDANCE_DEPLOYMENT_DOCKER_ANDROID_DESKTOP.md` |
| `docs/ATTENDANCE_FACE_LIVENESS_CAPACITOR.md` | `docs/deployment/ATTENDANCE_FACE_LIVENESS_CAPACITOR.md` |
| `docs/AUDIT_OPTIMIZATION_REPORT.md` | `docs/revisions/AUDIT_OPTIMIZATION_REPORT.md` |
| `docs/INTEGRATION_CHANGELOG.md` | `docs/revisions/INTEGRATION_CHANGELOG.md` |
| `docs/PATCH_PRESENSI_BIOMETRIK_2026-11.md` | `docs/revisions/PATCH_PRESENSI_BIOMETRIK_2026-11.md` |
| `docs/REVISI_2026-11.md` | `docs/revisions/REVISI_2026-11.md` |
| `docs/REVISI_2026-12_PRESENSI_HONOR_TEMA_ERAPOR.md` | `docs/revisions/REVISI_2026-12_PRESENSI_HONOR_TEMA_ERAPOR.md` |
| `docs/REVISI_2026-12_UI_V3_GERAK.md` | `docs/revisions/REVISI_2026-12_UI_V3_GERAK.md` |
| `docs/ROLE_EXPANSION_APPLICANT_SCHOOL_LEADER.md` | `docs/revisions/ROLE_EXPANSION_APPLICANT_SCHOOL_LEADER.md` |
| `docs/KNOWN_LIMITATIONS.md` | `docs/product/KNOWN_LIMITATIONS.md` |
| `docs/PRD_Sistem_Terintegrasi_SMK_Nila_Harapan_v1.0.md` | `docs/product/PRD_Sistem_Terintegrasi_SMK_Nila_Harapan_v1.0.md` |
| `docs/TEST_STATUS.md` | `docs/testing/TEST_STATUS.md` |

**Folder**

| Lama | Baru |
|---|---|
| `frontend/public/` | `apps/web/public/` |
| `mobile/` | `apps/mobile/` |
| `deploy/liveness-service/` | `services/liveness-service/` |
| `deploy/nginx/` | `infra/gateway/` |
| `deploy/compreface/` | `infra/compreface/` |
| `backend/src/app.js` (mode `SERVICE_DOMAIN=all`) | `tools/dev-server/app.js` |
| `backend/src/server.js` (satu entrypoint untuk semua) | `services/<nama>/src/server.js` (satu per layanan) |

Catatan: env `SERVICE_DOMAIN` masih diset per layanan di compose sebagai label informatif, tetapi rute kini
ditentukan oleh `services/<nama>/src/index.js`, bukan oleh nilai env tersebut.
