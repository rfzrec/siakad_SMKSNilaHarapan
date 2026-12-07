# Mobile wrapper (Capacitor: Android & iOS)

The existing SIAKAD frontend remains the web UI. This folder adds Android and iOS shells plus a native `LocationIntegrity` Capacitor plugin with one shared JavaScript contract:

| Platform | Implementation | Mock-location signal |
|---|---|---|
| Android | `location-integrity-plugin/android` (Java, `LocationManager`) | `Location.isMock()` (Android 12+) / `isFromMockProvider()` |
| iOS / iPadOS | `location-integrity-plugin/ios` (Swift, `CoreLocation`) | `CLLocation.sourceInformation.isSimulatedBySoftware` (iOS 15+) |
| Browser (desktop/mobile web) | none: the attendance page uses the browser Geolocation API | not available, sent as `mock_location=unknown` |

The attendance page uses the native plugin only when it runs inside the Capacitor shell (`Capacitor.getPlatform()` is `android` or `ios`). In a normal browser it always uses browser GPS, so the error `"LocationIntegrity" plugin is not implemented on web` no longer appears.

## Shared setup
1. Install Node.js 20+.
2. From this folder run `npm install` and wait until it completes successfully. (`typescript` is a dev dependency because the Capacitor CLI needs it to read `capacitor.config.ts`.)
3. Edit `capacitor.config.ts`: replace `https://siakad.example.sch.id` with the real HTTPS SIAKAD domain. The wrapper loads the deployed site on the same origin so the existing session cookie and CSRF workflow remains valid. The example URL is a placeholder: replace it with the school production HTTPS URL before building the APK/IPA.
4. `npm run sync` builds `apps/web/public/js/location-integrity.js` and then runs `cap sync` for every platform that has been added. Use `npm run sync:android` or `npm run sync:ios` to sync one platform.

## Android
1. Install Android Studio / Android SDK.
2. Run `npm run add:android` once, then `npm run sync:android`. Verify the generated bridge file is no longer the placeholder and Capacitor has linked the local `@nila-harapan/location-integrity` plugin.
3. If Capacitor does not auto-link the local plugin, add its Android module to `android/settings.gradle`, add `implementation project(':location-integrity-plugin')` to the app dependencies, and register `LocationIntegrityPlugin` in `MainActivity` with `registerPlugin(LocationIntegrityPlugin.class)`.
4. Build the APK from Android Studio (`npm run open:android`). The Android app must use HTTPS and request camera/location permissions at runtime.

## iOS / iPadOS
iOS builds require macOS with Xcode 16+ (Capacitor 7, minimum deployment target iOS 14.0). Camera access inside the web view requires iOS 14.3+; the mock-location signal requires iOS 15+.

1. On the Mac, run `npm install`, then `npm run add:ios` once.
   - Default: CocoaPods (install with `sudo gem install cocoapods` or Homebrew). Capacitor writes `pod 'NilaHarapanLocationIntegrity', :path => '../../location-integrity-plugin'` into `ios/App/Podfile`.
   - Alternative: Swift Package Manager with `npx cap add ios --packagemanager SPM`. Capacitor adds the `NilaHarapanLocationIntegrity` package to `ios/App/CapApp-SPM/Package.swift`.
2. Add these keys to `ios/App/App/Info.plist` (without them iOS never shows the permission dialog, and the plugin rejects with `LOCATION_USAGE_DESCRIPTION_MISSING`):
   ```xml
   <key>NSLocationWhenInUseUsageDescription</key>
   <string>Lokasi digunakan untuk memastikan presensi dilakukan di area sekolah.</string>
   <key>NSCameraUsageDescription</key>
   <string>Kamera digunakan untuk verifikasi wajah saat presensi.</string>
   ```
3. Run `npm run sync:ios`, then `npm run open:ios`. In Xcode, select a Team under *Signing & Capabilities* (the bundle identifier comes from `appId`), then build to a real iPhone/iPad. The Simulator works for UI checks, but its simulated locations are expected to be flagged as `isMock: true`, so test real attendance on a physical device.
4. On first use, allow location access ("While Using the App") and keep **Precise Location** on. With reduced accuracy the plugin rejects with `LOCATION_PRECISE_REQUIRED` because the school geofence cannot be checked.

## Security limitations
- Android: `Location.isMock()` is a useful signal, not cryptographic proof. A modified/rooted device or repackaged client can tamper with JavaScript/plugin output. For stronger assurance, add Play Integrity token verification on the backend and correlate it with server-side session nonces.
- iOS: `isSimulatedBySoftware` detects locations simulated through Xcode/developer tooling and most developer-mode spoofing tools. It does not detect a jailbroken device that patches CoreLocation, and locations from an external GPS accessory are reported with `provider: "external_accessory"` rather than flagged as mock. For stronger assurance, add App Attest / DeviceCheck verification on the backend.
- The current API records the source and signal for audit; do not claim it defeats every Fake GPS technique.

## Runtime verification
- Open the native app and confirm `window.Capacitor.getPlatform()` returns `android` or `ios`, `window.Capacitor.isPluginAvailable('LocationIntegrity')` returns `true`, and `window.Capacitor.Plugins.LocationIntegrity.getCurrentLocation` exists. Use Chrome remote debugging (`chrome://inspect`) for Android and Safari Web Inspector (Develop menu) for iOS.
- Confirm the location response contains `latitude`, `longitude`, `accuracy_m`, `isMock`, and `nativeMockSignal`. `nativeMockSignal` is `true` on Android and on iOS 15+; when it is `false`, the page sends `mock_location=unknown`.
- If the app is native but the plugin is missing, the attendance page shows a platform-specific setup error (Android or iOS) instead of silently falling back to browser GPS.
- Browser deployments intentionally use browser GPS and mark mock-location as `unknown`; this is not equivalent to native mock-location detection.
