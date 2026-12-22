import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../offline/tile_downloader.dart';

/// Mengunduh tile lewat internet. Status selain 200 dianggap gagal.
TileFetcher httpTileFetcher({http.Client? client}) {
  final c = client ?? http.Client();
  return (Uri url) async {
    final res = await c.get(url);
    if (res.statusCode != 200) {
      throw Exception('HTTP ${res.statusCode}');
    }
    return res.bodyBytes;
  };
}

// PNG 1x1 hijau keabuan. Dipakai mode demo supaya unduhan tidak butuh server tile.
final Uint8List _placeholderPng = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO4+egqAAUoApGweUgbAAAAAElFTkSuQmCC',
);

/// Tile tiruan untuk mode demo: tidak memanggil jaringan.
TileFetcher mockTileFetcher() => (Uri url) async => _placeholderPng;
