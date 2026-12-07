# administration-service — Tata usaha

Bantuan pendidikan dan kelulusan, keuangan murid (jenis biaya, tagihan, pembayaran SPP), inventaris (barang, peminjaman, pemeliharaan), surat-menyurat, serta rapat & notulen.

| | |
|---|---|
| Container / image | `administration-service` / `smks-nila-harapan-administration-service` |
| Entrypoint | `src/server.js` → `startService(require('./index'))` |
| Prefix API (gateway) | `/api/administration`, `/api/finance`, `/api/inventory`, `/api/correspondence` |
| Kode bersama | `#core/*` (platform) |
| Layanan eksternal | — |
| Tabel milik (penulis utama) | 12 tabel |

<details><summary>Daftar tabel milik layanan ini</summary>

`education_aid_applications`, `education_aid_programs`, `fee_types`, `graduation_reviews`, `inventory_items`, `inventory_loans`, `inventory_maintenance`, `letters`, `meeting_actions`, `meetings`, `payment_records`, `student_invoices`

</details>

## Struktur

```
administration-service/
└── src/
    ├── routes/
    │   ├── administration.routes.js
    │   ├── correspondence.routes.js
    │   ├── finance.routes.js
    │   └── inventory.routes.js
    ├── index.js
    └── server.js
```

- `src/index.js` — definisi layanan: nama, rute yang dipasang (`mount`), dan opsi.
- `src/server.js` — entrypoint container; hanya memanggil `startService` dari `#core/http/startService`.
- `src/routes/` — handler HTTP per sub-domain.

## Catatan
- Detail kepemilikan tabel lintas layanan: `docs/architecture/STRUKTUR_PROYEK.md` §6.

## Menjalankan & deploy

```powershell
# Bangun ulang dan jalankan HANYA layanan ini (layanan lain tidak di-restart)
docker compose up -d --no-deps --build administration-service
docker compose logs -f administration-service
```

Tanpa Docker, seluruh layanan dijalankan bersama oleh dev-server: `npm start`.

## Aturan batas

- Hanya mengimpor folder ini sendiri, `#core/*`, `#domain/*`, dan paket npm. Mengimpor `services/<lain>` ditolak oleh `npm run check:boundaries`.
- Hanya MENULIS tabel milik layanan ini (`database/table-ownership.json`). Data milik layanan lain diubah lewat RPC internal layanan pemiliknya; penulisan langsung ditolak oleh `npm run check:boundaries`. Membaca tabel lain masih diizinkan (satu skema MySQL).
- Endpoint baru: buat handler di `src/routes/`, pasang di `src/index.js`; bila prefix-nya baru, tambahkan `location` di `infra/gateway/default.conf`.
- Logika yang juga dibutuhkan layanan lain dipindah ke `packages/domain` (aturan bisnis) atau `packages/core` (platform), bukan disalin.
