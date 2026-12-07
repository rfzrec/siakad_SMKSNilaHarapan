# assessment-service — Penilaian & e-Rapor

Periode penilaian, input dan pengiriman nilai guru, rekap wali kelas, tujuan pembelajaran, lembar e-Rapor, paket rapor, persetujuan, publikasi, dan ekspor format e-Rapor.

| | |
|---|---|
| Container / image | `assessment-service` / `smks-nila-harapan-assessment-service` |
| Entrypoint | `src/server.js` → `startService(require('./index'))` |
| Prefix API (gateway) | `/api/assessments`, `/api/erapor` |
| Kode bersama | `#core/*` (platform) |
| Layanan eksternal | — |
| Tabel milik (penulis utama) | 14 tabel |

<details><summary>Daftar tabel milik layanan ini</summary>

`assessment_periods`, `assessment_scores`, `assessment_submissions`, `erapor_objectives`, `erapor_period_settings`, `erapor_results`, `erapor_scores`, `erapor_sheet_logs`, `erapor_sheets`, `erapor_student_semester`, `grade_items`, `report_card_entries`, `report_card_packages`, `student_grades`

</details>

## Struktur

```
assessment-service/
└── src/
    ├── routes/
    │   ├── assessments.routes.js
    │   └── erapor.routes.js
    ├── services/
    │   └── eraporFormats.js
    ├── index.js
    └── server.js
```

- `src/index.js` — definisi layanan: nama, rute yang dipasang (`mount`), dan opsi.
- `src/server.js` — entrypoint container; hanya memanggil `startService` dari `#core/http/startService`.
- `src/routes/` — handler HTTP per sub-domain.
- `src/services/` — logika bisnis yang hanya dipakai layanan ini.

## RPC internal

Penulisan ke tabel milik layanan lain hanya lewat RPC internal (`#core/http/internalRpc`):
`POST http://<layanan>:3000/internal/rpc/<layanan>/<metode>` dengan header `X-Internal-Token`
(= `INTERNAL_SERVICE_TOKEN`). Rute `/internal/*` diblokir gateway (404) sehingga hanya bisa dipanggil
dari jaringan Docker. Kontrak & pola kompensasi: `docs/architecture/STRUKTUR_PROYEK.md` §6.1.

**Dipakai layanan ini:** academic-service → `subjects.setRaporMapping`.

## Catatan
- Format ekspor e-Rapor ada di `services/eraporFormats.js`.
- Pemetaan mapel ke leger e-Rapor disimpan lewat RPC `subjects.setRaporMapping` milik academic-service (master mapel bukan milik layanan ini).
- Detail kepemilikan tabel lintas layanan: `docs/architecture/STRUKTUR_PROYEK.md` §6.

## Menjalankan & deploy

```powershell
# Bangun ulang dan jalankan HANYA layanan ini (layanan lain tidak di-restart)
docker compose up -d --no-deps --build assessment-service
docker compose logs -f assessment-service
```

Tanpa Docker, seluruh layanan dijalankan bersama oleh dev-server: `npm start`.

## Aturan batas

- Hanya mengimpor folder ini sendiri, `#core/*`, `#domain/*`, dan paket npm. Mengimpor `services/<lain>` ditolak oleh `npm run check:boundaries`.
- Hanya MENULIS tabel milik layanan ini (`database/table-ownership.json`). Data milik layanan lain diubah lewat RPC internal layanan pemiliknya; penulisan langsung ditolak oleh `npm run check:boundaries`. Membaca tabel lain masih diizinkan (satu skema MySQL).
- Endpoint baru: buat handler di `src/routes/`, pasang di `src/index.js`; bila prefix-nya baru, tambahkan `location` di `infra/gateway/default.conf`.
- Logika yang juga dibutuhkan layanan lain dipindah ke `packages/domain` (aturan bisnis) atau `packages/core` (platform), bukan disalin.
