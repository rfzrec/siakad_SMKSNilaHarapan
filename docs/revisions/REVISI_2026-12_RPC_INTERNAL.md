# Revisi 2026-12 · RPC internal pengganti penulisan tabel lintas layanan

Tanggal: 5 Desember 2026 · Lanjutan dari `REVISI_2026-12_RESTRUKTURISASI_MICROSERVICES.md`.

## Ringkasan

Restrukturisasi sebelumnya menyisakan enam tabel yang ditulis langsung oleh layanan yang bukan pemiliknya.
Bila salah satu layanan pemilik nanti mengubah struktur atau aturan tabelnya, layanan lain ikut rusak diam-diam.
Revisi ini membuat setiap tabel hanya ditulis oleh pemiliknya; layanan lain memintanya lewat **RPC internal**.

| Tabel (pemilik) | Dulu ditulis langsung oleh | Kini |
|---|---|---|
| `users`, `user_roles`, `sessions` (identity-service) | academic-service | RPC `users.*` milik identity-service |
| `applicants` (admissions-service) | academic-service | RPC `applicants.*` milik admissions-service |
| `school_programs` (cms-service) | academic-service | RPC `programs.*` milik cms-service |
| `subjects` (academic-service) | assessment-service | RPC `subjects.setRaporMapping` milik academic-service |

URL, endpoint publik, bentuk respons, pesan galat, skema database, dan tampilan **tidak berubah**.
Kontrak lengkap, urutan per alur, dan pola kompensasi: `docs/architecture/STRUKTUR_PROYEK.md` §6.1.

## Perubahan

**Baru**

- `packages/core/src/http/internalRpc.js` berisi:
  - `callService` (HTTP + token, timeout, retry hanya sebelum request terkirim, galat pemilik diteruskan apa adanya;
    in-process di dev-server/tes);
  - `internalRouter` (rute `POST /internal/rpc/<layanan>/<metode>`, token *timing-safe*);
  - `compensate` (kegagalan dicatat ke `system_error_logs`).
- Handler RPC per layanan pemilik:
  - `services/identity-service/src/internal/users.js` (7 metode);
  - `services/admissions-service/src/internal/applicants.js` (3);
  - `services/cms-service/src/internal/programs.js` (2);
  - `services/academic-service/src/internal/subjects.js` (1).
- `database/table-ownership.json`: peta resmi satu pemilik per tabel (119 tabel). Koreksi: `student_accounts`
  dimiliki academic-service.
- `tests/unit/internalRpc.test.js`: 6 uji, mencakup jalur in-process, token, penerusan galat, retry/timeout, dan kompensasi.
- Skrip `npm run test:unit:docker`: menjalankan tes unit di dalam image identity-service, tanpa database.

**Diubah**

- `packages/core/src/http/createServiceApp.js` memasang router RPC (opsi `internal` / `internalServices`).
- `services/*/src/index.js` (4 layanan pemilik) mengekspor `internal`.
- `tools/dev-server/app.js` mendaftarkan semua handler RPC sehingga panggilan antar-layanan berjalan in-process.
- Pemanggil:
  - `services/academic-service/src/routes/masters.routes.js`: jurusan, tambah/ubah pegawai, reset sandi, status;
  - `services/academic-service/src/routes/academics.routes.js`: ubah data induk murid, impor murid;
  - `services/assessment-service/src/routes/erapor.routes.js`: metadata leger mapel.
  - academic-service tidak lagi memakai `#domain/authService`.
- `tools/check-boundaries.js`: aturan 6 menolak layanan yang menulis tabel bukan miliknya (menunjuk berkas:baris);
  aturan 7 menolak tabel di migrasi yang belum punya tepat satu pemilik.
- `infra/gateway/default.conf`: `/internal` dan `/internal/*` dijawab 404 (RPC tidak pernah dibuka ke publik).
- Dokumen yang diperbarui:
  - `STRUKTUR_PROYEK.md` (§1, §3, §4, §6, §7, §8);
  - `ARCHITECTURE.md`;
  - README semua layanan, dengan bagian "RPC internal" berisi metode yang disediakan/dipakai.

## Transaksi & konsistensi

- RPC selalu dijalankan **di luar** transaksi lokal: menahan kunci baris selama panggilan jaringan berisiko deadlock
  dengan transaksi layanan pemilik pada MySQL yang sama.
- Langkah di layanan pemilik atomik di sisi pemilik. Bila langkah lokal sesudahnya gagal, langkah pemilik dibatalkan
  dengan kompensasi:
  - pemulihan nilai `previous`, atau
  - `*.deleteNew`, yang hanya berlaku untuk data yang baru dibuat. Akun yang sudah pernah login atau berumur
    lebih dari 1 hari tidak bisa dihapus.
- Ada jendela konsistensi akhir beberapa milidetik di antara commit pemilik dan commit lokal. Bila proses mati di
  jendela itu, keadaan antara tertinggal dan perlu dirapikan manual. Kegagalan kompensasi tercatat di Monitoring Bug.
  Tahap berikutnya adalah *outbox* + event idempoten (§6.3).
- Perbedaan perilaku yang disengaja:
  - Bila layanan pemilik mati, endpoint terkait kini menjawab 503 `SERVICE_UNAVAILABLE` dengan pesan jelas. Dulu
    endpoint tetap menulis langsung ke tabelnya.
  - Fitur lain di layanan pemanggil tetap berjalan.

## Verifikasi (5 Des 2026, workstation pengembangan)

| Pemeriksaan | Hasil |
|---|---|
| Penulisan lintas layanan langsung (analisis seluruh `services/`) | 0 (sebelumnya 13 titik pada 6 tabel) |
| `npm run check:boundaries` | lulus; uji negatif: berkas uji sementara berisi `UPDATE users`, `DELETE FROM sessions`, `INSERT INTO applicants` multi-baris → 3/3 tertangkap, komentar & tabel milik sendiri diabaikan |
| `node --check` 111 berkas JS | lulus |
| Tes unit (`npm run test:unit:docker`, Node 20 di image) | 14/14 lulus (6 RPC + 8 Turnstile) |
| `docker compose up -d --build` | 8 layanan Node sehat dengan image baru; gateway dimuat ulang (`nginx -t` OK) |
| RPC antar-container tanpa token / token salah | 401 `INTERNAL_UNAUTHORIZED` di identity, cms, admissions, academic |
| RPC dengan token: metode tak dikenal | 404 `RPC_UNKNOWN_METHOD` |
| RPC dengan token: id tidak ada (tanpa penulisan) | 404 `USER_NOT_FOUND` / `PROGRAM_NOT_FOUND` / `APPLICANT_NOT_FOUND` diteruskan apa adanya |
| RPC dengan token: daftar kosong | `{"deleted":0}` (no-op) |
| Gateway `POST /internal/rpc/...`, `/internal/`, `/internal` | 404 |
| Endpoint publik terkait lewat gateway tanpa login | `/api/masters/*`, `/api/academics/*`, `/api/erapor/*` → 401 (routing benar), `/api/health` 200 |
| Dev-server (semua layanan satu proses, tanpa database) | `createApp()` OK; RPC in-process OK; `/internal/rpc` tanpa token 401, dengan token 200 |

### Uji alur lewat gateway dengan login Superadmin (Chrome, 5 Des 2026)

Dijalankan atas persetujuan pengguna. Pengguna sendiri yang login; data uji ditandai "Uji RPC" / `@contoh.test`.

| Alur | Hasil |
|---|---|
| Master Jurusan: tambah `UJIRPC` (academic → cms `programs.create`) | 201; baris `school_programs` draf & aktif; audit `master.program_created` |
| Master Jurusan: ubah nama + nonaktifkan (`programs.update`) | 200; judul, slug baru, dan `is_active=0` tersimpan |
| Tambah pegawai guru (academic → identity `users.createStaff`) | 201; akun `GURU-000006` (role guru, wajib ganti sandi) + `teacher_records` + 1 jabatan |
| Ubah pegawai (`users.updateStaff`) | 200; nama & telepon sama di `users` dan `teacher_records` |
| Reset sandi pegawai (`users.resetPassword`) | 200; sandi sementara tampil di dialog |
| Nonaktifkan pegawai (`users.setActive`) | 200; `users.is_active=0`, `employment_status=inactive`, 0 sesi tersisa |
| Impor 1 murid fiktif (academic → identity `users.createStudentsBatch` → admissions `applicants.createBatch` → lokal) | 201; akun siswa + profil pendaftar + data induk `2026-00009` + `student_accounts` aktif |
| Impor ulang file yang sama | 409 `IMPORT_DUPLICATE_EMAIL`, pesan sama seperti sebelum revisi; tidak ada data tambahan |
| `system_error_logs` selama pengujian | 0 entri (tidak ada kompensasi gagal / galat server) |

Temuan saat uji: teks formulir "Tambah pegawai" masih menyebut "dibuat dalam satu transaksi". Teks ini diperbarui
menjadi "dibuat secara terhubung; bila salah satu gagal, tidak ada yang tersimpan" (`apps/web/public/js/pages/sysadmin.js`).
Temuan lama (bukan dari revisi ini): jenis kelamin yang kosong ditolak dengan pesan zod mentah berbahasa Inggris.

### Uji alur lewat gateway dengan login Admin Sekolah (Chrome, 5 Des 2026)

Dua alur ini butuh izin `students.manage` dan `erapor.verify`/`academic.setup`, yang hanya dimiliki role `admin`.
Pengguna sendiri yang login; hanya data uji yang diubah.

| Alur | Hasil |
|---|---|
| Ubah data induk murid fiktif `2026-00009`: nama + telepon (academic → identity `users.updateProfile` → lokal) | 200; nama "Uji RPC Murid Diubah" & telepon baru sama di `users` dan `student_records`; NIK tetap; audit `student.profile_updated` |
| Metadata leger mapel Matematika (`MTK-DEMO`) disimpan dengan nilai yang sama (assessment → academic `subjects.setRaporMapping`) | 200; toast "Metadata rapor Matematika tersimpan."; `subjects` tetap `MTK` / `umum` / 1; audit `erapor.subject_meta_saved` |
| `system_error_logs` selama pengujian | 0 entri |

Jalur `applicants.updateProfile` (murid yang berasal dari SPMB) tidak bisa diuji lewat UI: semua murid di database
demo berasal dari impor/seed, tanpa profil pendaftar SPMB. Jalur ini teruji di tes unit dan uji antar-container
jalur not-found.

**Data uji yang tertinggal di database** (semuanya nonaktif; tidak dihapus agar riwayat audit tetap utuh):

- `school_programs` `UJIRPC` (nonaktif, draf);
- akun pegawai `uji-rpc-guru@contoh.test` (nonaktif);
- murid fiktif `uji-rpc-murid@contoh.test` / `2026-00009`, bernama "Uji RPC Murid Diubah", kini **nonaktif**
  (`users.is_active=0`, `student_accounts.status=disabled`, 0 sesi) dan tercatat **pindah ke "SMK Contoh Uji"**.
  Riwayatnya:
  - Atas permintaan pengguna, murid ini mula-mula dinonaktifkan manual: RPC `users.setActive` ditambah `UPDATE` satu
    baris `student_accounts`, tanpa audit.
  - Fitur di bawah lalu diuji pada murid ini: aktifkan kembali dan nonaktifkan, lalu ditempatkan sementara di kelas
    `X TKJ DEMO`, keluar sekolah, aktifkan kembali dengan pemulihan kelas, dan terakhir pindah sekolah. Semua langkah
    tercatat di audit.
  - Yang tertinggal: satu baris riwayat penempatan `X TKJ DEMO` berstatus `withdrawn` (5 Des 2026), satu baris
    `student_program_history`, dan isian "Pindah sekolah" di Buku Induk. Lima murid lain di `X TKJ DEMO` tidak tersentuh.

## Tambahan: fitur nonaktifkan, keluar, atau pindah sekolah untuk murid (5 Des 2026)

Saat merapikan data uji, ternyata belum ada cara menonaktifkan akun murid: endpoint status Superadmin hanya
menerima akun Superadmin/Admin, dan Master Pegawai hanya untuk pegawai. Fitur ini ditambahkan atas permintaan pengguna,
lalu diperluas dengan alur keluar/pindah sekolah yang ikut menutup penempatan kelas.

**API** `POST /api/academics/students/:id/status`. Butuh izin `students.manage` (Admin Sekolah) dan ruang kerja
Operator yang terbuka.

```json
{ "active": false, "reason": "…",
  "exit": { "type": "keluar|pindah", "effective_on": "YYYY-MM-DD", "destination_school": "…", "destination_grade": "…" } }
{ "active": true, "reason": "…", "restore_placement": true }
```

- **Selalu:** RPC `users.setActive` ke identity-service (mematikan/menghidupkan login; saat dimatikan semua sesi
  diakhiri), lalu satu transaksi lokal yang mengubah `student_accounts.status` (`active` ↔ `disabled`) dan mencatat
  audit `student.deactivated` / `student.reactivated` beserta alasan. Bila transaksi lokal gagal,
  `users.setActive(previous)` dijalankan sebagai kompensasi.
- **`exit` (keluar/pindah, opsional saat menonaktifkan):** dalam transaksi yang sama, penempatan kelas aktif ditutup
  (`student_class_enrollments.status='withdrawn'`, `ended_on` = tanggal keluar), lalu bagian "D. Meninggalkan
  sekolah" di Buku Induk (`student_ledger_profiles`) diisi.
  - Keluar: `left_reason` = alasan, `left_on` = tanggal.
  - Pindah: `moved_to_school`, `moved_to_grade`, dan `moved_from_grade` (tingkat kelas yang ditutup).
  - Isian Buku Induk sebelumnya (`ledger_before`) dan id penempatan yang ditutup disimpan di audit. Tanggal tidak
    boleh melewati hari ini maupun sebelum tanggal masuk kelas.
  - Tanpa `exit`, hanya akun yang dinonaktifkan dan penempatan kelas tetap.
- **`restore_placement` (opsional saat mengaktifkan):** penempatan yang ditutup oleh penonaktifan terakhir dibuka
  lagi (`active`, `ended_on=NULL`), dan isian Buku Induk dipulihkan dari `ledger_before`. Syaratnya: kelas masih
  aktif dan murid belum punya kelas aktif lain. Penempatan dibuka ulang, bukan dibuat baru, karena kunci unik
  `(student_record_id, class_id)` menolak murid masuk lagi ke kelas yang sama.
- Galat yang ditangani:
  - 422 `STUDENT_STATUS_REASON_REQUIRED`, 422 `STUDENT_EXIT_INVALID` (per kolom: jenis, tanggal, sekolah tujuan);
  - 404 murid tidak ada;
  - 409 `STUDENT_STATUS_UNCHANGED`, 409 `STUDENT_ACCOUNT_PENDING` (akun SPMB belum diaktifkan);
  - 409 `STUDENT_PLACEMENT_NOT_RESTORABLE`, 409 `STUDENT_STATUS_CONFLICT` (diubah pengguna lain di saat yang sama).
  - Semua validasi berjalan **sebelum** akun disentuh.
- **Yang tidak diubah:** data induk, nilai, presensi, tagihan, penempatan PKL, dan riwayat e-Rapor.

**UI** (Kesiswaan & Akademik → Ringkasan Siswa Aktif):

- Tombol **Nonaktifkan** membuka dialog yang menampilkan kelas murid saat ini, dengan pilihan jenis:
  - Keluar sekolah;
  - Pindah ke sekolah lain (kolom sekolah tujuan dan kelas tujuan muncul);
  - Nonaktifkan akun saja.
  Tanggal default hari ini dan alasan wajib diisi.
- Bagian lipat **Murid nonaktif (n)** menampilkan keterangan ("Keluar sekolah · tanggal" / "Pindah ke … · tanggal" /
  "Akun dinonaktifkan"), waktu penonaktifan, dan tombol **Aktifkan kembali**. Bila bisa, dialognya menawarkan centang
  "Kembalikan ke kelas … dan pulihkan catatan Buku Induk" (tercentang secara default).
- `GET /api/academics/setup-options` kini juga mengirim `inactiveStudents` (dengan `exit` dan `restorable_class`),
  hanya untuk pemegang `students.manage`. Kolom lama tidak berubah.

Berkas yang diubah: `services/academic-service/src/routes/academics.routes.js`, `apps/web/public/js/pages/dashboard.js`,
`docs/architecture/STRUKTUR_PROYEK.md` §6.1.

| Verifikasi | Hasil |
|---|---|
| `node --check` berkas yang diubah, `npm run check:boundaries`, `npm run test:unit:docker` | lulus; 14/14 |
| Rebuild `academic-service` saja | sehat; layanan lain tidak di-restart |
| Endpoint baru tanpa sesi/CSRF lewat gateway | 403 `CSRF_INVALID` |
| Aktifkan kembali / nonaktifkan akun saja (versi pertama) | alasan kosong ditolak ("Wajib diisi."); status `users` dan `student_accounts` serta audit sesuai; 0 sesi |
| Pindah tanpa sekolah tujuan | 422, galat tampil di kolom "Sekolah tujuan"; akun tidak berubah |
| Keluar sekolah (murid uji di `X TKJ DEMO`) | 200; penempatan `withdrawn`, `ended_on` 2026-12-05; Buku Induk `left_reason`/`left_on` terisi; audit menyimpan `closed_enrollment_id` dan `ledger_before`; keterangan "Keluar sekolah · 5 Des 2026" |
| Aktifkan kembali + pulihkan kelas | centang muncul dan tercentang; 200; penempatan yang sama kembali `active` (`ended_on` NULL); `left_reason`/`left_on` kosong lagi; audit `restored_enrollment_id` |
| Pindah sekolah ("SMK Contoh Uji", kelas X) | 200; penempatan `withdrawn`; Buku Induk `moved_to_school`, `moved_to_grade=X`, `moved_from_grade=X`; riwayat kelas di Buku Induk menampilkan `withdrawn` |
| `system_error_logs` selama uji fitur | hanya id 1 (lihat temuan); tidak ada galat lain |

Temuan saat uji: versi pertama memakai `CAST(id AS CHAR)` untuk mencocokkan `audit_logs.entity_id`. Kolasinya
berbeda dengan kolom, sehingga MySQL menolak dengan "Illegal mix of collations" dan halaman Kesiswaan galat sekali.
Kejadian ini tercatat di `system_error_logs` id 1 (19:37). Perbaikannya: data audit diambil dengan query terpisah
lalu dicocokkan di JS. Halaman diuji ulang dan normal.

## Belum dilakukan / batasan

- **Kelulusan** tidak memakai alur ini. Murid yang lulus tetap diproses lewat review kelulusan yang sudah ada.
- Murid yang keluar/pindah tidak lagi tampil di daftar kelas aktif, tetapi **lembar e-Rapor dan presensi** yang sudah
  dibuat untuk semester berjalan tidak diubah, begitu juga tagihan yang belum lunas. Bila perlu, tindak lanjuti
  manual di menu masing-masing.
- **Ubah data induk murid asal SPMB** (memanggil `applicants.updateProfile`) belum diuji lewat UI karena belum ada
  murid asal SPMB di database demo. Lihat catatan uji Admin Sekolah di atas.
- **Tes integrasi** (`tests/integration`) tetap belum dijalankan: belum ada database uji terpisah.
- `npm run test:unit` di host membutuhkan `node_modules` (`yarn install`). Tanpa itu, pakai `npm run test:unit:docker`.

## Rollback

Tidak ada perubahan skema. Data yang berubah hanya data uji yang dicatat di atas. Rollback dilakukan dengan
mengembalikan berkas yang tercantum di atas, lalu menjalankan `docker compose up -d --build`. Murid yang sudah
dinonaktifkan, keluar, atau pindah lewat fitur baru tetap dalam keadaan itu setelah rollback (akun nonaktif,
penempatan `withdrawn`, isian Buku Induk). Bila perlu, aktifkan kembali dengan pemulihan kelas sebelum rollback.
Proyek ini bukan repo git, jadi tidak ada commit untuk di-revert.
