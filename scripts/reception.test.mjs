import assert from "node:assert/strict";
import { test } from "node:test";
import { receptionData } from "./demo/reception-data.mjs";
import { makeLogins } from "./demo/reception.mjs";

test("reception fixtures cover exclusive and shared work within two specialties", () => {
  const { user, doctor, appointment, notification, record } = receptionData();
  assert.equal(user.users.length, 12);
  assert.equal(new Set(user.users.map(u => u.email)).size, 12);
  assert.equal(doctor.specialties.length, 2);
  assert.equal(user.staff_assignments.length, 3);
  assert.equal(new Set(user.staff_doctors.map(row => row.doctor_id)).size, 3);
  const recipientCounts = [];
  for (const visit of appointment.appointments.filter(row => row.status === "PENDING")) {
    const assigned = user.staff_doctors.find(s => s.doctor_id === visit.doctor_id);
    const staff = user.staff_assignments.filter(s => s.specialty_id === visit.specialty_id &&
      (!assigned || s.staff_id === assigned.staff_id));
    const notes = notification.notifications.filter(n => n.payload.appointmentId === visit.id);
    assert.deepEqual(new Set(notes.map(n => n.recipient_user_id)), new Set([visit.created_by, ...staff.map(s => s.staff_id)]));
    recipientCounts.push(staff.length);
  }
  assert.deepEqual(recipientCounts.sort(), [1, 1, 1, 2]);
  assert.equal(new Set(appointment.appointments.map(a => a.status)).size, 6);
  for (const visit of appointment.appointment_completions) {
    assert.ok(record.medical_records.some(r => r.id === visit.record_id && r.status === "FINAL" && r.appointment_id === visit.appointment_id));
  }
});

test("reception environments share business IDs without sharing MFA", () => {
  const data = receptionData();
  const keys = [...makeLogins(data), ...makeLogins(data)].filter(u => u.role !== "PATIENT").map(u => u.totpSecret);
  assert.equal(new Set(keys).size, 16);
  assert.equal(JSON.stringify(data).includes("totpSecret"), false);
});
