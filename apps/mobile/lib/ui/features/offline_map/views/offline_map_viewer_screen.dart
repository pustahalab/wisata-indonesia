import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import '../../../../data/offline/offline_store.dart';
import '../../../../domain/models/offline_map.dart';
import '../../../../domain/offline/tile_math.dart';
import '../../../core/format.dart';

/// Menampilkan peta dari tile yang tersimpan di HP. Layar ini TIDAK memanggil
/// internet sama sekali, jadi berfungsi walaupun sinyal hilang.
class OfflineMapViewerScreen extends StatefulWidget {
  const OfflineMapViewerScreen({
    super.key,
    required this.store,
    required this.package,
  });

  final OfflineStore store;
  final OfflinePackage package;

  @override
  State<OfflineMapViewerScreen> createState() => _OfflineMapViewerScreenState();
}

class _OfflineMapViewerScreenState extends State<OfflineMapViewerScreen> {
  /// Zoom awal: level paling detail yang jumlah tile-nya masih ringan dirender.
  static const _maxTilesAtStart = 120;

  late int _zoom = _initialZoom();

  int _initialZoom() {
    final levels = widget.package.levels;
    var z = levels.first.z;
    for (final l in levels) {
      if (l.count <= _maxTilesAtStart) z = l.z;
    }
    return z;
  }

  TileLevel get _level =>
      widget.package.levels.firstWhere((l) => l.z == _zoom);

  @override
  Widget build(BuildContext context) {
    final pkg = widget.package;
    final level = _level;
    final width = level.columns * tileSize.toDouble();
    final height = level.rows * tileSize.toDouble();

    return Scaffold(
      appBar: AppBar(title: Text(shortRegionName(pkg.name))),
      body: Column(
        children: [
          Container(
            width: double.infinity,
            color: Theme.of(context).colorScheme.secondaryContainer,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: const Row(children: [
              Icon(Icons.offline_pin, size: 18),
              SizedBox(width: 8),
              Expanded(
                  child: Text('Mode offline: peta dibaca dari penyimpanan HP')),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Row(children: [
              const Text('Zoom'),
              Expanded(
                child: Slider(
                  min: pkg.zoomMin.toDouble(),
                  max: pkg.zoomMax.toDouble(),
                  divisions: pkg.zoomMax - pkg.zoomMin == 0
                      ? null
                      : pkg.zoomMax - pkg.zoomMin,
                  value: _zoom.toDouble(),
                  label: '$_zoom',
                  onChanged: pkg.zoomMax == pkg.zoomMin
                      ? null
                      : (v) => setState(() => _zoom = v.round()),
                ),
              ),
              Text('$_zoom'),
            ]),
          ),
          Expanded(
            child: ClipRect(
              child: InteractiveViewer(
                constrained: false,
                minScale: 0.2,
                maxScale: 4,
                boundaryMargin: const EdgeInsets.all(200),
                child: SizedBox(
                  key: ValueKey('peta-$_zoom'),
                  width: width,
                  height: height,
                  child: Stack(children: [
                    for (var x = level.xMin; x <= level.xMax; x++)
                      for (var y = level.yMin; y <= level.yMax; y++)
                        Positioned(
                          left: (x - level.xMin) * tileSize.toDouble(),
                          top: (y - level.yMin) * tileSize.toDouble(),
                          width: tileSize.toDouble(),
                          height: tileSize.toDouble(),
                          child: _TileImage(
                            future: widget.store
                                .getTile(pkg.regencyId, level.z, x, y),
                          ),
                        ),
                    for (final pin in pkg.pins) _pinMarker(pin, level),
                  ]),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _pinMarker(OfflinePin pin, TileLevel level) {
    final p = lonLatToTile(pin.longitude, pin.latitude, level.z);
    final left = (p.x - level.xMin) * tileSize;
    final top = (p.y - level.yMin) * tileSize;
    const size = 36.0;
    return Positioned(
      left: left - size / 2,
      top: top - size, // ujung bawah ikon tepat di titik koordinat
      width: size,
      height: size,
      child: Tooltip(
        message: pin.category == null ? pin.name : '${pin.name} • ${pin.category}',
        triggerMode: TooltipTriggerMode.tap,
        child: Icon(Icons.location_on,
            size: size, color: Theme.of(context).colorScheme.error),
      ),
    );
  }
}

class _TileImage extends StatelessWidget {
  const _TileImage({required this.future});

  final Future<Uint8List?> future;

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Uint8List?>(
      future: future,
      builder: (context, snap) {
        final bytes = snap.data;
        if (bytes == null) {
          return ColoredBox(
            color: Theme.of(context).colorScheme.surfaceContainerHighest,
            child: snap.connectionState == ConnectionState.done
                ? const Center(child: Text('tidak ada di HP'))
                : null,
          );
        }
        return Image.memory(bytes,
            fit: BoxFit.fill, gaplessPlayback: true, filterQuality: FilterQuality.low);
      },
    );
  }
}
