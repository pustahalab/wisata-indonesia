import 'package:flutter/foundation.dart';

import '../../../../data/offline/offline_store.dart';
import '../../../../data/offline/tile_downloader.dart';
import '../../../../data/repositories/offline_map_api.dart';
import '../../../../domain/models/offline_map.dart';

/// Satu baris di daftar paket peta: wilayah dari server (kalau ada sinyal)
/// dan paket yang sudah ada di HP (kalau sudah diunduh).
class RegionEntry {
  final int regencyId;
  final String name;
  final String? provinceName;
  final int? destinationCount;
  final OfflinePackage? package;
  final OfflineStatus status;

  /// 0..1, hanya bermakna saat [status] == downloading.
  final double progress;
  final String? error;

  const RegionEntry({
    required this.regencyId,
    required this.name,
    this.provinceName,
    this.destinationCount,
    this.package,
    required this.status,
    this.progress = 0,
    this.error,
  });
}

/// Mengelola daftar paket peta offline: unduh, batalkan, hapus, dan tandai
/// paket yang sudah usang.
///
/// Daftar paket yang sudah ada di HP tetap tampil walaupun server tidak
/// terjangkau, supaya peta bisa dibuka tanpa sinyal.
class OfflineMapController extends ChangeNotifier {
  OfflineMapController({
    required this.api,
    required this.openStore,
    required this.fetch,
    this.concurrency = 4,
  });

  final OfflineMapApi api;
  final TileFetcher fetch;
  final int concurrency;
  final Future<OfflineStore> Function() openStore;


  OfflineStore? _store;
  List<OfflineRegion> _regions = [];
  Map<int, OfflinePackage> _packages = {};
  final Map<int, String> _errors = {};

  bool _loading = false;
  String? _loadError;
  bool _disposed = false;

  int? _downloadingId;
  double _progress = 0;
  CancelToken? _cancel;

  bool get loading => _loading;

  /// Terisi kalau daftar wilayah dari server gagal dimuat (biasanya tidak ada sinyal).
  String? get loadError => _loadError;
  bool get isDownloading => _downloadingId != null;

  Future<OfflineStore> get store async => _store ??= await openStore();

  List<RegionEntry> get entries {
    final byId = {for (final r in _regions) r.regencyId: r};
    final ids = <int>{...byId.keys, ..._packages.keys};
    final list = <RegionEntry>[
      for (final id in ids) _entryFor(id, byId[id], _packages[id]),
    ]..sort((a, b) => a.name.compareTo(b.name));
    return list;
  }

  RegionEntry _entryFor(int id, OfflineRegion? region, OfflinePackage? pkg) {
    final OfflineStatus status;
    if (_downloadingId == id) {
      status = OfflineStatus.downloading;
    } else if (pkg == null) {
      status = OfflineStatus.notDownloaded;
    } else if (_isOutdated(region, pkg)) {
      status = OfflineStatus.updateAvailable;
    } else {
      status = OfflineStatus.downloaded;
    }
    return RegionEntry(
      regencyId: id,
      name: region?.name ?? pkg!.name,
      provinceName: region?.provinceName ?? pkg?.provinceName,
      destinationCount: region?.destinationCount ?? pkg?.destinationCount,
      package: pkg,
      status: status,
      progress: _downloadingId == id ? _progress : 0,
      error: _errors[id],
    );
  }

  /// Paket usang kalau jumlah destinasi atau waktu pembaruan wilayah di server
  /// berbeda dari saat paket diunduh.
  bool _isOutdated(OfflineRegion? region, OfflinePackage pkg) {
    if (region == null) return false; // tanpa server tidak bisa dibandingkan
    if (region.destinationCount != pkg.destinationCount) return true;
    final updated = region.lastUpdated;
    return updated != null && updated != pkg.regionLastUpdated;
  }

  /// Memuat paket di HP lebih dulu, lalu daftar wilayah dari server.
  Future<void> load() async {
    _loading = true;
    _loadError = null;
    _notify();
    try {
      final s = await store;
      _packages = {for (final p in await s.listPackages()) p.regencyId: p};
      _notify();
      try {
        _regions = await api.regions();
      } on OfflineMapApiException catch (e) {
        _loadError = e.message;
      } catch (_) {
        _loadError = 'Tidak bisa terhubung ke server';
      }
    } catch (_) {
      _loadError = 'Penyimpanan peta tidak bisa dibuka';
    } finally {
      _loading = false;
      _notify();
    }
  }

  /// Mengambil manifest supaya pengguna tahu jumlah tile dan perkiraan ukuran
  /// sebelum mengunduh. Melempar [OfflineMapApiException] kalau gagal.
  Future<OfflineManifest> preview(int regencyId) => api.manifest(regencyId);

  /// Mengunduh paket wilayah. Hasilnya true kalau paket selesai tersimpan.
  /// Hanya satu unduhan berjalan dalam satu waktu.
  Future<bool> download(OfflineManifest manifest) async {
    if (_downloadingId != null) return false;
    final id = manifest.regencyId;
    _downloadingId = id;
    _progress = 0;
    _errors.remove(id);
    final cancel = _cancel = CancelToken();
    _notify();

    var lastPercent = -1;
    try {
      final pins = await api.pins(id);
      final region = _regions.where((r) => r.regencyId == id).firstOrNull;
      final pkg = await TileDownloader(
        store: await store,
        fetch: fetch,
        concurrency: concurrency,
      ).download(
        manifest,
        pins,
        regionLastUpdated: region?.lastUpdated,
        cancel: cancel,
        onProgress: (p) {
          _progress = p.fraction;
          final percent = (p.fraction * 100).floor();
          if (percent != lastPercent) {
            lastPercent = percent;
            _notify();
          }
        },
      );
      _packages = {..._packages, id: pkg};
      return true;
    } on DownloadCancelled {
      return false;
    } on OfflineDownloadException catch (e) {
      _errors[id] = e.message;
      return false;
    } on OfflineMapApiException catch (e) {
      _errors[id] = e.message;
      return false;
    } catch (_) {
      _errors[id] = 'Unduhan gagal. Coba lagi saat sinyal lebih baik.';
      return false;
    } finally {
      _downloadingId = null;
      _cancel = null;
      _notify();
    }
  }

  /// Menghentikan unduhan yang sedang berjalan. Tile yang sudah terunduh
  /// disimpan, jadi unduhan berikutnya melanjutkan dari situ.
  void cancelDownload() => _cancel?.cancel();

  /// Menghapus paket dari HP.
  Future<void> remove(int regencyId) async {
    if (_downloadingId == regencyId) return;
    await (await store).deleteRegion(regencyId);
    _packages = {..._packages}..remove(regencyId);
    _errors.remove(regencyId);
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _cancel?.cancel();
    super.dispose();
  }
}
