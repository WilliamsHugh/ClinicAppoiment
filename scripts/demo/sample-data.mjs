import { isDeepStrictEqual } from "node:util";

// Explicit list of business data. Never replay sessions, grants, MFA, outboxes,
// pending reminder jobs, idempotency requests, or migration ledgers.
export const tables = {
  user: ["patient_profiles", "users"],
  doctor: ["specialties", "doctors", "doctor_schedules", "doctor_time_offs"],
  appointment: ["appointments", "appointment_status_history", "appointment_completions"],
  record: ["medical_records", "medical_record_audit_logs"],
  notification: ["notifications", "notification_deliveries", "appointment_reminders"],
};
const unique = {
  users: row => row.email.toLowerCase(),
  patient_profiles: row => row.user_id,
  specialties: row => row.name.toLowerCase(),
  doctors: row => row.user_id,
  medical_records: row => row.deleted_at ? null : row.appointment_id,
  notifications: row => row.event_id,
  appointment_completions: row => row.record_id,
};
const keyOf = row => row.id ?? row.appointment_id ?? row.doctor_id ?? row.staff_id;

export function compare(table, source, destination) {
  const ids = new Map(destination.map(row => [keyOf(row), row]));
  const businessKey = unique[table];
  const keys = new Set(businessKey ? destination.map(businessKey).filter(Boolean) : []);
  const missing = [];
  let conflicts = 0;
  for (const row of source) {
    const match = ids.get(keyOf(row));
    if (match) {
      if (!isDeepStrictEqual(row, match)) conflicts++;
    } else if (businessKey && keys.has(businessKey(row))) {
      conflicts++;
    } else {
      missing.push(row);
    }
  }
  return { missing, conflicts };
}

export async function readSample(client, db, includeAssignments = false) {
  const data = {};
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  for (const table of tables[db.key]) {
    let projection = "to_jsonb(t)";
    if (table === "users") projection += " - 'supabase_auth_user_id'";
    if (table === "appointments") projection += " - 'idempotency_key'";
    const filter = table === "appointment_reminders" || table === "notification_deliveries"
      ? "WHERE status IN ('SENT','CANCELLED','FAILED')" : "";
    const result = await client.query(`SELECT ${projection} AS row FROM ${db.schema}.${table} t ${filter} ORDER BY 1`);
    data[table] = result.rows.map(entry => entry.row);
  }
  if (includeAssignments && db.key === "user") {
    data.staff_assignments = (await client.query("SELECT staff_id, specialty_id FROM user_service.staff_assignments")).rows;
    data.staff_doctors = (await client.query("SELECT doctor_id, staff_id FROM user_service.staff_doctors")).rows;
  }
  return data;
}

export async function insertSample(client, db, data) {
  if (db.key === "user") throw Error("Use User Service signup for local accounts");
  for (const table of tables[db.key]) {
    const rows = data[table];
    if (!rows?.length) continue;
    const target = db.schema + "." + table;
    const result = await client.query(`INSERT INTO ${target} SELECT * FROM jsonb_populate_recordset(NULL::${target}, $1::jsonb)
      ON CONFLICT DO NOTHING`, [JSON.stringify(rows)]);
    if (result.rowCount !== rows.length) throw Error("Concurrent change or unique constraint conflict");
  }
}
