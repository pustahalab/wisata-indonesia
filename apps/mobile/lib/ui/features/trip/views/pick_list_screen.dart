import 'package:material_ui/material_ui.dart';

import '../../../../data/repositories/trip_api.dart';
import '../../../../domain/models/cart_item.dart';
import '../../../../domain/models/proximity.dart';
import '../../../core/format.dart';
import '../../../core/perf_log.dart';
import '../../cart/view_models/cart_controller.dart';
import '../../cart/views/add_to_cart.dart';

/// Satu baris pilihan penginapan atau kendaraan.
class TripOption {
  const TripOption({
    required this.id,
    required this.name,
    required this.subtitle,
    required this.price,
    required this.priceText,
    required this.type,
    this.capacity,
    this.available = true,
    this.priceUnit = PriceUnit.perTicket,
  });

  final String id;
  final String name;
  final String subtitle;

  /// Harga satuan (Rupiah) yang masuk ke keranjang.
  final int price;

  /// Teks harga yang ditampilkan, misalnya "Rp 600.000 / hari".
  final String priceText;
  final CartItemType type;

  /// Batas jumlah di keranjang (jumlah kamar tersedia). Kosong = tanpa batas.
  final int? capacity;

  /// False kalau tidak bisa dipesan (misalnya kamar habis).
  final bool available;

  /// Satuan harga: penginapan per malam, kendaraan sesuai data server.
  final PriceUnit priceUnit;
}

/// Daftar penginapan atau kendaraan terdekat dari sebuah destinasi,
/// dengan tombol tambah ke keranjang. Data dari `TripApi.proximity` (#21).
class PickListScreen extends StatefulWidget {
  const PickListScreen({
    super.key,
    required this.api,
    required this.cart,
    required this.type,
    required this.destinationId,
  }) : assert(type != CartItemType.destination);

  final TripApi api;
  final CartController cart;
  final CartItemType type;

  /// Id atau slug destinasi, dikirim ke `GET /destinations/{id|slug}/proximity`.
  final String destinationId;

  @override
  State<PickListScreen> createState() => _PickListScreenState();
}

class _PickListScreenState extends State<PickListScreen> {
  late Future<List<TripOption>> _future = _load();

  Future<List<TripOption>> _load() async {
    final label = widget.type.name;
    PerfLog.start('terdekat-$label');
    PerfLog.start('api-terdekat-$label');
    if (widget.type == CartItemType.accommodation) {
      final r = await widget.api.proximity(
        widget.destinationId,
        type: 'accommodation',
      );
      PerfLog.stop('api-terdekat-$label');
      final options = r.accommodations.map(_fromStay).toList();
      // Yang tersedia di atas, yang habis di bawah.
      return [
        ...options.where((o) => o.available),
        ...options.where((o) => !o.available),
      ];
    }
    final r = await widget.api.proximity(
      widget.destinationId,
      type: 'transport',
    );
    PerfLog.stop('api-terdekat-$label');
    return r.transports.map(_fromTransport).toList();
  }

  TripOption _fromStay(Accommodation a) {
    final price = a.minPrice;
    final ok = a.available && price != null;
    return TripOption(
      id: a.id,
      name: a.name,
      subtitle: [
        a.accommodationType,
        distance(a.distanceM),
        ok ? '${a.roomsAvailable} kamar tersedia' : 'Tidak tersedia',
      ].join(' • '),
      price: price ?? 0,
      priceText: price == null ? '-' : 'Mulai ${rupiah(price)}',
      type: CartItemType.accommodation,
      capacity: ok ? a.roomsAvailable : null,
      available: ok,
      priceUnit: PriceUnit.perNight,
    );
  }

  TripOption _fromTransport(TransportService t) {
    final unit = switch (t.priceUnit) {
      'per_hour' => ' / jam',
      'per_day' => ' / hari',
      'per_trip' => ' / perjalanan',
      _ => '',
    };
    final scheme = switch (t.rentalScheme) {
      'with_driver' => 'dengan sopir',
      'without_driver' => 'tanpa sopir',
      'per_route' => 'per rute',
      _ => t.rentalScheme,
    };
    return TripOption(
      id: t.id,
      name: t.serviceName,
      subtitle: [
        t.vehicleType,
        scheme,
        distance(t.distanceM),
        '${t.capacity} kursi',
      ].join(' • '),
      price: t.basePrice,
      priceText: '${rupiah(t.basePrice)}$unit',
      type: CartItemType.transport,
      priceUnit: PriceUnit.fromServer(t.priceUnit),
      // Kapasitas kendaraan = jumlah kursi (info), bukan batas jumlah unit.
    );
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<TripOption>>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        if (snap.hasError) {
          final e = snap.error;
          final msg = e is TripApiException ? e.message : 'Gagal memuat data';
          return Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(msg),
                const SizedBox(height: 8),
                FilledButton(
                  onPressed: () => setState(() {
                    _future = _load();
                  }),
                  child: const Text('Coba lagi'),
                ),
              ],
            ),
          );
        }
        final options = snap.data ?? const [];
        if (options.isEmpty) {
          return const Center(child: Text('Belum ada data di sekitar sini'));
        }
        PerfLog.stopAfterFrame('terdekat-${widget.type.name}');
        return ListView.separated(
          itemCount: options.length,
          separatorBuilder: (_, _) => const Divider(height: 1),
          itemBuilder: (context, i) {
            final o = options[i];
            return ListTile(
              title: Text(o.name),
              subtitle: Text('${o.subtitle}\n${o.priceText}'),
              isThreeLine: true,
              trailing: IconButton.filledTonal(
                tooltip: 'Tambah ke keranjang',
                icon: const Icon(Icons.add_shopping_cart),
                onPressed: !o.available
                    ? null
                    : () => pickScheduleAndAdd(
                        context,
                        widget.cart,
                        o.priceUnit,
                        (start, end, duration) => CartItem(
                          id: o.id,
                          type: o.type,
                          name: o.name,
                          unitPrice: o.price,
                          priceUnit: o.priceUnit,
                          capacity: o.capacity,
                          startDate: start,
                          endDate: end,
                          duration: duration,
                        ),
                      ),
              ),
            );
          },
        );
      },
    );
  }
}
