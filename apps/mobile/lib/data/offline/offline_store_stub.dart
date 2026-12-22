import 'offline_store.dart';

/// Web tidak punya akses berkas, jadi paket hanya bertahan selama halaman terbuka.
Future<OfflineStore> openDeviceOfflineStore() async => MemoryOfflineStore();
