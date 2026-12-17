import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../../../data/repositories/trip_api.dart';
import '../../../../domain/models/cart_item.dart';
import '../../../core/format.dart';
import '../../../core/perf_log.dart';
import '../../cart/view_models/cart_controller.dart';
import '../../cart/views/add_to_cart.dart';
import '../view_models/destination_search.dart';
import 'destination_nearby_screen.dart';

/// Layar telusur destinasi: kolom pencarian dan daftar hasil.
class SearchScreen extends StatefulWidget {
  const SearchScreen({
    super.key,
    required this.api,
    required this.cart,
    required this.search,
  });

  final TripApi api;
  final CartController cart;
  final DestinationSearch search;

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final _controller = TextEditingController();
  Timer? _debounce;
  late Future<List<DestinationResult>> _future = _firstSearch();

  Future<List<DestinationResult>> _firstSearch() {
    PerfLog.start('telusur');
    return widget.search.search('');
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _controller.dispose();
    super.dispose();
  }

  void _run(String query) {
    if (!mounted) return;
    setState(() {
      _future = widget.search.search(query.trim());
    });
  }

  void _onChanged(String text) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () => _run(text));
  }

  void _open(DestinationResult d) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => DestinationNearbyScreen(
          api: widget.api,
          cart: widget.cart,
          destination: d,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
          child: TextField(
            controller: _controller,
            onChanged: _onChanged,
            onSubmitted: _run,
            textInputAction: TextInputAction.search,
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search),
              hintText: 'Cari destinasi',
              border: OutlineInputBorder(),
            ),
          ),
        ),
        Expanded(
          child: FutureBuilder<List<DestinationResult>>(
            future: _future,
            builder: (context, snap) {
              if (snap.connectionState != ConnectionState.done) {
                return const Center(child: CircularProgressIndicator());
              }
              if (snap.hasError) {
                final e = snap.error;
                final msg = e is TripApiException
                    ? e.message
                    : 'Gagal memuat data';
                return Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(msg),
                      const SizedBox(height: 8),
                      FilledButton(
                        onPressed: () => _run(_controller.text),
                        child: const Text('Coba lagi'),
                      ),
                    ],
                  ),
                );
              }
              final results = snap.data ?? const [];
              if (results.isEmpty) {
                return const Center(child: Text('Tidak ada hasil'));
              }
              PerfLog.stopAfterFrame('telusur');
              return ListView.builder(
                itemCount: results.length,
                itemBuilder: (context, i) => _ResultCard(
                  result: results[i],
                  onOpen: () => _open(results[i]),
                  onAdd: () => pickDateAndAdd(
                    context,
                    widget.cart,
                    (date) => CartItem(
                      id: results[i].id,
                      type: CartItemType.destination,
                      name: results[i].name,
                      unitPrice: results[i].ticketPrice,
                      date: date,
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

class _ResultCard extends StatelessWidget {
  const _ResultCard({
    required this.result,
    required this.onOpen,
    required this.onAdd,
  });

  final DestinationResult result;
  final VoidCallback onOpen;
  final VoidCallback onAdd;

  @override
  Widget build(BuildContext context) {
    final rating = result.ratingAvg;
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      child: InkWell(
        onTap: onOpen,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      result.name,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        const Icon(Icons.star, size: 16),
                        const SizedBox(width: 4),
                        Text(
                          rating == null
                              ? 'Belum ada rating'
                              : rating.toStringAsFixed(1),
                        ),
                        if (result.address != null)
                          Text(' • ${result.address}'),
                      ],
                    ),
                    Text(
                      result.ticketPrice == null
                          ? 'Harga tiket belum tersedia'
                          : result.ticketPrice == 0
                          ? 'Tiket gratis'
                          : 'Tiket ${rupiah(result.ticketPrice!)}',
                    ),
                    if (result.packages.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        children: [
                          for (final p in result.packages)
                            Chip(
                              label: Text(
                                '${p.title} • ${rupiah(p.basePrice)}',
                              ),
                              visualDensity: VisualDensity.compact,
                            ),
                        ],
                      ),
                    ],
                    const SizedBox(height: 4),
                    Text(
                      'Ketuk untuk lihat penginapan dan kendaraan terdekat',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              IconButton.filledTonal(
                tooltip: 'Tambah tiket ke keranjang',
                icon: const Icon(Icons.add_shopping_cart),
                onPressed: onAdd,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
