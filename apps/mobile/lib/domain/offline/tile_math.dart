import 'dart:math' as math;

import '../models/offline_map.dart';

// Hitungan tile peta (skema "slippy map" XYZ). Rumusnya sama dengan
// Squad-1/sprint-7/offline-map/src/offline/tile-math.js supaya rencana tile
// di aplikasi dan di server konsisten.

const double maxMercatorLat = 85.0511287798066;
const double _kmPerDegLat = 110.574;
const double _kmPerDegLonEquator = 111.32;
const int tileSize = 256;

double _clamp(double v, double min, double max) => math.min(max, math.max(min, v));
double _round6(double v) => (v * 1e6).roundToDouble() / 1e6;

/// Posisi pecahan di grid tile pada zoom [z]. Bagian bulat = nomor tile,
/// bagian desimal = posisi di dalam tile (0..1). y = 0 adalah baris paling utara.
({double x, double y}) lonLatToTile(double lon, double lat, int z) {
  final n = math.pow(2, z).toDouble();
  final rad = _clamp(lat, -maxMercatorLat, maxMercatorLat) * math.pi / 180;
  final x = ((lon + 180) / 360) * n;
  final y = (1 - math.log(math.tan(rad) + 1 / math.cos(rad)) / math.pi) / 2 * n;
  return (x: _clamp(x, 0, n), y: _clamp(y, 0, n));
}

int lonToTileX(double lon, int z) {
  final n = math.pow(2, z).toInt();
  return lonLatToTile(lon, 0, z).x.floor().clamp(0, n - 1);
}

int latToTileY(double lat, int z) {
  final n = math.pow(2, z).toInt();
  return lonLatToTile(0, lat, z).y.floor().clamp(0, n - 1);
}

/// Mengisi `{z}`, `{x}`, `{y}` pada template alamat tile.
String tileUrl(String template, int z, int x, int y) => template
    .replaceAll('{z}', '$z')
    .replaceAll('{x}', '$x')
    .replaceAll('{y}', '$y');

/// Memperlebar kotak wilayah sejauh [paddingKm] ke semua arah.
GeoBox padBox(GeoBox box, double paddingKm) {
  final refLat = math.max(box.south.abs(), box.north.abs());
  final dLat = paddingKm / _kmPerDegLat;
  final dLon = paddingKm / (_kmPerDegLonEquator * math.cos(refLat * math.pi / 180));
  return GeoBox(
    west: _clamp(_round6(box.west - dLon), -180, 180),
    south: _clamp(_round6(box.south - dLat), -maxMercatorLat, maxMercatorLat),
    east: _clamp(_round6(box.east + dLon), -180, 180),
    north: _clamp(_round6(box.north + dLat), -maxMercatorLat, maxMercatorLat),
  );
}

/// Tile apa saja yang menutupi [box] untuk setiap zoom zoomMin..zoomMax.
List<TileLevel> planTiles(GeoBox box, int zoomMin, int zoomMax) => [
      for (var z = zoomMin; z <= zoomMax; z++)
        TileLevel(
          z: z,
          xMin: lonToTileX(box.west, z),
          xMax: lonToTileX(box.east, z),
          yMin: latToTileY(box.north, z),
          yMax: latToTileY(box.south, z),
        ),
    ];

/// Semua koordinat tile di [levels], zoom kecil lebih dulu.
Iterable<({int z, int x, int y})> allTiles(List<TileLevel> levels) sync* {
  for (final l in levels) {
    for (var x = l.xMin; x <= l.xMax; x++) {
      for (var y = l.yMin; y <= l.yMax; y++) {
        yield (z: l.z, x: x, y: y);
      }
    }
  }
}
