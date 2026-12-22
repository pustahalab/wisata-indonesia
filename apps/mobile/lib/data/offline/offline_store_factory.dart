// Memilih penyimpanan sesuai platform: berkas di HP, atau memori di web.
export 'offline_store_stub.dart'
    if (dart.library.io) 'offline_store_io.dart';
