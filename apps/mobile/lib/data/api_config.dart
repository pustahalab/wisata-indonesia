import 'offline/offline_store.dart';
import 'offline/offline_store_factory.dart';
import 'offline/tile_downloader.dart';
import 'repositories/http_offline_map_api.dart';
import 'repositories/http_trip_api.dart';
import 'repositories/mock_offline_map_api.dart';
import 'repositories/mock_trip_api.dart';
import 'repositories/offline_map_api.dart';
import 'repositories/tile_fetchers.dart';
import 'repositories/trip_api.dart';

/// Satu-satunya tempat untuk mengatur alamat server dan memilih data tiruan.
///
/// Mode bawaan: data tiruan (`MockTripApi`), supaya demo dan widget test
/// berjalan tanpa server. Untuk memakai server asli:
///
///     flutter run --dart-define=USE_MOCK=false
///
/// Emulator Android tidak bisa memakai `localhost` untuk menjangkau komputer,
/// pakai alamat khusus:
///
///     flutter run --dart-define=USE_MOCK=false --dart-define=API_HOST=10.0.2.2
///
/// HP fisik: isi `API_HOST` dengan IP komputer di jaringan yang sama.
class ApiConfig {
  const ApiConfig._();

  static const bool useMock = bool.fromEnvironment('USE_MOCK', defaultValue: true);
  static const String host =
      String.fromEnvironment('API_HOST', defaultValue: 'localhost');

  /// Tiga server terpisah (belum digabung jadi satu).
  static const int nearbyPort = 3000; // /destinations/nearby (Sprint 2)
  static const int searchPort = 3100; // /destinations/search (Sprint 4)
  static const int proximityPort = 3200; // /destinations/{id}/proximity (#21)
  static const int offlineMapPort = 3300; // /offline-maps/... (Sprint 7)

  static String get nearbyUrl => 'http://$host:$nearbyPort';
  static String get searchUrl => 'http://$host:$searchPort';
  static String get proximityUrl => 'http://$host:$proximityPort';
  static String get offlineMapUrl => 'http://$host:$offlineMapPort';

  /// Membuat klien API sesuai konfigurasi di atas.
  static TripApi create() => useMock
      ? MockTripApi()
      : HttpTripApi(
          baseUrl: nearbyUrl,
          searchBaseUrl: searchUrl,
          proximityBaseUrl: proximityUrl,
        );

  /// Klien API paket peta offline (Sprint 7).
  static OfflineMapApi createOfflineMapApi() => useMock
      ? MockOfflineMapApi()
      : HttpOfflineMapApi(baseUrl: offlineMapUrl);

  /// Pengunduh tile. Mode demo tidak memanggil jaringan.
  static TileFetcher createTileFetcher() =>
      useMock ? mockTileFetcher() : httpTileFetcher();

  /// Tempat paket peta disimpan. Mode demo memakai memori supaya tidak
  /// meninggalkan berkas; mode server asli memakai penyimpanan HP.
  static Future<OfflineStore> openOfflineStore() async =>
      useMock ? MemoryOfflineStore() : openDeviceOfflineStore();
}
