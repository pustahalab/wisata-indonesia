import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/app_theme.dart';
import '../../../../domain/models/custom_trip_model.dart';
import '../view_models/custom_trip_view_model.dart';
import 'combination_detail_screen.dart';

class AiItineraryScreen extends StatefulWidget {
  final CustomTripViewModel viewModel;
  final VoidCallback onOpenSaved;

  const AiItineraryScreen({
    super.key,
    required this.viewModel,
    required this.onOpenSaved,
  });

  @override
  State<AiItineraryScreen> createState() => _AiItineraryScreenState();
}

class _AiItineraryScreenState extends State<AiItineraryScreen> {
  static const List<String> _quickStyles = [
    'Foto sunrise',
    'Santai keluarga',
    'Kuliner lokal',
    'Hemat efisien',
  ];

  late final TextEditingController _styleController;

  @override
  void initState() {
    super.initState();
    _styleController = TextEditingController(
      text: widget.viewModel.travelStyle,
    );
  }

  @override
  void dispose() {
    _styleController.dispose();
    super.dispose();
  }

  void _showNotice(String message) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(message),
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 3),
        ),
      );
  }

  Future<void> _handleGenerate() async {
    HapticFeedback.selectionClick();
    FocusScope.of(context).unfocus();
    await widget.viewModel.generateAiItinerary(
      travelStyle: _styleController.text.trim(),
    );
  }

  void _handleOneClickBooking(AiRecommendedPackage pkg) {
    HapticFeedback.mediumImpact();
    final booking = widget.viewModel.bookAiPackageOneClick(pkg);
    if (booking == null) {
      _showNotice('Stok kamar atau armada belum mencukupi jumlah peserta.');
      return;
    }
    _showNotice(
      'Pemesanan 1 klik berhasil (${booking.bookingCode ?? 'NG-AI'}) untuk ${booking.destinationName}.',
    );
  }

  void _handleApplyToDetail(AiRecommendedPackage pkg) {
    widget.viewModel.applyAiRecommendedPackage(pkg);
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CombinationDetailScreen(
          viewModel: widget.viewModel,
          onOpenSaved: widget.onOpenSaved,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final palette = NusantaraColors.of(context);
    final isLargeText = MediaQuery.textScalerOf(context).scale(14) >= 17.0;

    return ListenableBuilder(
      listenable: vm,
      builder: (context, _) {
        final dest = vm.currentDestination;
        final aiResult = vm.aiItinerary;
        final isStale = aiResult != null && aiResult.destinationId != dest.id;

        return Scaffold(
          appBar: AppBar(
            titleSpacing: 16,
            title: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 30,
                  height: 30,
                  decoration: BoxDecoration(
                    color: palette.gold,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Icon(
                    Icons.home_work_rounded,
                    size: 18,
                    color: palette.ink,
                  ),
                ),
                const SizedBox(width: 9),
                const Flexible(
                  child: Text(
                    'NusantaraGo',
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                  ),
                ),
              ],
            ),
            actions: [
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: TextButton.icon(
                  key: const Key('btn_ai_open_saved'),
                  onPressed: widget.onOpenSaved,
                  style: TextButton.styleFrom(
                    foregroundColor: Colors.white,
                    backgroundColor: const Color(0xFF1C4A3D),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                  icon: const Icon(Icons.bookmark_outline, size: 16),
                  label: Text(
                    '${vm.savedTrips.length}',
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
              ),
            ],
          ),
          body: CustomScrollView(
            slivers: [
              SliverToBoxAdapter(
                child: Container(
                  color: palette.accent,
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Integrasi Jadwal AI & Pesan 1 Klik',
                        style: TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w800,
                          color: Colors.white,
                        ),
                      ),
                      const SizedBox(height: 4),
                      const Text(
                        'AI menyusun jadwal harian dari paket terbaik SPK agar siap dipesan dalam 1 klik.',
                        style: TextStyle(
                          fontSize: 13,
                          color: Color(0xFFD5E5DD),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: vm.destinations.map((d) {
                          final active = d.id == dest.id;
                          return InkWell(
                            key: Key('ai_dest_${d.id}'),
                            borderRadius: BorderRadius.circular(999),
                            onTap: () {
                              HapticFeedback.selectionClick();
                              vm.selectDestination(d.id);
                            },
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 7,
                              ),
                              decoration: BoxDecoration(
                                color: active
                                    ? palette.gold
                                    : const Color(0xFF1C4A3D),
                                borderRadius: BorderRadius.circular(999),
                                border: Border.all(
                                  color: active
                                      ? palette.gold
                                      : const Color(0xFF2E6656),
                                ),
                              ),
                              child: Text(
                                d.name,
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: active ? palette.ink : Colors.white,
                                ),
                              ),
                            ),
                          );
                        }).toList(),
                      ),
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        children: [
                          _MetaPill(
                            icon: Icons.calendar_today_outlined,
                            label: '${vm.days}H ${vm.days - 1}M',
                          ),
                          _MetaPill(
                            icon: Icons.group_outlined,
                            label: '${vm.pax} Orang',
                          ),
                          _MetaPill(icon: Icons.tune, label: vm.profile.label),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              SliverPadding(
                padding: const EdgeInsets.all(16),
                sliver: SliverList.list(
                  children: [
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const Text(
                              'Gaya Perjalanan',
                              style: TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: _quickStyles.map((style) {
                                final selected =
                                    _styleController.text.toLowerCase() ==
                                    style.toLowerCase();
                                return InkWell(
                                  borderRadius: BorderRadius.circular(999),
                                  onTap: () {
                                    setState(() {
                                      _styleController.text = style;
                                    });
                                    vm.setTravelStyle(style);
                                  },
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 11,
                                      vertical: 6,
                                    ),
                                    decoration: BoxDecoration(
                                      color: selected
                                          ? palette.accent
                                          : palette.bg,
                                      borderRadius: BorderRadius.circular(999),
                                      border: Border.all(
                                        color: selected
                                            ? palette.accent
                                            : palette.border,
                                      ),
                                    ),
                                    child: Text(
                                      style,
                                      style: TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w700,
                                        color: selected
                                            ? Colors.white
                                            : palette.ink,
                                      ),
                                    ),
                                  ),
                                );
                              }).toList(),
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              key: const Key('input_ai_travel_style'),
                              controller: _styleController,
                              decoration: const InputDecoration(
                                hintText:
                                    'Contoh: santai, foto sunrise, kuliner lokal',
                                isDense: true,
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 12),
                            FilledButton.icon(
                              key: const Key('btn_generate_ai_itinerary'),
                              style: FilledButton.styleFrom(
                                backgroundColor: palette.gold,
                                foregroundColor: palette.ink,
                                padding: const EdgeInsets.symmetric(
                                  vertical: 13,
                                  horizontal: 14,
                                ),
                              ),
                              onPressed: vm.isGeneratingAi
                                  ? null
                                  : _handleGenerate,
                              icon: vm.isGeneratingAi
                                  ? const SizedBox(
                                      width: 16,
                                      height: 16,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : const Icon(Icons.auto_awesome, size: 18),
                              label: Text(
                                vm.isGeneratingAi
                                    ? 'Menyusun Jadwal AI...'
                                    : 'Buat Rencana Perjalanan AI',
                                style: const TextStyle(
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 14),
                    if (vm.aiError != null)
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFDECEA),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFFF5B7B1)),
                        ),
                        child: Text(
                          vm.aiError!,
                          style: const TextStyle(
                            color: Color(0xFFB42318),
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      )
                    else if (aiResult == null)
                      Container(
                        padding: const EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          color: palette.surface,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: palette.border),
                        ),
                        child: Column(
                          children: [
                            Icon(
                              Icons.auto_awesome_outlined,
                              size: 32,
                              color: palette.accent,
                            ),
                            const SizedBox(height: 8),
                            const Text(
                              'Belum ada jadwal AI untuk sesi ini',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Pilih gaya perjalanan lalu tekan Buat Rencana Perjalanan AI untuk melihat paket tur tertaut dan tombol Pesan 1 Klik.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 13,
                                color: palette.muted,
                              ),
                            ),
                          ],
                        ),
                      )
                    else ...[
                      if (isStale)
                        Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: palette.amberBg,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: palette.gold),
                          ),
                          child: Text(
                            'Destinasi telah diganti ke ${dest.name}. Tekan Buat Rencana Perjalanan AI untuk menyusun ulang jadwal.',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: palette.ink,
                            ),
                          ),
                        ),
                      Card(
                        color: palette.surfaceAlt,
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Wrap(
                                spacing: 8,
                                runSpacing: 6,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 8,
                                      vertical: 3,
                                    ),
                                    decoration: BoxDecoration(
                                      color: palette.savingsBg,
                                      borderRadius: BorderRadius.circular(6),
                                    ),
                                    child: Text(
                                      aiResult.source.startsWith('gemini:')
                                          ? 'Gemini AI'
                                          : 'Mode Lokal SPK',
                                      style: TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w800,
                                        color: palette.savings,
                                      ),
                                    ),
                                  ),
                                  Text(
                                    '${aiResult.days.length} Hari Terjadwal',
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w700,
                                      color: palette.muted,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              Text(
                                aiResult.title,
                                style: const TextStyle(
                                  fontSize: 17,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                aiResult.summary,
                                style: TextStyle(
                                  fontSize: 13,
                                  color: palette.ink,
                                ),
                              ),
                              const SizedBox(height: 10),
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: palette.surface,
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: palette.border),
                                ),
                                child: Text(
                                  'Alasan Paket #1: ${aiResult.recommendedPackageReason}',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: palette.ink,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 14),
                      const Text(
                        'Paket Tur Tertaut (Pesan 1 Klik)',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 8),
                      ...aiResult.recommendedPackages.map(
                        (pkg) => Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(14),
                            side: BorderSide(
                              color: pkg.rank == 1
                                  ? palette.accent
                                  : palette.border,
                              width: pkg.rank == 1 ? 1.6 : 1,
                            ),
                          ),
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Wrap(
                                  spacing: 8,
                                  runSpacing: 4,
                                  crossAxisAlignment: WrapCrossAlignment.center,
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 3,
                                      ),
                                      decoration: BoxDecoration(
                                        color: pkg.rank == 1
                                            ? palette.amberBg
                                            : palette.accentBg,
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                      child: Text(
                                        '#${pkg.rank} · ${pkg.matchScorePct.toStringAsFixed(1)}% Cocok',
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w800,
                                          color: pkg.rank == 1
                                              ? palette.amber
                                              : palette.accent,
                                        ),
                                      ),
                                    ),
                                    Text(
                                      formatRupiah(pkg.finalTotal),
                                      style: TextStyle(
                                        fontSize: 15,
                                        fontWeight: FontWeight.w800,
                                        color: palette.accent,
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  '${pkg.accommodationName} + ${pkg.transportModel}',
                                  style: const TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  '${pkg.roomName} · ${pkg.totalDistanceKm.toStringAsFixed(2)} km · Hemat ${formatRupiah(pkg.costSaved)} · SAW ${pkg.sawScore.toStringAsFixed(3)}',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: palette.muted,
                                  ),
                                ),
                                const SizedBox(height: 10),
                                if (isLargeText)
                                  Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.stretch,
                                    children: [
                                      OutlinedButton(
                                        onPressed: () =>
                                            _handleApplyToDetail(pkg),
                                        child: const Text('Detail Paket'),
                                      ),
                                      const SizedBox(height: 6),
                                      FilledButton(
                                        key: Key(
                                          'btn_ai_one_click_rank_${pkg.rank}',
                                        ),
                                        style: FilledButton.styleFrom(
                                          backgroundColor: palette.gold,
                                          foregroundColor: palette.ink,
                                        ),
                                        onPressed: () =>
                                            _handleOneClickBooking(pkg),
                                        child: const Text('Pesan 1 Klik'),
                                      ),
                                    ],
                                  )
                                else
                                  Row(
                                    children: [
                                      Expanded(
                                        child: OutlinedButton(
                                          onPressed: () =>
                                              _handleApplyToDetail(pkg),
                                          child: const Text('Detail Paket'),
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: FilledButton(
                                          key: Key(
                                            'btn_ai_one_click_rank_${pkg.rank}',
                                          ),
                                          style: FilledButton.styleFrom(
                                            backgroundColor: palette.gold,
                                            foregroundColor: palette.ink,
                                          ),
                                          onPressed: () =>
                                              _handleOneClickBooking(pkg),
                                          child: const Text('Pesan 1 Klik'),
                                        ),
                                      ),
                                    ],
                                  ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      const Text(
                        'Jadwal Harian Hasil AI',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 8),
                      ...aiResult.days.map(
                        (d) => Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Wrap(
                                  spacing: 8,
                                  runSpacing: 4,
                                  crossAxisAlignment: WrapCrossAlignment.center,
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 3,
                                      ),
                                      decoration: BoxDecoration(
                                        color: palette.amberBg,
                                        borderRadius: BorderRadius.circular(6),
                                      ),
                                      child: Text(
                                        'Hari ${d.day}',
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w800,
                                          color: palette.amber,
                                        ),
                                      ),
                                    ),
                                    Text(
                                      d.theme,
                                      style: const TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 10),
                                ...d.activities.map(
                                  (a) => Padding(
                                    padding: const EdgeInsets.only(bottom: 8),
                                    child: Row(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 7,
                                            vertical: 3,
                                          ),
                                          decoration: BoxDecoration(
                                            color: palette.bg,
                                            borderRadius: BorderRadius.circular(
                                              6,
                                            ),
                                            border: Border.all(
                                              color: palette.border,
                                            ),
                                          ),
                                          child: Text(
                                            a.time,
                                            style: TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w800,
                                              color: palette.accent,
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 10),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                '${a.activity} (${a.location})',
                                                style: const TextStyle(
                                                  fontSize: 13,
                                                  fontWeight: FontWeight.w700,
                                                ),
                                              ),
                                              if (a.packageNote.isNotEmpty) ...[
                                                const SizedBox(height: 2),
                                                Text(
                                                  a.packageNote,
                                                  style: TextStyle(
                                                    fontSize: 12,
                                                    color: palette.accent,
                                                    fontWeight: FontWeight.w600,
                                                  ),
                                                ),
                                              ],
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      if (aiResult.tips.isNotEmpty)
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: palette.bg,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: palette.border),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Tips Perjalanan',
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              const SizedBox(height: 6),
                              ...aiResult.tips.map(
                                (tip) => Padding(
                                  padding: const EdgeInsets.only(bottom: 4),
                                  child: Text(
                                    '• $tip',
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: palette.muted,
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _MetaPill extends StatelessWidget {
  final IconData icon;
  final String label;

  const _MetaPill({required this.icon, required this.label});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(
        color: const Color(0xFF1C4A3D),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: Colors.white),
          const SizedBox(width: 5),
          Text(
            label,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: Colors.white,
            ),
          ),
        ],
      ),
    );
  }
}
