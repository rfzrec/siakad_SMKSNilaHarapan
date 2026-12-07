# Revisi SMK SWASTA NILA HARAPAN TIK SUNGGAL

## Branding dan antarmuka
- Header, footer, favicon, dan aset memakai logo sekolah asli di `apps/web/public/assets/logo-sekolah.jpeg`.
- Nama resmi: **SMK SWASTA NILA HARAPAN TIK SUNGGAL**.
- Palet: biru utama `#1D5FA7`, navy `#102D52`, dan kuning `#F6D365`.
- Migrasi `025_school_branding_blue_gold.sql` menyelaraskan data branding dan konten profil yang memuat nama lama.

## Jabatan rangkap tanpa role utama baru
- Enam role utama tetap: `superadmin`, `admin`, `guru`, `siswa`, `applicant`, dan `school_leader`.
- `employee_positions` menyimpan penugasan jabatan tambahan yang dipetakan ke role utama yang sudah ada.
- Master Pegawai Superadmin menerima kode jabatan tambahan dipisahkan koma: `operator`, `tu`, `admin_ppdb`, `guru`, `staf`, `kepala_sekolah`, atau `kepala_yayasan`.
- Pegawai dengan lebih dari satu penugasan dapat memilih jabatan aktif dari dashboard. Backend memuat izin berdasarkan penugasan aktif.
- Jabatan `staf` tetap menggunakan role `guru`, tetapi izin input nilai, kegiatan PKL, absensi siswa, dan penugasan wali kelas difilter di backend. Menu dashboard Staff hanya menampilkan presensi dan pengaturan akun.

## Presensi Kepala Sekolah dan Staff
- Kepala Sekolah dan Staff memakai layanan presensi wajah yang sama dengan Guru: pendaftaran biometrik, CompreFace, liveness, geofence, bukti, dan riwayat.
- Jadwal kerja pegawai non-pengajar dibuat Operator melalui menu **Jadwal Kerja Staff & Kepala Sekolah**.
- Staff dan Kepala Sekolah melakukan presensi masuk dan pulang berdasarkan jadwal tersebut; tahapan selfie kegiatan mengajar tetap khusus Guru.
- Kepala Sekolah memiliki dashboard pemantauan agregat, monitoring kehadiran guru/staff, dan presensi pribadi. Akses operasional tetap read-only kecuali tindakan presensi miliknya.

## Ruang kerja Admin Sekolah
- Role utama Admin Sekolah tidak dipecah menjadi role baru.
- Tiga ruang kerja: Operator, Tata Usaha (TU), dan Admin PPDB. Setiap ruang kerja memiliki password tersendiri yang dibuat dengan konfirmasi password akun Admin.
- Ruang kerja terbuka selama 30 menit; endpoint operasional memeriksa status unlock di server, bukan hanya menyembunyikan menu.
- Pemetaan fitur: Operator mengelola administrasi sekolah, akademik, impor siswa, jadwal staff, dan monitoring; TU menangani honor; Admin PPDB menangani pengajuan, periode, jalur, seleksi, CMS dan pengumuman PPDB.

## Impor siswa Excel
- Operator dapat mengimpor `.xlsx` (worksheet pertama) atau `.csv` UTF-8 dari menu **Impor Data Siswa**.
- Template memuat: `nama`, `jurusan`, `nik`, `email`, `password`, `jenis_kelamin`, `tanggal_lahir`, `tahun_masuk`, `no_hp`.
- Nama jurusan harus sama dengan kode atau nama jurusan aktif. NIK harus 16 digit; password minimal 8 karakter dengan huruf dan angka.
- Maksimal 500 baris. Proses all-or-nothing: kesalahan validasi atau duplikasi membatalkan seluruh impor. Akun siswa dibuat dengan kewajiban mengganti password pada login pertama; profil pendaftar, data induk siswa, dan student account dibuat dalam satu transaksi. *(Sejak revisi RPC internal 5 Des 2026: akun login, profil pendaftar, dan data induk dibuat oleh layanan pemiliknya masing-masing secara berurutan dengan kompensasi — tetap all-or-nothing; lihat `docs/architecture/STRUKTUR_PROYEK.md` §6.1.)*

## Cloudflare Turnstile
- Login memakai Cloudflare Turnstile. Isi `CLOUDFLARE_TURNSTILE_SITE_KEY` dan `CLOUDFLARE_TURNSTILE_SECRET_KEY` pada `.env`.
- Secret diverifikasi server-side melalui Siteverify. CSP di Express dan Nginx mengizinkan domain Turnstile.
- Login tidak dapat dipakai pada production jika secret/site key belum dikonfigurasi.

## Satu project Docker Compose
- Seluruh container SIAKAD, MySQL, gateway, CompreFace 1.2.0, dan liveness berada pada satu `docker-compose.yml` di folder proyek ini.
- Distribusi upstream CompreFace disimpan di `infra/compreface/upstream-1.2.0` sebagai referensi; Compose upstream terpisah dan file `.env` upstream telah dikeluarkan agar tidak ada instruksi menjalankan stack kedua.
- Backend mengakses CompreFace melalui `COMPREFACE_URL=http://compreface-api:8080` pada network internal Docker.
- Untuk menjalankan seluruh layanan termasuk liveness, dari folder ini jalankan `docker compose --profile ai up -d --build`.

## Migrasi dan konfigurasi
- Migrasi tambahan: `026_employee_workspaces_staff_and_import.sql`.
- Salin/siapkan `.env` berdasarkan `.env.example`, lalu ganti seluruh kredensial contoh, kunci API, password database, dan session secret.
- Buat API key Recognition Service pada UI CompreFace dan isi `COMPREFACE_API_KEY`.
- Isi kedua key Cloudflare Turnstile.
- Presensi kamera memerlukan HTTPS pada deployment publik, izin kamera/lokasi, koordinat sekolah yang benar, CompreFace, dan liveness service sehat.


## Penyesuaian dashboard Kepala Sekolah berdasarkan BAB I
- Dashboard pimpinan menampilkan ringkasan agregat SPMB, data siswa/guru/kelas, presensi siswa 30 hari terakhir, status paket rapor, serta ringkasan periode honor yang telah dibayar dan akumulasi honor berstatus disetujui/dibayar.
- Menu monitoring presensi guru dan siswa menggunakan halaman monitoring presensi yang sudah ada; menu presensi pribadi Kepala Sekolah tetap menggunakan alur biometrik yang sama dengan Guru.
- Akses Kepala Sekolah bersifat pemantauan/baca-saja. Tidak diberikan kewenangan mengubah data induk, kelas/jadwal, nilai, SPMB, atau pembayaran.
- Ringkasan honor hanya agregat; perhitungan dan pembayaran tetap dilakukan petugas berwenang. Angka presensi siswa di dashboard merupakan agregat sesi dan tanda kehadiran, sedangkan rincian status tersedia pada halaman monitoring.
- Enam role utama tetap sesuai BAB I: Superadmin, Admin Sekolah, Kepala Sekolah, Guru, Murid, dan Calon Murid. Staff tetap merupakan penugasan jabatan di bawah role Guru, bukan role utama baru.
