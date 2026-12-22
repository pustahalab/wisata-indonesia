import 'dart:convert';

import 'package:http/http.dart' as http;

import '../../domain/models/offline_map.dart';
import 'offline_map_api.dart';

class HttpOfflineMapApi implements OfflineMapApi {
  HttpOfflineMapApi({required this.baseUrl, http.Client? client})
      : _client = client ?? http.Client();

  /// Contoh: `http://localhost:3300`
  final String baseUrl;
  final http.Client _client;

  Future<Map<String, dynamic>> _getJson(String path) async {
    final http.Response res;
    try {
      res = await _client.get(Uri.parse('$baseUrl$path'));
    } catch (_) {
      throw const OfflineMapApiException(
          'NETWORK', 'Tidak bisa terhubung ke server');
    }

    Map<String, dynamic>? body;
    try {
      body = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } on FormatException {
      body = null;
    }

    if (res.statusCode != 200) {
      final err = body?['error'] as Map<String, dynamic>?;
      throw OfflineMapApiException(
        (err?['code'] as String?) ?? 'HTTP_${res.statusCode}',
        (err?['message'] as String?) ?? 'Permintaan gagal',
      );
    }
    if (body == null) {
      throw const OfflineMapApiException(
          'BAD_RESPONSE', 'Respons bukan JSON yang valid');
    }
    return body;
  }

  @override
  Future<List<OfflineRegion>> regions() async {
    // Server membatasi 200 wilayah per halaman.
    final json = await _getJson('/api/v1/offline-maps/regions?limit=200');
    return (json['data'] as List)
        .map((e) => OfflineRegion.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<OfflineManifest> manifest(int regencyId) async {
    final json =
        await _getJson('/api/v1/offline-maps/regions/$regencyId/manifest');
    return OfflineManifest.fromJson(json['data'] as Map<String, dynamic>);
  }

  @override
  Future<List<OfflinePin>> pins(int regencyId) async {
    final json =
        await _getJson('/api/v1/offline-maps/regions/$regencyId/destinations');
    return (json['features'] as List)
        .map((e) => OfflinePin.fromFeature(e as Map<String, dynamic>))
        .toList();
  }
}
