import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:nusantarago_mobile/data/offline/offline_store.dart';
import 'package:nusantarago_mobile/data/offline/tile_downloader.dart';
import 'package:nusantarago_mobile/data/repositories/mock_offline_map_api.dart';
import 'package:nusantarago_mobile/domain/models/offline_map.dart';
import 'package:nusantarago_mobile/domain/offline/tile_math.dart';

final bytes = Uint8List.fromList([1, 2, 3, 4]);

void main() {
  late MockOfflineMapApi api;
  late OfflineManifest manifest;
  late List<OfflinePin> pins;
  late MemoryOfflineStore store;

  setUp(() async {
    api = MockOfflineMapApi();
    manifest = await api.manifest(5315);
    pins = await api.pins(5315);
    store = MemoryOfflineStore();
  });

  test('mengunduh semua tile dan menyimpan ringkasan paket', () async {
    final urls = <String>[];
    final progress = <DownloadProgress>[];
    final d = TileDownloader(
      store: store,
      fetch: (u) async {
        urls.add(u.toString());
        return bytes;
      },
      clock: () => DateTime.utc(2026, 12, 16),
    );

    final p = await d.download(manifest, pins,
        regionLastUpdated: 'x', onProgress: progress.add);

    expect(manifest.totalTiles, 311);
    expect(urls.length, 311);
    expect(urls.toSet().length, 311);
    expect(urls, contains('https://tiles.example.com/10/851/536.png'));
    expect(p.tileCount, 311);
    expect(p.bytes, 311 * 4);
    expect(p.version, manifest.version);
    expect(p.pins.length, 4);
    expect(p.regionLastUpdated, 'x');
    expect(p.downloadedAt, DateTime.utc(2026, 12, 16));
    expect(progress.last.done, 311);
    expect(progress.last.fraction, 1.0);
    expect(await store.readPackage(5315), isNotNull);
    expect(await store.getTile(5315, 10, 851, 536), bytes);
  });

  test('tile yang sudah ada dilewati (unduhan bisa dilanjutkan)', () async {
    for (final t in allTiles(manifest.levels).take(10)) {
      await store.putTile(5315, t.z, t.x, t.y, bytes);
    }
    var calls = 0;
    final p = await TileDownloader(
      store: store,
      fetch: (_) async {
        calls++;
        return bytes;
      },
    ).download(manifest, pins);
    expect(calls, 301);
    expect(p.tileCount, 311);
    expect(p.bytes, 311 * 4);
  });

  test('gagal sementara dicoba ulang', () async {
    var failuresLeft = 2;
    final p = await TileDownloader(
      store: store,
      concurrency: 1,
      fetch: (_) async {
        if (failuresLeft > 0) {
          failuresLeft--;
          throw Exception('putus');
        }
        return bytes;
      },
    ).download(manifest, pins);
    expect(p.tileCount, 311);
  });

  test('gagal terus: error dilempar dan paket TIDAK dianggap ada', () async {
    var n = 0;
    final d = TileDownloader(
      store: store,
      fetch: (_) async {
        if (++n > 20) throw Exception('tidak ada sinyal');
        return bytes;
      },
    );
    await expectLater(d.download(manifest, pins),
        throwsA(isA<OfflineDownloadException>()));
    expect(await store.readPackage(5315), isNull);
  });

  test('dibatalkan: paket tidak disimpan, unduhan berikutnya melanjutkan', () async {
    final cancel = CancelToken();
    await expectLater(
      TileDownloader(store: store, fetch: (_) async => bytes).download(
        manifest,
        pins,
        cancel: cancel,
        onProgress: (p) {
          if (p.done == 30) cancel.cancel();
        },
      ),
      throwsA(isA<DownloadCancelled>()),
    );
    expect(await store.readPackage(5315), isNull);

    var stored = 0;
    for (final t in allTiles(manifest.levels)) {
      if (await store.getTile(5315, t.z, t.x, t.y) != null) stored++;
    }
    expect(stored >= 30 && stored < 311, true);

    var calls = 0;
    final p = await TileDownloader(
      store: store,
      fetch: (_) async {
        calls++;
        return bytes;
      },
    ).download(manifest, pins);
    expect(calls, 311 - stored);
    expect(p.tileCount, 311);
  });

  test('jumlah unduhan bersamaan dibatasi', () async {
    var inFlight = 0;
    var maxInFlight = 0;
    await TileDownloader(
      store: store,
      concurrency: 4,
      fetch: (_) async {
        inFlight++;
        if (inFlight > maxInFlight) maxInFlight = inFlight;
        await Future<void>.delayed(Duration.zero);
        inFlight--;
        return bytes;
      },
    ).download(manifest, pins);
    expect(maxInFlight, 4);
  });
}
