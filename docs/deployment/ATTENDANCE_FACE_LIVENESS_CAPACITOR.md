# Implementasi Presensi Guru Berbasis Wajah, Liveness, dan Lokasi

## Acuan BAB I
- Guru melakukan presensi masuk dan presensi akhir per jam/pertemuan mengajar menggunakan live face recognition dan anti-spoofing.
- Guru mengirim foto/selfie kegiatan mengajar sebagai tahap lanjutan; tahap ini terkunci sampai presensi masuk berhasil.
- Admin Sekolah memverifikasi rekap; guru memvalidasi riwayat; Kepala Sekolah memantau.
- Presensi murid tetap diinput guru per pertemuan dan disetujui Admin sebelum muncul sebagai riwayat final murid.

## Perubahan pada kode
- QR renderer dan endpoint QR guru dihapus dari compose dan router aktif. Migration 024 mencabut izin QR tanpa menghapus tabel/riwayat QR lama.
- API baru: `GET /api/teacher-attendance/today`, `POST /api/teacher-attendance/face-enrollment`, `POST /api/teacher-attendance/:sessionId/event`, `GET /api/teacher-attendance/history`, `GET /api/teacher-attendance/review-queue`, dan `GET /api/teacher-attendance/evidence/:eventId`.
- CompreFace diakses dari backend saja. API key tidak pernah dikirim ke browser. Endpoint yang dipakai untuk enrollment adalah `/api/v1/recognition/faces?subject=...`; verifikasi menggunakan `/api/v1/recognition/faces/{image_id}/verify`.
- Liveness adapter menerima multipart image di `/api/v1/liveness/verify` dan menjalankan pipeline inferensi RetinaFace + MiniFASNet. Dockerfile meng-clone repository upstream saat image dibangun, termasuk aset model yang tersedia di repository. Kesiapan file model diperiksa melalui `/health`; keberhasilan inferensi dan threshold tetap wajib diuji pada perangkat sekolah.
- Presensi murid tetap memakai `attendance_sessions` dan `attendance_records`; Admin melakukan approve/return melalui antrean review yang sudah tersedia. Dashboard murid hanya menampilkan status approved.

## Kalender riwayat dan validasi guru
- Guru membuka kartu **Riwayat verifikasi** pada halaman Presensi Wajah Guru. Kalender dapat berpindah bulan dan difilter menurut status Admin: semua, disetujui, menunggu, atau dikembalikan.
- Penanda tanggal membedakan hari yang memiliki presensi disetujui, menunggu, atau dikembalikan. Ringkasan bulanan menghitung jumlah pertemuan per status.
- Saat tanggal dipilih, setiap pertemuan menampilkan kelas, mata pelajaran, waktu jadwal, dan tiga tahapan: presensi masuk, selfie kegiatan, serta presensi akhir. Tahap yang belum dilakukan tetap ditampilkan sebagai **Belum dilakukan**.
- Untuk setiap bukti yang tersedia, guru dapat melihat waktu pencatatan, hasil face match, status/skor liveness, status penerimaan sistem, risiko lokasi, jarak dari titik sekolah, akurasi GPS, sumber lokasi, indikator mock location, konflik GNSS/jaringan, serta status ketersediaan bukti foto.
- Status keputusan Admin, waktu review, nama reviewer, dan catatan pengembalian/keputusan ditampilkan. Tombol **Validasi Riwayat** hanya aktif setelah status disetujui; tindakan guru dicatat bersama waktu dan catatan opsional.
- Endpoint `GET /api/teacher-attendance/history?from=YYYY-MM-DD&to=YYYY-MM-DD` mengambil riwayat dalam rentang tanggal yang diminta, maksimum 1.000 event per respons. Respons menyertakan metadata `has_more` jika batas tercapai.
- Detail ini hanya dapat diakses oleh guru yang memiliki event tersebut. Bukti foto tidak disajikan sebagai URL publik; API hanya mengembalikan indikator ketersediaannya.

## CompreFace deployment
Follow `infra/compreface/README.md`. CompreFace runs separately using its official Docker Compose distribution; SIAKAD calls it over a private/internal URL. On Linux Docker Engine, the main compose file maps `host.docker.internal` to the host gateway for the documented host-published CompreFace URL. For a production private network, prefer the internal CompreFace API service name.

## Environment variables
Set nilai berikut di `.env` deployment (jangan commit secret):
- `COMPREFACE_URL=http://compreface-api:8000`
- `COMPREFACE_API_KEY=<recognition service API key>`
- `COMPREFACE_SIMILARITY_THRESHOLD=0.82` (nilai awal untuk uji, bukan ambang produksi yang tervalidasi)
- `LIVENESS_SERVICE_URL=http://liveness-service:8000`
- `LIVENESS_API_KEY=<internal token>`
- `ATTENDANCE_EVIDENCE_RETENTION_DAYS=90` (private evidence is purged hourly after this retention window; metadata remains)

CompreFace berjalan dari distribusi Docker resminya dan harus berada di jaringan privat backend. Jangan expose API key ke Nginx/browser.

## Liveness adapter status
`services/liveness-service` menjalankan inferensi Silent-Face-Anti-Spoofing: deteksi wajah RetinaFace, crop multi-scale, inferensi MiniFASNet, lalu mengembalikan `is_live` dan skor. Dockerfile meng-clone repository upstream saat image dibangun; file `.pth` tidak harus disimpan di ZIP proyek. Endpoint tetap fail-closed bila aset model/detector tidak tersedia atau inferensi gagal. Pemeriksaan `/health` memeriksa keberadaan aset, bukan sertifikasi akurasi. Threshold 0.75 hanya nilai awal dan wajib dikalibrasi menggunakan sampel wajah asli serta serangan foto/layar dari kamera yang benar-benar digunakan sekolah.

## Lokasi dan anti Fake GPS
- Android Capacitor plugin mengambil koordinat GPS, indikator `Location.isMock()` (Android 12+) atau `isFromMockProvider()` (versi sebelumnya), serta lokasi jaringan terakhir untuk pembandingan GNSS/network bila timestamp masih segar.
- Browser murni hanya mengirim koordinat dan akurasi Geolocation API; `mock_location=unknown`.
- Backend menghitung jarak geofence, membandingkan GPS dengan lokasi jaringan yang segar, dan mencatat sinyal sumber lokasi. Ketidaksesuaian jaringan diberi risiko medium untuk review, bukan langsung dianggap bukti pemalsuan. Hasil Capacitor masih dapat dimanipulasi pada perangkat/rooted client; Play Integrity backend verification belum diimplementasikan dalam patch ini.
- Untuk produksi, tambahkan Play Integrity token verification, nonce sekali pakai, rate limit, replay protection, dan review manual jika sinyal tidak lengkap.

## Pengujian sebelum produksi
1. Jalankan migration 024 pada salinan database terlebih dahulu.
2. Konfigurasikan titik sekolah dan radius di `school_attendance_policy` melalui data admin yang sah.
3. Deploy CompreFace; buat Face Recognition Service; simpan API key di backend env.
4. Bangun image `liveness-service`; pastikan clone upstream berhasil, `/health` mengembalikan `model_loaded: true`, lalu uji inferensi pada wajah asli, foto cetak, layar HP, video replay, cahaya rendah, dan sudut wajah. Jika image build tidak dapat mengambil model upstream, layanan harus tetap tidak sehat dan presensi gagal tertutup.
5. Uji enrollment, check-in, selfie lock/unlock, check-out, duplikasi event, mismatch wajah, foto/layar replay, lokasi di luar radius, GPS akurasi rendah, mock provider, service timeout, dan persetujuan Admin.
6. Uji beban di perangkat target. Mesin pengembangan 8 GB RAM sebaiknya menjalankan layanan AI terpisah/bertahap.

## Privasi
Data wajah adalah data biometrik yang memerlukan dasar pemrosesan, pemberitahuan, kontrol akses, retensi terbatas, penghapusan saat tidak lagi diperlukan, dan prosedur alternatif ketika kamera/AI gagal. Simpan bukti di `storage/private`, jangan di public uploads.

## Repair notes (2026-11)
- Frontend attendance actions now catch API/native errors and show the failed verification stage in the modal instead of leaving an unhandled promise.
- Native Android builds now fail clearly if the Capacitor LocationIntegrity bridge is missing; browser deployments remain explicitly marked `mock_location=unknown`.
- `npm run sync` rebuilds the bridge bundle before running `cap sync android`.
- Android location plugin now checks enabled providers and falls back from GPS to network location when possible.

## Repair notes (2026-12)
- Fixed: in a normal browser the attendance page failed with `"LocationIntegrity" plugin is not implemented on web`. The bundled Capacitor core registers the plugin proxy in every browser, and the old `native?.getCurrentLocation` check was always truthy. The page now uses the native plugin only when `Capacitor.getPlatform()` is `android` or `ios` and `Capacitor.isPluginAvailable('LocationIntegrity')` is true; otherwise it uses the browser Geolocation API (with Indonesian error messages for denied permission, unavailable position, and timeout).
- Added the iOS/iPadOS implementation of the LocationIntegrity plugin (`apps/mobile/location-integrity-plugin/ios`, Swift + CoreLocation, CocoaPods podspec and Swift Package). It returns the same fields as Android. The mock signal is `sourceInformation.isSimulatedBySoftware` on iOS 15+. On older iOS, `nativeMockSignal` is false and the page sends `mock_location=unknown`.
- `npm run sync` now runs `cap sync` for every added platform; `sync:android` / `sync:ios` sync one platform. `typescript` was added to the mobile dev dependencies because the Capacitor CLI requires it to load `capacitor.config.ts`.
- `LOCATION_VALIDATION_FAILED` now states which geofence rule failed, with the measured values and the policy limits. Example: "jarak Anda 208 m dari titik sekolah (batas radius 100 m); akurasi GPS 105 m (batas 100 m)". The response `details` field carries `distance_m`, `radius_m`, `accuracy_m`, `max_accuracy_m`, `outside_radius`, `accuracy_too_low`, and `mock_location`. School coordinates are never sent to the client. The backend change requires rebuilding `academic-service` (`docker compose up -d --build --no-deps academic-service`).
- Fixed: after the Operator approved or returned a meeting, the teacher page still showed the automatic per-step result: "Perlu tinjauan Operator" in today's schedule, plus "Perlu review manual" and "Lokasi: Perlu pemeriksaan" in the history. Steps now show the Operator decision ("Disetujui Operator" / "Ditolak Operator"), and the location line reads "Sedang · sudah diperiksa Operator". The automatic result stays as a secondary note for audit. Steps rejected by the system keep the "Ditolak sistem" label. This is a frontend-only change.
