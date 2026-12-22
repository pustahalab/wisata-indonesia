import 'json_helpers.dart';

/// Kotak wilayah dalam derajat (barat, selatan, timur, utara).
class GeoBox {
  final double west;
  final double south;
  final double east;
  final double north;

  const GeoBox({
    required this.west,
    required this.south,
    required this.east,
    required this.north,
  });

  factory GeoBox.fromJson(Map<String, dynamic> j) => GeoBox(
        west: asDouble(j['west']),
        south: asDouble(j['south']),
        east: asDouble(j['east']),
        north: asDouble(j['north']),
      );

  Map<String, dynamic> toJson() =>
      {'west': west, 'south': south, 'east': east, 'north': north};
}

/// Satu kabupaten/kota yang paket petanya bisa diunduh
/// (GET /api/v1/offline-maps/regions).
class OfflineRegion {
  final int regencyId;
  final String name;
  final String? provinceName;
  final int destinationCount;
  final GeoBox bbox;

  /// Waktu pembaruan terakhir destinasi di wilayah ini (teks ISO dari server).
  final String? lastUpdated;

  const OfflineRegion({
    required this.regencyId,
    required this.name,
    this.provinceName,
    required this.destinationCount,
    required this.bbox,
    this.lastUpdated,
  });

  factory OfflineRegion.fromJson(Map<String, dynamic> j) => OfflineRegion(
        regencyId: asInt(j['regency_id']),
        name: j['name'] as String,
        provinceName: j['province_name'] as String?,
        destinationCount: asInt(j['destination_count']),
        bbox: GeoBox.fromJson(j['bbox'] as Map<String, dynamic>),
        lastUpdated: j['last_updated'] as String?,
      );
}

/// Rentang tile satu level zoom: kolom x_min..x_max dan baris y_min..y_max.
class TileLevel {
  final int z;
  final int xMin;
  final int xMax;
  final int yMin;
  final int yMax;

  const TileLevel({
    required this.z,
    required this.xMin,
    required this.xMax,
    required this.yMin,
    required this.yMax,
  });

  int get columns => xMax - xMin + 1;
  int get rows => yMax - yMin + 1;
  int get count => columns * rows;

  factory TileLevel.fromJson(Map<String, dynamic> j) => TileLevel(
        z: asInt(j['z']),
        xMin: asInt(j['x_min']),
        xMax: asInt(j['x_max']),
        yMin: asInt(j['y_min']),
        yMax: asInt(j['y_max']),
      );

  Map<String, dynamic> toJson() =>
      {'z': z, 'x_min': xMin, 'x_max': xMax, 'y_min': yMin, 'y_max': yMax};
}

/// "Daftar belanja" satu wilayah
/// (GET /api/v1/offline-maps/regions/{id}/manifest).
class OfflineManifest {
  final int regencyId;
  final String name;
  final String? provinceName;
  final int destinationCount;
  final String version;
  final GeoBox bbox;
  final int zoomMin;
  final int zoomMax;
  final List<TileLevel> levels;
  final int totalTiles;
  final int estimatedBytes;
  final String urlTemplate;

  const OfflineManifest({
    required this.regencyId,
    required this.name,
    this.provinceName,
    required this.destinationCount,
    required this.version,
    required this.bbox,
    required this.zoomMin,
    required this.zoomMax,
    required this.levels,
    required this.totalTiles,
    required this.estimatedBytes,
    required this.urlTemplate,
  });

  /// [j] adalah isi `data` dari respons server.
  factory OfflineManifest.fromJson(Map<String, dynamic> j) {
    final region = j['region'] as Map<String, dynamic>;
    final tiles = j['tiles'] as Map<String, dynamic>;
    return OfflineManifest(
      regencyId: asInt(region['regency_id']),
      name: region['name'] as String,
      provinceName: region['province_name'] as String?,
      destinationCount: asInt(region['destination_count']),
      version: j['version'] as String,
      bbox: GeoBox.fromJson(j['bbox'] as Map<String, dynamic>),
      zoomMin: asInt(tiles['zoom_min']),
      zoomMax: asInt(tiles['zoom_max']),
      levels: (tiles['levels'] as List)
          .map((e) => TileLevel.fromJson(e as Map<String, dynamic>))
          .toList(),
      totalTiles: asInt(tiles['total_tiles']),
      estimatedBytes: asInt(tiles['estimated_bytes']),
      urlTemplate: tiles['url_template'] as String,
    );
  }
}

/// Pin destinasi yang ikut disimpan di HP supaya tetap tampil tanpa sinyal.
class OfflinePin {
  final String id;
  final String name;
  final String? category;
  final String? address;
  final double latitude;
  final double longitude;

  const OfflinePin({
    required this.id,
    required this.name,
    this.category,
    this.address,
    required this.latitude,
    required this.longitude,
  });

  /// Satu `feature` dari GeoJSON server. Urutan koordinat GeoJSON: [bujur, lintang].
  factory OfflinePin.fromFeature(Map<String, dynamic> f) {
    final coords = (f['geometry'] as Map<String, dynamic>)['coordinates'] as List;
    final p = f['properties'] as Map<String, dynamic>;
    return OfflinePin(
      id: p['id'].toString(),
      name: p['name'] as String,
      category: p['category'] as String?,
      address: p['address'] as String?,
      longitude: asDouble(coords[0]),
      latitude: asDouble(coords[1]),
    );
  }

  factory OfflinePin.fromJson(Map<String, dynamic> j) => OfflinePin(
        id: j['id'] as String,
        name: j['name'] as String,
        category: j['category'] as String?,
        address: j['address'] as String?,
        latitude: asDouble(j['latitude']),
        longitude: asDouble(j['longitude']),
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'category': category,
        'address': address,
        'latitude': latitude,
        'longitude': longitude,
      };
}

/// Paket peta yang SUDAH selesai diunduh dan tersimpan di HP.
/// Hanya dibuat setelah semua tile berhasil disimpan.
class OfflinePackage {
  final int regencyId;
  final String name;
  final String? provinceName;
  final String version;
  final GeoBox bbox;
  final int zoomMin;
  final int zoomMax;
  final List<TileLevel> levels;
  final int tileCount;
  final int bytes;
  final DateTime downloadedAt;

  /// Data wilayah saat diunduh, dipakai untuk mengenali paket yang sudah usang.
  final int destinationCount;
  final String? regionLastUpdated;
  final List<OfflinePin> pins;

  const OfflinePackage({
    required this.regencyId,
    required this.name,
    this.provinceName,
    required this.version,
    required this.bbox,
    required this.zoomMin,
    required this.zoomMax,
    required this.levels,
    required this.tileCount,
    required this.bytes,
    required this.downloadedAt,
    required this.destinationCount,
    this.regionLastUpdated,
    this.pins = const [],
  });

  factory OfflinePackage.fromJson(Map<String, dynamic> j) => OfflinePackage(
        regencyId: asInt(j['regency_id']),
        name: j['name'] as String,
        provinceName: j['province_name'] as String?,
        version: j['version'] as String,
        bbox: GeoBox.fromJson(j['bbox'] as Map<String, dynamic>),
        zoomMin: asInt(j['zoom_min']),
        zoomMax: asInt(j['zoom_max']),
        levels: (j['levels'] as List)
            .map((e) => TileLevel.fromJson(e as Map<String, dynamic>))
            .toList(),
        tileCount: asInt(j['tile_count']),
        bytes: asInt(j['bytes']),
        downloadedAt: DateTime.parse(j['downloaded_at'] as String),
        destinationCount: asInt(j['destination_count']),
        regionLastUpdated: j['region_last_updated'] as String?,
        pins: (j['pins'] as List? ?? const [])
            .map((e) => OfflinePin.fromJson(e as Map<String, dynamic>))
            .toList(),
      );

  Map<String, dynamic> toJson() => {
        'regency_id': regencyId,
        'name': name,
        'province_name': provinceName,
        'version': version,
        'bbox': bbox.toJson(),
        'zoom_min': zoomMin,
        'zoom_max': zoomMax,
        'levels': levels.map((e) => e.toJson()).toList(),
        'tile_count': tileCount,
        'bytes': bytes,
        'downloaded_at': downloadedAt.toUtc().toIso8601String(),
        'destination_count': destinationCount,
        'region_last_updated': regionLastUpdated,
        'pins': pins.map((e) => e.toJson()).toList(),
      };
}

enum OfflineStatus { notDownloaded, downloading, downloaded, updateAvailable }
