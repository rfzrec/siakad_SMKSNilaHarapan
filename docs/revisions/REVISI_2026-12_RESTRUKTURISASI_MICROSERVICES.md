# Revisi Desember 2026 — Restrukturisasi Folder & Penguatan Microservices

Tanggal: 5 Desember 2026. Cakupan: susunan folder, bootstrap layanan, build/deploy Docker, gateway, dokumentasi.
**Tidak mengubah** URL, endpoint API, skema database, logika bisnis, atau tampilan.

## Latar belakang

Docker Compose sudah menjalankan layanan sebagai container terpisah, tetapi:

- semua kode backend berada di satu folder `backend/src`, dan semua layanan dibangun dari **satu image** yang
  dibedakan env `SERVICE_DOMAIN`. Mengubah satu fitur membangun ulang dan me-restart semua layanan;
- tidak ada batas kode: layanan mana pun bisa memakai kode internal layanan lain;
- nama folder tidak sama dengan nama layanan di compose/nginx, sehingga sulit melacak kode;
- dokumen tersebar di root dan `docs/`.

## Perubahan

1. **Monorepo terstruktur:** `apps/` (web, mobile), `services/<nama>` (satu folder per layanan), `packages/core`
   (platform), `packages/domain` (aturan bisnis lintas layanan), `database/`, `infra/`, `tools/`, `tests/{unit,integration}`,
   `docs/{architecture,deployment,product,revisions,testing}`. Tabel lokasi lama → baru: `docs/architecture/STRUKTUR_PROYEK.md` §9.
2. **Import bersih:** subpath imports Node `#core/*` dan `#domain/*` (field `imports` di `package.json`). 273 `require`
   relatif ditulis ulang otomatis memakai manifest pemindahan.
3. **Bootstrap per layanan:** `packages/core/src/http/createServiceApp.js` (isi `app.js` lama: helmet/CSP, sesi, health,
   guard ruang kerja & sandi sementara, 404, galat) dan `startService.js` (isi `server.js` lama). Setiap layanan punya
   `src/index.js` (rute yang dipasang) dan `src/server.js` (entrypoint). `/api/health` kini juga menyebut nama layanan.
4. **Image per layanan:** `infra/docker/node-service.Dockerfile` multi-stage. Target `service` (build-arg `SERVICE`) hanya
   berisi `packages/` + `services/<SERVICE>`; target `migrator` hanya `packages/` + `database/`. Ukuran image layanan
   turun dari ±328 MB ke ±252 MB.
5. **docker-compose.yml dirapikan:** 8 blok layanan yang identik diganti anchor `x-node-build`, `x-node-env`, `x-node-service`.
   Konfigurasi hasil resolve dibandingkan dengan versi lama: env, healthcheck, depends_on, volume, port, dan CompreFace identik;
   yang berubah hanya build, path gateway, dan perintah migrasi.
6. **Gateway DNS dinamis (perbaikan bug):** `infra/gateway/default.conf` memakai `resolver 127.0.0.11 valid=10s` dan variabel
   di `proxy_pass`. Sebelumnya nginx memakai IP yang di-resolve saat start; setelah sebuah layanan di-recreate dan IP
   container bertukar, request ke layanan **lain** ikut salah alamat (terbukti saat uji: `/api/auth/me` → 404 dari layanan lain).
7. **Dev-server all-in-one** (`tools/dev-server`) menggantikan mode `SERVICE_DOMAIN=all` untuk `npm start` dan tes integrasi.
8. **Penjaga batas** `tools/check-boundaries.js` (`npm run check:boundaries`).
9. **Dokumentasi:** `docs/architecture/STRUKTUR_PROYEK.md` (baru), README tiap layanan, `database/README.md`,
   `packages/README.md`, `docs/README.md`; `ARCHITECTURE.md` dan README root diperbarui; 56 baris rujukan path lama di
   dokumen diperbarui otomatis.

## Hasil verifikasi

| Uji | Hasil |
|---|---|
| `node --check` semua JS backend (77 berkas) | lulus |
| Resolusi alias `#core`/`#domain` oleh Node | 250/250 |
| `npm run check:boundaries` | lulus; uji negatif 3 jenis pelanggaran tertangkap |
| `npm run test:unit` | 8/8 lulus |
| `docker compose build` | 10 image berhasil |
| Isi image `payroll-service` | hanya `services/payroll-service` + `packages/` (tanpa kode layanan lain, frontend, atau database) |
| `docker compose --profile ai up -d` | 16 container sehat, job `migrate` selesai (exit 0) |
| 30 prefix API melalui gateway | semua sampai ke layanan pemilik (200/401/404 JSON), tidak ada 502 |
| Data publik (`/api/public/branding`, `/api/admissions/public`) | 200 dari database |
| Hentikan `payroll-service` | `/api/payroll` 502 (±3 dtk); rute lain tetap 200/401 (±12 ms); pulih setelah dinyalakan |
| Ubah hanya payroll lalu `docker compose build` semua | hanya image payroll dibangun ulang; 7 image lain dari cache |
| `docker compose up -d --no-deps payroll-service` | hanya container payroll di-restart; 15 container lain tetap berjalan |
| Container di-recreate sehingga IP bertukar | rute tetap benar tanpa restart gateway |

## Belum dilakukan / batasan

- **Tes integrasi** (`tests/integration`) belum dijalankan: belum ada database uji terpisah (`<DB_NAME>_test`) maupun `.env.test`,
  dan tidak dibuat database baru dalam revisi ini.
- **Database per layanan** belum: masih satu skema MySQL. Inventaris yang tersisa (6 tabel multi-penulis langsung dan
  penulisan lewat 4 modul `packages/domain`) dan langkahnya ada di `STRUKTUR_PROYEK.md` §6.
  *Pembaruan:* 6 tabel multi-penulis langsung sudah diganti RPC internal — lihat `REVISI_2026-12_RPC_INTERNAL.md`.
- Pemeriksaan halaman di browser dengan sesi login belum diulang setelah restrukturisasi; frontend tidak diubah dan disajikan
  dari path baru `apps/web/public`.

## Rollback

Cadangan sebelum restrukturisasi: `backups/pre-restructure-2026-12-05.tar.gz` (tanpa `node_modules`, `storage`, `.env`).
Ekstrak ke folder proyek, lalu `docker compose up -d --build`. Volume database dan storage tidak disentuh oleh revisi ini.
