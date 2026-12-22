import 'dart:typed_data';

import '../../domain/models/offline_map.dart';
import '../../domain/offline/tile_math.dart';
import 'offline_store.dart';

/// Mengambil satu tile dari [url]. Harus melempar error kalau gagal
/// (status bukan 200, tidak ada sinyal, dan sebagainya).
typedef TileFetcher = Future<Uint8List> Function(Uri url);

class DownloadProgress {
  final int done;
  final int total;
  final int bytes;
  const DownloadProgress(this.done, this.total, this.bytes);

  double get fraction => total == 0 ? 1 : done / total;
}

class CancelToken {
  bool _cancelled = false;
  bool get isCancelled => _cancelled;
  void cancel() => _cancelled = true;
}

class DownloadCancelled implements Exception {
  const DownloadCancelled();
  @override
  String toString() => 'Unduhan dibatalkan';
}

class OfflineDownloadException implements Exception {
  final String message;
  const OfflineDownloadException(this.message);
  @override
  String toString() => message;
}

/// Mengunduh semua tile di manifest ke [store], lalu menyimpan ringkasan paket.
///
/// - Tile yang sudah ada dilewati, jadi unduhan yang terputus bisa dilanjutkan.
/// - Ringkasan paket baru ditulis kalau semua tile berhasil. Kalau ada yang
///   gagal atau dibatalkan, paket tidak dianggap ada.
class TileDownloader {
  TileDownloader({
    required this.store,
    required this.fetch,
    this.concurrency = 4,
    this.retries = 2,
    DateTime Function()? clock,
  }) : _clock = clock ?? DateTime.now;

  final OfflineStore store;
  final TileFetcher fetch;
  final int concurrency;
  final int retries;
  final DateTime Function() _clock;

  Future<OfflinePackage> download(
    OfflineManifest manifest,
    List<OfflinePin> pins, {
    String? regionLastUpdated,
    void Function(DownloadProgress)? onProgress,
    CancelToken? cancel,
  }) async {
    final total = allTiles(manifest.levels).length;
    final it = allTiles(manifest.levels).iterator;
    var done = 0;
    var bytes = 0;
    Object? failure;

    Future<void> worker() async {
      while (failure == null && !(cancel?.isCancelled ?? false) && it.moveNext()) {
        final t = it.current;
        try {
          var data = await store.getTile(manifest.regencyId, t.z, t.x, t.y);
          if (data == null) {
            data = await _fetchWithRetry(
                Uri.parse(tileUrl(manifest.urlTemplate, t.z, t.x, t.y)), t);
            await store.putTile(manifest.regencyId, t.z, t.x, t.y, data);
          }
          bytes += data.length;
          done++;
          onProgress?.call(DownloadProgress(done, total, bytes));
        } catch (e) {
          failure ??= e;
        }
      }
    }

    final n = concurrency < 1 ? 1 : concurrency;
    await Future.wait([for (var i = 0; i < n; i++) worker()]);

    if (failure != null) throw failure!;
    if (cancel?.isCancelled ?? false) throw const DownloadCancelled();

    final package = OfflinePackage(
      regencyId: manifest.regencyId,
      name: manifest.name,
      provinceName: manifest.provinceName,
      version: manifest.version,
      bbox: manifest.bbox,
      zoomMin: manifest.zoomMin,
      zoomMax: manifest.zoomMax,
      levels: manifest.levels,
      tileCount: done,
      bytes: bytes,
      downloadedAt: _clock(),
      destinationCount: manifest.destinationCount,
      regionLastUpdated: regionLastUpdated,
      pins: pins,
    );
    await store.savePackage(package);
    return package;
  }

  Future<Uint8List> _fetchWithRetry(Uri url, ({int z, int x, int y}) t) async {
    Object? last;
    for (var attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fetch(url);
      } catch (e) {
        last = e;
      }
    }
    throw OfflineDownloadException(
        'Gagal mengunduh tile ${t.z}/${t.x}/${t.y}: $last');
  }
}
