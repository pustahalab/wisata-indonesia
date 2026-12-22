import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:nusantarago_mobile/data/offline/file_offline_store.dart';
import 'package:nusantarago_mobile/data/offline/offline_store.dart';
import 'package:nusantarago_mobile/domain/models/offline_map.dart';

OfflinePackage pkg(int id, String name) => OfflinePackage(
      regencyId: id,
      name: name,
      provinceName: 'Nusa Tenggara Timur',
      version: 'v1',
      bbox: const GeoBox(west: 119.4, south: -8.7, east: 119.9, north: -8.4),
      zoomMin: 10,
      zoomMax: 11,
      levels: const [
        TileLevel(z: 10, xMin: 851, xMax: 853, yMin: 536, yMax: 536),
      ],
      tileCount: 3,
      bytes: 30,
      downloadedAt: DateTime.utc(2026, 12, 16, 8),
      destinationCount: 4,
      regionLastUpdated: '2026-12-14T05:09:01.446Z',
      pins: const [
        OfflinePin(
            id: 'a', name: 'Labuan Bajo', category: 'Wisata Alam',
            latitude: -8.4967, longitude: 119.8877),
      ],
    );

void storeTests(String label, Future<OfflineStore> Function() create) {
  group(label, () {
    late OfflineStore store;
    setUp(() async => store = await create());

    test('tile disimpan dan dibaca kembali, yang tidak ada bernilai null', () async {
      expect(await store.getTile(1, 10, 851, 536), isNull);
      await store.putTile(1, 10, 851, 536, Uint8List.fromList([1, 2, 3]));
      expect(await store.getTile(1, 10, 851, 536), [1, 2, 3]);
      expect(await store.getTile(2, 10, 851, 536), isNull);
    });

    test('paket disimpan lengkap dengan pin dan bisa didaftar', () async {
      expect(await store.readPackage(5315), isNull);
      await store.savePackage(pkg(5315, 'Kabupaten Manggarai Barat'));
      await store.savePackage(pkg(5317, 'Kabupaten Sumba Barat Daya'));
      final p = await store.readPackage(5315);
      expect(p!.name, 'Kabupaten Manggarai Barat');
      expect(p.version, 'v1');
      expect(p.levels.single.count, 3);
      expect(p.pins.single.name, 'Labuan Bajo');
      expect(p.pins.single.longitude, 119.8877);
      expect(p.downloadedAt, DateTime.utc(2026, 12, 16, 8));
      expect((await store.listPackages()).length, 2);
    });

    test('deleteRegion menghapus paket dan tile, wilayah lain tidak ikut', () async {
      await store.savePackage(pkg(5315, 'A'));
      await store.savePackage(pkg(5317, 'B'));
      await store.putTile(5315, 10, 851, 536, Uint8List.fromList([1]));
      await store.putTile(5317, 10, 1, 1, Uint8List.fromList([2]));
      await store.deleteRegion(5315);
      expect(await store.readPackage(5315), isNull);
      expect(await store.getTile(5315, 10, 851, 536), isNull);
      expect(await store.readPackage(5317), isNotNull);
      expect(await store.getTile(5317, 10, 1, 1), [2]);
    });
  });
}

void main() {
  storeTests('MemoryOfflineStore', () async => MemoryOfflineStore());

  late Directory dir;
  storeTests('FileOfflineStore', () async {
    dir = await Directory.systemTemp.createTemp('offline_store_test');
    addTearDown(() => dir.delete(recursive: true));
    return FileOfflineStore(dir);
  });

  group('FileOfflineStore: berkas rusak', () {
    test('package.json rusak dianggap paket belum ada', () async {
      final d = await Directory.systemTemp.createTemp('offline_store_bad');
      addTearDown(() => d.delete(recursive: true));
      await Directory('${d.path}/5315').create();
      await File('${d.path}/5315/package.json').writeAsString('{rusak');
      final store = FileOfflineStore(d);
      expect(await store.readPackage(5315), isNull);
      expect(await store.listPackages(), isEmpty);
    });

    test('sisa berkas .part (unduhan terputus) tidak terbaca sebagai tile', () async {
      final d = await Directory.systemTemp.createTemp('offline_store_part');
      addTearDown(() => d.delete(recursive: true));
      await Directory('${d.path}/5315/10/851').create(recursive: true);
      await File('${d.path}/5315/10/851/536.tile.part').writeAsBytes([9, 9]);
      expect(await FileOfflineStore(d).getTile(5315, 10, 851, 536), isNull);
    });
  });
}
