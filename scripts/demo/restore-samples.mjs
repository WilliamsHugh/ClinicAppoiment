import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { databases } from "./runtime.mjs";
import { transaction } from "./sample-databases.mjs";
import { registerSamples, linkSamples } from "./sample-accounts.mjs";
import { readSample, insertSample } from "./sample-data.mjs";

// Only called during initial provisioning of an empty, disposable desktop demo.
// The snapshot stays on this machine. Restoring never connects to Supabase.
export async function restoreDesktopSamples(env, directory) {
  const { createSupabaseAuthProvider } = await import("../../services/user-service/dist/auth.js");
  assert.equal(env.HH_DESKTOP_DEMO, "1");
  assert.match(env.M2_E2E_SUPABASE_URL, /^http:\/\/127\.0\.0\.1:\d+$/);
  const provider = createSupabaseAuthProvider(env.M2_E2E_SUPABASE_URL, env.M2_E2E_SUPABASE_ANON_KEY);
  const samples = JSON.parse(readFileSync(join(directory, "samples.json")));
  const extra = JSON.parse(readFileSync(join(directory, "imported-logins.json")));
  const native = ["PATIENT", "DOCTOR", "STAFF", "ADMIN"].map(role => ({
    role, email: env[`M2_E2E_${role}_EMAIL`],
    totpSecret: role === "PATIENT" ? undefined : env.M2_E2E_TEST_TOTP_SECRET,
  }));
  const manifest = {};
  for (const { key, name } of databases) {
    const config = { connectionString: env["M2_E2E_DATABASE_URL_" + key.toUpperCase()] };
    const db = { key, schema: name.replace(/_test$/, "") };
    const url = new URL(config.connectionString);
    assert.ok(url.hostname === "127.0.0.1" && url.pathname === "/" + name && !url.search);
    const empty = await transaction(config, false, async client => {
      if (key === "user" && (await client.query("SELECT 1 FROM auth.users LIMIT 1")).rowCount) return false;
      return Object.values(await readSample(client, db)).every(rows => !rows.length);
    });
    assert.ok(empty, "Only restore samples to an empty database");
    const rows = samples[key];
    const accounts = key === "user"
      ? await registerSamples(provider, rows, env.M2_E2E_TEST_PASSWORD, [...native, ...extra]) : null;
    await transaction(config, true, async client => {
      if (accounts) await linkSamples(client, accounts);
      else await insertSample(client, db, rows);
      assert.deepStrictEqual(await readSample(client, db), rows);
    });
    if (accounts) {
      for (const { role, email } of native) {
        const { user, profile, factorId } = accounts.find(entry => entry.user.email === email);
        manifest[role.toLowerCase()] = { email, userId: user.id, factorId };
        if (role === "PATIENT") manifest.patient.patientId = profile.id;
      }
    }
  }
  const doctor = samples.doctor.doctors.find(d => d.user_id === manifest.doctor.userId);
  manifest.doctor.doctorId = doctor.id;
  manifest.doctor.specialtyId = doctor.specialty_id;
  writeFileSync(join(directory, "identities.json"), JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
}
