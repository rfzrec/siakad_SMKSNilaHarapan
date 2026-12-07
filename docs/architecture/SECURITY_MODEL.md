# Model Keamanan

## Enam role dan batas akses

- `superadmin`: akun Admin/Superadmin, master jurusan, master guru dan akun guru, setting teknis, monitoring dan audit.
- `admin`: operasional sekolah, termasuk PPDB dan CMS, kesiswaan, kelas, penugasan/roster, review absensi, approval/publikasi rapor, honor, pembayaran, bantuan, PKL dan review kelulusan sesuai menu.
- `guru`: jadwal dan sesi yang benar-benar ditugaskan, check-in pribadi, nilai, absensi siswa dalam sesi yang sah, serta rapor kelas hanya saat ada assignment wali kelas.
- `applicant`: mengelola pengajuan PPDB sendiri saat `account_stage=applicant`; setelah aktivasi, role tetap sama dan middleware memberi permission akademik pribadi berdasarkan `account_stage=student`.
- `siswa`: akun siswa aktif yang dibuat/dikelola melalui alur siswa yang sudah ada.
- `school_leader`: Kepala Sekolah dan Kepala Yayasan; hanya ringkasan agregat PPDB baca-saja secara default.

Tidak ada role orang tua, Admin PPDB terpisah, wali kelas, maupun guru mata pelajaran. Kepala Sekolah dan Kepala Yayasan menggunakan role bersama `school_leader`. Public visitor tidak memerlukan akun. Field orang tua/wali pada PPDB adalah data yang melekat pada pemohon, bukan akun akses.

## Otorisasi setiap request

Backend memeriksa user/session aktif, permission dari database, relasi ke objek, dan status workflow. User tidak dapat membaca data lain hanya karena mengetahui `student_id`, `application_id`, `teacher_id`, `invoice_id` atau ID paket. Guru dibatasi oleh assignment; wali kelas dibatasi kelas/periode; siswa diselesaikan dari `student_accounts` milik session login, bukan dari ID di request body.

## Kredensial dan session

Password di-hash bcrypt. Login meregenerasi session; session server-side berada pada MySQL. Request berstatus sandi sementara dibatasi ke endpoint untuk membaca identitas, logout dan mengganti sandi. Token reset harus acak, one-use, kedaluwarsa dan disimpan sebagai hash. CSRF aktif untuk request yang mengubah keadaan. Di produksi, gunakan HTTPS, cookie Secure, SameSite/HttpOnly, konfigurasi reverse proxy yang tepat, rate limit, serta respons reset-password yang tidak mengungkap eksistensi email.

## Primary key, kode guru dan idempotensi

Primary key internal/foreign key tetap digunakan untuk integritas. Kode guru adalah reference business key unik, tidak rahasia dan bukan kredensial login. Student number, nomor daftar PPDB, user ID dan report package ID berbeda fungsi. Integrasi pendaftar ke siswa dan operasi pembayaran/publikasi harus transaksional serta idempoten; duplikasi NIK atau relasi akun ditahan untuk pemeriksaan manual.

## File dan privasi

Logo, favicon, dan media yang disetujui untuk publik dapat disajikan sebagai public assets. Berkas NIK/KK dan dokumen pendaftar/bantuan tetap privat serta disajikan lewat endpoint terotorisasi. Gunakan nama penyimpanan yang dibuat server, validasi signature/tipe/ukuran, tolak traversal dan berkas executable, batasi log berisi isi request, dan tetapkan retensi.

## Presensi wajah, liveness, dan lokasi

Presensi guru menggunakan CompreFace untuk verifikasi 1:1 terhadap template wajah guru, Silent-Face-Anti-Spoofing untuk mendeteksi indikasi foto/layar, dan geofence untuk membatasi area sekolah. API key CompreFace hanya berada di backend. Bukti gambar disimpan pada private storage dan diakses melalui endpoint yang memeriksa permission.

Aplikasi Android Capacitor dapat mengirim indikator `Location.isMock()`/`isFromMockProvider()` dan lokasi jaringan. Sinyal dari klien tetap dapat dimanipulasi pada perangkat yang di-root atau aplikasi yang dimodifikasi; Play Integrity backend verification dan nonce anti-replay merupakan penguatan lanjutan. Browser biasa tidak dapat membaca indikator mock native, sehingga hasilnya harus berstatus risiko/perlu review, bukan dianggap lokasi asli. Jangan mengklaim anti Fake GPS 100%.

Selfie kegiatan terkunci sampai check-in berhasil; check-out terkunci sampai selfie kegiatan disimpan. Admin memverifikasi catatan per sesi sebelum digunakan untuk rekap/honor. Gangguan AI/kamera/lokasi harus memiliki prosedur verifikasi manual dan audit.

## Data dan operasional

Perubahan nilai, absensi, status PPDB/aktivasi, tagihan/pembayaran, honor, bantuan dan kelulusan harus menyimpan actor/time/reason serta nilai sebelum-sesudah bila relevan. Hindari hard-delete data operasional; gunakan nonaktif/arsip dan kebijakan retensi. Backup DB dan private/public storage harus diuji melalui restore pada lingkungan terisolasi.

## Catatan microservices

Layanan punya proses/container dan rute berbeda, tetapi menggunakan satu skema MySQL bersama dalam tahap transisi. Ini bukan isolasi database penuh. Jangan menganggap gateway saja cukup untuk otorisasi; setiap layanan harus menegakkan perlindungan data yang ditanganinya. Sebelum produksi, rotasi semua secret, matikan seed demo, atur DB user least-privilege, aktifkan TLS dan jalankan tes akses negatif lintas-role.

RPC internal antar-layanan (`POST /internal/rpc/<layanan>/<metode>`, lihat `STRUKTUR_PROYEK.md` §6.1) hanya menerima header `X-Internal-Token` yang cocok dengan `INTERNAL_SERVICE_TOKEN` (perbandingan *timing-safe*; token kosong berarti semua panggilan ditolak) dan tidak pernah diteruskan gateway (`/internal*` → 404). Rute ini tidak memakai sesi/izin pengguna: otorisasi pengguna tetap dilakukan layanan pemanggil sebelum memanggil RPC. Isi token di `.env` harus acak panjang dan dirotasi bersama secret lain; payload dapat berisi sandi sementara sehingga lalu lintas antar-host wajib TLS/mTLS bila layanan dipisah dari satu host Docker.


## Role Calon Murid dan Pimpinan Sekolah

Role `applicant` hanya memperoleh akses PPDB milik sendiri selama `account_stage=applicant`. Setelah aktivasi, middleware memberikan permission self-service akademik sesuai tahap akun tanpa mengganti role. Role `school_leader` hanya menerima permission laporan baca-saja; setiap endpoint laporan tetap harus memverifikasi permission dan cakupan data. Lihat `docs/revisions/ROLE_EXPANSION_APPLICANT_SCHOOL_LEADER.md`.
