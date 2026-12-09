# Revisi 2026-12: UI v4 — Ringkasan Berbasis Visual, Roster Interaktif, Slip, Presensi Wajah

Acuan desain: UI UX Pro Max. Yang diterapkan:
- pola "App Shell" untuk portal dan gaya Minimalism/Swiss;
- kontras ≥ 4.5:1 dan target sentuh ≥ 44 px;
- animasi hanya `transform`/`opacity`, dan menghormati `prefers-reduced-motion`.

Stylesheet baru:
- `apps/web/public/css/v4.css`, dimuat setelah `app.css`;
- `apps/web/public/css/print.css`, untuk dokumen cetak.

## 1. Ringkasan per role (visual, bukan hanya angka)

| Role | Isi ringkasan | Berkas |
|---|---|---|
| Murid | Kartu profil berfoto (unggah sendiri, maks. 1 MB). Kehadiran per mapel (donat + meter) digabung dengan nilai rapor semester. Roster kelas (guru, jam, ruang). Tagihan lunas/belum. Presensi hari ini. | `pages/dashboard.js` `studentOverview` |
| Guru | Agenda hari ini dengan tombol mulai sesi. Status e-Rapor (donat). Audit presensi (stack bar). Roster mengajar mingguan. | `teacherOverview`, `teacherRosterPage` |
| Kepala Sekolah | Hero eksekutif dengan 4 metrik + sparkline. Grafik kehadiran 14 hari. Daftar peringatan. Cincin KPI. Murid per tingkat/jurusan. Grafik SPMB per tahun + corong. Keuangan 6 bulan. | `schoolLeaderOverview` |
| Admin Sekolah | Komposisi antrean (donat), grafik kehadiran, daftar tugas, sebaran jurusan, corong SPMB. | `schoolOverview` |
| Superadmin | Kartu status layanan. Akun per role (donat). Rasio login berhasil/gagal. Audit keamanan 30 hari. Komposisi status bug. | `pages/sysadmin.js` `overview` |
| Pendaftar | Cincin kelengkapan formulir + perjalanan 5 tahap (formulir → dokumen → verifikasi → seleksi → daftar ulang). | `pages/applicant.js` `journeyCard` |

Data agregat sekolah untuk Admin dan KS: `data.overview.insights` pada `GET /api/dashboard`, dihitung oleh
`schoolInsights()` di `services/academic-service/src/routes/dashboard.routes.js`.

## 2. Header, menu sub-fitur, responsif

- **Header:** logo rata kiri, aksi rata kanan, tanpa nomor "01/02/03". "Company Profile" diganti menjadi "Profil Sekolah".
- **Menu sub-fitur:** sub-fitur Profil Sekolah dan SPMB dikumpulkan dalam satu tombol menu (drawer) dengan pencarian. Tidak ada gulir horizontal.
- **Uji responsif:** halaman diuji pada lebar 375 px. Lebar dokumen sama dengan lebar layar di `/`, `/identitas`, `/kontak`, `/spmb`, dan `/spmb/statistik`.
- **Atribut `hidden`:** aturan global `[hidden] { display: none !important; }` di `v4.css`. Sebelumnya `.btn` menimpa atribut `hidden`, sehingga tombol tersembunyi di modal kamera tetap tampil.

## 3. Roster interaktif

- **Endpoint guru:** `GET /api/academics/teacher/week` (izin `attendance.student.manage` atau `attendance.view`). Mengembalikan seluruh jadwal guru dari roster yang **diterbitkan** Operator (`weekly_roster_versions.status='published'`).
- **Komponen:** `rosterWidget` di `js/ui.js` menyediakan tampilan minggu/hari, penanda "sedang berlangsung", dan detail per blok (guru, jam, ruang). Dipakai di ringkasan dan menu "Roster Kelas" (murid) serta "Roster Mengajar" (guru).

## 4. Gaji & slip gaji

- **Kepala Sekolah:** hanya menerima gaji, tanpa honor mengajar. `GET /api/payroll/me/overview` mengembalikan `employee.salary_only`. Halaman KS berjudul "Gaji & Slip Gaji" dan slipnya berjudul "SLIP GAJI PEGAWAI". Pegawai dengan honor JP mendapat "SLIP HONOR & GAJI PEGAWAI".
- **Akses slip:**
  - Guru dan KS dapat melihat dan mencetak slip miliknya.
  - Periode draf/menunggu persetujuan tampil sebagai **pratinjau**, dengan tanda air "PRATINJAU" saat dicetak.
  - Periode `approved`/`paid` menjadi slip resmi (`is_final`).
- **Admin:** menu "Slip Gaji Saya" dihapus dari menu Admin.
- **Format slip:** nomor `SLP/YYYYMM/0001`, status dokumen, waktu cetak, terbilang, tanda tangan penerima dan bendahara, serta rekening yang disamarkan (`••••1234`).

## 5. Cetak/PDF (slip & e-Rapor)

- `printDocument()` (`js/ui.js`) membuka jendela cetak bersih dan memuat `app.css` serta `print.css`. Cetak dimulai setelah font dan gambar siap.
- `print.css` memuat:
  - aturan A4;
  - kop surat IBM Plex Serif;
  - angka tabular;
  - `break-inside: avoid` untuk baris tabel, kotak "Diterima bersih", tanda tangan, dan blok rapor;
  - aturan agar elemen `.no-print` tidak ikut tercetak.
- **Perbaikan tanda air:** sebelumnya tertutup lembar putih (`z-index: 0`), kini berada di lapisan atas dengan warna transparan.
- **Tanda air dokumen belum resmi:** slip periode draf memakai "PRATINJAU"; rapor yang belum semua mapelnya diverifikasi memakai "SEMENTARA".
- **Uji cetak:** dijalankan lewat alur UI asli dengan data contoh di iframe A4, dengan aturan `@media print` diterapkan:
  - slip KS (gaji saja, resmi);
  - slip guru (honor + rincian harian, draf bertanda air);
  - e-Rapor 12 mapel (± 2 halaman A4, baris tidak terpotong).

## 6. Grafik SPMB per tahun

- **Data:**
  - tabel baru `spmb_yearly_stats` milik `cms-service` (migrasi `032_spmb_yearly_stats.sql`);
  - nilai awal 2024: 95, 2025: 130, 2026: 200, beserta periode pendaftaran.
- **API:**
  - publik: `GET /api/public/spmb-stats`;
  - Tata Usaha: `GET/POST/PUT/DELETE /api/cms/spmb-stats` (tab "Statistik SPMB" di Website & Branding, tercatat di audit log).
- **Tampilan:**
  - grafik batang/garis interaktif (Chart.js) di beranda SPMB dan halaman `/spmb/statistik`;
  - tooltip menampilkan periode pendaftaran;
  - daftar tahun dengan persentase perubahan;
  - menambah baris tahun otomatis menambah batang/titik.

## 7. Presensi wajah guru

Alur backend tidak berubah dan telah diperiksa:

1. **Lokasi:** wajib di dalam radius sekolah dengan akurasi GPS memadai. Mock location ditolak (`mock_location=true`). Konflik lokasi jaringan menaikkan skor risiko.
2. **Liveness:** `liveness-service` menjalankan Silent-Face-Anti-Spoofing (2 checkpoint MiniFASNet, ambang skor 0,75).
3. **Kecocokan wajah:** CompreFace `verify` dengan ambang kemiripan dari environment (`COMPREFACE_SIMILARITY_THRESHOLD`).

Perubahan antarmuka (`pages/teacher-presence.js` `cameraModal`):
- **Kamera tidak lagi abu-abu:** setelah "Ambil foto & verifikasi", frame terakhir dibekukan sebagai pratinjau sebelum kamera dimatikan, sehingga layar tidak kosong.
- **Modal ringkas:** panggung kamera persegi mengikuti tinggi layar (`min(320px, 38vh)`). Seluruh modal muat tanpa gulir di layar laptop 674 px.
- **Pemindaian:** oval wajah, sudut pemindai, garis pindai, kilat kamera, dan lencana status.
- **Indikator tahap:** "Lokasi & GPS → Liveness & wajah → Tercatat". Pada pendaftaran: "Foto wajah → Liveness → Simpan template". Tahap yang gagal ditentukan dari kode galat server (`LOCATION_*` → tahap lokasi).
- **Panduan langsung:**
  - kecerahan dihitung dari frame kamera;
  - `FaceDetector` (bila didukung browser) memeriksa jumlah dan ukuran wajah;
  - panduan ini hanya saran; keputusan tetap di server.
- **Gagal → "Ambil ulang":** berlaku untuk pendaftaran maupun presensi.

## 8. Halaman teknis superadmin

Setiap halaman kini memiliki panduan singkat (fungsi, sumber data, batasan):

| Halaman | Fungsi |
|---|---|
| Pengaturan Sistem | Tiga pengaturan yang benar-benar dipakai: pita pemberitahuan pemeliharaan (tampil di atas semua halaman, ada pratinjau langsung), endpoint SIAKAD eksternal (dipanggil maks. 3 detik saat Ringkasan Sistem dibuka), dan kontak bantuan (teks bantuan portal pendaftar). Disimpan dengan audit `system.settings_update`. |
| Monitoring Bug & Tes | Register temuan manual dengan siklus status dan status uji (Lulus/Gagal hanya setelah tes dijalankan). Statistik + komposisi status. |
| Audit Log | Jejak hanya-baca semua layanan. Filter per modul berlabel, rincian tampil sebagai pasangan kunci–nilai, tindakan gagal/penolakan diberi warna. |
| Log Kesalahan | Error HTTP 500 dari penangan error pusat (metode, alamat, pesan; tanpa stack trace). Ringkasan 24 jam / 7 hari + sparkline 14 hari, alamat paling sering gagal, tombol "Catat sebagai temuan" ke Monitoring Bug. |

**Temuan dari Log Kesalahan yang diperbaiki:**
- **Gejala:** `POST /api/masters/teachers` menghasilkan error 500 "Incorrect date value" untuk tahun lima digit (`20002-02-21`).
- **Perbaikan backend:** `optionalDate()` di `masters.routes.js` memvalidasi `birth_date`/`hired_on` (format YYYY-MM-DD, tanggal nyata, tahun 1900–2100) sehingga kini menjadi 422 dengan pesan jelas.
- **Perbaikan frontend:** `formFields()` memberi `min`/`max` default pada semua input tanggal.

## 9. Tabel & tipografi

- **Font:** IBM Plex Sans (teks & data), Plus Jakarta Sans (judul), IBM Plex Mono (angka). Angka memakai `font-variant-numeric: tabular-nums`.
- **Perataan kolom:** `alignTables()` dan kelas `.num` / `.center` membuat angka rata kanan, teks rata kiri, dan status rata tengah.

## 10. Verifikasi

| Pemeriksaan | Hasil |
|---|---|
| `node --check` 101 berkas JS (layanan, paket, frontend) | lulus |
| Pemeriksa impor bernama frontend | 0 masalah |
| `npm run check:boundaries` | lulus (120 tabel, satu pemilik per tabel) |
| `npm run test:unit:docker` | 14/14 lulus |
| Isi container = berkas host (6 berkas rute yang diubah) | sama |
| `GET /api/public/spmb-stats` | 2024:95, 2025:130, 2026:200 |
| Endpoint baru tanpa login | 401 |
| Liveness `/health` | `model_loaded: true`, 2 checkpoint |
| CompreFace (kunci API dari environment) | 200 |

**Uji langsung role Guru** (login asli di Chrome, 9 Des 2026; hanya membaca, tanpa menulis data):
- 15 menu Guru dibuka berurutan. Setiap menu termuat ± 0,2–0,4 detik, 56 request API berstatus 200, tanpa error konsol, dan tanpa gulir horizontal.
- Ringkasan Guru, Roster Mengajar (per hari/sepekan dari roster terbit), dan Presensi Guru tampil sesuai rancangan.
- Modal kamera dibuka dengan aliran kamera sintetis (tanpa menekan verifikasi):
  - muat di layar 674 px tanpa gulir;
  - oval, lencana kecerahan, tahap, dan tips tampil;
  - kamera berhenti saat modal ditutup.
- Slip draf Desember dicetak lewat alur asli ke iframe A4 (dialog cetak tidak dibuka): 1 halaman, nomor `SLP/202612/0001`, terbilang, tanda tangan, dan tanda air PRATINJAU.
- Perbaikan dari uji ini (`v4.css`):
  - Kartu "Foto kegiatan per jadwal": judul mapel panjang terpotong ("Dasar-das…"). Kini judul boleh 2 baris dan chip status turun ke baris bawah bila sempit.
  - Modal pratinjau slip: dua scrollbar bertumpuk di layar pendek (dialog meluap 16 px). Kini tinggi pratinjau `min(62vh, calc(90vh - 216px))`, jadi hanya isi slip yang bergulir.

**Uji langsung role Murid** (login asli di Chrome, 9 Des 2026; hanya membaca):
- 10 menu Murid dibuka berurutan: 22 request API berstatus 200, tanpa error konsol, dan tanpa gulir horizontal.
- Ringkasan Akademik sesuai poin 1: profil berfoto, mapel "sedang berlangsung" sesuai jam, kehadiran per mapel + nilai rapor, roster kelas, tagihan, dan presensi hari ini.
- Perbaikan dari uji ini:
  - **Donat kehadiran** (`dashboard.js`): cincin dulu ikut memuat "Menunggu validasi", sehingga busur hijau hanya sepertiga padahal angka di tengah 50%. Kini cincin hanya memuat pertemuan tervalidasi. Legenda menulis "Menunggu validasi (belum dihitung)", dan kartu KPI menulis "hadir 1 dari 2 pertemuan tervalidasi".
  - **Roster Sepekan** (`v4.css`): nama mapel panjang di blok jadwal kini boleh 2 baris (sebelumnya terpotong "Dasar-dasar Teknik Jarin…").
  - **Presensi Saya** (`presensi.js`, `v4.css`):
    - grafik persentase memakai nama mapel, bukan kode `PRK-DEMO`; nama lengkap + kode tampil di tooltip;
    - nilai 0% tampil sebagai batang merah tipis;
    - kolom pencarian dan pilihan urutan kini berdampingan.
  - **Cetak rapor sementara** (`erapor.js`): rapor yang belum semua mapelnya diverifikasi Operator kini dicetak dengan tanda air **SEMENTARA**. Ini berlaku untuk Rapor Saya, rapor per murid, dan cetak satu kelas (wali kelas). Sebelumnya keterangan "Rapor sementara" hanya tampil di layar, sehingga hasil cetaknya tampak seperti rapor resmi.

**Uji langsung role Kepala Sekolah** (login asli di Chrome, 9 Des 2026; hanya membaca):
- 13 menu KS dibuka berurutan: 33 request API berstatus 200, tanpa error konsol, dan tanpa gulir horizontal.
- Menu "Gaji & Slip Gaji" tampil tanpa honor JP. Slip belum bisa dicetak langsung karena Tata Usaha belum menerbitkan komponen gaji/periode untuk KS; format slip gaji saja sudah diuji dengan data contoh (poin 5).
- Perbaikan dari uji ini:
  - **Metrik murid** (`dashboard.js`): hero KS dan Admin menulis "Murid terdaftar 6", padahal "Sebaran murid aktif" 5. Selisihnya satu murid berstatus keluar (`withdrawn`). Kini metrik bernama "Murid aktif" (penempatan kelas aktif), dengan keterangan "1 keluar/nonaktif".
  - **Tren kehadiran 14 hari** (`dashboard.js`):
    - hari yang punya sesi murid tervalidasi tetapi tanpa presensi guru kini digambar 0% (sebelumnya tidak digambar, seolah tidak ada data);
    - garis tidak lagi disambung melewati hari tanpa data (`spanGaps: false`), sehingga tidak tampak "turun bertahap" pada hari libur.
  - **Kartu SPMB** (`dashboard.js`): diberi keterangan bahwa grafik = murid diterima per tahun (diisi TU), sedangkan corong = pendaftaran online periode berjalan. Sebelumnya "200 diterima" dan "Diterima 0" tampak bertentangan.
  - **Grafik tanpa data** kini menampilkan keadaan kosong, bukan sumbu "Rp 1, Rp 1, … Rp 0" atau sumbu desimal 0–1:
    - penerimaan pembayaran (`dashboard.js`);
    - gaji per periode slip (`payroll.js`);
    - kasus pembinaan 12 bulan (`office.js`).
- **Layar kosong sesekali (sudah ditangani, lihat "Penanganan layar kosong" di bawah):** satu kali muat langsung `/dashboard/keuangan` menghasilkan layar kosong karena tiga modul JS gagal dimuat (status 0).

**Uji langsung role Tata Usaha** (login Admin Sekolah dengan ruang kerja TU terbuka, 9 Des 2026; hanya membaca, tanpa menyimpan):
- 10 menu dan 21 tab dibuka: 37 request API berstatus 200, tanpa error konsol, dan tanpa gulir horizontal.
  - Tab Website & Branding (11), Keuangan Murid (3), Inventaris (4), Honor & Gaji (4).
- Slip "Rincian & slip" periode draf disimulasikan: 1 halaman A4 dengan tanda air PRATINJAU. Isinya honor mengajar + tunjangan, karena pegawainya guru.
- Halaman publik `/spmb/statistik` konsisten dengan data TU: 2026 ▲54%, 2025 ▲37%, tumbuh 111% sejak 2024.
- Perbaikan dari uji ini:
  - **Statistik SPMB** (`admin-ppdb.js`): kolom "Perubahan" salah karena API admin mengurutkan tahun terbaru dulu, sedangkan perhitungan menganggap urutan naik.
    - Sebelumnya: 2026 "—", 2025 "−35%", 2024 "−27%".
    - Isian default "Tambah tahun" juga 2025 (tahun yang sudah ada); kini 2027.
    - Perhitungan sekarang tidak bergantung urutan dan diberi keterangan "Dibanding [tahun]".
  - **Periode penggajian** (`payroll.js`): tombol "+ Periode Desember 2026" tetap tampil walau periodenya sudah ada, dan bila diklik hanya menghasilkan error tabrakan dari server. Kini diganti penanda "Periode … sudah dibuat".
  - **Grafik honor per guru** (`payroll.js`): label "Guru Demo," (koma sisa gelar) dirapikan; tooltip menampilkan nama lengkap.
  - **Tabel tarif per pegawai** (`v4.css`): nama pegawai terpecah tiga baris karena judul kolom panjang tidak boleh terlipat. Kini judul kolom terlipat, nama satu baris, dan tombol "+ Draf" tetap terlihat tanpa gulir.
  - **Tombol ikon tanpa label** kini punya `aria-label`/`title`:
    - cetak slip per pegawai (`payroll.js`);
    - pratinjau/ubah/arsipkan konten Website & Branding (`admin-ppdb.js`).

**Uji langsung role Superadmin** (login asli di Chrome, 9 Des 2026; hanya membaca, tanpa menyimpan):
- 11 menu dibuka: 27 request API berstatus 200, tanpa error konsol, dan tanpa gulir horizontal.
- Log Kesalahan berisi 4 error lama, semuanya sudah diperbaiki sebelumnya dan tidak muncul lagi:
  - 3× tanggal bertahun lima digit pada `hired_on` (8 Des). Validasi `optionalDate` sudah ada di kontainer yang berjalan.
  - 1× collation (5 Des). Semua kolom kini `utf8mb4_unicode_ci`/`bin`.
- Perbaikan dari uji ini:
  - **Master Jurusan** (`masters.routes.js`, backend): kolom "Siswa aktif" TKJ menulis 6 karena menghitung semua data murid, termasuk yang keluar. Kini memakai definisi yang sama dengan dasbor (penempatan aktif di kelas aktif), sehingga hasilnya 5.
  - **Akun per role** (`admin.routes.js` + `sysadmin.js`):
    - pusat donat kini memakai jumlah akun unik, bukan jumlah penugasan role;
    - ditambah keterangan "6 aktif · 2 nonaktif", sesuai Monitoring Role.
  - **Tombol ikon tanpa label** kini punya `aria-label`/`title`:
    - ubah akun di Akun Admin (`sysadmin.js`);
    - ubah persyaratan, serta ubah/hapus FAQ di Admin SPMB (`admin-ppdb.js`).
- `identity-service` dan `academic-service` dibangun ulang satu per satu (`docker compose up -d --build <layanan>`). Keduanya kembali sehat; layanan lain tidak di-restart.

**Penanganan layar kosong** (9 Des 2026):
- **Penyelidikan:**
  - Log gateway saat kejadian (03:20:30 UTC) menunjukkan 18 modul diminta dan dijawab 304. Namun `records.js`, `office.js`, dan `teacher-presence.js` tidak pernah sampai ke gateway; permintaannya gagal di dalam browser (status 0).
  - Server, kode modul, dan sintaks tidak bermasalah. Kejadian tidak terulang pada 7 muat ulang penuh berikutnya.
  - Kesimpulan: kegagalan jaringan sesaat di sisi browser.
  - Dampaknya besar karena `main.js` mengimpor semua halaman secara statis: satu modul gagal berarti seluruh aplikasi berhenti tanpa pesan.
- **Penjaga awal** `apps/web/public/js/boot-guard.js` (skrip klasik, dimuat sebelum `main.js`):
  - mendeteksi `<script type="module">` yang gagal, atau galat sebelum aplikasi siap;
  - memuat ulang otomatis satu kali (dibatasi 60 detik lewat `sessionStorage`, jadi tidak berulang tanpa henti);
  - bila masih gagal, atau aplikasi belum siap setelah 12 detik, menampilkan pesan "Aplikasi belum termuat" dengan tombol "Muat ulang";
  - `main.js` memanggil `window.SiakadBoot.ready()` setelah semua modul termuat.
  - Diuji dengan halaman sementara yang memuat modul tidak ada: tepat 1 muat ulang otomatis, lalu pesan tampil. Halaman uji sudah dihapus.
- **Cache halaman induk** (`infra/gateway/default.conf`):
  - Temuan saat verifikasi: `index.html` dikirim tanpa `Cache-Control`, sehingga Chrome menyimpannya secara heuristik dan memakai versi lama tanpa bertanya ke server (padahal JS/CSS selalu divalidasi ulang). Akibatnya halaman induk lama bisa berpadu dengan modul baru setelah pembaruan.
  - Kini `location /` memakai `expires epoch` (`Cache-Control: no-cache`, validasi ETag → 304).
  - Gateway dimuat ulang dengan `nginx -s reload`; header keamanan (CSP, X-Frame-Options) tetap terkirim.
  - Entri cache lama di browser yang sudah terlanjur tersimpan akan diganti saat kedaluwarsa atau saat halaman dimuat ulang.
- **Tahap lanjutan (opsional):** memuat halaman secara dinamis per rute (`import()`) agar satu modul yang gagal hanya memengaruhi halamannya sendiri.

**Gulir halus menu drawer Profil Sekolah & SPMB** (9 Des 2026):
- **Keluhan:** menggulir daftar menu di drawer terasa patah-patah.
- **Penyelidikan:**
  - Gulir drawer sudah dijalankan compositor (GPU): saat thread utama sengaja dibuat sibuk 700 ms, gulir tetap berlanjut sampai akhir. Penyebabnya bukan render yang lambat.
  - Menghapus blur overlay dan menjeda animasi latar tidak mengubah hasil pengukuran frame. Pengukuran berbasis frame di tab otomatisasi tidak bisa diandalkan: elemen kontrol polos pun tampak tersendat.
  - Penyebab yang tersisa:
    - roda mouse di Windows melompat ±100 px per putaran, sedangkan daftarnya pendek (±660 px);
    - efek hover berganti setiap kali item lewat di bawah kursor;
    - animasi tak berujung di balik overlay (marquee, titik berdenyut) memaksa blur overlay dihitung ulang setiap frame.
- **Perbaikan:**
  - `smoothWheel()` di `apps/web/public/js/motion.js`, dipasang pada `.drawer-body` (`main.js`):
    - langkah roda mouse dikumpulkan menjadi posisi tujuan lalu didekati secara eksponensial berbasis waktu (τ 110 ms), sehingga gulir meluncur dan melambat di ujung;
    - trackpad presisi, layar sentuh, Ctrl+roda (zoom), gulir horizontal, dan "kurangi gerakan" dibiarkan native;
    - seret scrollbar, sentuhan, atau tombol keyboard menghentikan animasi.
  - Selama digulir, `.is-scrolling` mematikan hover pada item menu.
  - `overscroll-behavior: contain` agar gulir tidak merambat ke halaman.
  - Scrollbar tipis tanpa tombol panah (`::-webkit-scrollbar`, cadangan `scrollbar-width: thin`), `scrollbar-gutter: stable`.
  - Animasi di header, subnav, konten, dan footer dijeda selama drawer terbuka, lalu berjalan lagi setelah ditutup.
  - Titik "Pendaftaran sedang dibuka" berdenyut dengan transform/opacity (`live-dot-pulse`), bukan box-shadow yang digambar ulang setiap frame.
- **Verifikasi di Chrome** (roda mouse sungguhan lewat CDP):
  - 3 putaran roda (300 px) kini bergerak dalam ±20 langkah selama ±0,8 detik dan berhenti tepat di 300 px; sebelumnya melompat per 100 px.
  - Trackpad, Ctrl+zoom, dan gulir horizontal tidak ditahan.
  - Hover mati selama digulir lalu aktif kembali.
  - Drawer Profil Sekolah dan SPMB sama-sama aktif; tidak ada galat konsol.
  - Tampilan mobile tidak berubah. Lebar jendela otomatisasi tidak bisa diperkecil untuk diuji, tetapi gulir sentuh tetap native.

**Belum diverifikasi langsung:**
- pemindaian wajah dengan kamera sungguhan (perlu dilakukan pengguna di perangkat dengan kamera).
