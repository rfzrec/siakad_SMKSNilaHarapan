# SMKS Nila Harapan — Sistem Informasi Sekolah Terintegrasi

Repository ini merupakan perombakan berdasarkan PRD dan aturan operasi terbaru. Proyek lama digunakan sebagai basis teknis, tetapi alur, permission, dan tampilan yang bertentangan dengan kebutuhan diganti. Jangan menyamakan adanya kode/tabel dengan fitur yang sudah lulus uji end-to-end.

## Struktur proyek (ringkas)

```
apps/web/public        Frontend SPA (disajikan gateway)        apps/mobile      Pembungkus Capacitor
services/<nama>        Satu folder = satu container = satu image (identity, cms, admissions, academic,
                       assessment, payroll, administration, notification-worker, liveness)
packages/core          Platform bersama  (#core/*)              packages/domain  Aturan bisnis lintas layanan (#domain/*)
database/              migrations/ + scripts/{migrate,seed}.js  infra/           docker/, gateway/ (nginx), compreface/
tools/                 dev-server (semua layanan satu proses), check-boundaries.js
tests/{unit,integration}   scripts/   docs/{architecture,deployment,product,revisions,testing}
```

Cara melacak kode sebuah endpoint, aturan menaruh kode baru, bukti independensi layanan, dan peta kepemilikan tabel: **[`docs/architecture/STRUKTUR_PROYEK.md`](docs/architecture/STRUKTUR_PROYEK.md)**. Setiap layanan juga punya `README.md` di foldernya.

## 1. Menjalankan secara lokal

### Persyaratan

- Docker Desktop aktif dengan Docker Compose v2.
- Koneksi internet untuk build image pada penggunaan pertama.
- Browser modern. Presensi biometrik guru membutuhkan kamera, lokasi, HTTPS, CompreFace, liveness service, dan aplikasi Android Capacitor untuk sinyal mock-location native.

### Konfigurasi pertama kali (Windows PowerShell)

Ekstrak ZIP, buka terminal di folder root `smksnilaharapan_siakad`, lalu:

```powershell
Copy-Item .env.example .env
```

Buka `.env` dan ganti minimal `DB_PASSWORD`, `DB_ROOT_PASSWORD`, `SESSION_SECRET`, `INTERNAL_SERVICE_TOKEN`, serta `SEED_DEMO_PASSWORD`. Nilai contoh di `.env.example` hanya placeholder pengembangan, bukan kredensial untuk dipakai di produksi. Untuk development lokal pertama kali, simpan `SEED_DEMO=true`; akun demo dibuat dari `SEED_SYSADMIN_EMAIL` dan `SEED_ADMIN_EMAIL`.

Kemudian jalankan:

```powershell
docker compose -f docker-compose.yml config
docker compose -f docker-compose.yml --profile ai up --build -d
docker compose -f docker-compose.yml ps
```

CompreFace 1.2.0 dan liveness telah diintegrasikan ke satu Compose project. Profile `ai` menjalankan liveness bersama service SIAKAD dan CompreFace. Isi `COMPREFACE_API_KEY` dari Recognition Service serta kedua key Cloudflare Turnstile di `.env`. Ukur penggunaan memori sebelum menjalankan seluruh layanan AI bersamaan.

Akses website melalui <http://localhost:3000> dan health check melalui <http://localhost:3000/api/health>.

Periksa log bila container belum sehat:

```powershell
docker compose -f docker-compose.yml logs --tail=150
```

Berhenti tanpa menghapus data:

```powershell
docker compose -f docker-compose.yml down
```

`docker compose down -v` menghapus volume database dan storage lokal. Gunakan hanya ketika memang ingin mereset data pengembangan.

### Akun demo

Jika `SEED_DEMO=true`, akun demo menggunakan email dari `.env`:

- `SEED_SYSADMIN_EMAIL` (default `superadmin@demo.nilaharapan.test`)
- `SEED_ADMIN_EMAIL` (default `admin@demo.nilaharapan.test`)
- `SEED_DEMO_STUDENT_EMAIL` (default `murid@demo.nilaharapan.test`) dengan sandi `SEED_DEMO_STUDENT_PASSWORD` (bila kosong memakai `SEED_DEMO_PASSWORD`). Akun murid demo dibuat setiap seed berjalan (idempoten), langsung bisa login tanpa ganti sandi, dan tidak memengaruhi impor Excel. Isi `SEED_DEMO_STUDENT_CLASS` dengan nama kelas tahun ajaran aktif bila murid demo perlu ditempatkan ke kelas (murid tersebut akan muncul di roster kelas itu).

Keduanya memakai password awal `SEED_DEMO_PASSWORD` hanya ketika akun belum ada. Jika password diubah pada `.env` setelah akun dibuat, database tidak otomatis mengubah password lama. Reset melalui prosedur reset password yang tersedia. Jangan gunakan akun/password demo di produksi.

## 2. Model role: enam role internal

| Role | Tugas utama |
|---|---|
| `superadmin` | Mengelola master jurusan, daftar guru, kode guru unik, akun login guru, akun Admin/Superadmin, pengaturan teknis, audit, dan monitoring sistem. |
| `admin` | Admin Sekolah dengan tiga ruang kerja berkata sandi terpisah: **Operator** (data siswa, kelas, penugasan, wali kelas, validasi presensi murid, audit selfie presensi guru, revisi presensi, verifikasi & ekspor nilai e-Rapor, buku induk, PKL, bantuan, kelulusan), **Tata Usaha** (Website & Branding/CMS, pengumuman, keuangan murid/SPP, inventaris & pemeliharaan, surat masuk/keluar, rapat & notulen, honor), dan **Admin SPMB** (penerimaan murid baru). |
| `guru` | Jadwal & presensi murid, presensi wajah (masuk → selfie kegiatan → keluar), input nilai model e-Rapor, revisi presensi (≤ 7 hari), kunjungan PKL sebagai guru pembina, honor pribadi, pembinaan siswa, lapor kerusakan, disposisi surat, dan notulen rapat yang dibagikan. Status kepegawaian GTY/GTT. |
| `siswa` | Role untuk akun siswa aktif yang sudah dikelola melalui alur siswa. |
| `applicant` | Calon Murid yang mengelola pengajuan SPMB sendiri. Role tetap dipertahankan setelah aktivasi; `account_stage` berubah dari `applicant` menjadi `student`. |
| `school_leader` | Kepala Sekolah (dashboard Kepala Yayasan digabung ke sini). Pemantauan baca-saja (akademik, kehadiran, keuangan, sarana, buku induk), program kerja beserta evaluasi, pembinaan siswa, disposisi surat masuk, dan persetujuan surat keluar. Tidak melakukan presensi. |

Pimpinan Sekolah dibuat oleh Superadmin melalui menu Akun Pengguna dengan role `school_leader`. Pengunjung website publik tidak memerlukan role/login. Orang tua/wali bukan role dan tidak memiliki dashboard terpisah; data mereka tetap menjadi bagian formulir SPMB. Wali kelas bukan role, melainkan penugasan guru untuk kelas dan periode tertentu. Guru mapel tetap ber-role `guru`; haknya ditentukan oleh penugasan aktual, bukan role tambahan.

## 3. Pembagian service

| Service/container | Folder kode | Tanggung jawab |
|---|---|---|
| `gateway` | `infra/gateway` + `apps/web/public` | Menyajikan frontend, routing API, header keamanan, dan batas unggah. |
| `identity-service` | `services/identity-service` | Autentikasi, sesi, role/permission, pengaturan teknis, user administration, audit. |
| `cms-service` | `services/cms-service` | Website publik, branding, profil, konten dan media CMS. |
| `admissions-service` | `services/admissions-service` | Periode SPMB, aplikasi, dokumen, verifikasi, seleksi, daftar ulang dan integrasi calon siswa. |
| `academic-service` | `services/academic-service` | Master akademik, kelas, penugasan, roster, wali kelas, absensi siswa, presensi wajah guru, liveness, geofence dan PKL. |
| `assessment-service` | `services/assessment-service` | Periode asesmen, input nilai, review wali kelas, paket rapor, publikasi/revisi. |
| `payroll-service` | `services/payroll-service` | Pencatatan realisasi dan honor guru. |
| `administration-service` | `services/administration-service` | Bantuan pendidikan, review kelengkapan/keputusan kelulusan, keuangan murid, inventaris, surat dan rapat. |
| `notification-worker` | `services/notification-worker` | Job latar: publikasi seleksi terjadwal, antrean email, retensi bukti presensi. |
| `liveness-service` | `services/liveness-service` | Anti-spoofing wajah (Python, profile `ai`). |
| `db` / `migrate` | `database/` | MySQL 8.4 dan proses migrasi/seed satu kali. |

**Batas microservice saat ini:** setiap layanan memiliki folder kode, entrypoint, dan image Docker sendiri; kode bersama hanya lewat `packages/` dan batas impor dicek `npm run check:boundaries`. Satu layanan dapat diubah dan di-deploy ulang tanpa me-restart layanan lain (`docker compose up -d --no-deps --build <layanan>`), dan layanan yang mati tidak mengganggu rute layanan lain. Database masih satu skema MySQL bersama, tetapi setiap tabel punya satu layanan pemilik (`database/table-ownership.json`) dan hanya pemilik itu yang boleh menulisnya; layanan lain mengubah data tersebut lewat RPC internal (`#core/http/internalRpc`, token `INTERNAL_SERVICE_TOKEN`, tidak dibuka gateway) — juga dicek `npm run check:boundaries`. Pemisahan database per layanan adalah tahap berikutnya (lihat `docs/architecture/STRUKTUR_PROYEK.md` §6).

## 4. Alur inti

1. Superadmin menambahkan master jurusan dan guru. Pembuatan guru menghasilkan record guru, kode permanen seperti `GURU-000123`, akun login dan role `guru` dalam satu transaksi. Kode unik adalah referensi, bukan password.
2. Admin melihat data master tersebut dan memilih jurusan ketika membuat kelas, menempatkan siswa aktif, menetapkan guru mapel, dan menentukan wali kelas.
3. Pilihan jurusan pada formulir SPMB berasal dari master jurusan yang aktif. Calon Murid memakai role `applicant` dengan `account_stage=applicant`.
4. Admin menangani seluruh proses SPMB. Setelah keputusan diterima dan daftar ulang terverifikasi, integrasi menghubungkan akun pendaftar yang sama ke data induk siswa; role tetap `applicant`, sedangkan `account_stage` menjadi `student`; permission akademik pribadi diberikan berdasarkan tahap akun.
5. Admin membuat roster mingguan sebagai draf. Roster yang sudah valid diterbitkan sebagai versi baru; versi yang terbit sebelumnya tetap digunakan sampai versi baru dipublikasikan.
6. Guru melakukan check-in dan mengisi absensi siswa hanya pada sesi/kelas yang menjadi penugasannya. Pengajuan absensi masuk ke antrean review Admin; koreksi harus punya alasan dan audit.
7. Guru mengirim nilai. Jika guru juga ditugaskan sebagai wali kelas, ia dapat meninjau kelengkapan seluruh mapel/siswa pada kelas itu, merekap dan mengirim paket rapor. Admin menyetujui atau mengembalikan paket sebelum publikasi. Siswa hanya melihat rapor terbit miliknya.
8. Modul biaya, honor, bantuan, PKL dan kelulusan menggunakan identitas master siswa/guru dan mencatat status serta riwayatnya.

## 5. CMS dan tampilan

CMS Admin menyimpan branding terpusat: nama/identitas tampilan sekolah, logo (logo header menuju beranda), favicon, warna, kontak, tautan sosial, lokasi, dan konten halaman. CMS juga mencakup profil/sejarah, visi-misi, kepala sekolah, guru/staf, struktur organisasi, program, fasilitas, ekstrakurikuler, prestasi, berita, pengumuman, event, galeri, kontak serta informasi SPMB. Konten publik hanya tampil setelah dipublikasikan. Identitas hukum/NPSN yang tidak diizinkan tampil tidak boleh ditambahkan ke konten publik.

## 6. Keamanan minimum

- Backend memeriksa role, permission, hubungan pengguna dengan record dan status proses pada setiap endpoint sensitif; menu tersembunyi bukan kontrol akses.
- Primary key internal, kode guru, nomor siswa, nomor SPMB, user ID dan ID paket rapor memiliki fungsi berbeda. Mengetahui ID tidak memberi izin.
- Dokumen SPMB/bantuan bersifat privat. Logo dan foto yang disetujui dapat menjadi media publik. File privat hanya diunduh melalui endpoint terotorisasi.
- Nilai, absensi, pembayaran, SPMB, dan kelulusan mempunyai state transition dan audit trail; tidak boleh dihapus permanen lewat tombol aplikasi.
- Backup dan restore perlu diuji. Rotasi semua secret dan gunakan HTTPS/secure cookies sebelum deployment produksi.

## 7. Pengujian

Pada host dengan Node.js 20+ dan Yarn/Corepack:

```powershell
Copy-Item .env.test.example .env.test
# Edit .env.test: atur koneksi database test dan ganti semua placeholder password/token
corepack yarn install --frozen-lockfile
corepack yarn test
```

Tes unit (tanpa database) dan penjaga batas antar-layanan, cukup dengan Node.js 20+:

```powershell
npm run test:unit
npm run check:boundaries
```

Pemeriksaan sintaks JavaScript:

```powershell
Get-ChildItem services, packages, database, tools, tests -Recurse -Filter *.js -Exclude node_modules | ForEach-Object { node --check $_.FullName }
Get-ChildItem apps/web/public/js -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }
```

Deploy ulang satu layanan saja setelah mengubah kodenya (layanan lain tetap berjalan):

```powershell
docker compose up -d --no-deps --build payroll-service
```

Sebelum dipakai nyata, lakukan UAT enam role, SPMB hingga aktivasi, pembuatan guru/master, roster draf hingga terbit, antrean approval absensi, nilai hingga rapor terbit, akses silang siswa, dokumen privat, backup dan restore. Jangan uji migrasi awal langsung pada database produksi.

## 8. Status dan batas verifikasi

Source telah diperiksa secara statis dan konfigurasi Compose dapat divalidasi, tetapi lingkungan pembentukan ZIP tidak menjalankan Docker Engine dan database MySQL nyata. Maka belum ada klaim bahwa `docker compose up`, seluruh migrasi, login browser, kamera/GPS, atau semua workflow end-to-end sudah lulus. Lihat `docs/product/KNOWN_LIMITATIONS.md` dan `docs/architecture/ROLE_AND_WORKFLOW_MODEL.md`.

Pembaruan 5 Desember 2026: setelah restrukturisasi folder, `docker compose --profile ai up -d` dijalankan di workstation pengembangan: 16 container sehat, job migrasi selesai, dan setiap prefix API terjangkau melalui gateway. Rincian di `docs/revisions/REVISI_2026-12_RESTRUKTURISASI_MICROSERVICES.md`. Tes integrasi (`tests/integration`) belum dijalankan karena belum ada database uji terpisah.

## Revisi November 2026
Ringkasan fitur, dampak migrasi 028/029, pemetaan ruang kerja, hak akses, status pengujian, dan langkah manual ada di `docs/revisions/REVISI_2026-11.md`.

## Presensi biometrik guru
Lihat `docs/deployment/ATTENDANCE_FACE_LIVENESS_CAPACITOR.md`, `infra/compreface/README.md`, dan `apps/mobile/README.md` untuk konfigurasi CompreFace, Silent-Face-Anti-Spoofing, dan wrapper Android Capacitor. Presensi QR guru sudah dinonaktifkan; tabel lama dipertahankan sebagai arsip.
