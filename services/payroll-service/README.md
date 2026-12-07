# payroll-service — Honor guru & tenaga kependidikan

Komponen dan tarif honor, periode honor, perhitungan dari realisasi mengajar & presensi, persetujuan, slip, dan rekap pembayaran.

| | |
|---|---|
| Container / image | `payroll-service` / `smks-nila-harapan-payroll-service` |
| Entrypoint | `src/server.js` → `startService(require('./index'))` |
| Prefix API (gateway) | `/api/payroll` |
| Kode bersama | `#core/*` (platform); `#domain/teacherHonorService` |
| Layanan eksternal | — |
| Tabel milik (penulis utama) | 8 tabel |

<details><summary>Daftar tabel milik layanan ini</summary>

`employee_pay_rates`, `payroll_components`, `teacher_daily_honor`, `teacher_honor_details`, `teacher_honor_periods`, `teacher_hourly_rates`, `teacher_payroll_details`, `teacher_payroll_periods`

</details>

## Struktur

```
payroll-service/
└── src/
    ├── routes/
    │   └── payroll.routes.js
    ├── index.js
    └── server.js
```

- `src/index.js` — definisi layanan: nama, rute yang dipasang (`mount`), dan opsi.
- `src/server.js` — entrypoint container; hanya memanggil `startService` dari `#core/http/startService`.
- `src/routes/` — handler HTTP per sub-domain.

## Catatan
- Rumus honor harian dibagi dengan academic-service lewat `#domain/teacherHonorService`.
- Detail kepemilikan tabel lintas layanan: `docs/architecture/STRUKTUR_PROYEK.md` §6.

## Menjalankan & deploy

```powershell
# Bangun ulang dan jalankan HANYA layanan ini (layanan lain tidak di-restart)
docker compose up -d --no-deps --build payroll-service
docker compose logs -f payroll-service
```

Tanpa Docker, seluruh layanan dijalankan bersama oleh dev-server: `npm start`.

## Aturan batas

- Hanya mengimpor folder ini sendiri, `#core/*`, `#domain/*`, dan paket npm. Mengimpor `services/<lain>` ditolak oleh `npm run check:boundaries`.
- Hanya MENULIS tabel milik layanan ini (`database/table-ownership.json`). Data milik layanan lain diubah lewat RPC internal layanan pemiliknya; penulisan langsung ditolak oleh `npm run check:boundaries`. Membaca tabel lain masih diizinkan (satu skema MySQL).
- Endpoint baru: buat handler di `src/routes/`, pasang di `src/index.js`; bila prefix-nya baru, tambahkan `location` di `infra/gateway/default.conf`.
- Logika yang juga dibutuhkan layanan lain dipindah ke `packages/domain` (aturan bisnis) atau `packages/core` (platform), bukan disalin.
