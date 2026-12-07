# admissions-service — SPMB (penerimaan murid baru)

Periode, jalur, kuota, dan tahapan SPMB; portal Calon Murid (biodata, wali, berkas, pilihan jurusan); verifikasi berkas; aturan dan hasil seleksi beserta persetujuan; daftar ulang; integrasi pendaftar diterima menjadi murid; laporan.

| | |
|---|---|
| Container / image | `admissions-service` / `smks-nila-harapan-admissions-service` |
| Entrypoint | `src/server.js` → `startService(require('./index'))` |
| Prefix API (gateway) | `/api/admissions/me`, `/api/admissions/applications`, `/api/admissions/selections`, `/api/admissions/integrations`, `/api/admissions/reports`, `/api/admissions` |
| Kode bersama | `#core/*` (platform); `#domain/integrationService`, `#domain/selectionService` |
| Layanan eksternal | — |
| Tabel milik (penulis utama) | 19 tabel |

<details><summary>Daftar tabel milik layanan ini</summary>

`admission_paths`, `admission_periods`, `admission_quotas`, `admission_stages`, `applicant_education`, `applicant_guardians`, `applicants`, `application_documents`, `application_preferences`, `applications`, `document_requirements`, `document_versions`, `integration_logs`, `ppdb_faqs`, `re_registration_records`, `selection_approvals`, `selection_results`, `selection_rules`, `verification_records`

</details>

## Struktur

```
admissions-service/
└── src/
    ├── internal/
    │   ├── applicants.js
    │   └── index.js
    ├── routes/
    │   ├── admissions.routes.js
    │   ├── applicant.routes.js
    │   ├── applications.routes.js
    │   ├── operations.routes.js
    │   └── selections.routes.js
    ├── services/
    │   └── applicationService.js
    ├── index.js
    └── server.js
```

- `src/index.js` — definisi layanan: nama, rute yang dipasang (`mount`), dan opsi.
- `src/server.js` — entrypoint container; hanya memanggil `startService` dari `#core/http/startService`.
- `src/routes/` — handler HTTP per sub-domain.
- `src/services/` — logika bisnis yang hanya dipakai layanan ini.
- `src/internal/` — handler RPC internal yang dipanggil layanan lain (diekspor sebagai `internal` di `src/index.js`).

## RPC internal

Penulisan ke tabel milik layanan lain hanya lewat RPC internal (`#core/http/internalRpc`):
`POST http://<layanan>:3000/internal/rpc/<layanan>/<metode>` dengan header `X-Internal-Token`
(= `INTERNAL_SERVICE_TOKEN`). Rute `/internal/*` diblokir gateway (404) sehingga hanya bisa dipanggil
dari jaringan Docker. Kontrak & pola kompensasi: `docs/architecture/STRUKTUR_PROYEK.md` §6.1.

**Disediakan layanan ini** (`src/internal/`):

| Metode | Keterangan |
|---|---|
| `applicants.createBatch` | Profil pendaftar untuk murid hasil impor massal (urutan hasil = urutan masukan). Semua atau tidak sama sekali. |
| `applicants.deleteNew` | Kompensasi: hapus profil pendaftar yang baru dibuat oleh proses yang gagal (hanya yang belum punya pengajuan). |
| `applicants.updateProfile` | Menyelaraskan data diri pendaftar dengan data induk murid. Mengembalikan nilai lama untuk kompensasi. |

## Catatan
- Urutan pemasangan rute penting: sub-prefix (`/me`, `/applications`, …) dipasang sebelum `/api/admissions` umum.
- Publikasi terjadwal hasil seleksi dijalankan oleh `notification-worker` memakai `#domain/selectionService`.
- Detail kepemilikan tabel lintas layanan: `docs/architecture/STRUKTUR_PROYEK.md` §6.

## Menjalankan & deploy

```powershell
# Bangun ulang dan jalankan HANYA layanan ini (layanan lain tidak di-restart)
docker compose up -d --no-deps --build admissions-service
docker compose logs -f admissions-service
```

Tanpa Docker, seluruh layanan dijalankan bersama oleh dev-server: `npm start`.

## Aturan batas

- Hanya mengimpor folder ini sendiri, `#core/*`, `#domain/*`, dan paket npm. Mengimpor `services/<lain>` ditolak oleh `npm run check:boundaries`.
- Hanya MENULIS tabel milik layanan ini (`database/table-ownership.json`). Data milik layanan lain diubah lewat RPC internal layanan pemiliknya; penulisan langsung ditolak oleh `npm run check:boundaries`. Membaca tabel lain masih diizinkan (satu skema MySQL).
- Endpoint baru: buat handler di `src/routes/`, pasang di `src/index.js`; bila prefix-nya baru, tambahkan `location` di `infra/gateway/default.conf`.
- Logika yang juga dibutuhkan layanan lain dipindah ke `packages/domain` (aturan bisnis) atau `packages/core` (platform), bukan disalin.
