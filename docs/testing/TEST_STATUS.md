# Status Pemeriksaan Revisi SIAKAD

## Pemeriksaan berhasil pada lingkungan penyusunan arsip
- `node --check` pada seluruh file JavaScript backend dan frontend: lulus.
- Parser XLSX internal diuji dengan workbook sederhana berisi inline strings dan data siswa: lulus.
- Parsing `docker-compose.yml` dengan YAML parser: lulus; 17 service terdeteksi termasuk lima service CompreFace.
- `python -m py_compile services/liveness-service/app.py`: lulus.
- Pemeriksaan struktur direktori memastikan distribusi CompreFace berada di dalam `infra/compreface` dan tidak ada Compose upstream atau `.env` kedua yang harus dijalankan.

## Belum dapat dijalankan di lingkungan ini
- Docker Engine tidak tersedia, sehingga `docker compose config`, image build, container startup, health checks, dan jaringan antar-container belum diuji runtime.
- Tidak ada MySQL 8.4 aktif, sehingga migrasi 025/026 dan seed permission belum diuji pada database kosong maupun upgrade.
- CompreFace, Cloudflare Turnstile, model liveness, kamera/GPS, Android Capacitor, dan semua alur UI memerlukan konfigurasi serta UAT di workstation sekolah.
- Uji penetrasi untuk workspace unlock, multi-jabatan, IDOR, dan endpoint import belum dijalankan.

Lihat `docs/product/KNOWN_LIMITATIONS.md` untuk checklist pengujian workstation sebelum go-live.

## Revisi November 2026 (migrasi 028 & 029)

Dijalankan di lingkungan penyusunan (tanpa `node_modules`, tanpa MySQL, tanpa Docker):
- `node --check` pada seluruh file JavaScript backend dan frontend: lulus.
- Uji unit terisolasi (fungsi diekstrak dari source, tanpa dependensi): `computeResult` e-Rapor (4 kasus), kebijakan revisi 7 hari `attendancePolicy` (5 asersi, TZ Asia/Jakarta), dan `evaluatePrograms` evaluasi program kerja (11 asersi): lulus.
- File XLSX dari `utils/xlsxWriter.js` dibuka ulang dengan openpyxl: lulus.
- Render UI dengan Playwright (Chromium) terhadap **mock API** (bukan backend asli): halaman login, identitas sekolah (header sticky saat scroll), e-Rapor guru, presensi guru, audit presensi, verifikasi nilai, notifikasi, presensi & nilai murid, dashboard dan program kerja Kepala Sekolah, master pegawai, keuangan TU, inventaris, surat, monitoring akademik, pembinaan, tagihan murid, lapor kerusakan, serta tampilan 390 px. Pemindaian teks galat pada 29 rute: tidak ada galat selain data mock yang tidak lengkap.

Belum dijalankan:
- `npm test` (tests/integration/api.test.js) — dependensi npm tidak dapat dipasang karena jaringan dibatasi; uji Pimpinan Sekolah telah disesuaikan dengan desain baru namun belum dieksekusi.
- Migrasi 028/029 dan seed pada MySQL 8.4 (database kosong maupun upgrade dari 027).
- Alur end-to-end dengan backend asli: unggah berkas surat/bukti, kuitansi, ekspor XLSX/CSV dari endpoint, notifikasi lintas role, CompreFace/kamera/GPS.
