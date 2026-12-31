import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { registerSamples, linkSamples } from "./sample-accounts.mjs";
import { transaction } from "./sample-databases.mjs";
import { databases } from "./runtime.mjs";
import { receptionData } from "./reception-data.mjs";

export function makeLogins(data) {
  return data.user.users.map(({ email, role, full_name }) => ({
    email, role, name: full_name, ...(role === "PATIENT" ? {} : {
      totpSecret: Array.from(randomBytes(32), b => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b % 32]).join(""),
    }),
  }));
}

const tables = {
  user: ["staff_assignments", "staff_doctors"],
  doctor: ["specialties", "doctors", "doctor_schedules", "doctor_time_offs"],
  appointment: ["appointments", "appointment_status_history", "appointment_completions",
    "appointment_outbox_events", "idempotency_requests"],
  record: ["medical_records", "medical_record_audit_logs", "outbox_events", "idempotency_requests"],
  notification: ["notifications", "notification_deliveries", "appointment_reminders", "processed_events"],
};

// Insert only new synthetic rows. Allow database defaults for unspecified fields.
export async function insertReception(client, key, data) {
  const schema = databases.find(db => db.key === key).name.replace(/_test$/, "");
  for (const table of tables[key]) {
    const rows = data[key][table];
    const columns = Object.keys(rows[0]);
    assert.ok(columns.every(c => /^[a-z_]+$/.test(c)));
    const target = schema + "." + table;
    const projection = columns.join(", ");
    const result = await client.query(`INSERT INTO ${target} (${projection})
      SELECT ${projection} FROM jsonb_populate_recordset(NULL::${target}, $1::jsonb)`, [JSON.stringify(rows)]);
    assert.equal(result.rowCount, rows.length);
  }
}

export async function provisionReception(env, directory) {
  assert.equal(env.HH_DESKTOP_DEMO, "1");
  assert.match(env.M2_E2E_SUPABASE_URL, /^http:\/\/127\.0\.0\.1:\d+$/);
  const configFile = join(directory, "reception.json");
  const config = existsSync(configFile) ? JSON.parse(readFileSync(configFile)) : {};
  const data = config.data ?? receptionData();
  const password = config.password ?? env.M2_E2E_TEST_PASSWORD;
  const path = join(directory, "reception-logins.json");
  const logins = existsSync(path) ? JSON.parse(readFileSync(path)) : makeLogins(data);
  if (!existsSync(path)) writeFileSync(path, JSON.stringify(logins, null, 2), { mode: 0o600, flag: "wx" });
  const { createSupabaseAuthProvider } = await import("../../services/user-service/dist/auth.js");
  const provider = createSupabaseAuthProvider(env.M2_E2E_SUPABASE_URL, env.M2_E2E_SUPABASE_ANON_KEY);
  const manifest = {};
  for (const { key, name } of databases) {
    const connectionString = env["M2_E2E_DATABASE_URL_" + key.toUpperCase()];
    const url = new URL(connectionString);
    assert.ok(url.hostname === "127.0.0.1" && url.pathname === "/" + name && !url.search);
    const accounts = key === "user" ? await registerSamples(provider, data.user, password, logins) : null;
    await transaction({ connectionString }, true, async client => {
      if (accounts) await linkSamples(client, accounts);
      await insertReception(client, key, data);
    });
    for (const { user, profile, factorId } of accounts ?? []) {
      manifest[user.role.toLowerCase()] ??= { email: user.email, userId: user.id, factorId,
        ...(user.role === "PATIENT" && { patientId: profile.id }) };
    }
  }
  const doctor = data.doctor.doctors[0];
  Object.assign(manifest.doctor, { doctorId: doctor.id, specialtyId: doctor.specialty_id });
  writeFileSync(join(directory, "identities.json"), JSON.stringify(manifest, null, 2), { mode: 0o600 });
}
