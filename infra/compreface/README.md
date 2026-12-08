# CompreFace 1.2.0 — deployment terintegrasi SIAKAD

CompreFace 1.2.0 telah dimasukkan sebagai layanan pada `docker-compose.yml` utama proyek SIAKAD. Folder ini menyimpan dokumentasi dan distribusi upstream untuk referensi; jangan menjalankan Compose upstream secara terpisah.

## Menjalankan satu sistem

1. Buka terminal pada folder `smksnilaharapan_siakad`.
2. Siapkan `.env` dari `.env.example`, lalu isi kredensial database, session, CompreFace, Cloudflare Turnstile, dan liveness sesuai lingkungan.
3. Jalankan `docker compose config` untuk memvalidasi konfigurasi.
4. Jalankan `docker compose --profile ai up -d --build` dari folder ini agar layanan liveness ikut dibangun dan dijalankan bersama CompreFace dan seluruh service SIAKAD. Seluruh service SIAKAD, MySQL, gateway, dan CompreFace berjalan dalam satu project Compose; masing-masing tetap menjadi container terpisah.
5. Buka portal SIAKAD pada `http://localhost:3000`; antarmuka CompreFace tersedia pada port `8000` hanya untuk konfigurasi administrator.

## Integrasi biometrik

- SIAKAD mengakses CompreFace melalui jaringan internal Docker pada `COMPREFACE_URL=http://compreface-api:8080`.
- Buat Face Recognition Service dari UI CompreFace, lalu simpan API key pada `COMPREFACE_API_KEY` di `.env` SIAKAD.
- Jangan menaruh API key pada frontend, repositori publik, atau file yang dibagikan.
- Liveness menggunakan service terpisah pada profile `ai`; jalankan dengan profile tersebut agar presensi menggunakan anti-spoofing aktif. Service ini memerlukan image model dan sumber daya CPU/RAM memadai.

## Penjaga lock Liquibase

`compreface-admin` menjalankan migrasi Liquibase setiap kali start dan mengunci tabel `databasechangeloglock` selama migrasi. Image upstream menjalankan Java lewat `sh -c`, sehingga sinyal stop tidak sampai ke Java dan container selalu dibunuh paksa (exit 137). Jika ini terjadi saat admin masih start, misalnya karena WSL/Docker di-restart setelah mengubah CPU/RAM, lock tertinggal. Akibatnya admin gagal start terus-menerus (`Could not acquire change log lock`) dan UI di port `8000` membalas 502 untuk `/admin/*`.

Layanan `compreface-lock-guard` (skrip `liquibase-lock-guard.sh`) memeriksa lock setiap 15 detik dan hanya melepas lock yang basi, yaitu lock yang pemegangnya tidak lagi punya koneksi ke Postgres sejak sebelum lock diambil. Migrasi yang sedang berjalan tidak disentuh. Setiap lock yang dilepas tercatat di `docker logs compreface-lock-guard`.

Layanan baru hanya dibuat oleh `docker compose up -d`; `docker compose start` tidak membuat container baru.

Folder `upstream-1.2.0` tidak dibangun sebagai proyek kedua. Image CompreFace versi 1.2.0 sudah dideklarasikan di Compose utama.
