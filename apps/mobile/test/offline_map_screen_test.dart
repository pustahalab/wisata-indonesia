import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:nusantarago_mobile/data/offline/offline_store.dart';
import 'package:nusantarago_mobile/data/repositories/mock_offline_map_api.dart';
import 'package:nusantarago_mobile/data/repositories/tile_fetchers.dart';
import 'package:nusantarago_mobile/ui/features/offline_map/view_models/offline_map_controller.dart';
import 'package:nusantarago_mobile/ui/features/offline_map/views/offline_map_screen.dart';

Future<void> _open(WidgetTester tester) async {
  final controller = OfflineMapController(
    api: MockOfflineMapApi(),
    openStore: () async => MemoryOfflineStore(),
    fetch: mockTileFetcher(),
  );
  await tester.pumpWidget(
      MaterialApp(home: OfflineMapScreen(controller: controller)));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('tombol unduh per wilayah, dialog memuat jumlah tile dan ukuran',
      (tester) async {
    await _open(tester);
    expect(find.text('Unduh peta Kab. Manggarai Barat'), findsOneWidget);
    expect(find.text('Unduh peta Kab. Sumba Barat Daya'), findsOneWidget);

    await tester.tap(find.text('Unduh peta Kab. Manggarai Barat'));
    await tester.pumpAndSettle();
    expect(find.textContaining('311 potongan peta'), findsOneWidget);
    expect(find.textContaining('5,9 MB'), findsWidgets);
  });

  testWidgets('setelah diunduh peta bisa dibuka dan menampilkan tile serta pin',
      (tester) async {
    await _open(tester);
    await tester.tap(find.text('Unduh peta Kab. Manggarai Barat'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Unduh'));
    await tester.pumpAndSettle();

    expect(find.text('Buka peta'), findsOneWidget);
    expect(find.text('Unduh peta Kab. Sumba Barat Daya'), findsOneWidget);

    await tester.tap(find.text('Buka peta'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Mode offline'), findsOneWidget);
    expect(find.byType(Image), findsWidgets);
    expect(find.byIcon(Icons.location_on), findsNWidgets(4));
  });
}
