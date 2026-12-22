import 'package:material_ui/material_ui.dart';

import 'data/api_config.dart';
import 'data/repositories/trip_api.dart';
import 'ui/core/perf_log.dart';
import 'ui/features/cart/view_models/cart_controller.dart';
import 'ui/features/offline_map/view_models/offline_map_controller.dart';
import 'ui/features/trip/view_models/destination_search.dart';
import 'ui/features/trip/views/trip_home_screen.dart';

void main() {
  runApp(const NusantaraGoApp());
}

class NusantaraGoApp extends StatefulWidget {
  const NusantaraGoApp(
      {super.key, this.api, this.cart, this.search, this.offlineMap});

  /// Diisi saat testing. Kalau kosong, dipakai MockTripApi dan CartController asli.
  final TripApi? api;
  final CartController? cart;
  final DestinationSearch? search;
  final OfflineMapController? offlineMap;

  @override
  State<NusantaraGoApp> createState() => _NusantaraGoAppState();
}

class _NusantaraGoAppState extends State<NusantaraGoApp> {
  // Ganti ke HttpTripApi(baseUrl: 'http://<alamat-backend>') kalau backend sudah siap.
  late final TripApi _api = widget.api ?? ApiConfig.create();
  late final CartController _cart = widget.cart ?? CartController();
  late final DestinationSearch _search =
      widget.search ??
      (ApiConfig.useMock
          ? MockDestinationSearch()
          : ApiDestinationSearch(_api));

  late final OfflineMapController _offlineMap = widget.offlineMap ??
      OfflineMapController(
        api: ApiConfig.createOfflineMapApi(),
        openStore: ApiConfig.openOfflineStore,
        fetch: ApiConfig.createTileFetcher(),
      );

  @override
  void initState() {
    super.initState();
    PerfLog.start('keranjang-load');
    _cart.load().then((_) => PerfLog.stopAfterFrame('keranjang-load'));
    // baca keranjang yang tersimpan
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'NusantaraGo',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: Colors.teal),
        useMaterial3: true,
      ),
      home: TripHomeScreen(
        api: _api,
        cart: _cart,
        search: _search,
        offlineMap: _offlineMap,
      ),
    );
  }
}
