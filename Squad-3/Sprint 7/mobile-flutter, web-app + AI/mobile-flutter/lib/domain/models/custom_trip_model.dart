import 'package:material_ui/material_ui.dart';

enum AccommodationTier {
  standardHomestay('Homestay Standar'),
  deluxeHomestay('Homestay Deluxe'),
  glampingDome('Glamping Alam'),
  ecoVilla('Eco Villa Privat');

  final String label;
  const AccommodationTier(this.label);
}

enum TransportVehicleType {
  jeep('Jeep 4x4'),
  car('Mobil Wisata'),
  motorbike('Motor Harian');

  final String label;
  const TransportVehicleType(this.label);
}

enum RentalScheme {
  withDriver('Dengan Pengemudi'),
  selfDrive('Lepas Kunci'),
  perRoute('Antar Jemput Rute');

  final String label;
  const RentalScheme(this.label);
}

enum SpkProfile {
  seimbang(
    'Seimbang',
    'Menyeimbangkan biaya paket, jarak terdekat, kenyamanan, rating, dan stok.',
    SpkWeights(
      biaya: 0.25,
      jarak: 0.25,
      kenyamanan: 0.20,
      rating: 0.15,
      ketersediaan: 0.15,
    ),
  ),
  hemat(
    'Hemat Biaya',
    'Memprioritaskan total biaya terendah dengan tetap menjaga jarak dekat.',
    SpkWeights(
      biaya: 0.45,
      jarak: 0.20,
      kenyamanan: 0.15,
      rating: 0.10,
      ketersediaan: 0.10,
    ),
  ),
  terdekat(
    'Paling Dekat',
    'Mengutamakan waktu tempuh tersingkat dan jarak terdekat dari destinasi.',
    SpkWeights(
      biaya: 0.15,
      jarak: 0.45,
      kenyamanan: 0.15,
      rating: 0.15,
      ketersediaan: 0.10,
    ),
  ),
  nyaman(
    'Nyaman & Favorit',
    'Mengedepankan kenyamanan kamar, kualitas armada, dan ulasan tertinggi.',
    SpkWeights(
      biaya: 0.10,
      jarak: 0.15,
      kenyamanan: 0.40,
      rating: 0.25,
      ketersediaan: 0.10,
    ),
  );

  final String label;
  final String summary;
  final SpkWeights defaultWeights;

  const SpkProfile(this.label, this.summary, this.defaultWeights);
}

@immutable
class SpkWeights {
  final double biaya;
  final double jarak;
  final double kenyamanan;
  final double rating;
  final double ketersediaan;

  const SpkWeights({
    required this.biaya,
    required this.jarak,
    required this.kenyamanan,
    required this.rating,
    required this.ketersediaan,
  });

  SpkWeights copyWith({
    double? biaya,
    double? jarak,
    double? kenyamanan,
    double? rating,
    double? ketersediaan,
  }) {
    return SpkWeights(
      biaya: biaya ?? this.biaya,
      jarak: jarak ?? this.jarak,
      kenyamanan: kenyamanan ?? this.kenyamanan,
      rating: rating ?? this.rating,
      ketersediaan: ketersediaan ?? this.ketersediaan,
    );
  }
}

@immutable
class NearbyAccommodation {
  final String id;
  final String name;
  final String roomName;
  final AccommodationTier tier;
  final String address;
  final double lat;
  final double lng;
  final int capacityPax;
  final int pricePerNight;
  final double comfortScore;
  final double ratingAvg;
  final int availableStock;
  final List<String> facilities;
  final String assetPath;
  final bool isActive;

  const NearbyAccommodation({
    required this.id,
    required this.name,
    required this.roomName,
    required this.tier,
    required this.address,
    required this.lat,
    required this.lng,
    required this.capacityPax,
    required this.pricePerNight,
    required this.comfortScore,
    required this.ratingAvg,
    required this.availableStock,
    required this.facilities,
    required this.assetPath,
    this.isActive = true,
  });

  NearbyAccommodation copyWith({
    int? pricePerNight,
    int? availableStock,
    bool? isActive,
  }) {
    return NearbyAccommodation(
      id: id,
      name: name,
      roomName: roomName,
      tier: tier,
      address: address,
      lat: lat,
      lng: lng,
      capacityPax: capacityPax,
      pricePerNight: pricePerNight ?? this.pricePerNight,
      comfortScore: comfortScore,
      ratingAvg: ratingAvg,
      availableStock: availableStock ?? this.availableStock,
      facilities: facilities,
      assetPath: assetPath,
      isActive: isActive ?? this.isActive,
    );
  }
}

@immutable
class NearbyTransport {
  final String id;
  final TransportVehicleType vehicleType;
  final String modelName;
  final RentalScheme rentalScheme;
  final String hubName;
  final double lat;
  final double lng;
  final int capacityPassengers;
  final int pricePerDay;
  final double comfortScore;
  final double ratingAvg;
  final int availableUnits;
  final List<String> features;
  final bool isActive;

  const NearbyTransport({
    required this.id,
    required this.vehicleType,
    required this.modelName,
    required this.rentalScheme,
    required this.hubName,
    required this.lat,
    required this.lng,
    required this.capacityPassengers,
    required this.pricePerDay,
    required this.comfortScore,
    required this.ratingAvg,
    required this.availableUnits,
    required this.features,
    this.isActive = true,
  });

  NearbyTransport copyWith({
    int? pricePerDay,
    int? availableUnits,
    bool? isActive,
  }) {
    return NearbyTransport(
      id: id,
      vehicleType: vehicleType,
      modelName: modelName,
      rentalScheme: rentalScheme,
      hubName: hubName,
      lat: lat,
      lng: lng,
      capacityPassengers: capacityPassengers,
      pricePerDay: pricePerDay ?? this.pricePerDay,
      comfortScore: comfortScore,
      ratingAvg: ratingAvg,
      availableUnits: availableUnits ?? this.availableUnits,
      features: features,
      isActive: isActive ?? this.isActive,
    );
  }
}

@immutable
class DestinationItem {
  final String id;
  final String name;
  final String region;
  final String category;
  final double lat;
  final double lng;
  final int ticketPrice;
  final int defaultDays;
  final String tagline;
  final List<String> highlights;
  final String assetPath;
  final List<NearbyAccommodation> accommodations;
  final List<NearbyTransport> transports;

  const DestinationItem({
    required this.id,
    required this.name,
    required this.region,
    required this.category,
    required this.lat,
    required this.lng,
    required this.ticketPrice,
    required this.defaultDays,
    required this.tagline,
    required this.highlights,
    required this.assetPath,
    required this.accommodations,
    required this.transports,
  });

  DestinationItem copyWith({
    List<NearbyAccommodation>? accommodations,
    List<NearbyTransport>? transports,
  }) {
    return DestinationItem(
      id: id,
      name: name,
      region: region,
      category: category,
      lat: lat,
      lng: lng,
      ticketPrice: ticketPrice,
      defaultDays: defaultDays,
      tagline: tagline,
      highlights: highlights,
      assetPath: assetPath,
      accommodations: accommodations ?? this.accommodations,
      transports: transports ?? this.transports,
    );
  }
}

@immutable
class TripCombinationPricing {
  final int days;
  final int nights;
  final int pax;
  final int roomsNeeded;
  final int vehiclesNeeded;
  final int ticketSubtotal;
  final int accommodationSubtotal;
  final int transportSubtotal;
  final int separateTotal;
  final int comboDiscount;
  final double groupDiscountRate;
  final int groupDiscount;
  final int finalTotal;
  final int costSaved;
  final bool stockSufficient;

  const TripCombinationPricing({
    required this.days,
    required this.nights,
    required this.pax,
    required this.roomsNeeded,
    required this.vehiclesNeeded,
    required this.ticketSubtotal,
    required this.accommodationSubtotal,
    required this.transportSubtotal,
    required this.separateTotal,
    required this.comboDiscount,
    required this.groupDiscountRate,
    required this.groupDiscount,
    required this.finalTotal,
    required this.costSaved,
    required this.stockSufficient,
  });
}

@immutable
class CombinationEvaluation {
  final String comboId;
  final String destinationId;
  final String destinationName;
  final NearbyAccommodation accommodation;
  final NearbyTransport transport;
  final double accommodationDistanceKm;
  final double transportDistanceKm;
  final double totalDistanceKm;
  final int estimatedTravelMinutes;
  final int timeSavedMinutes;
  final TripCombinationPricing pricing;
  final double combinedComfort;
  final double combinedRating;
  final double availabilityScore;
  final double sawScore;
  final double topsisScore;
  final int rank;
  final int topsisRank;
  final String recommendationLabel;

  const CombinationEvaluation({
    required this.comboId,
    required this.destinationId,
    required this.destinationName,
    required this.accommodation,
    required this.transport,
    required this.accommodationDistanceKm,
    required this.transportDistanceKm,
    required this.totalDistanceKm,
    required this.estimatedTravelMinutes,
    required this.timeSavedMinutes,
    required this.pricing,
    required this.combinedComfort,
    required this.combinedRating,
    required this.availabilityScore,
    required this.sawScore,
    required this.topsisScore,
    required this.rank,
    required this.topsisRank,
    required this.recommendationLabel,
  });
}

@immutable
class RankingResult {
  final SpkProfile profile;
  final SpkWeights normalizedWeights;
  final double spearmanRho;
  final int totalEvaluated;
  final int filteredOutByRadius;
  final int filteredOutByStock;
  final String? cheapestComboId;
  final String? closestComboId;
  final List<CombinationEvaluation> evaluations;

  const RankingResult({
    required this.profile,
    required this.normalizedWeights,
    required this.spearmanRho,
    required this.totalEvaluated,
    required this.filteredOutByRadius,
    required this.filteredOutByStock,
    required this.cheapestComboId,
    required this.closestComboId,
    required this.evaluations,
  });
}

@immutable
class SavedCustomTrip {
  final String id;
  final String destinationId;
  final String destinationName;
  final NearbyAccommodation accommodation;
  final NearbyTransport transport;
  final double totalDistanceKm;
  final int estimatedTravelMinutes;
  final int timeSavedMinutes;
  final TripCombinationPricing pricing;
  final SpkProfile profile;
  final double sawScore;
  final double topsisScore;
  final DateTime createdAt;
  final String? bookingCode;
  final String? aiItineraryTitle;
  final String? aiSource;

  const SavedCustomTrip({
    required this.id,
    required this.destinationId,
    required this.destinationName,
    required this.accommodation,
    required this.transport,
    required this.totalDistanceKm,
    required this.estimatedTravelMinutes,
    required this.timeSavedMinutes,
    required this.pricing,
    required this.profile,
    required this.sawScore,
    required this.topsisScore,
    required this.createdAt,
    this.bookingCode,
    this.aiItineraryTitle,
    this.aiSource,
  });

  bool get isFromAi => aiItineraryTitle != null && aiItineraryTitle!.isNotEmpty;
}

@immutable
class AiRecommendedPackage {
  final int rank;
  final String comboId;
  final String label;
  final double matchScorePct;
  final String accommodationId;
  final String accommodationName;
  final String roomName;
  final List<String> facilities;
  final String transportId;
  final String transportModel;
  final String hubName;
  final double totalDistanceKm;
  final int estimatedTravelMinutes;
  final int timeSavedMinutes;
  final int finalTotal;
  final int costSaved;
  final int roomsNeeded;
  final int vehiclesNeeded;
  final double sawScore;
  final double topsisScore;

  const AiRecommendedPackage({
    required this.rank,
    required this.comboId,
    required this.label,
    required this.matchScorePct,
    required this.accommodationId,
    required this.accommodationName,
    required this.roomName,
    required this.facilities,
    required this.transportId,
    required this.transportModel,
    required this.hubName,
    required this.totalDistanceKm,
    required this.estimatedTravelMinutes,
    required this.timeSavedMinutes,
    required this.finalTotal,
    required this.costSaved,
    required this.roomsNeeded,
    required this.vehiclesNeeded,
    required this.sawScore,
    required this.topsisScore,
  });

  factory AiRecommendedPackage.fromJson(Map<String, dynamic> json) {
    final rawFacilities = (json['facilities'] as List?) ?? const [];
    return AiRecommendedPackage(
      rank: (json['rank'] as num?)?.toInt() ?? 1,
      comboId: (json['comboId'] ?? '').toString(),
      label: (json['label'] ?? 'Rekomendasi').toString(),
      matchScorePct: (json['matchScorePct'] as num?)?.toDouble() ?? 85.0,
      accommodationId: (json['accommodationId'] ?? '').toString(),
      accommodationName: (json['accommodationName'] ?? '').toString(),
      roomName: (json['roomName'] ?? '').toString(),
      facilities: rawFacilities.map((e) => e.toString()).toList(),
      transportId: (json['transportId'] ?? '').toString(),
      transportModel: (json['transportModel'] ?? '').toString(),
      hubName: (json['hubName'] ?? '').toString(),
      totalDistanceKm: (json['totalDistanceKm'] as num?)?.toDouble() ?? 0.0,
      estimatedTravelMinutes:
          (json['estimatedTravelMinutes'] as num?)?.toInt() ?? 0,
      timeSavedMinutes: (json['timeSavedMinutes'] as num?)?.toInt() ?? 0,
      finalTotal: (json['finalTotal'] as num?)?.toInt() ?? 0,
      costSaved: (json['costSaved'] as num?)?.toInt() ?? 0,
      roomsNeeded: (json['roomsNeeded'] as num?)?.toInt() ?? 1,
      vehiclesNeeded: (json['vehiclesNeeded'] as num?)?.toInt() ?? 1,
      sawScore: (json['sawScore'] as num?)?.toDouble() ?? 0.0,
      topsisScore: (json['topsisScore'] as num?)?.toDouble() ?? 0.0,
    );
  }
}

@immutable
class AiItineraryActivity {
  final String time;
  final String activity;
  final String location;
  final String packageNote;

  const AiItineraryActivity({
    required this.time,
    required this.activity,
    required this.location,
    required this.packageNote,
  });

  factory AiItineraryActivity.fromJson(Map<String, dynamic> json) {
    return AiItineraryActivity(
      time: (json['time'] ?? '').toString(),
      activity: (json['activity'] ?? '').toString(),
      location: (json['location'] ?? '').toString(),
      packageNote: (json['packageNote'] ?? '').toString(),
    );
  }
}

@immutable
class AiItineraryDay {
  final int day;
  final String theme;
  final List<AiItineraryActivity> activities;

  const AiItineraryDay({
    required this.day,
    required this.theme,
    required this.activities,
  });

  factory AiItineraryDay.fromJson(Map<String, dynamic> json) {
    final rawActs = (json['activities'] as List?) ?? const [];
    return AiItineraryDay(
      day: (json['day'] as num?)?.toInt() ?? 1,
      theme: (json['theme'] ?? '').toString(),
      activities: rawActs
          .map(
            (e) => AiItineraryActivity.fromJson(
              Map<String, dynamic>.from(e as Map),
            ),
          )
          .toList(),
    );
  }
}

@immutable
class AiItineraryResult {
  final String source;
  final String destinationId;
  final String title;
  final String summary;
  final String recommendedPackageReason;
  final List<AiItineraryDay> days;
  final List<AiRecommendedPackage> recommendedPackages;
  final List<String> tips;

  const AiItineraryResult({
    required this.source,
    required this.destinationId,
    required this.title,
    required this.summary,
    required this.recommendedPackageReason,
    required this.days,
    required this.recommendedPackages,
    required this.tips,
  });

  factory AiItineraryResult.fromJson(
    Map<String, dynamic> json, {
    required String fallbackDestinationId,
  }) {
    final itinerary = Map<String, dynamic>.from(
      (json['itinerary'] as Map?) ?? const {},
    );
    final destMap = Map<String, dynamic>.from(
      (json['destination'] as Map?) ?? const {},
    );
    final rawDays = (itinerary['days'] as List?) ?? const [];
    final rawPkgs = (json['recommendedPackages'] as List?) ?? const [];
    final rawTips = (itinerary['tips'] as List?) ?? const [];
    return AiItineraryResult(
      source: (json['source'] ?? 'fallback-local').toString(),
      destinationId: (destMap['id'] ?? fallbackDestinationId).toString(),
      title: (itinerary['title'] ?? '').toString(),
      summary: (itinerary['summary'] ?? '').toString(),
      recommendedPackageReason: (itinerary['recommendedPackageReason'] ?? '')
          .toString(),
      days: rawDays
          .map(
            (e) => AiItineraryDay.fromJson(Map<String, dynamic>.from(e as Map)),
          )
          .toList(),
      recommendedPackages: rawPkgs
          .map(
            (e) => AiRecommendedPackage.fromJson(
              Map<String, dynamic>.from(e as Map),
            ),
          )
          .toList(),
      tips: rawTips.map((e) => e.toString()).toList(),
    );
  }
}
