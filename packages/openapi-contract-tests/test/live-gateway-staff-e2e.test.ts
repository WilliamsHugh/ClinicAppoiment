import { describe, it, expect, beforeAll, afterAll } from "vitest";
import crypto from "crypto";
import { Client } from "pg";
import { readFileSync } from "node:fs";

const GATEWAY_URL = process.env.GATEWAY_URL || "http://127.0.0.1:8080";
const liveEnabled = process.env.M2_E2E_RUN_LIVE === "1" && process.env.M2_E2E_ALLOW_DATABASE_WRITES === "1";
const databaseUrl = process.env.M2_E2E_DATABASE_URL_APPOINTMENT;
const testPassword = process.env.M2_E2E_TEST_PASSWORD ?? "";
const manifestPath = process.env.M2_E2E_SEED_MANIFEST;
const manifest = liveEnabled && manifestPath ? JSON.parse(readFileSync(manifestPath, "utf8")) : {};

const CREDENTIALS = {
  patient: {
    email: process.env.M2_E2E_PATIENT_EMAIL ?? "",
    password: testPassword,
    userId: manifest.patient?.userId ?? "",
    patientId: manifest.patient?.patientId ?? "",
  },
  staff: {
    email: process.env.M2_E2E_STAFF_EMAIL ?? "",
    password: testPassword,
    userId: manifest.staff?.userId ?? "",
    factorId: manifest.staff?.factorId ?? "",
    totpSecret: process.env.M2_E2E_TEST_TOTP_SECRET ?? "",
  },
  doctor: { doctorId: manifest.doctor?.doctorId ?? "" },
};

function getNextWeekday(offsetDays: number = 1): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) {
    d.setDate(d.getDate() + 1);
  }
  return d.toISOString().slice(0, 10);
}

function getTOTP(secret: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0;
  const result: number[] = [];
  for (let i = 0; i < secret.length; i++) {
    const val = alphabet.indexOf(secret[i].toUpperCase());
    if (val === -1) continue;
    value = (value << 5) | val;
    bits += 5;
    if (bits >= 8) {
      result.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const key = Buffer.from(result);
  const epoch = Math.floor(Date.now() / 1000);
  const time = Buffer.alloc(8);
  time.writeBigInt64BE(BigInt(Math.floor(epoch / 30)));
  const hmac = crypto.createHmac("sha1", key).update(time).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  return ((hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, "0");
}

describe.skipIf(!liveEnabled)("E2E-STAFF-APPT: Staff Appointment Operations via API Gateway with DB Verification", () => {
  let pgClient: Client;
  let patientToken: string;
  let staffActiveToken: string;

  async function nextSlot(offset: number) {
    const date = getNextWeekday(offset);
    const response = await fetch(
      `${GATEWAY_URL}/api/v1/doctors/${CREDENTIALS.doctor.doctorId}/available-slots?date=${date}`,
      { headers: { Authorization: `Bearer ${patientToken}` } }
    );
    expect(response.status).toBe(200);
    const slots = (await response.json()).data;
    expect(slots.length).toBeGreaterThan(0);
    return slots.at(-1);
  }

  beforeAll(async () => {
    // 1. Connect to PostgreSQL appointment_service_test
    if (!databaseUrl) throw new Error("M2_E2E_DATABASE_URL_APPOINTMENT is required for live DB assertions");
    if (!manifestPath) throw new Error("M2_E2E_SEED_MANIFEST must point to the sanitized fixture manifest");
    const gatewayTarget = new URL(GATEWAY_URL);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(gatewayTarget.hostname)) {
      throw new Error("Live E2E requests are restricted to a loopback API Gateway");
    }
    const parsedDatabaseUrl = new URL(databaseUrl);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(parsedDatabaseUrl.hostname) || parsedDatabaseUrl.search || parsedDatabaseUrl.pathname !== '/appointment_service_test') {
      throw new Error("Live DB assertions require the loopback appointment_service_test database");
    }
    pgClient = new Client({ connectionString: databaseUrl });
    await pgClient.connect();
    const identity = await pgClient.query("SELECT current_database() AS database_name");
    expect(identity.rows[0]?.database_name).toBe("appointment_service_test");

    // 2. Authenticate Patient via Gateway
    const patLoginRes = await fetch(`${GATEWAY_URL}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: CREDENTIALS.patient.email,
        password: CREDENTIALS.patient.password,
      }),
    });
    expect(patLoginRes.status).toBe(200);
    const patData = await patLoginRes.json();
    expect(patData.success).toBe(true);
    patientToken = patData.data.accessToken;

    // 3. Authenticate Staff via Gateway -> MFA challenge & verify -> Refresh to ACTIVE
    async function loginAndVerifyStaff(retried = false): Promise<string> {
      const staffLoginRes = await fetch(`${GATEWAY_URL}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: CREDENTIALS.staff.email,
          password: CREDENTIALS.staff.password,
        }),
      });
      expect(staffLoginRes.status).toBe(200);
      const staffLoginData = await staffLoginRes.json();
      expect(staffLoginData.data.session.state).toBe("PENDING_MFA");
      const staffPendingToken = staffLoginData.data.accessToken;
      const staffRefreshToken = staffLoginData.data.refreshToken;

      // 3a. Verify operational call is blocked with 403 for PENDING_MFA
      const blockedRes = await fetch(`${GATEWAY_URL}/api/v1/appointments`, {
        headers: { Authorization: `Bearer ${staffPendingToken}` },
      });
      expect(blockedRes.status).toBe(403);
      const blockedData = await blockedRes.json();
      expect(blockedData.error.code).toBe("MFA_VERIFICATION_REQUIRED");

      // 3b. Request MFA challenge
      const chalRes = await fetch(`${GATEWAY_URL}/api/v1/auth/mfa/challenges`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${staffPendingToken}`,
        },
        body: JSON.stringify({
          factorId: CREDENTIALS.staff.factorId,
          purpose: "STAFF_ADMIN_LOGIN",
        }),
      });
      expect(chalRes.status).toBe(201);
      const chalData = await chalRes.json();
      const challengeId = chalData.data.challengeId;

      // 3c. Verify TOTP code
      const totpCode = getTOTP(CREDENTIALS.staff.totpSecret);
      const verifyRes = await fetch(`${GATEWAY_URL}/api/v1/auth/mfa/verify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${staffPendingToken}`,
        },
        body: JSON.stringify({ challengeId, code: totpCode }),
      });

      if (!retried && (verifyRes.status === 403 || verifyRes.status === 429)) {
        // Wait for next TOTP time-step and retry cleanly
        const nowSec = Math.floor(Date.now() / 1000);
        await new Promise((r) => setTimeout(r, (31 - (nowSec % 30)) * 1000));
        return loginAndVerifyStaff(true);
      }

      expect(verifyRes.status).toBe(200);
      const verifyData = await verifyRes.json();
      expect(verifyData.data.session.state).toBe("ACTIVE");

      // 3d. Refresh token to obtain ACTIVE access token
      const refRes = await fetch(`${GATEWAY_URL}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: staffRefreshToken }),
      });
      expect(refRes.status).toBe(200);
      const refData = await refRes.json();
      expect(refData.data.session.state).toBe("ACTIVE");
      return refData.data.accessToken;
    }

    staffActiveToken = await loginAndVerifyStaff();
  }, 45000);

  afterAll(async () => {
    if (pgClient) {
      await pgClient.end();
    }
  });

  it("Staff views appointment queue through Gateway with ACTIVE session", async () => {
    const listRes = await fetch(`${GATEWAY_URL}/api/v1/appointments`, {
      headers: { Authorization: `Bearer ${staffActiveToken}` },
    });
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.success).toBe(true);
    expect(Array.isArray(listData.data.items)).toBe(true);
  });

  it("Staff confirms a pending booking and verifies status and DB history", async () => {
    const { startAt, endAt } = await nextSlot(2);

    // 1. Patient creates a fresh booking
    const bookKey = `staff-test-book-${Date.now()}`;
    const bookRes = await fetch(`${GATEWAY_URL}/api/v1/appointments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${patientToken}`,
        "Idempotency-Key": bookKey,
      },
      body: JSON.stringify({
        doctorId: CREDENTIALS.doctor.doctorId,
        scheduledStartAt: startAt,
        scheduledEndAt: endAt,
        reason: "Kiem tra suc khoe tong quat",
      }),
    });
    expect(bookRes.status).toBe(201);
    const bookData = await bookRes.json();
    const appointmentId = bookData.data.id;
    expect(bookData.data.status).toBe("PENDING");

    // 2. Staff confirms booking with Idempotency-Key
    const confirmKey = `staff-confirm-${Date.now()}`;
    const confirmRes = await fetch(`${GATEWAY_URL}/api/v1/appointments/${appointmentId}/confirm`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${staffActiveToken}`,
        "Idempotency-Key": confirmKey,
      },
      body: JSON.stringify({ reason: "Le tan phong kham da xac nhan" }),
    });
    expect(confirmRes.status).toBe(200);
    const confirmData = await confirmRes.json();
    expect(confirmData.data.status).toBe("CONFIRMED");
    expect(confirmData.data.updatedBy).toBe(CREDENTIALS.staff.userId);

    // 2a. Replay confirmation with same idempotency key returns 200 replay
    const replayConfirmRes = await fetch(`${GATEWAY_URL}/api/v1/appointments/${appointmentId}/confirm`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${staffActiveToken}`,
        "Idempotency-Key": confirmKey,
      },
      body: JSON.stringify({ reason: "Le tan phong kham da xac nhan" }),
    });
    expect(replayConfirmRes.status).toBe(200);
    const replayConfirmData = await replayConfirmRes.json();
    expect(replayConfirmData.data.id).toBe(appointmentId);
    expect(replayConfirmData.data.status).toBe("CONFIRMED");

    // 3. Staff checks in the patient with Idempotency-Key
    const checkinKey = `staff-checkin-${Date.now()}`;
    const checkinRes = await fetch(`${GATEWAY_URL}/api/v1/appointments/${appointmentId}/check-in`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${staffActiveToken}`,
        "Idempotency-Key": checkinKey,
      },
      body: JSON.stringify({}),
    });
    expect(checkinRes.status).toBe(200);
    const checkinData = await checkinRes.json();
    expect(checkinData.data.status).toBe("CHECKED_IN");
    expect(checkinData.data.updatedBy).toBe(CREDENTIALS.staff.userId);

    // 4. Verify DB persistence and status history in PostgreSQL
    const dbApptRes = await pgClient.query(
      "SELECT id, status, updated_by FROM appointment_service.appointments WHERE id = $1",
      [appointmentId]
    );
    expect(dbApptRes.rows).toHaveLength(1);
    expect(dbApptRes.rows[0].status).toBe("CHECKED_IN");
    expect(dbApptRes.rows[0].updated_by).toBe(CREDENTIALS.staff.userId);

    const dbHistRes = await pgClient.query(
      "SELECT from_status, to_status, changed_by, reason FROM appointment_service.appointment_status_history WHERE appointment_id = $1 ORDER BY created_at ASC",
      [appointmentId]
    );
    expect(dbHistRes.rows.length).toBeGreaterThanOrEqual(3);
    expect(dbHistRes.rows[0].to_status).toBe("PENDING");
    expect(dbHistRes.rows[1].from_status).toBe("PENDING");
    expect(dbHistRes.rows[1].to_status).toBe("CONFIRMED");
    expect(dbHistRes.rows[1].changed_by).toBe(CREDENTIALS.staff.userId);
    expect(dbHistRes.rows[1].reason).toBe("Le tan phong kham da xac nhan");
    expect(dbHistRes.rows[2].from_status).toBe("CONFIRMED");
    expect(dbHistRes.rows[2].to_status).toBe("CHECKED_IN");
    expect(dbHistRes.rows[2].changed_by).toBe(CREDENTIALS.staff.userId);
  });

  it("Enforces DB concurrency: competing booking requests on the same slot allow only 1 success", async () => {
    const { startAt, endAt } = await nextSlot(3);

    const requestA = fetch(`${GATEWAY_URL}/api/v1/appointments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${patientToken}`,
        "Idempotency-Key": `race-booking-A-${Date.now()}`,
      },
      body: JSON.stringify({
        doctorId: CREDENTIALS.doctor.doctorId,
        scheduledStartAt: startAt,
        scheduledEndAt: endAt,
        reason: "Yeu cau dat lich canh tranh A",
      }),
    });

    const requestB = fetch(`${GATEWAY_URL}/api/v1/appointments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${patientToken}`,
        "Idempotency-Key": `race-booking-B-${Date.now()}`,
      },
      body: JSON.stringify({
        doctorId: CREDENTIALS.doctor.doctorId,
        scheduledStartAt: startAt,
        scheduledEndAt: endAt,
        reason: "Yeu cau dat lich canh tranh B",
      }),
    });

    const [resA, resB] = await Promise.all([requestA, requestB]);
    const statuses = [resA.status, resB.status];
    expect(statuses).toContain(201);
    expect(statuses).toContain(409);

    const successRes = resA.status === 201 ? resA : resB;
    const conflictRes = resA.status === 409 ? resA : resB;

    const successData = await successRes.json();
    expect(successData.success).toBe(true);
    expect(successData.data.status).toBe("PENDING");

    const conflictData = await conflictRes.json();
    expect(conflictData.success).toBe(false);
    expect(conflictData.error.code).toBe("APPOINTMENT_SLOT_UNAVAILABLE");

    // Verify DB: exactly 1 booking exists in appointments table for this slot
    const countRes = await pgClient.query(
      "SELECT count(*) FROM appointment_service.appointments WHERE doctor_id = $1 AND scheduled_start_at = $2 AND status IN ('PENDING','CONFIRMED','CHECKED_IN')",
      [CREDENTIALS.doctor.doctorId, startAt]
    );
    expect(parseInt(countRes.rows[0].count, 10)).toBe(1);
  });
});
