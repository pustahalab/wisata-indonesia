import 'package:flutter/widgets.dart';

/// Alat ukur sementara #36. Mati kecuali dijalankan dengan --dart-define=PERF=true
class PerfLog {
  const PerfLog._();

  static const bool enabled = bool.fromEnvironment('PERF');
  static final Map<String, Stopwatch> _timers = {};

  static void start(String label) {
    if (!enabled) return;
    _timers[label] = Stopwatch()..start();
  }

  static void stop(String label) {
    final sw = _timers.remove(label);
    if (sw == null) return;
    debugPrint('[PERF] $label = ${sw.elapsedMilliseconds} ms');
  }

  static void stopAfterFrame(String label) {
    if (!_timers.containsKey(label)) return;
    WidgetsBinding.instance.addPostFrameCallback((_) => stop(label));
  }
}
