import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/app_theme.dart';
import '../view_models/custom_trip_view_model.dart';
import 'ai_itinerary_screen.dart';
import 'inventory_portal_screen.dart';
import 'recommendation_home_screen.dart';
import 'saved_trips_sheet.dart';

class MainShellScreen extends StatelessWidget {
  final CustomTripViewModel viewModel;

  const MainShellScreen({super.key, required this.viewModel});

  void _openSavedTripsSheet(BuildContext context) {
    viewModel.clearDeletedHistoryBanner();
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => SavedTripsSheet(viewModel: viewModel),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: viewModel,
      builder: (context, _) {
        final palette = NusantaraColors.of(context);
        final destinations = <Widget>[
          RecommendationHomeScreen(
            viewModel: viewModel,
            onOpenSaved: () => _openSavedTripsSheet(context),
          ),
          AiItineraryScreen(
            viewModel: viewModel,
            onOpenSaved: () => _openSavedTripsSheet(context),
          ),
          InventoryPortalScreen(viewModel: viewModel),
        ];

        final safeIndex = viewModel.navIndex.clamp(0, destinations.length - 1);

        return LayoutBuilder(
          builder: (context, constraints) {
            final useRail = constraints.maxWidth >= 720;
            final body = destinations[safeIndex];

            if (useRail) {
              return Scaffold(
                body: Row(
                  children: [
                    NavigationRail(
                      selectedIndex: safeIndex,
                      onDestinationSelected: (idx) {
                        HapticFeedback.selectionClick();
                        viewModel.setNavIndex(idx);
                      },
                      labelType: NavigationRailLabelType.all,
                      destinations: const [
                        NavigationRailDestination(
                          icon: Icon(Icons.explore_outlined),
                          selectedIcon: Icon(Icons.explore),
                          label: Text('Rekomendasi'),
                        ),
                        NavigationRailDestination(
                          icon: Icon(Icons.auto_awesome_outlined),
                          selectedIcon: Icon(Icons.auto_awesome),
                          label: Text('Jadwal AI'),
                        ),
                        NavigationRailDestination(
                          icon: Icon(Icons.storefront_outlined),
                          selectedIcon: Icon(Icons.storefront),
                          label: Text('Inventori'),
                        ),
                      ],
                    ),
                    VerticalDivider(width: 1, color: palette.border),
                    Expanded(child: body),
                  ],
                ),
              );
            }

            return Scaffold(
              body: body,
              bottomNavigationBar: NavigationBar(
                selectedIndex: safeIndex,
                onDestinationSelected: (idx) {
                  HapticFeedback.selectionClick();
                  viewModel.setNavIndex(idx);
                },
                destinations: const [
                  NavigationDestination(
                    key: Key('nav_rekomendasi'),
                    icon: Icon(Icons.explore_outlined),
                    selectedIcon: Icon(Icons.explore),
                    label: 'Rekomendasi',
                  ),
                  NavigationDestination(
                    key: Key('nav_jadwal_ai'),
                    icon: Icon(Icons.auto_awesome_outlined),
                    selectedIcon: Icon(Icons.auto_awesome),
                    label: 'Jadwal AI',
                  ),
                  NavigationDestination(
                    key: Key('nav_inventori'),
                    icon: Icon(Icons.storefront_outlined),
                    selectedIcon: Icon(Icons.storefront),
                    label: 'Inventori',
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }
}
