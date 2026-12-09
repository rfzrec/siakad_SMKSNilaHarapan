# cms-service — Website publik & branding (CMS)

Konten website sekolah: branding, profil, program keahlian, fasilitas, galeri, prestasi, berita, pengumuman, ekstrakurikuler, agenda, profil staf, serta unggahan media publik. Menyediakan API publik tanpa login (`/api/public/*`).

| | |
|---|---|
| Container / image | `cms-service` / `smks-nila-harapan-cms-service` |
| Entrypoint | `src/server.js` → `startService(require('./index'))` |
| Prefix API (gateway) | `/api/public`, `/api/cms` |
| Kode bersama | `#core/*` (platform) |
| Layanan eksternal | — |
| Tabel milik (penulis utama) | 12 tabel |

<details><summary>Daftar tabel milik layanan ini</summary>

`announcements`, `news_articles`, `school_achievements`, `school_branding`, `school_events`, `school_extracurriculars`, `school_facilities`, `school_gallery`, `school_profiles`, `school_programs`, `school_staff_profiles`, `spmb_yearly_stats`

</details>

## Struktur

```
cms-service/
└── src/
    ├── internal/
    │   ├── index.js
    │   └── programs.js
    ├── routes/
    │   └── cms.routes.js
    ├── index.js
    └── server.js
```

- `src/index.js` — definisi layanan: nama, rute yang dipasang (`mount`), dan opsi.
- `src/server.js` — entrypoint container; hanya memanggil `startService` dari `#core/http/startService`.
- `src/routes/` — handler HTTP per sub-domain.
- `src/internal/` — handler RPC internal yang dipanggil layanan lain (diekspor sebagai `internal` di `src/index.js`).

## RPC internal

Penulisan ke tabel milik layanan lain hanya lewat RPC internal (`#core/http/internalRpc`):
`POST http://<layanan>:3000/internal/rpc/<layanan>/<metode>` dengan header `X-Internal-Token`
(= `INTERNAL_SERVICE_TOKEN`). Rute `/internal/*` diblokir gateway (404) sehingga hanya bisa dipanggil
dari jaringan Docker. Kontrak & pola kompensasi: `docs/architecture/STRUKTUR_PROYEK.md` §6.1.

**Disediakan layanan ini** (`src/internal/`):

| Metode | Keterangan |
|---|---|
| `programs.create` | Jurusan baru selalu aktif sebagai master dan berstatus draf sebagai halaman publik. |
| `programs.update` | Mengubah identitas master jurusan. Mengembalikan nilai lama untuk kompensasi. |

## Catatan
- Koleksi konten dipetakan ke tabel lewat objek `COLLECTIONS` di `routes/cms.routes.js` (nama tabel dinamis).
- Detail kepemilikan tabel lintas layanan: `docs/architecture/STRUKTUR_PROYEK.md` §6.

## Menjalankan & deploy

```powershell
# Bangun ulang dan jalankan HANYA layanan ini (layanan lain tidak di-restart)
docker compose up -d --no-deps --build cms-service
docker compose logs -f cms-service
```

Tanpa Docker, seluruh layanan dijalankan bersama oleh dev-server: `npm start`.

## Aturan batas

- Hanya mengimpor folder ini sendiri, `#core/*`, `#domain/*`, dan paket npm. Mengimpor `services/<lain>` ditolak oleh `npm run check:boundaries`.
- Hanya MENULIS tabel milik layanan ini (`database/table-ownership.json`). Data milik layanan lain diubah lewat RPC internal layanan pemiliknya; penulisan langsung ditolak oleh `npm run check:boundaries`. Membaca tabel lain masih diizinkan (satu skema MySQL).
- Endpoint baru: buat handler di `src/routes/`, pasang di `src/index.js`; bila prefix-nya baru, tambahkan `location` di `infra/gateway/default.conf`.
- Logika yang juga dibutuhkan layanan lain dipindah ke `packages/domain` (aturan bisnis) atau `packages/core` (platform), bukan disalin.
