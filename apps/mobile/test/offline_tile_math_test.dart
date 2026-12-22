import 'package:flutter_test/flutter_test.dart';
import 'package:nusantarago_mobile/domain/models/offline_map.dart';
import 'package:nusantarago_mobile/domain/offline/tile_math.dart';

// Angka acuan diambil dari server Sprint 7 dengan data demo yang sama
// (respons manifest Kab. Manggarai Barat: 311 tile, zoom 10-14, padding 2 km).
const manggaraiBarat =
    GeoBox(west: 119.49, south: -8.65, east: 119.8877, north: -8.4967);
const sumbaBaratDaya =
    GeoBox(west: 119.055, south: -9.602, east: 119.055, north: -9.602);

int total(List<TileLevel> levels) => levels.fold(0, (s, l) => s + l.count);

void main() {
  test('padBox sama dengan hitungan server', () {
    final b = padBox(manggaraiBarat, 2);
    expect(b.west, 119.471827);
    expect(b.south, -8.668087);
    expect(b.east, 119.905873);
    expect(b.north, -8.478613);
  });

  test('planTiles Manggarai Barat: 311 tile, sama dengan server', () {
    final levels = planTiles(padBox(manggaraiBarat, 2), 10, 14);
    expect(levels.map((l) => l.count).toList(), [3, 8, 24, 66, 210]);
    expect(total(levels), 311);
    expect(levels.first.xMin, 851);
    expect(levels.first.xMax, 853);
    expect(levels.first.yMin, 536);
    expect(levels.last.xMin, 13629);
    expect(levels.last.xMax, 13649);
    expect(levels.last.yMin, 8579);
    expect(levels.last.yMax, 8588);
  });

  test('wilayah satu titik tetap menghasilkan tile', () {
    final levels = planTiles(padBox(sumbaBaratDaya, 2), 10, 14);
    expect(total(levels), 11);
    for (final l in levels) {
      expect(l.count >= 1, true);
    }
  });

  test('titik (0,0) di zoom 1 jatuh di sudut tile (1,1)', () {
    final p = lonLatToTile(0, 0, 1);
    expect(p.x, 1.0);
    expect(p.y, 1.0);
  });

  test('utara punya y lebih kecil dari selatan', () {
    expect(lonLatToTile(110, -6, 10).y < lonLatToTile(110, -9, 10).y, true);
  });

  test('allTiles menghasilkan semua tile dan tileUrl mengisi templat', () {
    final levels = planTiles(padBox(manggaraiBarat, 2), 10, 14);
    expect(allTiles(levels).length, 311);
    expect(allTiles(levels).first, (z: 10, x: 851, y: 536));
    expect(tileUrl('https://t.example/{z}/{x}/{y}.png', 12, 3407, 2144),
        'https://t.example/12/3407/2144.png');
  });
}
