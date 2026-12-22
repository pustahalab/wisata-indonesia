import '../../domain/models/offline_map.dart';

class OfflineMapApiException implements Exception {
  final String code;
  final String message;
  const OfflineMapApiException(this.code, this.message);

  @override
  String toString() => 'OfflineMapApiException($code): $message';
}

/// API paket peta offline (Squad 1 Sprint 7, server di
/// `Squad-1/sprint-7/offline-map`).
abstract class OfflineMapApi {
  /// GET /api/v1/offline-maps/regions
  Future<List<OfflineRegion>> regions();

  /// GET /api/v1/offline-maps/regions/{id}/manifest
  Future<OfflineManifest> manifest(int regencyId);

  /// GET /api/v1/offline-maps/regions/{id}/destinations (GeoJSON)
  Future<List<OfflinePin>> pins(int regencyId);
}
