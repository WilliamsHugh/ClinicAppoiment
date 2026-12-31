import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { validateCloud, project, webPort, gatewayPort } from "./demo/supabase.mjs";
import { compare, tables } from "./demo/sample-data.mjs";

const config = (files, extra = {}) => JSON.parse(execFileSync("docker",
  ["compose", "--env-file", ".env.example", ...files.flatMap(file => ["-f", file]), "config", "--format", "json"],
  { env: { PATH: process.env.PATH, HOME: process.env.HOME, ...extra }, stdio: "pipe" }));

test("the two provider projects are separate and the cloud stack has no local databases", () => {
  const provider = config(["compose.supabase.yaml"]);
  assert.equal(provider.name, "hh-supabase-desktop");
  assert.equal(provider.services.presentation.provider.type, "./scripts/demo/present.mjs");
  const files = ["infrastructure/compose/docker-compose.yml", "infrastructure/compose/docker-compose.supabase.yml"];
  const env = {
    COMPOSE_PROJECT_NAME: project, GATEWAY_PORT: gatewayPort, CLINIC_MANAGEMENT_WEB_PORT: webPort,
    NEXT_PUBLIC_API_BASE_URL: "http://localhost:" + gatewayPort, SUPABASE_URL: "https://test.supabase.co",
    ...Object.fromEntries(["USER", "DOCTOR", "APPOINTMENT", "MEDICAL_RECORD", "NOTIFICATION"]
      .map(name => [name + "_DATABASE_URL", "postgresql://db." + name.toLowerCase() + ".supabase.co/postgres"])),
  };
  const model = config(files, env);
  const apps = validateCloud(model);
  assert.equal(apps["user-service"].environment.HH_SAMPLE_LOGIN, undefined);
  const testApps = validateCloud(config([...files, "infrastructure/compose/docker-compose.sample-login.yml"], env));
  for (const [name, app] of Object.entries(testApps)) {
    const fixture = app.volumes?.find(volume => volume.target === "/run/clinic/supabase-sample-logins.json");
    if (name === "user-service") {
      assert.equal(app.environment.HH_SAMPLE_LOGIN, "1");
      assert.equal(fixture?.read_only, true);
      assert.ok(fixture.source.replaceAll("\\", "/").endsWith("/.local-demo/supabase/reception-logins.json"));
    } else {
      assert.equal(fixture, undefined);
      assert.equal(app.environment.HH_SAMPLE_LOGIN, undefined);
    }
  }
  assert.equal(Object.keys(apps).length, 7);
  for (const service of Object.values(apps)) assert.equal(service.restart, "no");
  const doctor = apps["doctor-service"].environment;
  for (const override of [
    { DATABASE_URL: "postgresql://demo-postgres:5432/local" },
    { DATABASE_URL: apps["user-service"].environment.DATABASE_URL },
    { DATABASE_URL: doctor.DATABASE_URL + "?sslmode=disable" },
    { DATABASE_SSL_REJECT_UNAUTHORIZED: "false" },
    { SUPABASE_ANON_KEY: "test" },
  ]) {
    const copy = structuredClone(model);
    Object.assign(copy.services["doctor-service"].environment, override);
    assert.throws(() => validateCloud(copy));
  }
});

test("sample comparison preserves changed IDs and duplicate business keys", () => {
  const existing = [{ id: "1", email: "a@example.test" }];
  const newRow = { id: "3", email: "b@example.test" };
  const rows = [existing[0], { id: "1", email: "x@example.test" },
    { id: "2", email: "A@example.test" }, newRow];
  assert.deepEqual(compare("users", rows, existing), { conflicts: 2, missing: [newRow] });
  assert.deepEqual(compare("users", existing, existing), { conflicts: 0, missing: [] });
  assert.equal(Object.values(tables).flat().some(t => /auth|mfa|sessions|proof|grant|outbox|idempotency/.test(t)), false);
});

test("restore refuses hosted targets, including host overrides, before connecting", async () => {
  const { transaction } = await import("./demo/sample-databases.mjs");
  for (const connectionString of [
    "postgresql://db.test.supabase.co/postgres",
    "postgresql://127.0.0.1/user_service_test?host=outside.invalid",
  ]) {
    await assert.rejects(transaction({ connectionString }, true, () => assert.fail()), /local fixture/);
  }
});

test("sample comparison ignores credentials, MFA and queued deliveries", async () => {
  const { readSample } = await import("./demo/sample-data.mjs");
  const statements = [];
  const client = { query: async statement => { statements.push(statement); return { rows: [] }; } };
  for (const key of ["user", "appointment", "notification"]) {
    await readSample(client, { key, schema: key + "_service" });
  }
  assert.ok(statements.some(sql => sql.includes("- 'supabase_auth_user_id'")));
  assert.ok(statements.some(sql => sql.includes("- 'idempotency_key'")));
  assert.equal(statements.filter(sql => sql.includes("WHERE status IN")).length, 2);
  assert.ok(statements.every(sql => !/auth\.users|mfa_factors|outbox_events/.test(sql)));
});
