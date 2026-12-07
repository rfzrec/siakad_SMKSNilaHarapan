# Revisi 2026-12: Presensi Harian Guru, Honor Terintegrasi, Tema, dan E-Rapor

Dokumen ini mencatat keputusan desain revisi Desember 2026. Skema baru ada di
`database/migrations/031_presensi_harian_honor_erapor.sql`.

## 1. Presensi guru

### Alur harian
```
Presensi masuk (sekali sehari)  →  Foto kegiatan per jadwal roster  →  Presensi keluar (sekali sehari)
CompreFace + liveness + geofence     2 foto kamera langsung               CompreFace + liveness + geofence
status otomatis, tanpa Operator      diverifikasi Operator                status otomatis, tanpa Operator
```

### Presensi masuk dan keluar (tabel `teacher_daily_attendance`, `teacher_daily_events`)
- Satu baris per guru per tanggal (`UNIQUE teacher_record_id, attendance_date`).
- Verifikasi sistem: liveness (anti-spoofing), kecocokan wajah CompreFace, dan geofence.
  Mock location ditolak. Hasil yang lolos langsung berstatus **Berhasil** tanpa antrean Operator.
- Status otomatis dihitung dari jam masuk dan kebijakan di `school_attendance_policy`:
  - `present` (Tepat waktu) bila masuk ≤ `check_in_deadline` (bawaan 07.30 WIB).
  - `late` (Terlambat N menit) bila masuk setelah batas. Potongan honor `late_deduction_jp` (bawaan 1 JP).
  - Belum presensi keluar setelah hari berganti tampil sebagai "Tanpa presensi keluar" (turunan, tidak disimpan).
  - Hari berjadwal tanpa presensi masuk tampil sebagai "Tidak hadir" (turunan).
  - `early_checkout = 1` bila keluar sebelum jadwal terakhir hari itu berakhir.
- Risiko lokasi (`low`/`medium`) tetap dicatat untuk audit, tetapi tidak menahan status.

### Koreksi Operator
- Operator dapat mengoreksi presensi harian bila sistem gagal mendeteksi kehadiran
  (jaringan, perangkat, atau tugas dinas). Koreksi menyimpan kategori, alasan, dan snapshot
  hasil sistem (`original_json`). Status `source` berubah menjadi `operator`.
- Koreksi tampil di kalender guru dengan label "Dikoreksi Operator" beserta alasannya.
  Guru menerima notifikasi.

### Foto kegiatan per pertemuan (tabel `teacher_activity_photos`)
- Dua foto per pertemuan: `teacher` (foto diri guru saat mengajar) dan `activity` (suasana kegiatan).
- Hanya kamera langsung (`getUserMedia`). Tidak ada input galeri. Kamera depan/belakang bisa
  ditukar bila perangkat memiliki lebih dari satu kamera. Laptop memakai kamera tunggal.
- Setiap foto diberi cap tanggal, jam, lokasi (koordinat dan jarak dari sekolah), nama guru,
  kelas, dan mata pelajaran. Cap digambar ke foto sebelum dikirim. Server juga menyimpan
  metadata yang sama (waktu server, koordinat, jarak, kamera).
- Terbuka setelah presensi masuk, mulai `activity_photo_lead_minutes` (bawaan 15 menit) sebelum
  jam pelajaran, dan terkunci setelah presensi keluar.
- Lokasi di luar radius atau akurasi rendah tidak ditolak, tetapi ditandai (`location_flag`)
  agar Operator memeriksanya. GPS di dalam ruang kelas sering kurang akurat.
- Setelah kedua foto terkirim, `teacher_session_attendance` dibuat (`source = activity_photo`,
  `review_status = pending`) dan masuk antrean audit Operator. Foto dapat diganti selama belum diputuskan.
- Keputusan Operator (setujui/tolak) dirilis ke kalender guru. Revisi tetap memakai alur 7 hari.
- Catatan presensi mengajar lama (sebelum revisi) bisa berstatus menunggu tanpa dua foto. Antrean
  menandainya "Menunggu · foto tidak lengkap", dan persetujuan wajib disertai dasar keputusan
  (minimal 5 karakter, ditegakkan juga di server).

### Validasi guru
- Guru memvalidasi riwayat per hari (presensi harian + pertemuan yang sudah disetujui)
  melalui kalender interaktif.

## 2. Honor, gaji, dan slip

### Master komponen dan tarif (`payroll_components`, `employee_pay_rates`)
- Komponen bawaan: Honor mengajar per JP (`per_jp`), Gaji pokok, Tunjangan jabatan fungsional,
  Tunjangan wali kelas, Tunjangan transport (bulanan), dan Potongan lain (bulanan, pengurang).
- Operator menginput tarif per pegawai (guru dan staf) dengan tanggal berlaku dan dasar ketentuan
  (misal nomor SK). Tarif berstatus `draft`, lalu Operator memverifikasi dan **menerbitkan**
  (`active`). Hanya tarif aktif yang dipakai dalam perhitungan. Rentang aktif tidak boleh tumpang tindih.
- Data `teacher_hourly_rates` lama disalin sebagai komponen Honor per JP aktif.

### Honor harian (`teacher_daily_honor`)
- JP per pertemuan = `round(durasi jadwal / jp_minutes)`, minimal 1 (bawaan 45 menit per JP).
- JP dibayar = JP pertemuan yang disetujui Operator dengan status hadir − potongan keterlambatan
  (tidak boleh negatif).
- Nominal = JP dibayar × tarif per JP yang aktif pada tanggal tersebut.
- Status `final` bila presensi harian selesai (keluar tercatat atau dikoreksi Operator) dan semua
  pertemuan hari itu sudah diputuskan. Selain itu `provisional` (ditampilkan sebagai perkiraan).
- Dihitung ulang otomatis setiap ada presensi masuk/keluar, foto kegiatan, keputusan Operator,
  koreksi harian, revisi presensi, atau penerbitan tarif.

### Periode bulanan dan slip
- Hitung periode = jumlah honor harian `final` + komponen bulanan aktif − potongan bulanan.
  Hari `provisional` dilaporkan sebagai peringatan dan tidak ikut dihitung.
- Persetujuan Admin dan pencatatan pembayaran tetap memakai alur lama.
- Dashboard honor guru menjadi visualisasi baca-saja (KPI, grafik harian, rincian harian,
  komponen gaji aktif, dan slip gaji yang dapat dicetak/PDF). Tidak ada lagi input realisasi oleh guru.
  Endpoint realisasi lama dipertahankan hanya untuk membaca riwayat.
- Staf (Admin Sekolah, Pimpinan) yang memiliki profil pegawai dapat melihat slip gajinya sendiri.

## 3. Tema
- Pilihan Terang, Gelap, atau Sistem disimpan di `localStorage` (`siakad-theme`).
- `js/theme-init.js` dimuat sinkron di `<head>` agar tidak ada kedipan tema (inline script diblokir CSP).
- Tombol tema ada di navbar (tersedia untuk semua pengunjung) dan menu akun.
- Seluruh warna memakai token CSS (`--surface`, `--surface-2`, `--text`, dst.), dan `[data-theme="dark"]`
  menimpa token. Chart.js mengikuti tema melalui `renderChart`.

## 4. E-Rapor

### Sumber resmi
- **Daftar Nilai** (template sekolah): NO | No. Induk | NAMA SISWA | KKM | Pengetahuan (Angka, Predikat,
  Deskripsi) | Keterampilan (Angka, Predikat, Deskripsi).
- **Leger**: NO, NAMA SISWA, NISN, NIS, kolom kode mapel, Ketidakhadiran (S/I/A), Ekstrakurikuler,
  dan keterangan kode mapel.
- **Rapor PDF**: identitas, Laporan Hasil Belajar (Nilai Akhir + Capaian Kompetensi, dikelompokkan
  Umum/Kejuruan), Kokurikuler, Ekstrakurikuler, Ketidakhadiran, Catatan Wali Kelas, Tanggapan Orang Tua,
  tanda tangan.

### Alur
1. Guru mengunduh template Daftar Nilai dari SIAKAD (sudah terisi identitas kelas, mapel, KKM, dan daftar murid).
2. Guru mengisi lalu mengimpor Excel. Server mencocokkan murid melalui No. Induk (fallback nama),
   menampilkan pratinjau beserta peringatan, lalu menyimpan ke `erapor_results`
   (kolom pengetahuan/keterampilan). Nilai Akhir = rata-rata angka yang terisi, dibulatkan.
   Capaian kompetensi disusun dari deskripsi.
3. PDF Daftar Nilai bertanda tangan dapat dilampirkan sebagai bukti (tidak diparsing).
4. Guru mengirim, Operator memverifikasi (alur lama).
5. Wali kelas melengkapi ketidakhadiran, ekstrakurikuler, kokurikuler, dan catatan wali kelas
   (`erapor_student_semester`). Ketidakhadiran dapat diisi otomatis dari presensi tervalidasi.
6. Operator mengekspor:
   - Leger kelas (format template leger).
   - Paket impor e-Rapor per kelas: satu sheet per mapel berisi NISN, NIS, Nama, Nilai Akhir,
     Capaian Kompetensi, dan nilai pengetahuan/keterampilan, siap disalin/diimpor ke aplikasi
     e-Rapor pemerintah. Urutan kolom perlu dicocokkan sekali dengan template versi e-Rapor sekolah.
7. Murid melihat rapor seperti PDF resmi (dapat dicetak) dan grafik nilai per semester.

### Metadata mapel
`subjects.rapor_code` (kode leger, misal PAIDBP), `rapor_group` (umum/kejuruan/muatan_lokal),
dan `rapor_order`. Pengaturan rapor per semester (`erapor_period_settings`): tempat dan tanggal rapor,
nama dan NIP kepala sekolah.

### Aturan impor Daftar Nilai
- Murid dicocokkan berurutan: No. Induk → NISN → nama (hanya bila nama unik di rombel).
  Bila satu file memuat beberapa blok kelas, blok dengan kecocokan terbanyak yang dipakai.
- Predikat dihitung dari interval KKM: `langkah = (100 − KKM) / 3`; A ≥ KKM + 2·langkah,
  B ≥ KKM + langkah, C ≥ KKM, selain itu D. Predikat di file yang berbeda dari hitungan
  ditampilkan sebagai peringatan, bukan galat.
- Nilai Akhir = rata-rata angka pengetahuan dan keterampilan yang terisi; nilai rapor = dibulatkan.
- Capaian kompetensi: kalimat "tercapai" dari deskripsi pengetahuan (cadangan: keterampilan),
  kalimat "perlu ditingkatkan" dari deskripsi keterampilan.
- Pratinjau tidak menyimpan apa pun. Simpan ditolak (422 `IMPORT_INVALID`) bila masih ada baris galat.
  Murid rombel yang tidak ada di file disimpan kosong sehingga pengiriman tertahan sampai lengkap.
- Mode impor dan mode editor TP/S-LM/SAS saling eksklusif. Berpindah mode mengosongkan nilai mode
  sebelumnya dan tercatat di riwayat lembar. Lembar lama tetap terbuka di editor.
- Lampiran PDF disimpan di `PRIVATE_STORAGE_DIR/erapor-attachments`, hanya bisa diganti saat lembar
  berstatus draf atau dikembalikan.

### Ketidakhadiran rapor
Dihitung per hari dari presensi per sesi yang sudah disetujui. Hari dengan sesi hadir/terlambat
dihitung hadir. Selain itu dipakai status terbanyak hari itu (seri: sakit > izin > alpa).
Nilai yang diisi wali kelas selalu menimpa hitungan otomatis.

### Endpoint baru (`/api/erapor`, assessment-service)
| Metode | Path | Akses | Fungsi |
|---|---|---|---|
| GET | `/template?period_id&assignment_id` | guru pengampu, operator | Unduh template Daftar Nilai (terisi bila sudah diimpor) |
| POST | `/import/preview` | guru pengampu | Pratinjau kecocokan file (multipart `file`, `period_id`, `teaching_assignment_id`) |
| POST | `/import/commit` | guru pengampu | Simpan hasil impor |
| GET/POST/DELETE | `/sheets/:id/attachment` | guru pengampu, operator (GET) | Lampiran PDF Daftar Nilai |
| GET/PUT | `/periods/:id/settings` | operator | Tempat, tanggal rapor, kepala sekolah |
| GET | `/subjects?class_id` · PUT `/subjects/:id/meta` | operator | Kode, kelompok, urutan mapel di rapor/leger |
| PUT | `/homeroom/:classId/:periodId/students` | wali kelas | Ketidakhadiran, ekskul, kokurikuler, catatan |
| GET | `/leger/export?class_id&period_id` | operator, pimpinan, wali kelas | Leger format resmi (hanya lembar terverifikasi) |
| GET | `/me/report/:periodId` | murid | Rapor milik sendiri |
| GET | `/report/:studentId/:periodId` | operator, pimpinan, wali kelas | Rapor murid (tercatat di audit) |

### Halaman
- **Guru → E-Rapor**: kartu tugas menampilkan mode (Impor Daftar Nilai / Editor TP). Mode impor:
  unduh template → unggah Excel → pratinjau (filter "hanya bermasalah") → simpan → lampirkan PDF → kirim.
- **Operator → Verifikasi E-Rapor**: lencana mode dan PDF, panel Pengaturan Rapor dan Kode Mapel,
  tombol Ekspor Leger, ekspor paket e-Rapor per kelas.
- **Wali kelas → Leger & Rapor Kelas**: tab Leger, Data Rapor (S/I/A, ekskul, kokurikuler, catatan,
  isi otomatis dari presensi), dan Rapor (pratinjau, cetak satu, cetak semua).
- **Murid → Rapor Saya**: pilih semester, grafik nilai per mapel lintas semester, grafik rata-rata,
  dokumen rapor siap cetak. Nilai yang belum diverifikasi tidak ditampilkan ke murid.

## 5. Kompatibilitas
- Tabel lama (`teacher_attendance_events`, `teacher_daily_checkins`, `teacher_teaching_realizations`,
  `teacher_hourly_rates`) tidak dihapus. Data lama tetap dapat dibaca.
- Retensi bukti foto (`ATTENDANCE_EVIDENCE_RETENTION_DAYS`) berlaku untuk tabel baru.
- Layanan yang perlu dibangun ulang: `migrate`, `academic-service`, `payroll-service`,
  `assessment-service`. Frontend tidak perlu dibangun ulang (Ctrl+F5).
