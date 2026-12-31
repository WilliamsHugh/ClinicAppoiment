import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";
import { fixtureEnv, port } from "./runtime.mjs";

function vitest(workspace, file, env) {
  execFileSync(process.execPath, [
    resolve("node_modules/vitest/vitest.mjs"), "run", file, "--reporter=dot",
  ], { cwd: workspace, stdio: "inherit", env });
}

export async function testClient(platform) {
  if (port("api-gateway", 8080) !== "8080") throw Error("Demo gateway unavailable");
  const f = fixtureEnv();
  const common = {
    PATH: process.env.PATH, HOME: process.env.HOME, GATEWAY_URL: "http://127.0.0.1:8080",
    M2_E2E_TEST_PASSWORD: f.M2_E2E_TEST_PASSWORD, M2_E2E_RUN_LIVE: "1",
  };
  if (platform === "patient") {
    execFileSync("sh", ["scripts/flutter-patient.sh", "test", "--concurrency=1", "--reporter=expanded",
      "test/core/session/gateway_session_provider_live_test.dart",
      "test/integration/live_gateway_patient_booking_e2e_test.dart"], {
      stdio: "inherit",
      env: { ...common, FLUTTER_BIN: process.env.FLUTTER_BIN, ANDROID_HOME: process.env.ANDROID_HOME,
        JAVA_HOME: process.env.JAVA_HOME, PUB_CACHE: process.env.PUB_CACHE,
        M2_E2E_PATIENT_EMAIL: f.M2_E2E_PATIENT_EMAIL, M2_E2E_SEED_MANIFEST: f.M2_E2E_SEED_MANIFEST },
    });
    return;
  }
  // Don't pass a database URL, internal token or Supabase key to a frontend test.
  const { staff, admin } = JSON.parse(readFileSync(f.M2_E2E_SEED_MANIFEST));
  const client = new pg.Client({ connectionString: f.M2_E2E_DATABASE_URL_USER });
  await client.connect();
  try {
    const { rows } = await client.query(
      "SELECT max(last_totp_counter) AS last FROM user_service.mfa_factors WHERE id = ANY($1)",
      [[staff.factorId, admin.factorId]]);
    const delay = (Number(rows[0].last) + 1) * 30000 - Date.now() + 300;
    if (delay > 0 && delay <= 31000) await wait(delay);
  } finally { await client.end(); }
  const mfa = { ...common, M2_E2E_STAFF_EMAIL: f.M2_E2E_STAFF_EMAIL, M2_E2E_TEST_TOTP_SECRET: f.M2_E2E_TEST_TOTP_SECRET };
  vitest("apps/clinic-management-web", "auth-staff-mfa-live.test.ts", {
    ...mfa, M2_E2E_ADMIN_EMAIL: f.M2_E2E_ADMIN_EMAIL, M2_E2E_STAFF_USER_ID: staff.userId,
  });
  vitest("packages/openapi-contract-tests", "live-gateway-staff-e2e.test.ts", {
    ...mfa, M2_E2E_PATIENT_EMAIL: f.M2_E2E_PATIENT_EMAIL, M2_E2E_SEED_MANIFEST: f.M2_E2E_SEED_MANIFEST,
    M2_E2E_DATABASE_URL_APPOINTMENT: f.M2_E2E_DATABASE_URL_APPOINTMENT, M2_E2E_ALLOW_DATABASE_WRITES: "1",
  });
}
