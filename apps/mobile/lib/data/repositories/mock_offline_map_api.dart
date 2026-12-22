import '../../domain/models/offline_map.dart';
import '../../domain/offline/tile_math.dart';
import 'offline_map_api.dart';

/// Data tiruan yang meniru isi data demo server (`sql/02_seed_offline_demo.sql`),
/// supaya layar dan test jalan tanpa server.
class MockOfflineMapApi implements OfflineMapApi {
  MockOfflineMapApi({this.lastUpdated = '2026-12-14T05:09:01.446Z'});

  /// Ubah nilai ini untuk meniru data destinasi yang berubah di server.
  String lastUpdated;

  static const _urlTemplate = 'https://tiles.example.com/{z}/{x}/{y}.png';
  static const _avgTileBytes = 20000;

  static const _manggaraiBarat = OfflineRegion(
    regencyId: 5315,
    name: 'Kabupaten Manggarai Barat',
    provinceName: 'Nusa Tenggara Timur',
    destinationCount: 4,
    bbox: GeoBox(west: 119.49, south: -8.65, east: 119.8877, north: -8.4967),
  );
  static const _sumbaBaratDaya = OfflineRegion(
    regencyId: 5317,
    name: 'Kabupaten Sumba Barat Daya',
    provinceName: 'Nusa Tenggara Timur',
    destinationCount: 1,
    bbox: GeoBox(west: 119.055, south: -9.602, east: 119.055, north: -9.602),
  );

  static const _pins = <int, List<OfflinePin>>{
    5315: [
      OfflinePin(id: 'mock-1', name: 'Labuan Bajo', category: 'Wisata Alam',
          address: 'Labuan Bajo, Komodo', latitude: -8.4967, longitude: 119.8877),
      OfflinePin(id: 'mock-2', name: 'Pulau Kanawa', category: 'Wisata Alam',
          address: 'Kepulauan Komodo', latitude: -8.52, longitude: 119.76),
      OfflinePin(id: 'mock-3', name: 'Pulau Komodo', category: 'Wisata Alam',
          address: 'Taman Nasional Komodo', latitude: -8.55, longitude: 119.49),
      OfflinePin(id: 'mock-4', name: 'Pulau Padar', category: 'Wisata Alam',
          latitude: -8.65, longitude: 119.583),
    ],
    5317: [
      OfflinePin(id: 'mock-5', name: 'Pantai Mandorak', category: 'Wisata Alam',
          address: 'Kodi Bangedo, Sumba Barat Daya',
          latitude: -9.602, longitude: 119.055),
    ],
  };

  List<OfflineRegion> get _regions => [
        for (final r in const [_manggaraiBarat, _sumbaBaratDaya])
          OfflineRegion(
            regencyId: r.regencyId,
            name: r.name,
            provinceName: r.provinceName,
            destinationCount: r.destinationCount,
            bbox: r.bbox,
            lastUpdated: lastUpdated,
          ),
      ];

  @override
  Future<List<OfflineRegion>> regions() async => _regions;

  @override
  Future<OfflineManifest> manifest(int regencyId) async {
    final region = _regions.firstWhere(
      (r) => r.regencyId == regencyId,
      orElse: () => throw const OfflineMapApiException(
          'NOT_FOUND', 'Wilayah tidak ada atau belum punya destinasi approved'),
    );
    final box = padBox(region.bbox, 2);
    final levels = planTiles(box, 10, 14);
    final total = levels.fold<int>(0, (s, l) => s + l.count);
    return OfflineManifest(
      regencyId: region.regencyId,
      name: region.name,
      provinceName: region.provinceName,
      destinationCount: region.destinationCount,
      version: 'mock-$lastUpdated',
      bbox: box,
      zoomMin: 10,
      zoomMax: 14,
      levels: levels,
      totalTiles: total,
      estimatedBytes: total * _avgTileBytes,
      urlTemplate: _urlTemplate,
    );
  }

  @override
  Future<List<OfflinePin>> pins(int regencyId) async => _pins[regencyId] ?? const [];
}
