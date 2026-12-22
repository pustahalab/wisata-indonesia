import 'dart:io';

import 'package:path_provider/path_provider.dart';

import 'file_offline_store.dart';
import 'offline_store.dart';

/// Android, iOS, dan desktop: simpan di folder dokumen aplikasi.
Future<OfflineStore> openDeviceOfflineStore() async {
  final docs = await getApplicationDocumentsDirectory();
  return FileOfflineStore(Directory('${docs.path}/offline_maps'));
}
