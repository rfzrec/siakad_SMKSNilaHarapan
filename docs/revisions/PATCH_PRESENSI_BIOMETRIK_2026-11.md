# Patch Presensi Biometrik Guru — November 2026

## Perubahan yang diterapkan

1. Frontend menangani error secara eksplisit pada pendaftaran wajah dan setiap event presensi. Status tahapan ditampilkan di modal sehingga kegagalan GPS/API/AI tidak lagi berakhir sebagai promise rejection tanpa pesan.
2. Pada aplikasi native Capacitor, halaman presensi tidak lagi diam-diam memakai browser Geolocation ketika plugin `LocationIntegrity` tidak ditemukan. Aplikasi menampilkan instruksi perbaikan bridge.
3. `npm run sync` sekarang membangun bundle bridge melalui esbuild sebelum menjalankan `cap sync android`.
4. Plugin Android memeriksa provider lokasi yang aktif, menggunakan GPS bila tersedia, mencoba network provider bila GPS tidak menghasilkan lokasi, dan menolak koordinat last-known yang lebih tua dari dua menit.
5. Dokumentasi liveness diperbarui: Dockerfile meng-clone repository upstream pada saat image dibangun. Karena itu file model tidak harus berada di ZIP source. Healthcheck memeriksa ketersediaan file model/detector; hal ini belum menggantikan uji inferensi dan kalibrasi threshold.
6. Docker Compose menambahkan pemetaan `host.docker.internal:host-gateway` untuk skenario CompreFace dipublikasikan ke host pada Linux Docker Engine.

## Pemeriksaan statis

- `node --check` pada 55 file JavaScript: lulus.
- `python -m py_compile services/liveness-service/app.py`: lulus.
- `apps/mobile/package.json`: JSON valid.

## Belum dapat diverifikasi di lingkungan patch

- `npm install` pada folder `apps/mobile` tidak selesai dalam batas waktu lingkungan, sehingga bundle bridge belum dibangun di sini.
- Docker Engine/Compose tidak tersedia, sehingga image AI, konektivitas CompreFace, dan `docker compose config` belum diuji.
- Android SDK/Gradle dan perangkat Android tidak tersedia, sehingga plugin native belum dikompilasi atau diuji pada perangkat.
- Tidak ada inferensi wajah nyata yang dijalankan. Jangan gunakan patch ini sebagai bukti bahwa akurasi liveness atau anti-Fake-GPS sudah tersertifikasi.

## Langkah setelah mengunduh

1. Buat salinan cadangan database dan `.env` deployment.
2. Extract source patch ke working copy; jangan mengganti `.env` deployment dengan contoh.
3. Dari `apps/mobile/`, jalankan `npm install`, pastikan selesai, lalu `npm run add:android` hanya jika folder Android belum pernah dibuat, dan `npm run sync`.
4. Pastikan `apps/web/public/js/location-integrity.js` telah berubah dari placeholder; build APK dengan Android Studio.
5. Bangun dan jalankan `liveness-service`; periksa `/health` dan lakukan pengujian gambar nyata.
6. Uji CompreFace dari container `academic-service` dan verifikasi enrollment/match/mismatch.
7. Uji end-to-end di perangkat Android nyata sebelum dipakai untuk presensi operasional.
