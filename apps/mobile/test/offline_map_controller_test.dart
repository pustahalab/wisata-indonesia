import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:nusantarago_mobile/data/offline/offline_store.dart';
import 'package:nusantarago_mobile/data/repositories/mock_offline_map_api.dart';
import 'package:nusantarago_mobile/data/repositories/offline_map_api.dart';
import 'package:nusantarago_mobile/domain/models/offline_map.dart';
import 'package:nusantarago_mobile/ui/features/offline_map/view_models/offline_map_controller.dart';

final _tile = Uint8List.fromList([1, 2, 3, 4]);

/// Server yang tidak terjangkau (tidak ada sinyal).
class _DownApi implements OfflineMapApi {
  static const _down =
      OfflineMapApiException('NETWORK', 'Tidak bisa terhubung ke server');

  @override
  Future<List<OfflineRegion>> regions() async => throw _down;
  @override
  Future<OfflineManifest> manifest(int regencyId) async => throw _down;
  @override
  Future<List<OfflinePin>> pins(int regencyId) async => throw _down;
}

RegionEntry entry(OfflineMapController c, int id) =>
    c.entries.firstWhere((e) => e.regencyId == id);

OfflineMapController make(
  OfflineMapApi api,
  OfflineStore store, {
  Future<Uint8List> Function(Uri)? fetch,
}) =>
    OfflineMapController(
      api: api,
      openStore: () async => store,
      fetch: fetch ?? (_) async => _tile,
    );

void main() {
  late MockOfflineMapApi api;
  late MemoryOfflineStore store;

  setUp(() {
    api = MockOfflineMapApi();
    store = MemoryOfflineStore();
  });

  test('load menampilkan wilayah dari server yang belum diunduh', () async {
    final c = make(api, store);
    await c.load();
    expect(c.loadError, isNull);
    expect(c.entries.map((e) => e.name).toList(),
        ['Kabupaten Manggarai Barat', 'Kabupaten Sumba Barat Daya']);
    expect(c.entries.every((e) => e.status == OfflineStatus.notDownloaded), true);
  });

  test('preview memberi jumlah tile dan perkiraan ukuran sebelum unduh', () async {
    final c = make(api, store);
    await c.load();
    final m = await c.preview(5315);
    expect(m.totalTiles, 311);
    expect(m.estimatedBytes, 311 * 20000);
  });

  test('download menyimpan paket dan status menjadi downloaded', () async {
    final c = make(api, store);
    await c.load();
    final ok = await c.download(await c.preview(5315));
    expect(ok, true);
    final e = entry(c, 5315);
    expect(e.status, OfflineStatus.downloaded);
    expect(e.package!.tileCount, 311);
    expect(e.package!.pins.length, 4);
    expect(entry(c, 5317).status, OfflineStatus.notDownloaded);
    expect(await store.readPackage(5315), isNotNull);
  });

  test('paket usang ditandai updateAvailable, unduh ulang menyelesaikannya', () async {
    final c = make(api, store);
    await c.load();
    await c.download(await c.preview(5315));

    api.lastUpdated = '2026-12-20T00:00:00.000Z'; // destinasi berubah di server
    await c.load();
    expect(entry(c, 5315).status, OfflineStatus.updateAvailable);

    await c.download(await c.preview(5315));
    expect(entry(c, 5315).status, OfflineStatus.downloaded);
  });

  test('tanpa sinyal: paket di HP tetap tampil dan bisa dibuka', () async {
    final online = make(api, store);
    await online.load();
    await online.download(await online.preview(5315));

    final offline = make(_DownApi(), store);
    await offline.load();
    expect(offline.loadError, isNotNull);
    expect(offline.entries.length, 1);
    final e = offline.entries.single;
    expect(e.name, 'Kabupaten Manggarai Barat');
    expect(e.status, OfflineStatus.downloaded);
    expect(e.package!.pins.length, 4);
  });

  test('batal di tengah jalan: tidak ada paket, tidak ada pesan error', () async {
    late OfflineMapController c;
    var calls = 0;
    c = make(api, store, fetch: (_) async {
      if (++calls == 10) c.cancelDownload();
      return _tile;
    });
    await c.load();
    final ok = await c.download(await c.preview(5315));
    expect(ok, false);
    expect(entry(c, 5315).status, OfflineStatus.notDownloaded);
    expect(entry(c, 5315).error, isNull);
    expect(await store.readPackage(5315), isNull);
  });

  test('unduhan gagal: pesan error tampil dan paket tidak ada', () async {
    final c = make(api, store, fetch: (_) async => throw Exception('putus'));
    await c.load();
    final ok = await c.download(await c.preview(5315));
    expect(ok, false);
    expect(entry(c, 5315).status, OfflineStatus.notDownloaded);
    expect(entry(c, 5315).error, isNotNull);
    expect(await store.readPackage(5315), isNull);
  });

  test('remove menghapus paket dari HP', () async {
    final c = make(api, store);
    await c.load();
    await c.download(await c.preview(5317));
    await c.remove(5317);
    expect(entry(c, 5317).status, OfflineStatus.notDownloaded);
    expect(await store.readPackage(5317), isNull);
  });

  test('progres dilaporkan naik sampai 100 persen', () async {
    final c = make(api, store);
    await c.load();
    final seen = <double>[];
    c.addListener(() {
      final e = entry(c, 5315);
      if (e.status == OfflineStatus.downloading) seen.add(e.progress);
    });
    await c.download(await c.preview(5315));
    expect(seen.isNotEmpty, true);
    expect(seen.last, 1.0);
    for (var i = 1; i < seen.length; i++) {
      expect(seen[i] >= seen[i - 1], true);
    }
  });
}
