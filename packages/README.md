# packages

Kode yang dipakai lebih dari satu layanan. Ikut disalin ke setiap image layanan, jadi perubahan di sini
membangun ulang **semua** layanan Node — taruh kode di sini hanya bila memang dibutuhkan bersama.

| Paket | Alias | Isi | Boleh mengimpor |
|---|---|---|---|
| `core/src` | `#core/*` | Platform: `config/env`, `config/db`, `middleware/*` (auth/izin, CSRF, rate limit, upload, validasi, galat), `utils/*` (audit, notifikasi, CSV/XLSX, HTTP), `mail/emailService`, `http/createServiceApp`, `http/startService` | npm saja |
| `domain/src` | `#domain/*` | Aturan bisnis lintas layanan: `authService` (akun & peran), `integrationService` (pendaftar → murid), `selectionService` (hasil seleksi), `teacherHonorService` (honor harian guru) | `#core/*`, npm |

Contoh: `const { pool } = require('#core/config/db');`, `const { createUserWithRole } = require('#domain/authService');`

Alias didefinisikan di field `"imports"` pada `package.json` root. **Jangan menambah `package.json` di dalam folder ini
atau di folder layanan**, karena Node memakai `package.json` terdekat dan alias tidak lagi ter-resolve.

Aturan batas (dicek `npm run check:boundaries`): `packages/*` tidak boleh mengimpor `services/*`, `tools/*`, atau `tests/*`,
dan `core` tidak boleh mengimpor `domain`.

Modul `domain` saat ini menulis tabel milik beberapa layanan (lihat `docs/architecture/STRUKTUR_PROYEK.md` §6.2). Saat
database dipisah per layanan, modul-modul ini diganti API/event ke layanan pemilik.
