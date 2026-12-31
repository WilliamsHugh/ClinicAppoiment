import { randomUUID as id } from "node:crypto";

// Synthetic business data only. Auth identities and MFA are provisioned locally
// per environment. Sharing this document never transfers credentials or grants.
export function receptionData(now = new Date()) {
  const created_at = new Date(+now - 7 * 86400000).toISOString();
  const timestamps = { created_at, updated_at: created_at };
  const day = new Date(+now + 7 * 3600000).toISOString().slice(0, 10);
  const at = (offset, time) => new Date(Date.parse(day + "T" + time + ":00+07:00") + offset * 86400000).toISOString();
  const users = [];
  function account(role, name, suffix = "") {
    const user = { id: id(), email: role.toLowerCase() + suffix + "@hh-demo.test", full_name: name,
      role, status: "ACTIVE", phone: null, ...timestamps };
    users.push(user);
    return user;
  }
  account("ADMIN", "Trần Minh Quân");
  const staff = ["Đỗ Ngọc Anh", "Nguyễn Thu Hà", "Phạm Hoàng Nam"].map((name, i) => account("STAFF", name, i + 1));
  const specialties = ["Nội tổng quát", "Tim mạch"].map(name =>
    ({ id: id(), name, description: "Phòng khám " + name, is_active: true, ...timestamps }));
  const doctors = ["Lê Thanh Bình", "Vũ Phương Mai", "Trịnh Quốc Việt", "Lý Minh Châu"].map((name, i) => ({
    id: id(), user_id: account("DOCTOR", name, i + 1).id, display_name: "BS. " + name,
    specialty_id: specialties[i === 2 ? 1 : 0].id, bio: "Bác sĩ khám ngoại trú", is_active: true, ...timestamps,
  }));
  const patients = ["Ngô Hồng Lan", "Trần Văn Sơn", "Đinh Thu Hương", "Lê Thanh Lâm"].map((name, i) => account("PATIENT", name, i + 1));
  const patient_profiles = users.map((user, i) => ({
    id: id(), user_id: user.id, date_of_birth: (1960 + i * 2) + "-04-15", gender: i % 2 ? "MALE" : "FEMALE",
    address: "Phường " + (i + 1) + ", TP. Hồ Chí Minh", emergency_contact: null,
    insurance_number: user.role === "PATIENT" ? "DEMO-" + i : null, ...timestamps,
  }));
  const user = { users, patient_profiles,
    staff_assignments: staff.map((person, i) => ({ staff_id: person.id, specialty_id: doctors[i].specialty_id })),
    staff_doctors: staff.map((person, i) => ({ staff_id: person.id, doctor_id: doctors[i].id })),
  };
  const doctor = { specialties, doctors,
    doctor_schedules: doctors.flatMap(d => Array.from({ length: 7 }, (_, weekday) =>
      [["08:00", "11:30"], ["13:30", "20:00"]].map(([start_time, end_time]) => ({
        id: id(), doctor_id: d.id, weekday, start_time, end_time, slot_duration_minutes: 30, is_active: true, ...timestamps,
      }))).flat()),
    doctor_time_offs: [{ id: id(), doctor_id: doctors[1].id, start_at: at(2, "13:30"), end_at: at(2, "15:00"),
      reason: "Họp khoa", created_at }],
  };
  const appointment = { appointments: [], appointment_status_history: [], appointment_completions: [],
    appointment_outbox_events: [], idempotency_requests: [] };
  const record = { medical_records: [], medical_record_audit_logs: [], outbox_events: [], idempotency_requests: [] };
  const notification = { notifications: [], notification_deliveries: [], processed_events: [], appointment_reminders: [] };
  function notify(event_id, recipient_user_id, type, payload, title, message, time) {
    const notification_id = id();
    notification.notifications.push({ id: notification_id, event_id, recipient_user_id, type, title, message,
      payload, status: "UNREAD", read_at: null, created_at: time });
    notification.notification_deliveries.push({ id: id(), notification_id, channel: "IN_APP", status: "SENT",
      sent_at: time, created_at: time, retry_count: 0 });
    notification.processed_events.push({ event_id, processed_at: time });
  }
  function visit(di, pi, offset, time, status) {
    const d = doctors[di], patient = patients[pi], actor = staff[di] ?? staff[0];
    const patient_id = patient_profiles.find(p => p.user_id === patient.id).id;
    const scheduled_start_at = at(offset, time);
    const scheduled_end_at = new Date(Date.parse(scheduled_start_at) + 1800000).toISOString();
    const appointment_id = id(), idempotency_key = id();
    const reason = di === 2 ? "Tái khám tim mạch" : "Khám sức khỏe định kỳ";
    const start = Math.min(Date.parse(scheduled_start_at) - 3600000, +now - 7200000);
    const booked = new Date(start).toISOString();
    const changed = new Date(start + 1800000).toISOString();
    const body = { patientId: patient_id, doctorId: d.id, specialtyId: d.specialty_id,
      scheduledStartAt: scheduled_start_at, scheduledEndAt: scheduled_end_at, reason };
    appointment.appointments.push({ id: appointment_id, patient_id, doctor_id: d.id, specialty_id: d.specialty_id,
      scheduled_start_at, scheduled_end_at, reason, status, created_by: patient.id,
      updated_by: status === "PENDING" ? null : status === "COMPLETED" ? d.user_id : actor.id,
      created_at: booked, updated_at: changed, idempotency_key });
    appointment.idempotency_requests.push({ actor_id: patient.id, operation: "CREATE", idempotency_key,
      request_fingerprint: body, appointment_id, created_at: booked });
    const states = ["PENDING", "CONFIRMED", "CHECKED_IN", "COMPLETED"];
    const path = status === "CANCELLED" ? ["PENDING", "CANCELLED"] : status === "NO_SHOW"
      ? ["PENDING", "CONFIRMED", "NO_SHOW"] : states.slice(0, states.indexOf(status) + 1);
    path.forEach((to_status, i) => {
      const event = id(), event_type = "appointment." + (i ? to_status.toLowerCase() : "created");
      const occurred = new Date(start + i * 600000).toISOString();
      appointment.appointment_status_history.push({ id: id(), appointment_id, from_status: path[i-1] ?? null,
        to_status, changed_by: !i ? patient.id : to_status === "COMPLETED" ? d.user_id : actor.id, created_at: occurred });
      const payload = { appointmentId: appointment_id, patientId: patient_id, doctorId: d.id, scheduledStartAt: scheduled_start_at };
      appointment.appointment_outbox_events.push({ id: event, event_type, aggregate_id: appointment_id, payload,
        status: "SENT", created_at: occurred, processed_at: occurred });
      if (status !== to_status) return;
      const title = { PENDING: "Đã ghi nhận yêu cầu đặt lịch", CONFIRMED: "Lịch hẹn đã được xác nhận",
        CANCELLED: "Lịch hẹn đã được hủy", CHECKED_IN: "Đã check-in", COMPLETED: "Đã hoàn tất lượt khám",
        NO_SHOW: "Đã ghi nhận vắng mặt" }[status];
      const link = { appointmentId: appointment_id, scheduledStartAt: scheduled_start_at };
      notify(event, patient.id, event_type, link, title, d.display_name + " · " + reason, occurred);
      if (!i) for (const person of di === 3 ? staff.slice(0, 2) : [actor]) {
        notify(event + ":reception:" + person.id, person.id, event_type, link, "Có lịch hẹn mới",
          d.display_name + " · Vui lòng kiểm tra và xác nhận lịch.", occurred);
      }
    });
    if (status === "CONFIRMED") notification.appointment_reminders.push({
      appointment_id, patient_id, recipient_user_id: patient.id, scheduled_start_at,
      remind_at: new Date(Date.parse(scheduled_start_at) - 3600000).toISOString(), status: "PENDING", created_at: changed,
    });
    if (!["COMPLETED", "CHECKED_IN"].includes(status)) return;
    const final = status === "COMPLETED", record_id = id();
    const content = { symptoms: "Khám định kỳ", diagnosis: "Hồ sơ mô phỏng", notes: "Dữ liệu thực hành",
      treatment_plan: "Hẹn tái khám", prescription: final ? [{ medicineName: "Mẫu minh họa", dosage: "Mô phỏng",
        frequency: "Mô phỏng", duration: "Mô phỏng" }] : [] };
    record.medical_records.push({ id: record_id, appointment_id, patient_id, doctor_id: d.id, ...content,
      created_by: d.user_id, updated_by: d.user_id, status: final ? "FINAL" : "DRAFT", created_at: changed,
      updated_at: changed, version: 1, appointment_completion: final ? "COMPLETED" : "NOT_REQUESTED" });
    record.medical_record_audit_logs.push({ id: id(), medical_record_id: record_id, actor_id: d.user_id,
      action: final ? "FINALIZE" : "CREATE", changes: { appointmentId: appointment_id }, created_at: changed });
    record.idempotency_requests.push({ actor_id: d.user_id, operation: "CREATE", idempotency_key: id(),
      record_id, request_fingerprint: { appointmentId: appointment_id, ...content }, created_at: changed });
    if (final) {
      appointment.appointment_completions.push({ appointment_id, record_id, doctor_user_id: d.user_id, completed_at: changed });
      const event = id();
      record.outbox_events.push({ id: event, event_type: "medical-record.created", aggregate_id: record_id,
        payload: { appointmentId: appointment_id, patientId: patient_id, recordId: record_id }, status: "SENT", created_at: changed });
      notify(event, patient.id, "medical-record.created", { recordId: record_id }, "Đã có kết quả khám", "Xem trong lịch sử khám.", changed);
    }
  }
  for (let i = 0; i < 4; i++) visit(i, i, 0, "19:30", "PENDING");
  visit(0, 1, 1, "09:00", "CONFIRMED");
  visit(2, 0, 1, "10:00", "CONFIRMED");
  visit(1, 2, 0, "16:00", "CHECKED_IN");
  visit(0, 0, -2, "09:30", "COMPLETED");
  visit(2, 3, -1, "10:00", "COMPLETED");
  visit(3, 3, -1, "14:00", "NO_SHOW");
  visit(1, 1, 1, "15:00", "CANCELLED");
  return { user, doctor, appointment, record, notification };
}
