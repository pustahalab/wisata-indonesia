import 'package:flutter/foundation.dart';

import '../../../../data/repositories/custom_trip_repository.dart';
import '../../../../domain/models/custom_trip_model.dart';
import '../../../../domain/use_cases/ai_itinerary_use_case.dart';
import '../../../../domain/use_cases/custom_trip_recommendation_use_case.dart';

class CustomTripViewModel extends ChangeNotifier {
  final CustomTripRepository _repository;
  final CustomTripRecommendationUseCase _useCase;
  final AiItineraryUseCase _aiUseCase;

  List<DestinationItem> _destinations = [];
  String _selectedDestinationId = 'kawah-ijen';
  int _days = 2;
  int _pax = 2;
  double _maxRadiusKm = 6.0;
  SpkProfile _profile = SpkProfile.seimbang;
  SpkWeights _customWeights = SpkProfile.seimbang.defaultWeights;
  String? _selectedAccId;
  String? _selectedTransId;
  final List<SavedCustomTrip> _savedTrips = [];
  SavedCustomTrip? _lastDeletedTrip;
  int _navIndex = 0;

  bool _isGeneratingAi = false;
  String? _aiError;
  AiItineraryResult? _aiItinerary;
  String _travelStyle = 'Foto sunrise';

  CustomTripViewModel({
    CustomTripRepository? repository,
    CustomTripRecommendationUseCase? useCase,
    AiItineraryUseCase? aiUseCase,
  }) : _repository = repository ?? CustomTripRepository(),
       _useCase = useCase ?? CustomTripRecommendationUseCase(),
       _aiUseCase = aiUseCase ?? AiItineraryUseCase() {
    _destinations = _repository.loadInitialDestinations();
    _syncDefaultPair();
  }

  List<DestinationItem> get destinations => List.unmodifiable(_destinations);
  String get selectedDestinationId => _selectedDestinationId;
  int get days => _days;
  int get pax => _pax;
  double get maxRadiusKm => _maxRadiusKm;
  SpkProfile get profile => _profile;
  SpkWeights get customWeights => _customWeights;
  List<SavedCustomTrip> get savedTrips => List.unmodifiable(_savedTrips);
  SavedCustomTrip? get lastDeletedTrip => _lastDeletedTrip;
  int get navIndex => _navIndex;

  bool get isGeneratingAi => _isGeneratingAi;
  String? get aiError => _aiError;
  AiItineraryResult? get aiItinerary => _aiItinerary;
  String get travelStyle => _travelStyle;

  int get aiOneClickBookingsCount =>
      _savedTrips.where((t) => t.isFromAi).length;

  DestinationItem get currentDestination => _destinations.firstWhere(
    (d) => d.id == _selectedDestinationId,
    orElse: () => _destinations.first,
  );

  RankingResult get rankingResult => _useCase.rankCombinations(
    destination: currentDestination,
    days: _days,
    pax: _pax,
    maxRadiusKm: _maxRadiusKm,
    profile: _profile,
    customWeights: _customWeights,
  );

  NearbyAccommodation get selectedAccommodation {
    final stays = currentDestination.accommodations;
    return stays.firstWhere(
      (a) => a.id == _selectedAccId,
      orElse: () => stays.first,
    );
  }

  NearbyTransport get selectedTransport {
    final list = currentDestination.transports;
    return list.firstWhere(
      (t) => t.id == _selectedTransId,
      orElse: () => list.first,
    );
  }

  double distanceForAccommodation(NearbyAccommodation acc) {
    final dest = currentDestination;
    return _useCase.haversineKm(dest.lat, dest.lng, acc.lat, acc.lng);
  }

  double distanceForTransport(NearbyTransport trans) {
    final dest = currentDestination;
    return _useCase.haversineKm(dest.lat, dest.lng, trans.lat, trans.lng);
  }

  TripCombinationPricing get activePricing => _useCase.calculatePricing(
    destination: currentDestination,
    accommodation: selectedAccommodation,
    transport: selectedTransport,
    days: _days,
    pax: _pax,
  );

  ({double totalDistanceKm, int estimatedTravelMinutes, int timeSavedMinutes})
  get activeRouteMetrics {
    final accDist = distanceForAccommodation(selectedAccommodation);
    final transDist = distanceForTransport(selectedTransport);
    return _useCase.estimateTravelMinutes(
      accDist,
      transDist,
      selectedTransport.vehicleType,
    );
  }

  void _syncDefaultPair() {
    final res = rankingResult;
    if (res.evaluations.isNotEmpty) {
      _selectedAccId = res.evaluations.first.accommodation.id;
      _selectedTransId = res.evaluations.first.transport.id;
    } else {
      final dest = currentDestination;
      _selectedAccId = dest.accommodations.first.id;
      _selectedTransId = dest.transports.first.id;
    }
  }

  void setNavIndex(int idx) {
    _navIndex = idx;
    notifyListeners();
  }

  void setTravelStyle(String style) {
    _travelStyle = style;
    notifyListeners();
  }

  void selectDestination(String destId) {
    if (_selectedDestinationId == destId) return;
    _selectedDestinationId = destId;
    _days = currentDestination.defaultDays;
    _syncDefaultPair();
    notifyListeners();
  }

  void setDays(int value) {
    _days = value.clamp(2, 4);
    notifyListeners();
  }

  void adjustPax(int delta) {
    final next = (_pax + delta).clamp(1, 12);
    if (next == _pax) return;
    _pax = next;
    _syncDefaultPair();
    notifyListeners();
  }

  void setMaxRadius(double radiusKm) {
    _maxRadiusKm = radiusKm.clamp(1.0, 12.0);
    notifyListeners();
  }

  void selectProfile(SpkProfile nextProfile) {
    _profile = nextProfile;
    _customWeights = nextProfile.defaultWeights;
    _syncDefaultPair();
    notifyListeners();
  }

  void updateCustomWeights(SpkWeights weights) {
    _customWeights = weights;
    _syncDefaultPair();
    notifyListeners();
  }

  void selectCombination(CombinationEvaluation evalItem) {
    _selectedAccId = evalItem.accommodation.id;
    _selectedTransId = evalItem.transport.id;
    notifyListeners();
  }

  void pickAccommodation(String accId) {
    _selectedAccId = accId;
    notifyListeners();
  }

  void pickTransport(String transId) {
    _selectedTransId = transId;
    notifyListeners();
  }

  Future<void> generateAiItinerary({
    String? travelStyle,
    String? apiBaseUrl,
  }) async {
    if (travelStyle != null) {
      _travelStyle = travelStyle;
    }
    _isGeneratingAi = true;
    _aiError = null;
    notifyListeners();

    try {
      final result = await _aiUseCase.generateFromBackendOrFallback(
        destination: currentDestination,
        days: _days,
        pax: _pax,
        maxRadiusKm: _maxRadiusKm,
        profile: _profile,
        ranking: rankingResult,
        travelStyle: _travelStyle,
        apiBaseUrl: apiBaseUrl,
      );
      _aiItinerary = result;
    } catch (err) {
      _aiError = err.toString().replaceFirst('Bad state: ', '');
    } finally {
      _isGeneratingAi = false;
      notifyListeners();
    }
  }

  void applyAiRecommendedPackage(AiRecommendedPackage pkg) {
    _selectedAccId = pkg.accommodationId;
    _selectedTransId = pkg.transportId;
    notifyListeners();
  }

  String _generateBookingCode() {
    final now = DateTime.now();
    final y = now.year.toString();
    final m = now.month.toString().padLeft(2, '0');
    final d = now.day.toString().padLeft(2, '0');
    final seq = (100 + (_savedTrips.length * 7 + now.second) % 900).toString();
    return 'NG-AI-$y$m$d-$seq';
  }

  SavedCustomTrip? bookAiPackageOneClick(AiRecommendedPackage pkg) {
    final targetDest = _aiItinerary?.destinationId;
    if (targetDest != null && targetDest != _selectedDestinationId) {
      _selectedDestinationId = targetDest;
    }
    _selectedAccId = pkg.accommodationId;
    _selectedTransId = pkg.transportId;

    final pricing = activePricing;
    if (!pricing.stockSufficient) return null;

    final dest = currentDestination;
    final acc = selectedAccommodation;
    final trans = selectedTransport;
    final route = activeRouteMetrics;

    final booking = SavedCustomTrip(
      id: 'ai-trip-${DateTime.now().microsecondsSinceEpoch}',
      destinationId: dest.id,
      destinationName: dest.name,
      accommodation: acc,
      transport: trans,
      totalDistanceKm: route.totalDistanceKm,
      estimatedTravelMinutes: route.estimatedTravelMinutes,
      timeSavedMinutes: route.timeSavedMinutes,
      pricing: pricing,
      profile: _profile,
      sawScore: pkg.sawScore,
      topsisScore: pkg.topsisScore,
      createdAt: DateTime.now(),
      bookingCode: _generateBookingCode(),
      aiItineraryTitle:
          _aiItinerary?.title ?? 'Rencana Perjalanan AI ${dest.name}',
      aiSource: _aiItinerary?.source ?? 'fallback-local',
    );

    _savedTrips.insert(0, booking);
    _lastDeletedTrip = null;
    notifyListeners();
    return booking;
  }

  SavedCustomTrip? saveActivePlan() {
    final pricing = activePricing;
    if (!pricing.stockSufficient) return null;
    final dest = currentDestination;
    final acc = selectedAccommodation;
    final trans = selectedTransport;
    final route = activeRouteMetrics;
    final match = rankingResult.evaluations
        .where(
          (e) => e.accommodation.id == acc.id && e.transport.id == trans.id,
        )
        .firstOrNull;

    final plan = SavedCustomTrip(
      id: 'trip-${DateTime.now().microsecondsSinceEpoch}',
      destinationId: dest.id,
      destinationName: dest.name,
      accommodation: acc,
      transport: trans,
      totalDistanceKm: route.totalDistanceKm,
      estimatedTravelMinutes: route.estimatedTravelMinutes,
      timeSavedMinutes: route.timeSavedMinutes,
      pricing: pricing,
      profile: _profile,
      sawScore: match?.sawScore ?? 0.78,
      topsisScore: match?.topsisScore ?? 0.75,
      createdAt: DateTime.now(),
    );
    _savedTrips.insert(0, plan);
    _lastDeletedTrip = null;
    notifyListeners();
    return plan;
  }

  void deleteSavedTrip(String id) {
    final idx = _savedTrips.indexWhere((t) => t.id == id);
    if (idx < 0) return;
    _lastDeletedTrip = _savedTrips.removeAt(idx);
    notifyListeners();
  }

  void restoreDeletedTrip() {
    final deleted = _lastDeletedTrip;
    if (deleted == null) return;
    _savedTrips.insert(0, deleted);
    _lastDeletedTrip = null;
    notifyListeners();
  }

  void clearDeletedHistoryBanner() {
    if (_lastDeletedTrip == null) return;
    _lastDeletedTrip = null;
    notifyListeners();
  }

  void updateAccommodationInventory({
    required String destId,
    required String accId,
    int? pricePerNight,
    int? stockDelta,
    bool? isActive,
  }) {
    _destinations = _destinations.map((dest) {
      if (dest.id != destId) return dest;
      return dest.copyWith(
        accommodations: dest.accommodations.map((acc) {
          if (acc.id != accId) return acc;
          final nextStock = stockDelta == null
              ? acc.availableStock
              : (acc.availableStock + stockDelta).clamp(0, 50);
          return acc.copyWith(
            pricePerNight: pricePerNight,
            availableStock: nextStock,
            isActive: isActive,
          );
        }).toList(),
      );
    }).toList();
    notifyListeners();
  }

  void updateTransportInventory({
    required String destId,
    required String transId,
    int? pricePerDay,
    int? unitDelta,
    bool? isActive,
  }) {
    _destinations = _destinations.map((dest) {
      if (dest.id != destId) return dest;
      return dest.copyWith(
        transports: dest.transports.map((t) {
          if (t.id != transId) return t;
          final nextUnits = unitDelta == null
              ? t.availableUnits
              : (t.availableUnits + unitDelta).clamp(0, 50);
          return t.copyWith(
            pricePerDay: pricePerDay,
            availableUnits: nextUnits,
            isActive: isActive,
          );
        }).toList(),
      );
    }).toList();
    notifyListeners();
  }

  void addNewAccommodation({
    required String destId,
    required String name,
    required String roomName,
    required AccommodationTier tier,
    required int capacityPax,
    required int pricePerNight,
    required double distanceOffsetKm,
  }) {
    _destinations = _destinations.map((dest) {
      if (dest.id != destId) return dest;
      final item = NearbyAccommodation(
        id: '$destId-acc-${DateTime.now().millisecondsSinceEpoch}',
        name: name.trim(),
        roomName: roomName.trim(),
        tier: tier,
        address: dest.region,
        lat: dest.lat + distanceOffsetKm * 0.007,
        lng: dest.lng + distanceOffsetKm * 0.0055,
        capacityPax: capacityPax.clamp(1, 12),
        pricePerNight: pricePerNight.clamp(50000, 10000000),
        comfortScore: 8.1,
        ratingAvg: 4.65,
        availableStock: 4,
        facilities: const ['WiFi', 'Sarapan', 'Dekat Destinasi'],
        assetPath: 'assets/img/photo-f99550429-500.jpg',
      );
      return dest.copyWith(accommodations: [...dest.accommodations, item]);
    }).toList();
    notifyListeners();
  }

  void addNewTransport({
    required String destId,
    required String modelName,
    required TransportVehicleType vehicleType,
    required String hubName,
    required int capacityPassengers,
    required int pricePerDay,
    required double distanceOffsetKm,
  }) {
    _destinations = _destinations.map((dest) {
      if (dest.id != destId) return dest;
      final item = NearbyTransport(
        id: '$destId-trans-${DateTime.now().millisecondsSinceEpoch}',
        vehicleType: vehicleType,
        modelName: modelName.trim(),
        rentalScheme: vehicleType == TransportVehicleType.motorbike
            ? RentalScheme.selfDrive
            : RentalScheme.withDriver,
        hubName: hubName.trim(),
        lat: dest.lat - distanceOffsetKm * 0.0065,
        lng: dest.lng + distanceOffsetKm * 0.005,
        capacityPassengers: capacityPassengers.clamp(1, 20),
        pricePerDay: pricePerDay.clamp(50000, 10000000),
        comfortScore: 8.2,
        ratingAvg: 4.7,
        availableUnits: 3,
        features: const ['Jemput Langsung', 'Kondisi Prima'],
      );
      return dest.copyWith(transports: [...dest.transports, item]);
    }).toList();
    notifyListeners();
  }

  void resetInventory() {
    _destinations = _repository.loadInitialDestinations();
    _syncDefaultPair();
    notifyListeners();
  }
}
