import 'dart:async';

import 'package:flutter/widgets.dart';

/// Only poll a visible appointment view while the app is in the foreground.
class AppointmentRefresh {
  AppointmentRefresh(this.refresh, {bool active = true}) : _active = active {
    _listener = AppLifecycleListener(onStateChange: (state) {
      _foreground = state == AppLifecycleState.resumed;
      _schedule(immediate: true);
    });
    _schedule();
  }

  final VoidCallback refresh;
  late final AppLifecycleListener _listener;
  bool _active;
  bool _foreground = WidgetsBinding.instance.lifecycleState == null ||
      WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;
  Timer? _timer;

  set active(bool value) {
    if (_active == value) return;
    _active = value;
    _schedule(immediate: true);
  }

  void _schedule({bool immediate = false}) {
    _timer?.cancel();
    if (!_foreground || !_active) return;
    _timer = Timer.periodic(const Duration(seconds: 15), (_) => refresh());
    if (immediate) refresh();
  }

  void dispose() {
    _timer?.cancel();
    _listener.dispose();
  }
}
