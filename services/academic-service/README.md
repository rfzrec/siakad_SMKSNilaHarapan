# academic-service — Akademik & presensi

Dasbor peran, data master (tahun ajaran, kelas, mapel, guru), penugasan & roster mingguan, wali kelas, presensi murid, presensi guru berbasis wajah + liveness + lokasi, revisi presensi, PKL, buku induk, dan bimbingan konseling.

| | |
|---|---|
| Container / image | `academic-service` / `smks-nila-harapan-academic-service` |
| Entrypoint | `src/server.js` → `startService(require('./index'))` |
| Prefix API (gateway) | `/api/dashboard`, `/api/academics`, `/api/teacher-attendance`, `/api/masters`, `/api/attendance-revisions`, `/api/pkl`, `/api/records`, `/api/counseling` |
| Kode bersama | `#core/*` (platform); `#domain/teacherHonorService` |
| Layanan eksternal | CompreFace (`COMPREFACE_URL`, verifikasi wajah), liveness-service (`LIVENESS_SERVICE_URL`, anti-spoofing). |
| Tabel milik (penulis utama) | 40 tabel |

<details><summary>Daftar tabel milik layanan ini</summary>

`academic_years`, `attendance_records`, `attendance_revision_requests`, `attendance_sessions`, `class_homeroom_assignments`, `class_schedules`, `classes`, `counseling_cases`, `counseling_notes`, `employee_positions`, `guardian_links`, `guardian_student_links`, `pkl_activities`, `pkl_industries`, `pkl_placements`, `pkl_student_attendance`, `pkl_visit_students`, `pkl_visits`, `principal_work_program_logs`, `principal_work_programs`, `school_attendance_policy`, `staff_work_schedules`, `student_accounts`, `student_class_enrollments`, `student_ledger_profiles`, `student_program_history`, `student_records`, `subjects`, `teacher_activity_photos`, `teacher_attendance_events`, `teacher_daily_attendance`, `teacher_daily_checkins`, `teacher_daily_events`, `teacher_face_enrollments`, `teacher_qr_challenges`, `teacher_records`, `teacher_session_attendance`, `teacher_teaching_realizations`, `teaching_assignments`, `weekly_roster_versions`

</details>

## Struktur

```
academic-service/
└── src/
    ├── internal/
    │   ├── index.js
    │   └── subjects.js
    ├── lib/
    │   └── attendancePolicy.js
    ├── routes/
    │   ├── academics.routes.js
    │   ├── attendance-revisions.routes.js
    │   ├── counseling.routes.js
    │   ├── dashboard.routes.js
    │   ├── masters.routes.js
    │   ├── pkl.routes.js
    │   ├── records.routes.js
    │   └── teacher-attendance.routes.js
    ├── services/
    │   └── faceAttendanceService.js
    ├── index.js
    └── server.js
```

- `src/index.js` — definisi layanan: nama, rute yang dipasang (`mount`), dan opsi.
- `src/server.js` — entrypoint container; hanya memanggil `startService` dari `#core/http/startService`.
- `src/routes/` — handler HTTP per sub-domain.
- `src/services/` — logika bisnis yang hanya dipakai layanan ini.
- `src/lib/` — helper yang hanya dipakai layanan ini.
- `src/internal/` — handler RPC internal yang dipanggil layanan lain (diekspor sebagai `internal` di `src/index.js`).

## RPC internal

Penulisan ke tabel milik layanan lain hanya lewat RPC internal (`#core/http/internalRpc`):
`POST http://<layanan>:3000/internal/rpc/<layanan>/<metode>` dengan header `X-Internal-Token`
(= `INTERNAL_SERVICE_TOKEN`). Rute `/internal/*` diblokir gateway (404) sehingga hanya bisa dipanggil
dari jaringan Docker. Kontrak & pola kompensasi: `docs/architecture/STRUKTUR_PROYEK.md` §6.1.

**Disediakan layanan ini** (`src/internal/`):

| Metode | Keterangan |
|---|---|
| `subjects.setRaporMapping` | Simpan kode, kelompok, dan urutan mapel pada leger e-Rapor (dipanggil assessment-service). |

**Dipakai layanan ini:** admissions-service → `applicants.createBatch`, admissions-service → `applicants.deleteNew`, admissions-service → `applicants.updateProfile`, cms-service → `programs.create`, cms-service → `programs.update`, identity-service → `users.createStaff`, identity-service → `users.createStudentsBatch`, identity-service → `users.deleteNew`, identity-service → `users.resetPassword`, identity-service → `users.setActive`, identity-service → `users.updateProfile`, identity-service → `users.updateStaff`.

## Catatan
- Logika khusus presensi wajah ada di `services/faceAttendanceService.js` dan kebijakan jam/lokasi di `lib/attendancePolicy.js`.
- Honor harian guru dicatat lewat `#domain/teacherHonorService` (dibagi dengan payroll-service).
- Pegawai baru, impor murid, ubah data induk murid, dan master jurusan menulis data milik identity/admissions/cms lewat RPC internal **di luar** transaksi lokal; bila langkah lokal gagal, langkah RPC dibatalkan dengan kompensasi (§6.1).
- Detail kepemilikan tabel lintas layanan: `docs/architecture/STRUKTUR_PROYEK.md` §6.

## Menjalankan & deploy

```powershell
# Bangun ulang dan jalankan HANYA layanan ini (layanan lain tidak di-restart)
docker compose up -d --no-deps --build academic-service
docker compose logs -f academic-service
```

Tanpa Docker, seluruh layanan dijalankan bersama oleh dev-server: `npm start`.

## Aturan batas

- Hanya mengimpor folder ini sendiri, `#core/*`, `#domain/*`, dan paket npm. Mengimpor `services/<lain>` ditolak oleh `npm run check:boundaries`.
- Hanya MENULIS tabel milik layanan ini (`database/table-ownership.json`). Data milik layanan lain diubah lewat RPC internal layanan pemiliknya; penulisan langsung ditolak oleh `npm run check:boundaries`. Membaca tabel lain masih diizinkan (satu skema MySQL).
- Endpoint baru: buat handler di `src/routes/`, pasang di `src/index.js`; bila prefix-nya baru, tambahkan `location` di `infra/gateway/default.conf`.
- Logika yang juga dibutuhkan layanan lain dipindah ke `packages/domain` (aturan bisnis) atau `packages/core` (platform), bukan disalin.
