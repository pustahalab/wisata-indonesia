import 'dart:convert';
import 'dart:io';

import '../../ui/core/app_theme.dart';
import '../models/custom_trip_model.dart';

class AiItineraryUseCase {
  double computeMatchScorePct(double sawScore, double topsisScore, int rank) {
    final saw = sawScore.clamp(0.0, 1.0);
    final topsis = topsisScore.clamp(0.0, 1.0);
    final blended = (saw * 0.72 + topsis * 0.28) * 100.0;
    final rankAnchor = rank == 1 ? 94.0 : (rank == 2 ? 87.0 : 80.0);
    final adjusted = blended * 0.45 + rankAnchor * 0.55;
    final cap = rank == 1 ? 99.0 : (rank == 2 ? 91.0 : 84.0);
    final floor = rank == 1 ? 88.0 : (rank == 2 ? 79.0 : 70.0);
    return double.parse(adjusted.clamp(floor, cap).toStringAsFixed(1));
  }

  AiRecommendedPackage summarizeEvaluation(CombinationEvaluation e) {
    return AiRecommendedPackage(
      rank: e.rank,
      comboId: e.comboId,
      label: e.recommendationLabel,
      matchScorePct: computeMatchScorePct(e.sawScore, e.topsisScore, e.rank),
      accommodationId: e.accommodation.id,
      accommodationName: e.accommodation.name,
      roomName: e.accommodation.roomName,
      facilities: e.accommodation.facilities,
      transportId: e.transport.id,
      transportModel: e.transport.modelName,
      hubName: e.transport.hubName,
      totalDistanceKm: e.totalDistanceKm,
      estimatedTravelMinutes: e.estimatedTravelMinutes,
      timeSavedMinutes: e.timeSavedMinutes,
      finalTotal: e.pricing.finalTotal,
      costSaved: e.pricing.costSaved,
      roomsNeeded: e.pricing.roomsNeeded,
      vehiclesNeeded: e.pricing.vehiclesNeeded,
      sawScore: e.sawScore,
      topsisScore: e.topsisScore,
    );
  }

  ({
    String label,
    String morningTime,
    String morningPrefix,
    String afternoonNote,
  })
  _pickStyleFlavor(String travelStyle) {
    final s = travelStyle.toLowerCase();
    if (s.contains('sunrise') || s.contains('foto')) {
      return (
        label: 'Foto Sunrise & Pemandangan',
        morningTime: '04:00',
        morningPrefix: 'Sesi golden hour dan foto sunrise di',
        afternoonNote:
            'Singgah di titik pandang terbaik untuk dokumentasi panorama.',
      );
    }
    if (s.contains('kuliner') || s.contains('makan')) {
      return (
        label: 'Wisata Kuliner Lokal',
        morningTime: '07:30',
        morningPrefix: 'Kunjungan pagi sekaligus sarapan khas sekitar',
        afternoonNote: 'Mencicipi kuliner lokal rekomendasi warga sekitar.',
      );
    }
    if (s.contains('hemat') || s.contains('backpacker')) {
      return (
        label: 'Hemat & Efisien',
        morningTime: '07:00',
        morningPrefix: 'Rute ringkas hemat waktu menuju',
        afternoonNote:
            'Maksimalkan spot alam terbuka dan warung lokal ramah anggaran.',
      );
    }
    if (s.contains('santai') || s.contains('keluarga')) {
      return (
        label: 'Santai Keluarga',
        morningTime: '08:30',
        morningPrefix: 'Perjalanan santai bersama keluarga menuju',
        afternoonNote: 'Jeda istirahat cukup panjang agar tetap nyaman.',
      );
    }
    return (
      label: travelStyle.trim().isEmpty
          ? 'Seimbang Alam & Budaya'
          : travelStyle.trim(),
      morningTime: '06:30',
      morningPrefix: 'Perjalanan pagi menuju',
      afternoonNote: 'Eksplorasi santai kawasan sekitar dan kuliner lokal.',
    );
  }

  AiItineraryResult generateLocalItinerary({
    required DestinationItem destination,
    required int days,
    required int pax,
    required RankingResult ranking,
    String travelStyle = '',
  }) {
    final safeDays = days.clamp(1, 7);
    final topPackages = ranking.evaluations
        .take(3)
        .map(summarizeEvaluation)
        .toList();
    if (topPackages.isEmpty) {
      throw StateError(
        'Tidak ada kombinasi paket tur dalam filter radius dan stok saat ini.',
      );
    }

    final p = topPackages.first;
    final highlights = destination.highlights.isEmpty
        ? [destination.name]
        : destination.highlights;
    final flavor = _pickStyleFlavor(travelStyle);

    final itineraryDays = List<AiItineraryDay>.generate(safeDays, (i) {
      final day = i + 1;
      final spot = highlights[i % highlights.length];

      if (day == 1) {
        return AiItineraryDay(
          day: day,
          theme: 'Kedatangan & Eksplorasi $spot',
          activities: [
            AiItineraryActivity(
              time: '08:30',
              activity:
                  'Penjemputan peserta ($pax orang) menggunakan ${p.transportModel}',
              location: p.hubName,
              packageNote:
                  'Armada paket #1 (${p.transportModel}), estimasi tempuh ${p.estimatedTravelMinutes} menit.',
            ),
            AiItineraryActivity(
              time: '11:00',
              activity:
                  'Check-in dan istirahat singkat di ${p.accommodationName} (${p.roomName})',
              location: p.accommodationName,
              packageNote:
                  'Kebutuhan ${p.roomsNeeded} kamar. Fasilitas: ${p.facilities.join(', ')}.',
            ),
            AiItineraryActivity(
              time: '14:30',
              activity: 'Eksplorasi utama: $spot',
              location: destination.name,
              packageNote:
                  '${flavor.afternoonNote} Total jarak kombinasi ${p.totalDistanceKm.toStringAsFixed(2)} km.',
            ),
          ],
        );
      }

      if (day == safeDays) {
        return AiItineraryDay(
          day: day,
          theme: 'Penutup & Kepulangan',
          activities: [
            AiItineraryActivity(
              time: flavor.morningTime,
              activity:
                  '${flavor.morningPrefix} $spot dan sarapan di ${p.accommodationName}',
              location: destination.name,
              packageNote:
                  'Hemat waktu tempuh sekitar ${p.timeSavedMinutes} menit dari rute terintegrasi.',
            ),
            AiItineraryActivity(
              time: '12:00',
              activity:
                  'Check-out penginapan dan pengantaran pulang bersama ${p.transportModel}',
              location: p.hubName,
              packageNote:
                  'Total paket 1 klik ${formatRupiah(p.finalTotal)} (hemat ${formatRupiah(p.costSaved)}).',
            ),
          ],
        );
      }

      return AiItineraryDay(
        day: day,
        theme: 'Eksplorasi Penuh $spot',
        activities: [
          AiItineraryActivity(
            time: flavor.morningTime,
            activity:
                '${flavor.morningPrefix} $spot bersama ${p.transportModel}',
            location: destination.name,
            packageNote:
                'Didukung ${p.vehiclesNeeded} unit armada dari ${p.hubName}.',
          ),
          AiItineraryActivity(
            time: '13:00',
            activity:
                'Aktivitas santai (${flavor.label}) di sekitar ${destination.region}',
            location: destination.region,
            packageNote:
                'Kembali beristirahat di ${p.accommodationName} (${p.roomName}).',
          ),
        ],
      );
    });

    final nights = safeDays > 1 ? safeDays - 1 : 1;
    return AiItineraryResult(
      source: 'fallback-local',
      destinationId: destination.id,
      title: 'Rencana Perjalanan ${safeDays}H${nights}M di ${destination.name}',
      summary:
          'Itinerary gaya ${flavor.label} untuk $pax orang di ${destination.name} (${destination.region}), langsung terhubung ke paket rekomendasi #1: ${p.accommodationName} + ${p.transportModel}.',
      recommendedPackageReason:
          'Peringkat #1 dengan kecocokan ${p.matchScorePct.toStringAsFixed(1)}% (SAW ${p.sawScore.toStringAsFixed(3)}, TOPSIS ${p.topsisScore.toStringAsFixed(3)}), total biaya ${formatRupiah(p.finalTotal)}, hemat ${formatRupiah(p.costSaved)}, dan jarak gabungan ${p.totalDistanceKm.toStringAsFixed(2)} km.',
      days: itineraryDays,
      recommendedPackages: topPackages,
      tips: [
        'Tekan Pesan 1 Klik pada ${p.accommodationName} + ${p.transportModel} untuk langsung mengunci diskon paket 5%.',
        'Gunakan titik temu ${p.hubName} agar waktu perjalanan lebih cepat sekitar ${p.timeSavedMinutes} menit.',
      ],
    );
  }

  Future<AiItineraryResult> generateFromBackendOrFallback({
    required DestinationItem destination,
    required int days,
    required int pax,
    required double maxRadiusKm,
    required SpkProfile profile,
    required RankingResult ranking,
    String travelStyle = '',
    String? apiBaseUrl,
  }) async {
    final base = apiBaseUrl?.trim();
    if (base != null && base.isNotEmpty) {
      final client = HttpClient()
        ..connectionTimeout = const Duration(seconds: 2);
      try {
        final uri = Uri.parse('$base/api/ai-itinerary');
        final req = await client.postUrl(uri);
        req.headers.contentType = ContentType.json;
        req.write(
          jsonEncode({
            'destinationId': destination.id,
            'days': days,
            'pax': pax,
            'maxRadiusKm': maxRadiusKm,
            'profileKey': profile.name,
            'travelStyle': travelStyle,
          }),
        );
        final res = await req.close().timeout(const Duration(seconds: 3));
        if (res.statusCode == 200) {
          final body = await res.transform(utf8.decoder).join();
          final decoded = jsonDecode(body) as Map<String, dynamic>;
          return AiItineraryResult.fromJson(
            decoded,
            fallbackDestinationId: destination.id,
          );
        }
      } catch (_) {
        // Beralih mulus ke engine lokal bila backend belum aktif
      } finally {
        client.close(force: true);
      }
    }

    return generateLocalItinerary(
      destination: destination,
      days: days,
      pax: pax,
      ranking: ranking,
      travelStyle: travelStyle,
    );
  }
}
