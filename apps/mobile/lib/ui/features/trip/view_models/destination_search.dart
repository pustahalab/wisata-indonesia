import '../../../../data/repositories/trip_api.dart';
import '../../../core/perf_log.dart';

/// Satu paket wisata yang memuat sebuah destinasi (bentuknya mengikuti
/// respons `GET /api/v1/destinations/search` dari Sprint 4).
class PackageInfo {
  const PackageInfo({
    required this.title,
    required this.basePrice,
    this.partnerName,
  });

  final String title;
  final int basePrice;
  final String? partnerName;
}

/// Satu hasil pencarian destinasi.
class DestinationResult {
  const DestinationResult({
    required this.id,
    required this.name,
    required this.latitude,
    required this.longitude,
    this.address,
    this.ratingAvg,
    this.packages = const [],
    this.ticketPrice,
  });

  final String id;
  final String name;
  final String? address;
  final double? ratingAvg;
  final double latitude;
  final double longitude;
  final List<PackageInfo> packages;
  final int? ticketPrice;
}

/// Antarmuka pencarian untuk layar telusur.
///
/// SEMENTARA ada di sisi tampilan karena `TripApi` belum punya fungsi
/// pencarian. Kalau Linda sudah menambahkan `searchDestinations` di `TripApi`,
/// cukup buat implementasi kelas ini yang memanggilnya.
abstract class DestinationSearch {
  Future<List<DestinationResult>> search(String query);
}

/// Data tiruan. Ketik "error" di kolom cari untuk memunculkan keadaan error.
class MockDestinationSearch implements DestinationSearch {
  static const _all = [
    DestinationResult(
      id: 'dest-1',
      name: 'Jalan Malioboro',
      address: 'Yogyakarta',
      ratingAvg: 4.6,
      latitude: -7.7928,
      longitude: 110.3658,
      ticketPrice: 0,
      packages: [
        PackageInfo(
          title: 'Paket Jogja 2H1M',
          basePrice: 750000,
          partnerName: 'Jogja Tour',
        ),
      ],
    ),
    DestinationResult(
      id: 'dest-2',
      name: 'Tugu Yogyakarta',
      address: 'Yogyakarta',
      ratingAvg: 4.5,
      latitude: -7.7828,
      longitude: 110.3671,
    ),
    DestinationResult(
      id: 'dest-3',
      name: 'Candi Prambanan',
      address: 'Sleman',
      ratingAvg: 4.8,
      latitude: -7.7520,
      longitude: 110.4914,
      ticketPrice: 50000,
      packages: [
        PackageInfo(
          title: 'Paket Candi 1 Hari',
          basePrice: 450000,
          partnerName: 'Jogja Tour',
        ),
        PackageInfo(title: 'Paket Sunset Prambanan', basePrice: 550000),
      ],
    ),
    DestinationResult(
      id: 'dest-4',
      name: 'Keraton Yogyakarta',
      address: 'Yogyakarta',
      ratingAvg: 4.7,
      latitude: -7.8053,
      longitude: 110.3642,
      ticketPrice: 15000,
    ),
    DestinationResult(
      id: 'dest-5',
      name: 'Pantai Parangtritis',
      address: 'Bantul',
      ratingAvg: 4.3,
      latitude: -8.0258,
      longitude: 110.3287,
      packages: [
        PackageInfo(
          title: 'Paket Pantai Selatan',
          basePrice: 600000,
          partnerName: 'Pesisir Trip',
        ),
      ],
    ),
  ];

  @override
  Future<List<DestinationResult>> search(String query) async {
    await Future<void>.delayed(const Duration(milliseconds: 200));
    final q = query.trim().toLowerCase();
    if (q == 'error') {
      throw const TripApiException(
        'MOCK_ERROR',
        'Pencarian gagal (contoh error)',
      );
    }
    if (q.isEmpty) return _all;
    return _all.where((d) => d.name.toLowerCase().contains(q)).toList();
  }
}

/// Pencarian lewat API asli (`TripApi.searchDestinations`, server Sprint 4).
/// Dipakai kalau `ApiConfig.useMock` bernilai false.
class ApiDestinationSearch implements DestinationSearch {
  ApiDestinationSearch(this.api);

  final TripApi api;

  @override
  Future<List<DestinationResult>> search(String query) async {
    PerfLog.start('api-search');
    final page = await api.searchDestinations(query);
    PerfLog.stop('api-search');
    return page.data
        .map(
          (d) => DestinationResult(
            id: d.id,
            name: d.name,
            latitude: d.latitude,
            longitude: d.longitude,
            ratingAvg: d.ratingAvg,
            // Server belum selalu mengirim harga tiket; null = belum tersedia.
            ticketPrice: d.ticketPrice,
            packages: d.paket
                .map(
                  (p) => PackageInfo(
                    title: p.title,
                    basePrice: p.basePrice,
                    partnerName: p.partnerName,
                  ),
                )
                .toList(),
          ),
        )
        .toList();
  }
}
