# notification-worker — Pekerja latar (job terjadwal)

Tidak melayani pengguna. Menjalankan job berkala: publikasi terjadwal hasil seleksi SPMB (tiap 1 menit), pengiriman antrean email notifikasi (tiap 10 detik), dan penghapusan bukti presensi yang melewati masa retensi (tiap 1 jam).

| | |
|---|---|
| Container / image | `notification-worker` / `smks-nila-harapan-notification-worker` |
| Entrypoint | `src/server.js` → `startService(require('./index'))` |
| Prefix API (gateway) | — (tidak membuka API bisnis) |
| Kode bersama | `#core/*` (platform); `#domain/selectionService` |
| Layanan eksternal | Resend (pengiriman email), penyimpanan privat (bukti presensi). |
| Tabel milik (penulis utama) | — (memproses antrean milik layanan lain) |


## Struktur

```
notification-worker/
└── src/
    ├── jobs/
    │   ├── attendanceEvidenceRetention.js
    │   └── scheduler.js
    ├── index.js
    └── server.js
```

- `src/index.js` — definisi layanan: nama, rute yang dipasang (`mount`), dan opsi.
- `src/server.js` — entrypoint container; hanya memanggil `startService` dari `#core/http/startService`.
- `src/jobs/` — job terjadwal.

## Catatan
- Job hanya berjalan bila `ENABLE_SCHEDULER=true` (diset di `docker-compose.yml`). Jangan jalankan lebih dari satu replika worker tanpa mekanisme lock.
- Hanya membuka `/api/health` untuk healthcheck container.
- Detail kepemilikan tabel lintas layanan: `docs/architecture/STRUKTUR_PROYEK.md` §6.

## Menjalankan & deploy

```powershell
# Bangun ulang dan jalankan HANYA layanan ini (layanan lain tidak di-restart)
docker compose up -d --no-deps --build notification-worker
docker compose logs -f notification-worker
```

Tanpa Docker, seluruh layanan dijalankan bersama oleh dev-server: `npm start`.

## Aturan batas

- Hanya mengimpor folder ini sendiri, `#core/*`, `#domain/*`, dan paket npm. Mengimpor `services/<lain>` ditolak oleh `npm run check:boundaries`.
- Hanya MENULIS tabel milik layanan ini (`database/table-ownership.json`). Data milik layanan lain diubah lewat RPC internal layanan pemiliknya; penulisan langsung ditolak oleh `npm run check:boundaries`. Membaca tabel lain masih diizinkan (satu skema MySQL).
- Endpoint baru: buat handler di `src/routes/`, pasang di `src/index.js`; bila prefix-nya baru, tambahkan `location` di `infra/gateway/default.conf`.
- Logika yang juga dibutuhkan layanan lain dipindah ke `packages/domain` (aturan bisnis) atau `packages/core` (platform), bukan disalin.
