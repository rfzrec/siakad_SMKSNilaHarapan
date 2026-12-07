# Panduan Deploy dan Uji Presensi Biometrik (Docker + Android + iOS + Browser)

Dokumen ini untuk deployment Docker SIAKAD yang melayani aplikasi native Android dan iOS/iPadOS (Capacitor) serta komputer/browser.

## 1. Persiapan rahasia dan endpoint

Isi `.env` server (jangan commit atau bagikan file ini):

```dotenv
COMPREFACE_URL=http://compreface-api:8080
COMPREFACE_API_KEY=<API key Face Recognition Service dari CompreFace>
COMPREFACE_SIMILARITY_THRESHOLD=0.82
LIVENESS_SERVICE_URL=http://liveness-service:8000
LIVENESS_API_KEY=<random secret minimal 32 karakter>
LIVENESS_REAL_SCORE_THRESHOLD=0.75
```

`COMPREFACE_URL` menggunakan nama service internal pada satu project Compose. UI CompreFace tersedia di host port 8000 untuk konfigurasi admin, sedangkan backend tidak perlu mengakses API melalui host. Jangan expose API key ke frontend.

Buat token liveness yang kuat, misalnya `openssl rand -hex 32`, lalu isi nilai yang sama pada `.env` backend. Service liveness hanya dapat dijangkau dari jaringan internal Docker; jangan publish port 8000 ke internet.

## 2. Jalankan stack

Dari folder proyek:

```bash
docker compose config
docker compose --profile ai up -d --build
docker compose ps
docker compose logs --tail=150 liveness-service
```

Profile `ai` wajib disebut karena `liveness-service` didefinisikan dengan `profiles: [ai]`. Perintah `docker compose up -d` biasa tidak menjalankan layanan tersebut.

Tunggu sampai `liveness-service` berstatus `healthy`. Endpoint `/health` sekarang memverifikasi bahwa file checkpoint MiniFASNet dapat benar-benar dimuat ke arsitektur model, bukan hanya memeriksa keberadaan file. Jika status `degraded`, periksa log dan jangan gunakan presensi biometrik untuk produksi.

## 3. Uji konektivitas dari backend container

Jalankan perintah ini untuk memastikan backend dapat mencapai liveness:

```bash
docker compose exec identity-service node -e "fetch(process.env.LIVENESS_SERVICE_URL + '/health').then(async r => { const d = await r.json(); console.log(r.status, d); process.exit(r.ok && d.model_loaded ? 0 : 1); }).catch(e => { console.error(e); process.exit(1); })"
```

Jika gagal, periksa nama service, `LIVENESS_SERVICE_URL`, jaringan Docker, dan status healthcheck.

CompreFace 1.2.0 sudah menjadi bagian dari Compose utama. Buat Face Recognition Service melalui UI pada port 8000, salin API key service tersebut ke `.env`, lalu uji enrollment dari halaman pendaftaran biometrik pegawai. Jangan gunakan API key dari service lain tanpa memastikan tipenya sesuai.

## 4. Bangun aplikasi Android Capacitor

`apps/mobile/capacitor.config.ts` menggunakan URL deployment HTTPS. Ganti `https://siakad.example.sch.id` dengan domain SIAKAD yang benar sebelum build. Domain harus dapat diakses dari ponsel dan sertifikat TLS-nya valid.

```bash
cd apps/mobile
npm install
npm run add:android   # hanya jika folder apps/mobile/android belum ada
npm run sync:android
npm run open:android
```

Di Android Studio, build APK/AAB. Pastikan permission lokasi presisi diberikan. Install di perangkat Android nyata, login sebagai guru uji, lalu lakukan pendaftaran wajah dan presensi.

`npm run sync` (semua platform) maupun `npm run sync:android` / `npm run sync:ios` menjalankan build `location-integrity.js` dari source plugin sebelum `cap sync`. Jangan menyalin placeholder `apps/web/public/js/location-integrity.js` ke deployment native. Untuk deployment browser, halaman presensi otomatis memakai Geolocation API browser karena plugin native hanya dipakai di dalam aplikasi Capacitor Android/iOS.

## 4b. Bangun aplikasi iOS/iPadOS Capacitor

Build iOS wajib dilakukan di macOS dengan Xcode 16+ (target minimum iOS 14.0; kamera di web view butuh iOS 14.3+; indikator lokasi palsu butuh iOS 15+). Plugin `LocationIntegrity` versi iOS berada di `apps/mobile/location-integrity-plugin/ios` dan memakai CoreLocation.

```bash
cd apps/mobile
npm install
npm run add:ios       # hanya jika folder apps/mobile/ios belum ada (default CocoaPods)
# atau: npx cap add ios --packagemanager SPM
```

Tambahkan izin berikut ke `apps/mobile/ios/App/App/Info.plist`. Tanpa `NSLocationWhenInUseUsageDescription`, iOS tidak menampilkan dialog izin dan plugin menolak dengan kode `LOCATION_USAGE_DESCRIPTION_MISSING`.

```xml
<key>NSLocationWhenInUseUsageDescription</key>
<string>Lokasi digunakan untuk memastikan presensi dilakukan di area sekolah.</string>
<key>NSCameraUsageDescription</key>
<string>Kamera digunakan untuk verifikasi wajah saat presensi.</string>
```

```bash
npm run sync:ios
npm run open:ios
```

Di Xcode, pilih Team pada *Signing & Capabilities*, lalu build ke iPhone/iPad nyata. Saat pertama kali presensi, izinkan lokasi "Saat Aplikasi Digunakan" dan pastikan **Lokasi Akurat** aktif; tanpa itu plugin menolak dengan kode `LOCATION_PRECISE_REQUIRED`.

## 5. Matriks pengujian fungsional

Gunakan akun guru dan sesi jadwal uji. Jangan menggunakan data biometrik guru tanpa pemberitahuan, dasar pemrosesan, dan persetujuan yang sesuai.

| Uji | Android Capacitor | iOS Capacitor | Desktop/browser | Hasil yang diharapkan |
|---|---|---|---|---|
| Kamera dan izin | Ya | Ya | Ya | Preview tampil, izin ditolak menghasilkan pesan yang jelas |
| Wajah asli terdaftar | Ya | Ya | Ya | Liveness dan face match lulus |
| Wajah guru lain | Ya | Ya | Ya | `FACE_MISMATCH`, event tidak tersimpan |
| Foto cetak / layar HP | Ya | Ya | Ya | Liveness menolak; uji beberapa jenis serangan |
| Belum enrollment | Ya | Ya | Ya | `FACE_NOT_ENROLLED` |
| Di luar radius sekolah | Ya | Ya | Ya | `LOCATION_VALIDATION_FAILED` |
| Akurasi GPS buruk | Ya | Ya | Ya | Ditolak sesuai `max_accuracy_m` |
| Mock location native | Ya (`isMock`) | Ya, iOS 15+ (`isSimulatedBySoftware`) | Tidak berlaku | Native `isMock` true ditolak |
| Lokasi Akurat iOS dimatikan | Tidak berlaku | Ya | Tidak berlaku | Plugin menolak `LOCATION_PRECISE_REQUIRED` dengan instruksi pengaturan |
| iOS 14 (tanpa indikator mock) | Tidak berlaku | Ya | Tidak berlaku | `mock_location=unknown`; lokasi berisiko medium/manual review |
| Browser geolocation | Tidak | Tidak | Ya | Mock location tetap `unknown`; lokasi berisiko medium/manual review |
| Plugin native belum tersinkron | Ya | Ya | Tidak berlaku | Pesan "Plugin pemeriksaan lokasi untuk Android/iOS belum terpasang" |
| Liveness mati / model gagal | Ya | Ya | Ya | Gagal tertutup, tidak ada event diterima |
| CompreFace mati / API key salah | Ya | Ya | Ya | Gagal tertutup, pesan layanan tidak tersedia |
| Check-in → selfie → check-out | Ya | Ya | Ya | Tahapan terkunci dan terbuka sesuai urutan |
| Event duplikat | Ya | Ya | Ya | `ATTENDANCE_EVENT_EXISTS` |
| Review Admin | Ya | Ya | Ya | Event manual review masuk antrean Admin |

Uji serangan harus memakai foto cetak, foto layar, dan video replay yang disiapkan secara terkontrol dengan izin. Jangan menyimpulkan akurasi anti-spoofing hanya dari satu contoh.

## 6. Catatan interpretasi lokasi dan keamanan

- Android plugin melaporkan `Location.isMock()` pada Android 12+ dan `isFromMockProvider()` pada versi sebelumnya. Sinyal ini membantu deteksi mock provider, tetapi tidak membuktikan perangkat tidak di-root atau tidak dimodifikasi.
- iOS plugin melaporkan `CLLocation.sourceInformation.isSimulatedBySoftware` pada iOS 15+ (lokasi simulasi Xcode/alat developer). Pada iOS 14, `nativeMockSignal` bernilai false sehingga dikirim `mock_location=unknown`. Lokasi dari aksesori GPS eksternal ditandai `provider: external_accessory`, bukan sebagai mock. Sinyal ini tidak membuktikan perangkat tidak di-jailbreak; untuk assurance lebih tinggi gunakan App Attest/DeviceCheck dengan validasi di backend.
- Desktop/browser tidak menyediakan API standar untuk mengetahui mock-location provider. Sistem hanya dapat memeriksa geofence, akurasi, dan sinyal yang tersedia; hasilnya diarahkan ke review manual.
- Field `location_source`, `mock_location`, dan koordinat dikirim oleh client. Tanpa verifikasi attestation server-side, nilai dari client tidak boleh diperlakukan sebagai bukti kriptografis. Untuk assurance lebih tinggi, implementasikan Play Integrity API dan validasi token di backend.
- Silent-Face-Anti-Spoofing merupakan model RGB pasif; bukan jaminan untuk semua replay/deepfake. Threshold 0.75 dan similarity 0.82 adalah nilai awal, bukan ambang yang sudah divalidasi untuk kamera sekolah.
- Sebelum produksi, ukur APCER/BPCER/ACER pada berbagai perangkat, pencahayaan, kacamata, sudut wajah, dan variasi pengguna. Sediakan prosedur alternatif/manual yang terdokumentasi.

## 7. Diagnosis jika kamera tampil tetapi proses berhenti

1. Buka DevTools remote Android Chrome (`chrome://inspect`), Safari Web Inspector untuk iOS (menu Develop di Mac), atau DevTools browser desktop, lalu periksa Network/Console.
2. Pastikan klik **Ambil Foto & Verifikasi** dilakukan setelah preview kamera siap.
3. Periksa `docker compose ps` dan log `identity-service` serta `liveness-service`.
4. Pastikan `/health` liveness menghasilkan `model_loaded: true`.
5. Pastikan `COMPREFACE_URL`, `COMPREFACE_API_KEY`, `LIVENESS_SERVICE_URL`, dan `LIVENESS_API_KEY` tersedia di container backend.
6. Periksa response API `POST /api/teacher-attendance/:sessionId/event`; gunakan `error.code` untuk menentukan tahap yang gagal.
7. Pastikan titik koordinat sekolah dan radius geofence telah disimpan oleh Admin.

Jangan menonaktifkan fail-closed liveness atau face match untuk mengatasi error konektivitas.
