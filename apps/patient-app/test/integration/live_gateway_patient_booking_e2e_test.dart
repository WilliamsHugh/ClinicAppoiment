import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import 'package:clinic_patient_app/core/api/api_models.dart';
import 'package:clinic_patient_app/core/api/clinic_api_client.dart';
import 'package:clinic_patient_app/core/session/session.dart';
import 'package:clinic_patient_app/core/theme/app_theme.dart';
import 'package:clinic_patient_app/features/appointments/appointments_page.dart';
import 'package:clinic_patient_app/features/appointments/booking_selection.dart';
import 'package:clinic_patient_app/features/appointments/data/appointment_repository.dart';
import 'package:clinic_patient_app/features/doctors/doctor_repository.dart';

const gatewayUrl = 'http://127.0.0.1:8080';

class LivePatientSession implements TokenProvider {
  LivePatientSession(this.token);
  final String token;

  @override
  Future<String?> getAccessToken() async => token;
}

DateTime getNextWeekday(int offsetDays) {
  var d = DateTime.now().toUtc().add(Duration(days: offsetDays));
  while (d.weekday == DateTime.saturday || d.weekday == DateTime.sunday) {
    d = d.add(const Duration(days: 1));
  }
  return DateTime.utc(d.year, d.month, d.day);
}

String formatDate(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

void main() {
  final liveEnabled = Platform.environment['M2_E2E_RUN_LIVE'] == '1';
  group('M2-INTEGRATION-006 Patient booking via Gateway', () {
    late http.Client httpClient;
    late String accessToken;
    late ClinicApiClient apiClient;
    late DoctorRepository doctorRepo;
    late AppointmentRepository appointmentRepo;

    late String doctorId;
    late String specialtyId;

    setUpAll(() async {
      final env = Platform.environment;
      final manifestPath = env['M2_E2E_SEED_MANIFEST'];
      if (manifestPath == null || manifestPath.isEmpty) {
        throw StateError(
            'M2_E2E_SEED_MANIFEST must point to the sanitized fixture manifest');
      }
      final manifest = jsonDecode(await File(manifestPath).readAsString())
          as Map<String, dynamic>;
      doctorId = manifest['doctor']['doctorId'] as String;
      specialtyId = manifest['doctor']['specialtyId'] as String;
      HttpOverrides.global = null;
      httpClient = http.Client();

      // 1. Authenticate Patient via Gateway
      final loginRes = await httpClient.post(
        Uri.parse('$gatewayUrl/api/v1/auth/login'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({
          'email': env['M2_E2E_PATIENT_EMAIL'],
          'password': env['M2_E2E_TEST_PASSWORD'],
        }),
      );
      expect(loginRes.statusCode, 200, reason: 'Patient login must return 200');
      final loginData = jsonDecode(loginRes.body) as Map<String, dynamic>;
      expect(loginData['success'], true);
      accessToken = loginData['data']['accessToken'] as String;

      apiClient = ClinicApiClient(
        tokenProvider: LivePatientSession(accessToken),
        transport: httpClient,
        baseUrl: gatewayUrl,
      );
      doctorRepo = DoctorRepository(apiClient);
      appointmentRepo = AppointmentRepository(apiClient);
    });

    setUp(() {
      HttpOverrides.global = null;
    });

    tearDownAll(() {
      httpClient.close();
    });

    test(
        'E2E-PATIENT-BOOK: Discovery of doctor and available slots through Gateway',
        () async {
      // 1. Fetch Doctor details
      final doctor = await doctorRepo.doctor(doctorId);
      expect(doctor.id, doctorId);
      expect(doctor.displayName, isNotEmpty);
      expect(doctor.isActive, true);

      // 2. Fetch available slots for an upcoming weekday
      final targetDate = getNextWeekday(4);
      final dateStr = formatDate(targetDate);
      final slots = await doctorRepo.slots(doctorId, dateStr);

      expect(slots, isNotEmpty,
          reason: 'Doctor should have available slots on weekday');
      for (final slot in slots) {
        expect(slot.endAt.isAfter(slot.startAt), true);
      }
    });

    test(
        'E2E-PATIENT-BOOK: Booking creation, idempotent replay, slot conflict, reschedule, and cancel',
        () async {
      final targetDate = getNextWeekday(4);
      final dateStr = formatDate(targetDate);
      final slots = await doctorRepo.slots(doctorId, dateStr);
      expect(slots.length, greaterThanOrEqualTo(3),
          reason: 'Need at least 3 slots for full test flow');

      final slot1 = slots[0];
      final slot2 = slots[1];

      final doctor = await doctorRepo.doctor(doctorId);
      final selection = BookingSelection(
        doctorId: doctor.id,
        doctorName: doctor.displayName,
        specialtyId: specialtyId,
        startAt: slot1.startAt,
        endAt: slot1.endAt,
      );

      // 1. Create booking with Idempotency-Key
      final bookingKey =
          'flutter-live-book-${DateTime.now().microsecondsSinceEpoch}';
      await appointmentRepo.create(
        selection,
        reason: 'Khám kiểm tra sức khỏe qua Flutter E2E',
        idempotencyKey: bookingKey,
      );

      // Verify booking is in appointments list
      final allAppointments = await appointmentRepo.fetchAll();
      final created = allAppointments.firstWhere(
        (a) =>
            a.doctorId == doctorId &&
            a.startAt == slot1.startAt &&
            a.status == 'PENDING',
        orElse: () => throw StateError('Created appointment not found in list'),
      );
      expect(created.status, 'PENDING');
      final appointmentId = created.id;

      // 2. Idempotent Retry: Call create again with the exact same key and payload
      // Must succeed without throwing error (returns 200 replay)
      await appointmentRepo.create(
        selection,
        reason: 'Khám kiểm tra sức khỏe qua Flutter E2E',
        idempotencyKey: bookingKey,
      );

      // Verify no second appointment was created
      final afterReplayList = await appointmentRepo.fetchAll();
      final matchingCount = afterReplayList
          .where((a) =>
              a.doctorId == doctorId &&
              a.startAt == slot1.startAt &&
              a.status == 'PENDING')
          .length;
      expect(matchingCount, 1,
          reason: 'Replay must not create duplicate appointment');

      // 3. Slot Conflict: Competing request with a NEW key for the SAME slot must fail with 409
      final competingKey =
          'flutter-live-competing-${DateTime.now().microsecondsSinceEpoch}';
      await expectLater(
        appointmentRepo.create(
          selection,
          reason: 'Đặt lịch tranh chấp cùng khung giờ',
          idempotencyKey: competingKey,
        ),
        throwsA(isA<ApiException>().having(
          (e) => e.code,
          'code',
          'APPOINTMENT_SLOT_UNAVAILABLE',
        )),
      );

      // 4. Reschedule appointment to slot2 with Idempotency-Key
      final reschedKey =
          'flutter-live-resched-${DateTime.now().microsecondsSinceEpoch}';
      final rescheduled = await appointmentRepo.reschedule(
        appointmentId,
        slot2.startAt,
        slot2.endAt,
        reason: 'Đổi sang khung giờ thứ 2',
        idempotencyKey: reschedKey,
      );
      expect(rescheduled.id, appointmentId);
      expect(rescheduled.startAt, slot2.startAt);
      expect(rescheduled.endAt, slot2.endAt);
      expect(rescheduled.status, 'PENDING');

      // 4a. Idempotent Reschedule Replay: Calling reschedule again with same key
      final replayedResched = await appointmentRepo.reschedule(
        appointmentId,
        slot2.startAt,
        slot2.endAt,
        reason: 'Đổi sang khung giờ thứ 2',
        idempotencyKey: reschedKey,
      );
      expect(replayedResched.id, appointmentId);
      expect(replayedResched.startAt, slot2.startAt);

      // 5. Cancel appointment with Idempotency-Key
      final cancelKey =
          'flutter-live-cancel-${DateTime.now().microsecondsSinceEpoch}';
      final cancelled = await appointmentRepo.cancel(
        appointmentId,
        reason: 'Hủy lịch khám vì bận công việc đột xuất',
        idempotencyKey: cancelKey,
      );
      expect(cancelled.id, appointmentId);
      expect(cancelled.status, 'CANCELLED');

      // 5a. Idempotent Cancel Replay: Calling cancel again with same key returns 200 replay
      final replayedCancel = await appointmentRepo.cancel(
        appointmentId,
        reason: 'Hủy lịch khám vì bận công việc đột xuất',
        idempotencyKey: cancelKey,
      );
      expect(replayedCancel.id, appointmentId);
      expect(replayedCancel.status, 'CANCELLED');

      // 6. Verify in list that status is updated to CANCELLED
      final finalList = await appointmentRepo.fetchAll();
      final finalAppointment =
          finalList.firstWhere((a) => a.id == appointmentId);
      expect(finalAppointment.status, 'CANCELLED');
      expect(finalAppointment.canModify, false);
    });

    testWidgets(
        'E2E-PATIENT-BOOK: Patient appointments widget renders live data from Gateway',
        (tester) async {
      await tester.runAsync(() async {
        await tester.pumpWidget(MaterialApp(
          theme: buildPatientTheme(),
          home: AppointmentsPage(
            tokenProvider: LivePatientSession(accessToken),
            api: apiClient,
          ),
        ));
        await Future<void>.delayed(const Duration(seconds: 1));
      });
      await tester.pump();
      expect(find.byType(AppointmentsPage), findsOneWidget);
      expect(find.byType(TabBar), findsOneWidget);
      expect(find.text('Sắp tới'), findsOneWidget);
      expect(find.text('Lịch sử'), findsOneWidget);
      expect(find.text('Đã hủy'), findsOneWidget);
    });
  }, skip: !liveEnabled);
}
