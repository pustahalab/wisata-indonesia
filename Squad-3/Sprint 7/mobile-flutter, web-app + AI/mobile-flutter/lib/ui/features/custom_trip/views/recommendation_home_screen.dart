import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../domain/models/custom_trip_model.dart';
import '../../../core/app_theme.dart';
import '../view_models/custom_trip_view_model.dart';
import 'combination_detail_screen.dart';
import 'compare_combinations_sheet.dart';
import 'spk_matrix_sheet.dart';

class RecommendationHomeScreen extends StatelessWidget {
  final CustomTripViewModel viewModel;
  final VoidCallback onOpenSaved;

  const RecommendationHomeScreen({
    super.key,
    required this.viewModel,
    required this.onOpenSaved,
  });

  void _openDetail(BuildContext context, CombinationEvaluation item) {
    viewModel.selectCombination(item);
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => CombinationDetailScreen(
          viewModel: viewModel,
          onOpenSaved: onOpenSaved,
        ),
      ),
    );
  }

  void _openSpkSheet(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => SpkMatrixSheet(viewModel: viewModel),
    );
  }

  void _openCompareSheet(BuildContext context) {
    final evals = viewModel.rankingResult.evaluations;
    if (evals.length < 2) return;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => CompareCombinationsSheet(
        first: evals[0],
        second: evals[1],
        onChoose: (picked) {
          Navigator.of(context).pop();
          _openDetail(context, picked);
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: viewModel,
      builder: (context, _) {
        final palette = NusantaraColors.of(context);
        final dest = viewModel.currentDestination;
        final result = viewModel.rankingResult;
        final savedCount = viewModel.savedTrips.length;

        return Scaffold(
          appBar: AppBar(
            backgroundColor: palette.accent,
            foregroundColor: Colors.white,
            titleSpacing: 16,
            title: Row(
              children: [
                Container(
                  width: 30,
                  height: 30,
                  decoration: BoxDecoration(
                    color: palette.gold,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Icon(
                    Icons.home_work_outlined,
                    color: palette.ink,
                    size: 18,
                  ),
                ),
                const SizedBox(width: 10),
                const Expanded(
                  child: Text(
                    'NusantaraGo',
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 18,
                      letterSpacing: -0.2,
                      color: Colors.white,
                    ),
                  ),
                ),
              ],
            ),
            actions: [
              IconButton(
                key: const Key('btn_quick_to_ai'),
                tooltip: 'Susun Jadwal AI',
                constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                onPressed: () {
                  HapticFeedback.selectionClick();
                  viewModel.setNavIndex(1);
                  viewModel.generateAiItinerary();
                },
                icon: Icon(Icons.auto_awesome, color: palette.gold),
              ),
              IconButton(
                key: const Key('btn_open_saved_trips'),
                tooltip: 'Riwayat Paket Kustom',
                constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                onPressed: () {
                  HapticFeedback.selectionClick();
                  onOpenSaved();
                },
                icon: Badge.count(
                  count: savedCount,
                  isLabelVisible: savedCount > 0,
                  backgroundColor: palette.gold,
                  textColor: palette.ink,
                  child: const Icon(
                    Icons.receipt_long_outlined,
                    color: Colors.white,
                  ),
                ),
              ),
              const SizedBox(width: 4),
            ],
          ),
          body: ListView(
            padding: const EdgeInsets.only(bottom: 28),
            children: [
              // Pita masthead Volcanic Pine selaras dengan Sprint 5
              Container(
                width: double.infinity,
                color: palette.accent,
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Prioritas paket kustom (SAW & TOPSIS):',
                      style: TextStyle(
                        fontSize: 11.5,
                        color: Color(0xFFC2D4CC),
                      ),
                    ),
                    const SizedBox(height: 8),
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: SpkProfile.values.map((p) {
                          final active = p == viewModel.profile;
                          return Padding(
                            padding: const EdgeInsets.only(right: 8),
                            child: InkWell(
                              key: Key('chip_profile_${p.name}'),
                              borderRadius: BorderRadius.circular(10),
                              onTap: () => viewModel.selectProfile(p),
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 8,
                                ),
                                decoration: BoxDecoration(
                                  color: active
                                      ? palette.gold
                                      : const Color(0xFF1C4A3D),
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(
                                    color: active
                                        ? palette.gold
                                        : Colors.white.withValues(alpha: 0.28),
                                  ),
                                ),
                                child: Text(
                                  p.label,
                                  style: TextStyle(
                                    color: active ? palette.ink : Colors.white,
                                    fontWeight: FontWeight.w700,
                                    fontSize: 12,
                                  ),
                                ),
                              ),
                            ),
                          );
                        }).toList(),
                      ),
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _buildDestinationSelector(context, palette),
                    const SizedBox(height: 14),
                    _buildConfigCard(context, palette),
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Kombinasi Terdekat · ${dest.name}',
                                style: TextStyle(
                                  fontSize: 17,
                                  fontWeight: FontWeight.w800,
                                  color: palette.ink,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '${result.totalEvaluated} pasangan terfilter dalam ${viewModel.maxRadiusKm.toStringAsFixed(1)} km · Spearman ${result.spearmanRho.toStringAsFixed(2)}',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: palette.muted,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        OutlinedButton.icon(
                          key: const Key('btn_open_spk_home'),
                          onPressed: () => _openSpkSheet(context),
                          icon: const Icon(Icons.tune, size: 16),
                          label: const Text('Bobot SPK'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    if (result.evaluations.isEmpty)
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Column(
                            children: [
                              Text(
                                'Belum ada kombinasi penginapan dan armada dalam radius serta stok saat ini.',
                                textAlign: TextAlign.center,
                                style: TextStyle(color: palette.muted),
                              ),
                              const SizedBox(height: 10),
                              OutlinedButton(
                                onPressed: () => viewModel.setMaxRadius(10.0),
                                child: const Text('Perlebar Radius ke 10 km'),
                              ),
                            ],
                          ),
                        ),
                      )
                    else ...[
                      if (result.evaluations.length >= 2)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: Wrap(
                            spacing: 8,
                            runSpacing: 4,
                            alignment: WrapAlignment.spaceBetween,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Text(
                                'Prioritas aktif: ${viewModel.profile.label}',
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: palette.c5,
                                ),
                              ),
                              TextButton.icon(
                                key: const Key('btn_compare_top2_home'),
                                onPressed: () => _openCompareSheet(context),
                                icon: const Icon(
                                  Icons.compare_arrows,
                                  size: 17,
                                ),
                                label: const Text('Bandingkan Top 2'),
                              ),
                            ],
                          ),
                        ),
                      ...result.evaluations
                          .take(6)
                          .map(
                            (item) => Padding(
                              padding: const EdgeInsets.only(bottom: 12),
                              child: _CombinationCard(
                                item: item,
                                palette: palette,
                                onOpenDetail: () => _openDetail(context, item),
                                onQuickSave: () {
                                  viewModel.selectCombination(item);
                                  final saved = viewModel.saveActivePlan();
                                  if (saved != null) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                        content: Text(
                                          'Paket ${saved.destinationName} (${saved.accommodation.name}) disimpan.',
                                        ),
                                      ),
                                    );
                                  }
                                },
                              ),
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

  Widget _buildDestinationSelector(
    BuildContext context,
    NusantaraColors palette,
  ) {
    final compactScale = MediaQuery.textScalerOf(context).scale(14) >= 17.0;
    final cardHeight = compactScale ? 164.0 : 128.0;
    return SizedBox(
      height: cardHeight,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: viewModel.destinations.length,
        separatorBuilder: (_, _) => const SizedBox(width: 10),
        itemBuilder: (context, idx) {
          final dest = viewModel.destinations[idx];
          final selected = dest.id == viewModel.selectedDestinationId;
          return SizedBox(
            width: compactScale ? 265 : 245,
            child: InkWell(
              key: Key('dest_card_${dest.id}'),
              borderRadius: BorderRadius.circular(14),
              onTap: () => viewModel.selectDestination(dest.id),
              child: Ink(
                decoration: BoxDecoration(
                  color: selected ? palette.selectedBg : palette.surface,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: selected ? palette.selectedBorder : palette.border,
                    width: selected ? 1.8 : 1,
                  ),
                ),
                padding: const EdgeInsets.all(10),
                child: Row(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(10),
                      child: Image.asset(
                        dest.assetPath,
                        width: 78,
                        height: cardHeight - 22,
                        fit: BoxFit.cover,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 7,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: selected
                                  ? palette.accent
                                  : palette.surfaceAlt,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              dest.category,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w700,
                                color: selected ? Colors.white : palette.accent,
                              ),
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            dest.name,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w800,
                              color: palette.ink,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Tiket ${formatRupiah(dest.ticketPrice)}',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: palette.c5,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildConfigCard(BuildContext context, NusantaraColors palette) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Atur Rencana Perjalanan',
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: palette.ink,
                    ),
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: palette.savingsBg,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    viewModel.pax >= 6
                        ? 'Diskon Rombongan 10%'
                        : viewModel.pax >= 4
                        ? 'Diskon Rombongan 5%'
                        : 'Potongan Paket 5%',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: palette.savings,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                SegmentedButton<int>(
                  segments: const [
                    ButtonSegment(value: 2, label: Text('2H1M')),
                    ButtonSegment(value: 3, label: Text('3H2M')),
                    ButtonSegment(value: 4, label: Text('4H3M')),
                  ],
                  selected: {viewModel.days},
                  onSelectionChanged: (s) => viewModel.setDays(s.first),
                ),
                Container(
                  decoration: BoxDecoration(
                    color: palette.bg,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: palette.border),
                  ),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 4,
                    vertical: 2,
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        key: const Key('btn_pax_minus'),
                        onPressed: viewModel.pax > 1
                            ? () => viewModel.adjustPax(-1)
                            : null,
                        icon: const Icon(Icons.remove, size: 18),
                      ),
                      Text(
                        '${viewModel.pax} Org',
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 13,
                        ),
                      ),
                      IconButton(
                        key: const Key('btn_pax_plus'),
                        onPressed: viewModel.pax < 12
                            ? () => viewModel.adjustPax(1)
                            : null,
                        icon: const Icon(Icons.add, size: 18),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Radius Pencarian Terdekat',
                    style: TextStyle(fontSize: 12, color: palette.muted),
                  ),
                ),
                Text(
                  '${viewModel.maxRadiusKm.toStringAsFixed(1)} km',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: palette.accent,
                  ),
                ),
              ],
            ),
            Slider(
              key: const Key('slider_radius_home'),
              value: viewModel.maxRadiusKm,
              min: 1.0,
              max: 10.0,
              divisions: 18,
              onChanged: viewModel.setMaxRadius,
            ),
          ],
        ),
      ),
    );
  }
}

class _CombinationCard extends StatelessWidget {
  final CombinationEvaluation item;
  final NusantaraColors palette;
  final VoidCallback onOpenDetail;
  final VoidCallback onQuickSave;

  const _CombinationCard({
    required this.item,
    required this.palette,
    required this.onOpenDetail,
    required this.onQuickSave,
  });

  @override
  Widget build(BuildContext context) {
    final isTop = item.rank == 1;
    final primaryBtnStyle = FilledButton.styleFrom(
      backgroundColor: palette.gold,
      foregroundColor: palette.ink,
      textStyle: const TextStyle(fontWeight: FontWeight.w700),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
    );

    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(
          color: isTop ? palette.accent : palette.border,
          width: isTop ? 1.8 : 1,
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: Image.asset(
                    item.accommodation.assetPath,
                    width: 72,
                    height: 72,
                    fit: BoxFit.cover,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: isTop ? palette.gold : palette.accentBg,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              '#${item.rank} ${item.recommendationLabel}',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w800,
                                color: isTop ? palette.ink : palette.c5,
                              ),
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: palette.surfaceAlt,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              'SAW ${item.sawScore.toStringAsFixed(3)}',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                color: palette.accent,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        item.accommodation.name,
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w800,
                          color: palette.ink,
                        ),
                      ),
                      Text(
                        '${item.accommodation.roomName} · ${item.accommodationDistanceKm.toStringAsFixed(2)} km',
                        style: TextStyle(fontSize: 12, color: palette.muted),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: palette.bg,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: palette.border),
              ),
              child: Column(
                children: [
                  Row(
                    children: [
                      Icon(
                        Icons.directions_car_outlined,
                        size: 17,
                        color: palette.accent,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '${item.transport.modelName} (${item.transport.rentalScheme.label})',
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      Text(
                        '${item.transportDistanceKm.toStringAsFixed(2)} km',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: palette.c5,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Icon(Icons.schedule, size: 16, color: palette.savings),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '${item.estimatedTravelMinutes} mnt tempuh · Hemat ${item.timeSavedMinutes} mnt',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: palette.savings,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            if (MediaQuery.textScalerOf(context).scale(14) >= 17.0)
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    formatRupiah(item.pricing.finalTotal),
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                      color: palette.accent,
                    ),
                  ),
                  Text(
                    'Hemat ${formatRupiah(item.pricing.costSaved)} vs pesan terpisah',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: palette.savings,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          key: Key('btn_detail_${item.comboId}'),
                          onPressed: onOpenDetail,
                          child: const Text('Detail'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: FilledButton(
                          key: Key('btn_quick_save_${item.comboId}'),
                          style: primaryBtnStyle,
                          onPressed: onQuickSave,
                          child: const Text('Simpan'),
                        ),
                      ),
                    ],
                  ),
                ],
              )
            else
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          formatRupiah(item.pricing.finalTotal),
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w800,
                            color: palette.accent,
                          ),
                        ),
                        Text(
                          'Hemat ${formatRupiah(item.pricing.costSaved)} vs pesan terpisah',
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: palette.savings,
                          ),
                        ),
                      ],
                    ),
                  ),
                  OutlinedButton(
                    key: Key('btn_detail_${item.comboId}'),
                    onPressed: onOpenDetail,
                    child: const Text('Detail'),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    key: Key('btn_quick_save_${item.comboId}'),
                    style: primaryBtnStyle,
                    onPressed: onQuickSave,
                    child: const Text('Simpan'),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}
