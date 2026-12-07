# Revisi 2026-12: UI v3, Sistem Gerak, Beranda, SPMB, dan Mode Gelap

Dokumen ini mencatat keputusan desain revisi UI v3 (Desember 2026). Tidak ada perubahan skema
basis data atau API. Semua perubahan ada di `apps/web/public` dan satu baris konfigurasi nginx.

## 1. Tujuan
- Beranda company profile mengadaptasi landing page sinematik "Kage" (threeui.com) tanpa
  meninggalkan identitas SIAKAD: biru tua `#174A8B`/`#102D52`, emas `#F6D365`, Plus Jakarta Sans,
  serta tema terang/gelap.
- Dashboard SPMB setingkat produk profesional.
- Mode gelap terbaca di seluruh halaman (kontras teks ≥ 4.5:1, teks besar ≥ 3:1).
- Animasi profesional ala 21st.dev di company profile, SPMB, dan portal.
- Perpindahan antar-area (company profile ↔ SPMB ↔ portal) tidak lagi "berkedip".

## 2. Sistem gerak (`js/motion.js`)
Tanpa pustaka luar. Hanya `transform`/`opacity`. Semua efek mati bila pengguna memilih
"kurangi gerakan"; kelas `html.motion` hanya dipasang bila gerakan diizinkan.

| Atribut / API | Fungsi |
|---|---|
| `data-reveal` | Elemen muncul halus saat masuk layar (IntersectionObserver → kelas `is-in`). `style="--d:N"` menunda N×80 ms. |
| `data-stagger` | Pada induk: anak ber-`data-reveal` muncul berurutan (60 ms per anak). |
| `data-split` | Judul dipecah per kata dan naik bergantian. Teks utuh tetap dibaca pembaca layar lewat `aria-label`. |
| `data-count` (+ `data-count-from`) | Angka menghitung naik saat terlihat. |
| `.spotlight` | Sorotan lembut mengikuti kursor (hanya mouse). |
| `data-parallax="0.16"` | Paralaks halus pada hero. |
| `data-spy` | Navigasi bab menandai bagian yang sedang dibaca. |
| `motion.themeTransition()` | Pergantian tema melingkar dari tombol tema (View Transitions API, ada fallback). |
| Bilah progres | Muncul di atas layar hanya bila memuat lebih dari 120 ms. |

Animasi reveal memakai `animation-fill-mode: backwards`, sehingga efek hover kartu tetap bekerja
setelah animasi selesai.

## 3. Perpindahan halaman tanpa kedip (`js/main.js`, `js/pages/dashboard.js`)
Penyebab kedip sebelumnya:
1. Header, subnav, dan footer di-render ulang sebelum data halaman siap, dan ikon baru dikonversi
   di akhir, sehingga ikon sempat hilang.
2. Kelas area berganti sebelum konten diganti.
3. `scrollTo` ikut halus karena CSS `scroll-behavior`.
4. Sidebar dashboard dibangun ulang di setiap pindah menu.

Alur baru:
```
klik → konten lama memudar 140 ms → (konten ditahan tak terlihat, data dimuat, kerangka diperbarui)
     → gulir ke atas instan → konten baru masuk 420 ms
```
- Kerangka (header/subnav/footer/drawer) hanya dibangun ulang bila "tanda tangannya" berubah
  (pengguna, logo, area). Pindah halaman biasa cukup memperbarui status aktif.
- Penanda menu aktif di navbar bergeser (`.nav-indicator`).
- Token navigasi mencegah render usang bila pengguna mengklik cepat. Konten ditampilkan paksa
  setelah 700 ms bila data lambat.
- Dashboard: bila pengguna/role/menu sama, sidebar dipakai ulang dan hanya `#dash-content` yang
  bertransisi.
- Tautan `#bagian` digulir halus tanpa render ulang.

## 4. Beranda company profile (`js/pages/company.js` → `home()`)
Struktur hasil adaptasi Kage:
- Hero gelap berlapis foto sekolah (`assets/company-profile-banner.jpg`) dengan paralaks, garis
  kolom tipis, eyebrow mono, judul per kata (kata terakhir emas), dua CTA, teks vertikal, kata
  raksasa "NILA HARAPAN" bergaris tepi, navigasi bab bernomor, dan kartu status SPMB.
- Pita nilai sekolah (marquee emas, berhenti saat disorot).
- Bab bernomor: Profil + statistik bergaris tipis + fakta, Empat pilar, Program (bila ada),
  galeri bento Fasilitas (bila ada), Kabar (berita unggulan + pengumuman/prestasi), dan CTA SPMB.
- Navigasi bab samping (scrollspy) muncul di layar ≥ 1440 px.
- Bagian tanpa data tidak ditampilkan; penomoran bab menyesuaikan.
- Semua `data-testid` lama dipertahankan.

## 5. SPMB (`js/pages/ppdb.js`)
- Hero dengan grid halus dan orb gradien. Kata terakhir judul diberi sorotan emas.
- Panel periode biru tua: hitung mundur (hari/jam/menit, diperbarui tiap 30 detik), progres
  periode, dan fakta periode.
- Akses cepat 6 ubin, baris KPI (jalur, kuota, pengajuan, dokumen wajib), alur 7 langkah, timeline
  jadwal dengan status Selesai/Berlangsung/Mendatang, ringkasan dokumen, kartu jalur dengan
  meter keterisian kuota, FAQ dengan buka-tutup halus, dan daftar pengumuman bertanggal.
- Subhalaman memakai kepala halaman berikon dan ringkasan.
- Subnav SPMB: tombol "Menu SPMB" + tab, gaya token (sebelumnya gradien tak terbaca di mode gelap).

## 6. Portal
- Halaman login/registrasi/pemulihan: panel kiri berfoto berlapis biru tua, poin berikon, kotak
  bantuan, dan kartu form berikon. Di layar ≤ 1024 px, form tampil lebih dulu.
- KPI dashboard (`kpi()` di `js/ui.js`): nilai berupa kalimat ("Belum presensi",
  "07:30 · Matematika") memakai huruf biasa (`.kpi-value.is-text`). Angka tetap monospace.
- Halaman portal yang sudah sesuai tidak diubah.

## 7. Perbaikan mode gelap
Token `--g700` dan `--bad-fg` di mode gelap sengaja terang (untuk teks). Elemen yang memakainya
sebagai **latar** dengan teks putih kini memakai warna solid pekat:
- Badge notifikasi, hitungan sidebar, dan hitungan chip: `#dc2626` (sebelumnya 1.9:1).
- Tab, chip, langkah, radio, dan tanggal aktif: `#2a5fa3` (sebelumnya 4.1:1).
- Tombol utama: gradien `#2f6cb5 → #1b4c8c`.
- Tautan kartu nilai: `--g600`.

Mode terang: `--subtle` dipertegas menjadi `#5d6b80` dan label grup sidebar memakai token tersebut
(sebelumnya 2.86:1).

Tambahan setelah pengecekan role Operator:
- Token `--g700` mode gelap dibuat sedikit lebih terang
  (`color-mix(in srgb, var(--brand-primary) 40%, #7db4ee)`). Token ini dipakai sebagai warna teks di
  ±49 aturan (tautan "Lihat semua", ringkasan catatan, tombol outline). Kontrasnya naik dari 4.2:1
  menjadi 5.3:1 di atas `--surface` dan 4.8:1 di atas `--bg-muted`.
- Tautan sidebar aktif (`.sidebar a.active`) ikut memakai latar `#2a5fa3` (6.4:1).
- Sel nilai hasil hitung (`.grade-grid td.calc`) dan sel rencana matriks program kerja
  (`.wp-cell.is-plan`) tidak lagi berlatar terang di mode gelap.
- Kepala dan kaki tabel slip gaji di pratinjau kertas putih tetap berwarna kertas (sebelumnya
  berubah biru tua dengan teks gelap).
- Cincin nilai "di bawah KKM" (`.subject-card.is-below .score-ring`) memakai jalur merah transparan,
  bukan merah muda terang.
- Kartu buka-tutup (`details.card`, mis. pengaturan e-Rapor): ikon sejajar teks dan chevron
  menggantikan segitiga bawaan browser.

Tambahan setelah pengecekan role Murid:
- Warna status presensi juga menjadi latar huruf/angka putih (segmen pertemuan, legenda). Rona tetap,
  hanya diperdalam agar ≥ 4.5:1 di kedua tema:
  - Hadir `#1f9d55` → `#15834a` (sebelumnya 3.5:1).
  - Terlambat `#157a43` → `#0e6537`, agar tetap terbedakan dari Hadir.
  - Garis Alpa `#c93c3c`/`#b53333`.
  - Garis Menunggu `#64748b`/`#5a6a80` (sebelumnya 3.4:1).
  - Angka segmen "belum berlangsung" memakai `--muted`.
- Grafik tanpa data: kotak grafik tidak lagi setinggi 290 px kosong. Pesan "belum ada data" diletakkan
  di tengah kartu.
- PKL Saya tanpa penempatan: kartu kosong memenuhi lebar baris (`.grid > .full`), tidak lagi
  setengah lebar.

Tambahan setelah pengecekan role Superadmin:
- `stat()` di `js/ui.js` memakai deteksi yang sama dengan `kpi()`. Nilai berupa kalimat
  ("Belum tercatat", tanggal) tampil dengan huruf biasa (`.stat .v.is-text`), bukan angka monospace
  besar.
- Ringkasan Sistem: empat kartu statistik kini satu baris (`g-4`). Sebelumnya `g-3`, sehingga satu
  kartu tertinggal sendirian di baris berikutnya.

Tambahan setelah pengecekan role Pendaftar (`js/pages/applicant.js`):
- Bukti Pendaftaran sebelum pengajuan dikirim: pesan kosong kini berada di dalam kartu dan halaman
  diberi subjudul, sama seperti halaman lain.
- Daftar Ulang berstatus "Belum Dibuka": pesan kosong kini berada di dalam kartu. Sebelumnya
  mengambang di latar halaman.

## 8. Cache aset (nginx)
JS/CSS tidak memiliki hash versi, dan modul ES saling mengimpor. Dengan `expires 1h`, pengunjung bisa
mendapat campuran modul lama dan baru setelah pembaruan, dan halaman bisa gagal dimuat.
`infra/gateway/default.conf` kini:
- `.js`/`.css`: `expires epoch` (`Cache-Control: no-cache`). Browser selalu memvalidasi ulang lewat
  ETag dan mendapat 304 bila file tidak berubah.
- Gambar/font: tetap 1 jam.

Header keamanan (CSP, nosniff) tetap terkirim. Muat ulang tanpa downtime:
`docker compose exec gateway nginx -s reload`.

## 9. Pengujian yang dilakukan
- `node --check` untuk semua modul yang diubah.
- Browser 1366×860 dan 375×812, tema terang dan gelap: beranda, SPMB, Informasi SPMB, drawer SPMB,
  login portal, serta 15 menu dashboard Guru.
- Audit kontras otomatis: 0 temuan nyata setelah perbaikan. Sisa temuan alat adalah positif palsu
  dari latar gradien/garis bawah animasi dan sudah diperiksa manual.
- Transisi antar-area terukur: keluar ±140 ms, konten diganti saat tak terlihat, masuk ±420 ms.
  Sidebar dashboard tidak dibangun ulang.
- Tanpa scroll horizontal di seluler, dan tanpa error konsol dari aplikasi.

- Role Operator (Admin Sekolah demo, merangkap Tata Usaha dan Admin SPMB): 37 menu dashboard serta
  kerangka sidebar/topbar, tema terang dan gelap. Audit kontras: 0 temuan nyata setelah perbaikan,
  tanpa error konsol.
- Uji komponen massal di browser: setiap selektor kelas sederhana dan bertingkat di `app.css` yang
  mengatur warna dipasang pada elemen uji, lalu kontrasnya diukur di kedua tema (±600 selektor).
  Temuan yang tersisa sudah dicek manual dan semuanya positif palsu karena konteks hilang (teks putih
  di panel biru tua, isi bilah progres, isi kertas rapor/slip).

- Role Murid (akun demo): 10 menu, tema terang dan gelap. Audit kontras: 0 temuan setelah
  perbaikan, tanpa error konsol. Cincin nilai "di bawah KKM" tidak dapat dilihat langsung karena
  semua nilai demo tuntas. Warnanya diukur lewat elemen uji.

- Role Superadmin (akun demo): 12 menu, tema terang dan gelap. Audit kontras: 0 temuan, tanpa error
  konsol.

- Role Pendaftar (akun calon murid berstatus draf): 7 menu, tema terang dan gelap. Audit kontras:
  0 temuan, tanpa error konsol.

Semua role sudah dicek: Guru, Operator, Murid, Superadmin, dan Pendaftar. Keterbatasan: tampilan
yang membutuhkan data tertentu tidak dapat dilihat langsung dengan akun demo, yaitu:
- slip gaji Operator (belum ada slip);
- nilai di bawah KKM (semua nilai demo tuntas);
- bukti pendaftaran dan daftar ulang yang sudah terbuka (pengajuan masih draf).

Komponen-komponen tersebut diukur lewat elemen uji. Tombol yang mengubah data (membuat periode,
mengirim formulir) dan tombol cetak sengaja tidak diklik.
