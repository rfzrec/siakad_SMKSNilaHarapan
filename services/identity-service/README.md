# identity-service — Identitas, akses, dan sistem

Pintu masuk autentikasi seluruh portal: login/logout, sesi, CSRF, Cloudflare Turnstile, reset sandi, akun & peran pengguna, ruang kerja Admin Sekolah (Operator/TU/Admin SPMB), pengaturan sistem, log audit, notifikasi in-app, dan aset vendor `/vendor/*`.

| | |
|---|---|
| Container / image | `identity-service` / `smks-nila-harapan-identity-service` |
| Entrypoint | `src/server.js` → `startService(require('./index'))` |
| Prefix API (gateway) | `/api/auth`, `/api/admin-workspaces`, `/api/users`, `/api/system`, `/api/audit-logs`, `/api/notifications` |
| Kode bersama | `#core/*` (platform); `#domain/authService`, `#domain/integrationService` |
| Layanan eksternal | Cloudflare Turnstile (verifikasi CAPTCHA), Resend (email reset sandi lewat antrean `#core/mail/emailService`). |
| Tabel milik (penulis utama) | 15 tabel |

<details><summary>Daftar tabel milik layanan ini</summary>

`admin_workspace_credentials`, `admin_workspace_recovery`, `audit_logs`, `backup_records`, `notifications`, `password_reset_tokens`, `permissions`, `role_permissions`, `roles`, `sessions`, `system_bug_findings`, `system_error_logs`, `system_settings`, `user_roles`, `users`

</details>

## Struktur

```
identity-service/
└── src/
    ├── internal/
    │   ├── index.js
    │   └── users.js
    ├── lib/
    │   └── turnstile.js
    ├── routes/
    │   ├── admin-workspaces.routes.js
    │   ├── admin.routes.js
    │   └── auth.routes.js
    ├── index.js
    └── server.js
```

- `src/index.js` — definisi layanan: nama, rute yang dipasang (`mount`), dan opsi.
- `src/server.js` — entrypoint container; hanya memanggil `startService` dari `#core/http/startService`.
- `src/routes/` — handler HTTP per sub-domain.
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
| `users.createStaff` | Akun pegawai (guru/kepala sekolah) saat Superadmin menambah pegawai di academic-service. Kode pegawai = `<prefix>-<id user 6 digit>`. Data guru (teacher_records) dibuat academic-service sendiri. |
| `users.createStudentsBatch` | Akun murid hasil impor massal: semua dibuat atau tidak sama sekali. |
| `users.deleteNew` | Kompensasi: hapus akun yang BARU dibuat oleh proses yang kemudian gagal. Dibatasi pada akun yang belum pernah login dan dibuat dalam 1 hari terakhir agar tidak bisa dipakai menghapus akun lama. |
| `users.updateStaff` | Ubah email, nama, kontak, jabatan, kode pegawai, dan peran akun pegawai. |
| `users.updateProfile` | Sinkron nama & kontak dari data induk murid/pegawai ke akun login. |
| `users.resetPassword` | Sandi sementara: wajib diganti saat login berikutnya; semua sesi lama diakhiri. |
| `users.setActive` | Aktifkan/nonaktifkan akun; saat dinonaktifkan semua sesinya diakhiri. |

## Catatan
- Satu-satunya layanan yang membersihkan sesi kedaluwarsa (`clearExpiredSessions: true`).
- Gateway juga meneruskan `/api/health` dan `/vendor/*` ke layanan ini.
- Detail kepemilikan tabel lintas layanan: `docs/architecture/STRUKTUR_PROYEK.md` §6.

## Menjalankan & deploy

```powershell
# Bangun ulang dan jalankan HANYA layanan ini (layanan lain tidak di-restart)
docker compose up -d --no-deps --build identity-service
docker compose logs -f identity-service
```

Tanpa Docker, seluruh layanan dijalankan bersama oleh dev-server: `npm start`.

## Aturan batas

- Hanya mengimpor folder ini sendiri, `#core/*`, `#domain/*`, dan paket npm. Mengimpor `services/<lain>` ditolak oleh `npm run check:boundaries`.
- Hanya MENULIS tabel milik layanan ini (`database/table-ownership.json`). Data milik layanan lain diubah lewat RPC internal layanan pemiliknya; penulisan langsung ditolak oleh `npm run check:boundaries`. Membaca tabel lain masih diizinkan (satu skema MySQL).
- Endpoint baru: buat handler di `src/routes/`, pasang di `src/index.js`; bila prefix-nya baru, tambahkan `location` di `infra/gateway/default.conf`.
- Logika yang juga dibutuhkan layanan lain dipindah ke `packages/domain` (aturan bisnis) atau `packages/core` (platform), bukan disalin.
