import 'package:material_ui/material_ui.dart';

import '../../../../domain/models/offline_map.dart';
import '../../../../data/repositories/offline_map_api.dart';
import '../../../core/format.dart';
import '../view_models/offline_map_controller.dart';
import 'offline_map_viewer_screen.dart';


/// Daftar paket peta offline: unduh, perbarui, buka, dan hapus.
class OfflineMapScreen extends StatefulWidget {
  const OfflineMapScreen({super.key, required this.controller});

  final OfflineMapController controller;

  @override
  State<OfflineMapScreen> createState() => _OfflineMapScreenState();
}

class _OfflineMapScreenState extends State<OfflineMapScreen> {
  @override
  void initState() {
    super.initState();
    widget.controller.load();
  }

  Future<void> _startDownload(RegionEntry e) async {
    final c = widget.controller;
    final OfflineManifest manifest;
    try {
      manifest = await c.preview(e.regencyId);
    } on OfflineMapApiException catch (err) {
      _snack(err.message);
      return;
    } catch (_) {
      _snack('Tidak bisa terhubung ke server');
      return;
    }
    if (!mounted) return;

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Unduh peta ${shortRegionName(e.name)}?'),
        content: Text(
          '${manifest.totalTiles} potongan peta, perkiraan '
          '${sizeLabel(manifest.estimatedBytes)}. '
          'Disarankan memakai Wi-Fi.',
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Batal')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Unduh')),
        ],
      ),
    );
    if (ok != true || !mounted) return;

    final done = await c.download(manifest);
    if (done) _snack('Peta ${shortRegionName(e.name)} siap dipakai tanpa sinyal');
  }

  Future<void> _confirmRemove(RegionEntry e) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Hapus peta ${shortRegionName(e.name)}?'),
        content: const Text('Peta ini tidak bisa dibuka lagi tanpa sinyal '
            'sampai diunduh ulang.'),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Batal')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Hapus')),
        ],
      ),
    );
    if (ok == true) await widget.controller.remove(e.regencyId);
  }

  Future<void> _open(RegionEntry e) async {
    final store = await widget.controller.store;
    if (!mounted) return;
    Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) =>
          OfflineMapViewerScreen(store: store, package: e.package!),
    ));
  }

  void _snack(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(msg)));
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) {
        final entries = c.entries;
        return Scaffold(
          appBar: AppBar(title: const Text('Peta offline')),
          body: Column(
            children: [
              if (c.loadError != null)
                MaterialBanner(
                  content: Text(
                      'Tidak ada koneksi. Yang tampil hanya peta yang sudah '
                      'diunduh. (${c.loadError})'),
                  leading: const Icon(Icons.cloud_off),
                  actions: [
                    TextButton(
                        onPressed: c.loading ? null : c.load,
                        child: const Text('Coba lagi')),
                  ],
                ),
              if (c.loading) const LinearProgressIndicator(),
              Expanded(
                child: entries.isEmpty && !c.loading
                    ? const Center(
                        child: Padding(
                          padding: EdgeInsets.all(24),
                          child: Text(
                              'Belum ada paket peta. Sambungkan ke internet '
                              'untuk melihat wilayah yang bisa diunduh.',
                              textAlign: TextAlign.center),
                        ),
                      )
                    : ListView.builder(
                        padding: const EdgeInsets.all(12),
                        itemCount: entries.length,
                        itemBuilder: (_, i) => _RegionCard(
                          entry: entries[i],
                          busy: c.isDownloading,
                          canDownload: c.loadError == null,
                          onDownload: () => _startDownload(entries[i]),
                          onCancel: c.cancelDownload,
                          onOpen: () => _open(entries[i]),
                          onRemove: () => _confirmRemove(entries[i]),
                        ),
                      ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _RegionCard extends StatelessWidget {
  const _RegionCard({
    required this.entry,
    required this.busy,
    required this.canDownload,
    required this.onDownload,
    required this.onCancel,
    required this.onOpen,
    required this.onRemove,
  });

  final RegionEntry entry;
  final bool busy; // ada unduhan lain yang sedang berjalan
  final bool canDownload;
  final VoidCallback onDownload;
  final VoidCallback onCancel;
  final VoidCallback onOpen;
  final VoidCallback onRemove;

  String get _subtitle {
    final parts = <String>[
      if (entry.provinceName != null) entry.provinceName!,
      if (entry.destinationCount != null)
        '${entry.destinationCount} destinasi',
    ];
    return parts.join(' • ');
  }

  @override
  Widget build(BuildContext context) {
    final pkg = entry.package;
    final short = shortRegionName(entry.name);

    final Widget actions;
    switch (entry.status) {
      case OfflineStatus.downloading:
        actions = Row(children: [
          Expanded(
              child: LinearProgressIndicator(
                  value: entry.progress == 0 ? null : entry.progress)),
          const SizedBox(width: 8),
          Text('${(entry.progress * 100).floor()}%'),
          TextButton(onPressed: onCancel, child: const Text('Batal')),
        ]);
      case OfflineStatus.notDownloaded:
        actions = FilledButton.icon(
          onPressed: busy || !canDownload ? null : onDownload,
          icon: const Icon(Icons.download),
          label: Text('Unduh peta $short'),
        );
      case OfflineStatus.downloaded:
      case OfflineStatus.updateAvailable:
        final outdated = entry.status == OfflineStatus.updateAvailable;
        actions = Wrap(spacing: 8, children: [
          FilledButton.icon(
              onPressed: onOpen,
              icon: const Icon(Icons.map),
              label: const Text('Buka peta')),
          if (outdated)
            OutlinedButton.icon(
                onPressed: busy || !canDownload ? null : onDownload,
                icon: const Icon(Icons.refresh),
                label: const Text('Perbarui')),
          TextButton.icon(
              onPressed: busy ? null : onRemove,
              icon: const Icon(Icons.delete_outline),
              label: const Text('Hapus')),
        ]);
    }

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(entry.name, style: Theme.of(context).textTheme.titleMedium),
            if (_subtitle.isNotEmpty) Text(_subtitle),
            if (pkg != null) ...[
              const SizedBox(height: 4),
              Text(
                'Tersimpan di HP: ${sizeLabel(pkg.bytes)}, '
                '${pkg.tileCount} potongan peta, ${dateLabel(pkg.downloadedAt.toLocal())}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
            if (entry.status == OfflineStatus.updateAvailable)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text('Data destinasi di wilayah ini sudah berubah.',
                    style: TextStyle(color: Theme.of(context).colorScheme.tertiary)),
              ),
            if (entry.error != null)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(entry.error!,
                    style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ),
            const SizedBox(height: 12),
            actions,
          ],
        ),
      ),
    );
  }
}
