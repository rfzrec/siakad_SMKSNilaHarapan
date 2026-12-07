# Matriks Penyesuaian Sistem terhadap BAB I

Acuan: `BAB I PENDAHULUAN.docx` yang diberikan pengguna.

## Enam peran utama (BAB I bagian 1.5 angka 3)
1. Super Admin
2. Admin Sekolah
3. Kepala Sekolah
4. Guru
5. Murid
6. Calon Murid/SPMB

Tidak menambahkan role utama. Penugasan Staff tetap menjadi posisi tambahan di bawah role Guru sesuai permintaan pemilik sistem, bukan role ketujuh.

## Kepala Sekolah (BAB I bagian 1.5 angka 3.c)
- Dashboard hanya untuk pemantauan agregat dan baca-saja.
- Ringkasan mencakup SPMB, jumlah siswa/guru/kelas, presensi siswa, status paket rapor/akademik, serta ringkasan honor.
- Rincian presensi guru dan siswa dibuka melalui menu monitoring yang sudah ada.
- Presensi pribadi Kepala Sekolah memakai alur presensi biometrik pegawai yang sudah dipakai Guru.
- Tidak diberi kewenangan mengubah akun, konfigurasi, data akademik, SPMB, atau transaksi honor.

## Guru dan Murid (BAB I bagian 1.5 angka 3.d–e dan angka 7–9)
- Guru tetap menangani presensi siswa pada kelas yang diampu, nilai pada mapel yang diampu, dan tugas PKL sesuai penugasan.
- Murid hanya melihat jadwal, nilai/rapor yang dipublikasikan, kehadiran terverifikasi, pengumuman, dan berita miliknya.

## Admin Sekolah (BAB I bagian 1.5 angka 3.b)
- Pengelolaan operasional tetap pada role Admin Sekolah.
- Pembagian ruang kerja Operator, TU, dan Admin PPDB adalah pengelompokan internal dengan mekanisme buka/kunci, bukan role utama baru.

## Presensi dan SPMB
- Presensi guru mengikuti BAB I bagian 1.5 angka 7: masuk/akhir dengan live face recognition dan anti fake GPS serta selfie kegiatan yang terkunci sampai presensi masuk berhasil.
- Presensi siswa mengikuti BAB I bagian 1.5 angka 8: dicatat Guru, diverifikasi Admin Sekolah, lalu ditampilkan kepada Murid.
- SPMB mengikuti BAB I bagian 1.5 angka 6; verifikasi berkas asli, tes, pembayaran administrasi, dan daftar ulang tetap tatap muka.

## Batasan yang dipertahankan (BAB I bagian 1.5 angka 10)
- Tidak ada akun orang tua/wali.
- Tidak menambahkan pengelolaan materi/tugas pembelajaran atau transaksi pembayaran daring.
- Sistem tidak menggantikan e-Rapor, Dapodik, atau RKAS.

## Catatan verifikasi
Matriks ini mendokumentasikan pemetaan kebutuhan dan kode. Pengujian operasional penuh tetap memerlukan database sekolah, Docker, konfigurasi Cloudflare, CompreFace, HTTPS, kamera, dan lokasi sekolah.
