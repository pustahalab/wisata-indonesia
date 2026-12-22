import 'dart:typed_data';

import '../../domain/models/offline_map.dart';

/// Tempat paket peta disimpan di perangkat: tile (gambar) dan ringkasan paket.
///
/// Ringkasan paket ([savePackage]) hanya ditulis setelah SEMUA tile selesai
/// diunduh. Paket yang belum punya ringkasan dianggap belum ada, walaupun
/// sebagian tile-nya sudah tersimpan (berguna untuk melanjutkan unduhan).
abstract class OfflineStore {
  Future<List<OfflinePackage>> listPackages();
  Future<OfflinePackage?> readPackage(int regencyId);
  Future<void> savePackage(OfflinePackage package);

  Future<Uint8List?> getTile(int regencyId, int z, int x, int y);
  Future<void> putTile(int regencyId, int z, int x, int y, Uint8List bytes);

  /// Menghapus ringkasan dan semua tile satu wilayah.
  Future<void> deleteRegion(int regencyId);
}

/// Penyimpanan di memori: untuk demo, test, dan platform tanpa berkas (web).
/// Isinya hilang saat aplikasi ditutup.
class MemoryOfflineStore implements OfflineStore {
  final Map<int, OfflinePackage> _packages = {};
  final Map<String, Uint8List> _tiles = {};

  String _key(int id, int z, int x, int y) => '$id/$z/$x/$y';

  @override
  Future<List<OfflinePackage>> listPackages() async => _packages.values.toList();

  @override
  Future<OfflinePackage?> readPackage(int regencyId) async => _packages[regencyId];

  @override
  Future<void> savePackage(OfflinePackage package) async =>
      _packages[package.regencyId] = package;

  @override
  Future<Uint8List?> getTile(int regencyId, int z, int x, int y) async =>
      _tiles[_key(regencyId, z, x, y)];

  @override
  Future<void> putTile(int regencyId, int z, int x, int y, Uint8List bytes) async =>
      _tiles[_key(regencyId, z, x, y)] = bytes;

  @override
  Future<void> deleteRegion(int regencyId) async {
    _packages.remove(regencyId);
    _tiles.removeWhere((k, _) => k.startsWith('$regencyId/'));
  }
}
