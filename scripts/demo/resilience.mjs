// Runs only against the hh-demo Compose project. Stop one consumer, never the database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";
import { compose, fixtureEnv, port } from "./runtime.mjs";

async function eventually(check) {
  const deadline = Date.now() + 45000;
  do {
    const result = await check();
    if (result) return result;
    await wait(500);
  } while (Date.now() < deadline);
  throw Error("Timed out");
}

async function request(path, token, body, headers = {}) {
  const rid = randomUUID();
  const response = await fetch("http://127.0.0.1:8080/api/v1" + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Request-Id": rid, ...(token && { Authorization: "Bearer " + token }),
      ...(body && { "Content-Type": "application/json" }), ...headers },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000), redirect: "error"
  });
  assert.equal(response.headers.get("X-Request-Id"), rid);
  return { status: response.status, payload: await response.json(), rid };
}

export async function verifyRecovery() {
  assert.equal(port("api-gateway", 8080), "8080");
  const env = fixtureEnv();
  const { doctor: { doctorId } } = JSON.parse(readFileSync(env.M2_E2E_SEED_MANIFEST));
  const login = await request("/auth/login", null,
    { email: env.M2_E2E_PATIENT_EMAIL, password: env.M2_E2E_TEST_PASSWORD });
  assert.equal(login.status, 200);
  const other = await request("/auth/register", null, {
    email: `race-${randomUUID()}@clinic.test`, fullName: "Synthetic race participant", password: env.M2_E2E_TEST_PASSWORD
  });
  assert.equal(other.status, 201);
  const tokens = [login.payload.data.accessToken, other.payload.data.accessToken];
  assert.ok(tokens.every(Boolean));
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 8);
  while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1);
  const slots = await request(`/doctors/${doctorId}/available-slots?date=${date.toISOString().slice(0, 10)}`, tokens[0]);
  assert.equal(slots.status, 200);
  const slot = slots.payload.data.at(-1);
  assert.ok(slot);
  const body = { doctorId, scheduledStartAt: slot.startAt, scheduledEndAt: slot.endAt };
  const booking = new pg.Client({ connectionString: env.M2_E2E_DATABASE_URL_APPOINTMENT });
  const notification = new pg.Client({ connectionString: env.M2_E2E_DATABASE_URL_NOTIFICATION });
  try {
    await Promise.all([booking.connect(), notification.connect()]);
    const profilePath = `/doctors/${doctorId}`;
    try {
      compose(["stop", "doctor-service"]);
      const failure = await request("/appointments", tokens[0], body, { "Idempotency-Key": randomUUID() });
      assert.equal(failure.status, 503);
      assert.equal(failure.payload.error.code, "DOCTOR_VERIFICATION_UNAVAILABLE");
      const active = await booking.query(
        `SELECT 1 FROM appointment_service.appointments WHERE doctor_id=$1 AND scheduled_start_at=$2
           AND status IN ('PENDING', 'CONFIRMED', 'CHECKED_IN')`, [doctorId, slot.startAt]);
      assert.equal(active.rowCount, 0);
      assert.equal((await request("/notifications", tokens[0])).status, 200);
      console.log("PASS  Doctor offline: 503, no active booking, unrelated reads still available.");
    } finally {
      compose(["start", "doctor-service"]);
    }
    await eventually(async () => (await request(profilePath, tokens[0])).status === 200);
    let eventId;
    try {
      compose(["stop", "notification-service"]);
      const results = await Promise.all(tokens.map(token =>
        request("/appointments", token, body, { "Idempotency-Key": randomUUID() })));
      assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
      assert.equal(results.find(r => r.status === 409).payload.error.code, "APPOINTMENT_SLOT_UNAVAILABLE");
      const winner = results.find(r => r.status === 201);
      const appointment = await booking.query(
        "SELECT id FROM appointment_service.appointments WHERE doctor_id=$1 AND scheduled_start_at=$2 AND status='PENDING'",
        [doctorId, slot.startAt]);
      assert.equal(appointment.rowCount, 1);
      assert.equal(appointment.rows[0].id, winner.payload.data.id);
      console.log("PASS  Two patients, one slot: 201 + 409, one persisted appointment.");
      const event = await eventually(async () => (await booking.query(
        `SELECT id FROM appointment_service.appointment_outbox_events
         WHERE aggregate_id=$1 AND event_type='appointment.created' AND status='PENDING'
           AND last_error IS NOT NULL AND retry_count>0`, [winner.payload.data.id])).rows[0]);
      eventId = event.id;
      console.log("PASS  Consumer offline: appointment committed, failed delivery pending retry.");
      const traced = ["api-gateway", "appointment-service", "doctor-service"].filter(service =>
        compose(["logs", "--no-color", "--tail", "150", service], true).includes("rid=" + winner.rid));
      console.log("Request ID observed in:", traced.join(", "));
      assert.equal(traced.length, 3);
    } finally {
      compose(["start", "notification-service"]);
    }
    const sent = await eventually(async () => (await booking.query(
      "SELECT retry_count FROM appointment_service.appointment_outbox_events WHERE id=$1 AND status='SENT'", [eventId])).rows[0]);
    assert.ok(sent.retry_count >= 2);
    for (const table of ["processed_events", "notifications"]) {
      const seen = await notification.query(`SELECT 1 FROM notification_service.${table} WHERE event_id=$1`, [eventId]);
      assert.equal(seen.rowCount, 1);
    }
    console.log("PASS  Consumer recovered: same event SENT after retry, one notification.");
  } finally {
    await Promise.allSettled([booking.end(), notification.end()]);
  }
}
