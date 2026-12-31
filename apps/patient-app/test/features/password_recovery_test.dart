import 'dart:convert';

import 'package:clinic_patient_app/core/session/gateway_session_provider.dart';
import 'package:clinic_patient_app/core/theme/app_theme.dart';
import 'package:clinic_patient_app/features/auth/auth_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('patient uses only the emailed temporary password without TOTP',
      () async {
    final requests = <http.Request>[];
    final provider = GatewaySessionProvider(
      baseUrl: 'https://gateway.test',
      transport: MockClient((request) async {
        requests.add(request);
        final data = requests.length == 1
            ? {'accepted': true, 'mode': 'email_otp'}
            : null;
        return http.Response(jsonEncode({'success': true, 'data': data}), 200);
      }),
    );
    const email = 'patient@example.org';
    final mode = await provider.requestPasswordRecovery(email);
    await provider.resetPassword(
      mode: mode,
      email: email,
      temporaryPassword: '003456',
      newPassword: 'new password',
      confirmPassword: 'new password',
    );
    expect(requests.map((r) => r.url.path.split('/password/').last),
        ['forgot', 'reset']);
    expect(jsonDecode(requests.first.body), {'email': email});
    expect(jsonDecode(requests.last.body), {
      'email': email,
      'temporaryPassword': '003456',
      'newPassword': 'new password',
      'confirmPassword': 'new password',
    });
  });

  testWidgets(
      'requires email and matching passwords, handles expiry and resends',
      (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final requests = <http.Request>[];
    final id = 'a' * 43;
    final provider = GatewaySessionProvider(
      baseUrl: 'https://gateway.test',
      transport: MockClient((request) async {
        requests.add(request);
        if (requests.length == 2) {
          return http.Response(
              jsonEncode({
                'success': false,
                'error': {'code': 'AUTH_RECOVERY_INVALID'},
              }),
              400);
        }
        final data = switch (request.url.path.split('/').last) {
          'forgot' => {'accepted': true},
          'exchange' => {'recoveryContextId': id},
          'reset' => null,
          _ => throw StateError('Unexpected path'),
        };
        return http.Response(jsonEncode({'success': true, 'data': data}), 200);
      }),
    );
    await tester.pumpWidget(MaterialApp(
      theme: buildPatientTheme(),
      home: AuthPage(
        recovery: provider,
        onLogin: (_, __) async => fail('Unexpected login'),
        onRegister: (_, __, ___) async => false,
      ),
    ));
    await tester.pumpAndSettle();

    Future<void> tap(String label) async {
      final button = find.text(label).last;
      await tester.ensureVisible(button);
      await tester.pumpAndSettle();
      await tester.tap(button);
      await tester.pumpAndSettle();
    }

    final fields = find.byType(TextFormField);
    await tap('Quên mật khẩu?');
    await tap('Gửi mật khẩu tạm thời');
    expect(find.text('Email không hợp lệ'), findsOneWidget);
    expect(requests, isEmpty);
    await tester.enterText(fields.first, 'test@example.org');
    await tap('Gửi mật khẩu tạm thời');
    expect(jsonDecode(requests.single.body), {'email': 'test@example.org'});
    expect(fields, findsNWidgets(3));
    await tester.enterText(fields.at(0), 'expired');
    await tester.enterText(fields.at(1), 'example password');
    await tester.enterText(fields.at(2), 'wrong');
    await tap('Đặt lại mật khẩu');
    expect(find.text('Nhập lại đúng mật khẩu mới.'), findsOneWidget);
    expect(requests, hasLength(1));
    await tester.enterText(fields.at(2), 'example password');
    await tap('Đặt lại mật khẩu');
    expect(find.textContaining('đã hết hạn'), findsOneWidget);
    expect(requests, hasLength(2));
    await tap('Gửi lại email');
    expect(tester.widget<TextFormField>(fields.first).controller!.text, '');
    await tester.enterText(fields.first, 'new-code');
    await tap('Đặt lại mật khẩu');
    expect(find.text('Đã đặt lại mật khẩu'), findsOneWidget);
    expect(requests.map((r) => r.url.path.split('/password/').last), [
      'forgot',
      'recovery/exchange',
      'forgot',
      'recovery/exchange',
      'reset',
    ]);
    expect(jsonDecode(requests[3].body), {'tokenHash': 'new-code'});
    expect(jsonDecode(requests.last.body), {
      'recoveryContextId': id,
      'newPassword': 'example password',
    });
    expect(
        requests.any((r) => r.headers.containsKey('Authorization')), isFalse);
    expect(await provider.getAccessToken(), isNull);
    await tap('Quay lại đăng nhập');
    expect(tester.widget<TextFormField>(fields.first).controller!.text,
        'test@example.org');
    expect(tester.widget<TextFormField>(fields.last).controller!.text, '');
    expect(find.text('Mật khẩu phải có ít nhất 8 ký tự'), findsNothing);
  });
}
