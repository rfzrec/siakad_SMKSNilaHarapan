import Foundation
import Capacitor
import CoreLocation

/// Implementasi iOS untuk plugin Capacitor `LocationIntegrity`.
///
/// Kontrak hasil sama dengan versi Android (`getCurrentLocation()` mengembalikan
/// `latitude`, `longitude`, `accuracy_m`, `provider`, `timestamp`, `isMock`,
/// `nativeMockSignal`) sehingga halaman presensi tidak perlu membedakan platform.
///
/// Indikator lokasi palsu memakai `CLLocation.sourceInformation` (iOS 15+):
/// `isSimulatedBySoftware` bernilai true bila lokasi disimulasikan (mis. Xcode,
/// alat developer, atau aplikasi pemalsu lokasi berbasis developer mode). Pada iOS
/// yang tidak menyediakan informasi tersebut, `nativeMockSignal` bernilai false dan
/// frontend mengirim `mock_location=unknown` ke server.
@objc(LocationIntegrityPlugin)
public class LocationIntegrityPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "LocationIntegrityPlugin"
    public let jsName = "LocationIntegrity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getCurrentLocation", returnType: CAPPluginReturnPromise)
    ]

    /// Lokasi lebih tua dari batas ini ditolak (sama dengan plugin Android).
    private static let maxLocationAgeSeconds: TimeInterval = 120
    /// Batas waktu satu kali pengambilan lokasi setelah izin diberikan.
    private static let requestTimeoutSeconds: TimeInterval = 20

    private var locationManager: CLLocationManager?
    private var pendingCalls: [CAPPluginCall] = []
    private var awaitingAuthorization = false
    private var isRequesting = false
    private var timeoutWorkItem: DispatchWorkItem?

    @objc func getCurrentLocation(_ call: CAPPluginCall) {
        guard Bundle.main.object(forInfoDictionaryKey: "NSLocationWhenInUseUsageDescription") != nil else {
            call.reject(
                "Konfigurasi iOS belum lengkap: tambahkan NSLocationWhenInUseUsageDescription pada Info.plist aplikasi.",
                "LOCATION_USAGE_DESCRIPTION_MISSING"
            )
            return
        }

        // locationServicesEnabled() dapat memblokir UI bila dipanggil di main thread.
        DispatchQueue.global(qos: .userInitiated).async {
            let servicesEnabled = CLLocationManager.locationServicesEnabled()
            DispatchQueue.main.async {
                guard servicesEnabled else {
                    call.reject(
                        "Layanan Lokasi iOS dimatikan. Aktifkan di Pengaturan > Privasi & Keamanan > Layanan Lokasi, lalu coba lagi.",
                        "LOCATION_SERVICES_DISABLED"
                    )
                    return
                }
                self.pendingCalls.append(call)
                self.processPendingCalls()
            }
        }
    }

    // MARK: - Alur izin dan permintaan lokasi (selalu di main thread)

    private func obtainManager() -> CLLocationManager {
        if let existing = locationManager {
            return existing
        }
        let manager = CLLocationManager()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.distanceFilter = kCLDistanceFilterNone
        locationManager = manager
        return manager
    }

    private func processPendingCalls() {
        guard !pendingCalls.isEmpty else { return }
        let manager = obtainManager()

        switch manager.authorizationStatus {
        case .notDetermined:
            // Tidak memakai timeout di sini: pengguna mungkin perlu waktu membaca dialog izin.
            guard !awaitingAuthorization else { return }
            awaitingAuthorization = true
            manager.requestWhenInUseAuthorization()
        case .restricted, .denied:
            rejectAll(
                "Izin lokasi untuk aplikasi ini ditolak. Buka Pengaturan > SIAKAD Nila Harapan > Lokasi, pilih \"Saat Aplikasi Digunakan\", lalu aktifkan Lokasi Akurat.",
                code: "LOCATION_PERMISSION_DENIED"
            )
        case .authorizedAlways, .authorizedWhenInUse:
            requestFreshLocation(manager)
        @unknown default:
            rejectAll("Status izin lokasi iOS tidak dikenali. Periksa pengaturan lokasi aplikasi.", code: "LOCATION_PERMISSION_UNKNOWN")
        }
    }

    private func requestFreshLocation(_ manager: CLLocationManager) {
        if manager.accuracyAuthorization == .reducedAccuracy {
            rejectAll(
                "Lokasi Akurat dimatikan untuk aplikasi ini sehingga geofence sekolah tidak dapat diperiksa. Aktifkan di Pengaturan > SIAKAD Nila Harapan > Lokasi > Lokasi Akurat.",
                code: "LOCATION_PRECISE_REQUIRED"
            )
            return
        }
        guard !isRequesting else { return }
        isRequesting = true
        armTimeout()
        manager.requestLocation()
    }

    private func armTimeout() {
        timeoutWorkItem?.cancel()
        let item = DispatchWorkItem { [weak self] in
            guard let self = self, self.isRequesting else { return }
            self.finishRequest()
            self.locationManager?.stopUpdatingLocation()
            self.rejectAll(
                "Waktu pengambilan lokasi habis. Pastikan GPS aktif dan sinyal memadai, lalu coba lagi.",
                code: "LOCATION_TIMEOUT"
            )
        }
        timeoutWorkItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.requestTimeoutSeconds, execute: item)
    }

    private func finishRequest() {
        isRequesting = false
        timeoutWorkItem?.cancel()
        timeoutWorkItem = nil
    }

    // MARK: - CLLocationManagerDelegate

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        // Callback ini juga dipanggil saat manager dibuat; abaikan bila tidak sedang menunggu izin.
        guard awaitingAuthorization, manager.authorizationStatus != .notDetermined else { return }
        awaitingAuthorization = false
        processPendingCalls()
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard isRequesting, let location = locations.last else { return }
        finishRequest()
        resolveAll(with: location)
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard isRequesting else { return }
        finishRequest()

        let clError = error as? CLError
        switch clError?.code {
        case .denied?:
            rejectAll(
                "Izin lokasi ditolak. Izinkan akses lokasi presisi untuk presensi melalui Pengaturan iOS.",
                code: "LOCATION_PERMISSION_DENIED",
                error: error
            )
        case .locationUnknown?:
            rejectAll(
                "Lokasi perangkat belum dapat ditentukan. Pastikan GPS aktif dan sinyal memadai, lalu coba lagi.",
                code: "LOCATION_UNAVAILABLE",
                error: error
            )
        default:
            rejectAll("Gagal memperoleh lokasi perangkat: \(error.localizedDescription)", code: "LOCATION_ERROR", error: error)
        }
    }

    // MARK: - Hasil

    private func resolveAll(with location: CLLocation) {
        if Date().timeIntervalSince(location.timestamp) > Self.maxLocationAgeSeconds {
            rejectAll("Lokasi yang diterima sudah kedaluwarsa. Aktifkan lokasi dan coba kembali.", code: "LOCATION_STALE")
            return
        }
        if location.horizontalAccuracy < 0 {
            rejectAll("Akurasi lokasi tidak valid. Coba lagi di area dengan sinyal GPS yang lebih baik.", code: "LOCATION_INVALID_ACCURACY")
            return
        }

        var result: [String: Any] = [
            "latitude": location.coordinate.latitude,
            "longitude": location.coordinate.longitude,
            "accuracy_m": location.horizontalAccuracy,
            "provider": "core_location",
            "timestamp": location.timestamp.timeIntervalSince1970 * 1000,
            "isMock": false,
            "nativeMockSignal": false
        ]

        if #available(iOS 15.0, *), let source = location.sourceInformation {
            result["isMock"] = source.isSimulatedBySoftware
            result["nativeMockSignal"] = true
            if source.isProducedByAccessory {
                // Lokasi dari aksesori eksternal (mis. GPS Bluetooth) tetap diterima, tetapi ditandai untuk audit.
                result["provider"] = "external_accessory"
            }
        }

        let calls = pendingCalls
        pendingCalls.removeAll()
        calls.forEach { $0.resolve(result) }
    }

    private func rejectAll(_ message: String, code: String, error: Error? = nil) {
        let calls = pendingCalls
        pendingCalls.removeAll()
        calls.forEach { $0.reject(message, code, error) }
    }
}
