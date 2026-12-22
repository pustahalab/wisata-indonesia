import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import '../../domain/models/offline_map.dart';
import 'offline_store.dart';

/// Penyimpanan di berkas HP. Susunan folder:
///
///     <root>/<regency_id>/package.json
///     <root>/<regency_id>/<z>/<x>/<y>.tile
class FileOfflineStore implements OfflineStore {
  FileOfflineStore(this.root);

  final Directory root;

  Directory _regionDir(int id) => Directory('${root.path}/$id');
  File _packageFile(int id) => File('${root.path}/$id/package.json');
  File _tileFile(int id, int z, int x, int y) =>
      File('${root.path}/$id/$z/$x/$y.tile');

  @override
  Future<List<OfflinePackage>> listPackages() async {
    if (!await root.exists()) return [];
    final result = <OfflinePackage>[];
    await for (final e in root.list()) {
      if (e is! Directory) continue;
      final id = int.tryParse(e.uri.pathSegments.where((s) => s.isNotEmpty).last);
      if (id == null) continue;
      final p = await readPackage(id);
      if (p != null) result.add(p);
    }
    result.sort((a, b) => a.name.compareTo(b.name));
    return result;
  }

  @override
  Future<OfflinePackage?> readPackage(int regencyId) async {
    final f = _packageFile(regencyId);
    if (!await f.exists()) return null;
    try {
      return OfflinePackage.fromJson(
          jsonDecode(await f.readAsString()) as Map<String, dynamic>);
    } on FormatException {
      return null; // berkas rusak: anggap paket belum ada
    }
  }

  @override
  Future<void> savePackage(OfflinePackage package) =>
      _atomicWrite(_packageFile(package.regencyId),
          Uint8List.fromList(utf8.encode(jsonEncode(package.toJson()))));

  @override
  Future<Uint8List?> getTile(int regencyId, int z, int x, int y) async {
    final f = _tileFile(regencyId, z, x, y);
    return await f.exists() ? f.readAsBytes() : null;
  }

  @override
  Future<void> putTile(int regencyId, int z, int x, int y, Uint8List bytes) =>
      _atomicWrite(_tileFile(regencyId, z, x, y), bytes);

  @override
  Future<void> deleteRegion(int regencyId) async {
    final d = _regionDir(regencyId);
    if (await d.exists()) await d.delete(recursive: true);
  }

  /// Tulis ke berkas sementara lalu ganti nama, supaya berkas yang terputus
  /// di tengah jalan (aplikasi ditutup) tidak terbaca sebagai tile utuh.
  Future<void> _atomicWrite(File target, Uint8List bytes) async {
    await target.parent.create(recursive: true);
    final tmp = File('${target.path}.part');
    await tmp.writeAsBytes(bytes, flush: true);
    await tmp.rename(target.path);
  }
}
