# Status Verifikasi dan Batasan yang Perlu Diuji

Source memuat revisi branding, penugasan jabatan, dashboard Staff/Kepala Sekolah, workspace Admin Sekolah, impor Excel, Cloudflare Turnstile, dan orkestrasi CompreFace pada satu Compose project. Pemeriksaan yang dapat dijalankan di lingkungan penyusunan arsip telah dilakukan secara statis; Docker Engine dan database MySQL aktif tidak tersedia sehingga belum ada klaim UAT end-to-end.

## Implementasi yang tersedia
- Enam role utama tetap dipertahankan. Jabatan rangkap disimpan di `employee_positions`, dengan pemilihan jabatan aktif dan izin backend berdasarkan penugasan aktif.
- Staff memakai role `guru` tanpa akses nilai, PKL, presensi siswa, atau penugasan wali kelas; dashboard Staff dibatasi pada presensi dan akun.
- Kepala Sekolah memiliki dashboard monitoring dan alur presensi wajah. Jadwal kerja kepala sekolah/staff dapat ditetapkan Operator.
- Admin Sekolah mempunyai ruang kerja Operator, TU, dan Admin PPDB dengan password terpisah, unlock 30 menit, dan pemeriksaan unlock pada middleware API.
- Impor siswa mendukung XLSX worksheet pertama dan CSV, validasi kolom, NIK, email, password, jurusan, duplikasi, dan transaksi all-or-nothing.
- Login menggunakan Cloudflare Turnstile dengan verifikasi server-side.
- CompreFace 1.2.0 menjadi kumpulan service pada Compose utama. Liveness service tersedia pada profile `ai`.

## Belum dapat dibuktikan tanpa workstation Docker/MySQL
- Migrasi `025`/`026` pada salinan database lama dan database kosong, termasuk foreign key, izin seed, dan rollback/pemulihan backup.
- `docker compose --profile ai up -d --build`, kesehatan semua image, kesiapan model liveness, CompreFace Recognition Service, dan penggunaan RAM/CPU.
- Pengujian kamera/GPS/HTTPS/Capacitor pada perangkat nyata serta akurasi geofence dan liveness dengan variasi perangkat.
- Uji penetrasi lintas role/penugasan, IDOR, expiry workspace, reset password workspace, serta sesi multi-jabatan pada beberapa browser.
- Uji impor Excel pada berkas sekolah sebenarnya, terutama format tanggal, NIK sebagai teks, nama jurusan, duplikasi email/NIK, dan ukuran file.
- UAT kebijakan sekolah untuk jadwal kerja, hari libur, keterlambatan, toleransi presensi, dan alur persetujuan.
- Kebijakan resmi sekolah terkait PPDB, kurikulum, bobot nilai, honor, biaya, bantuan, PKL, dan kelulusan tetap harus dikonfirmasi oleh pihak sekolah.

## Checklist workstation sebelum produksi
1. Backup database dan `.env` secara aman; jangan menyertakan `.env` pada distribusi publik.
2. Validasi `docker compose config` pada folder proyek.
3. Jalankan `docker compose --profile ai up -d --build`; periksa `docker compose ps` dan log semua service.
4. Pastikan MySQL menjalankan seluruh migrasi, khususnya `025_school_branding_blue_gold.sql` dan `026_employee_workspaces_staff_and_import.sql`.
5. Konfigurasi CompreFace Recognition Service, Cloudflare Turnstile, Liveness API key, koordinat sekolah, radius geofence, dan HTTPS.
6. Uji akun Superadmin membuat Guru, Staff, Kepala Sekolah, dan pegawai dengan jabatan rangkap; pastikan selector jabatan dan dashboard berubah sesuai pilihan.
7. Uji ruang kerja Operator/TU/Admin PPDB; pastikan endpoint terkunci sebelum unlock dan terkunci kembali setelah 30 menit.
8. Uji impor Excel pada database uji; verifikasi akun, data induk, jurusan, dan student account.
9. Uji presensi Guru, Staff, dan Kepala Sekolah, termasuk enroll biometrik, check-in, check-out, riwayat, dan review Admin.
10. Uji seluruh enam role, jalur PPDB, akademik, backup/restore, audit, dan keamanan sebelum go-live.
