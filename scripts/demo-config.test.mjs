import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { createSettings, databases, validateSettings } from "./demo/runtime.mjs";

test("a generated environment has five distinct database owners and test-only credentials", () => {
  const settings = createSettings();
  validateSettings(settings);
  assert.equal(new Set(databases.map(d => d.role)).size, 5);
  assert.equal(new Set(databases.map(d => d.name)).size, 5);
  assert.equal(new Set(databases.map(d => new URL(settings[d.variable]).password)).size, 5);
  assert.ok(settings.DEMO_JWT_SECRET !== createSettings().DEMO_JWT_SECRET);
});

test("refuse a remote host, libpq override, extra setting or reused internal token", () => {
  const settings = createSettings();
  for (const change of [
    { USER_DATABASE_URL: settings.USER_DATABASE_URL.replace("demo-postgres", "outside.invalid") },
    { DOCTOR_DATABASE_URL: settings.DOCTOR_DATABASE_URL + "?host=outside.invalid" },
    { APPOINTMENT_DATABASE_URL: settings.USER_DATABASE_URL },
    { SUPABASE_URL: "https://outside.invalid" }, { GATEWAY_BIND_HOST: "0.0.0.0" },
    { AUTH_DEV_MODE: "true" }, { USER_DOCTOR_INTERNAL_API_TOKEN: settings.USER_RECORD_INTERNAL_API_TOKEN },
  ]) {
    assert.throws(() => validateSettings({ ...settings, ...change }), /Invalid demo configuration/);
  }
});

test("the normal Compose stack publishes only Gateway and Web, credentials stay with owners", () => {
  // Only the Compose plugin is required. No Docker daemon or populated .env.
  const env = { HOME: process.env.HOME, PATH: process.env.PATH, DOCKER_CONFIG: process.env.DOCKER_CONFIG };
  const { services } = JSON.parse(execFileSync("docker",
    ["compose", "--env-file", ".env.example", "config", "--format", "json"], { env, stdio: "pipe" }));
  assert.equal(Object.keys(services).length, 7);
  const publicApps = ["api-gateway", "clinic-management-web"];
  for (const [name, config] of Object.entries(services)) {
    const exposed = publicApps.includes(name);
    assert.equal(config.ports?.length ?? 0, exposed ? 1 : 0, name);
    if (exposed) assert.equal(config.ports[0].host_ip, "127.0.0.1");
    assert.ok(config.healthcheck?.test, name);
    assert.equal(Object.keys(config.environment).filter(k => k.endsWith("DATABASE_URL")).length, exposed ? 0 : 1, name);
    for (const k of ["SUPABASE_URL", "SUPABASE_ANON_KEY"]) {
      assert.equal(k in config.environment, name === "user-service", name);
    }
  }
  assert.equal(services["api-gateway"].environment.AUTH_DEV_MODE, "false");
  const web = services["clinic-management-web"];
  assert.deepEqual(Object.keys(web.build.args), ["NEXT_PUBLIC_API_BASE_URL"]);
  assert.ok(!Object.keys(web.environment).some(k => /TOKEN|SECRET|KEY|SERVICE_URL/.test(k)));
});
