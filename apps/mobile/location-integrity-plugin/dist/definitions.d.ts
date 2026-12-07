export interface LocationIntegrityResult {
  latitude: number;
  longitude: number;
  accuracy_m: number;
  /** Android: gps/network/last_known. iOS: core_location atau external_accessory. */
  provider: string;
  /** Epoch milidetik. */
  timestamp: number;
  /** Android: Location.isMock()/isFromMockProvider(). iOS 15+: sourceInformation.isSimulatedBySoftware. */
  isMock: boolean;
  /** false bila OS tidak menyediakan indikator lokasi palsu (mis. iOS < 15); frontend lalu mengirim mock_location=unknown. */
  nativeMockSignal: boolean;
  /** Hanya Android: lokasi network provider terakhir untuk deteksi konflik GNSS/jaringan. */
  networkLatitude?: number;
  networkLongitude?: number;
  networkAccuracy?: number;
  networkTimestamp?: number;
}
/** Diimplementasikan secara native untuk Android dan iOS; tidak ada implementasi web. */
export interface LocationIntegrityPlugin { getCurrentLocation(): Promise<LocationIntegrityResult>; }
export declare const LocationIntegrity: LocationIntegrityPlugin;
