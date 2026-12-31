import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { accessSync, constants, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createSettings } from "./demo/runtime.mjs";

test("the desktop roster supplies one account password across rebuilds, separate from infrastructure", async () => {
  const root = mkdtempSync(join(tmpdir(), "hh-login-"));
  const previous = process.cwd();
  const flag = process.env.HH_DESKTOP_DEMO;
  try {
    process.chdir(root);
    process.env.HH_DESKTOP_DEMO = "1";
    const demo = await import("./demo/runtime.mjs?fixed-password");
    mkdirSync(demo.directory, { recursive: true });
    const file = join(demo.directory, "reception.json");
    const password = randomUUID();
    writeFileSync(file, JSON.stringify({ password }), { mode: 0o600 });
    demo.init();
    const env = join(demo.directory, "fixtures.env");
    const first = demo.settings();
    assert.ok(first.M2_E2E_TEST_PASSWORD === password);
    assert.ok(!readFileSync(env, "utf8").includes("M2_E2E_TEST_PASSWORD="));
    rmSync(env);
    demo.init();
    const second = demo.settings();
    assert.ok(second.M2_E2E_TEST_PASSWORD === password);
    assert.ok(first.DEMO_PG_PASSWORD !== second.DEMO_PG_PASSWORD);
    assert.throws(() => demo.validateSettings({ ...second, DEMO_JWT_SECRET: password }));
    writeFileSync(file, JSON.stringify({ password: "" }));
    assert.throws(() => demo.settings(), /Invalid desktop demo account password/);
  } finally {
    process.chdir(previous);
    if (flag === undefined) delete process.env.HH_DESKTOP_DEMO;
    else process.env.HH_DESKTOP_DEMO = flag;
    rmSync(root, { recursive: true, force: true });
  }
});

test("Compose uses the executable desktop provider only in the explicit demo file", () => {
  const model = JSON.parse(execFileSync("docker", ["compose", "-f", "compose.demo.yaml", "config", "--format", "json"],
    { env: { HOME: process.env.HOME, PATH: process.env.PATH }, stdio: "pipe" }));
  assert.equal(model.name, "hh-desktop");
  assert.deepEqual(Object.keys(model.services), ["presentation"]);
  const { provider } = model.services.presentation;
  assert.equal(provider.type, "./scripts/demo/present.mjs");
  accessSync(provider.type, constants.X_OK);
});

test("desktop ports, CORS, build-time gateway and fixtures are separate from the default demo", async () => {
  const previous = process.env.HH_DESKTOP_DEMO;
  process.env.HH_DESKTOP_DEMO = "1";
  try {
    const desktop = await import("./demo/runtime.mjs?desktop");
    const config = desktop.createSettings();
    desktop.validateSettings(config);
    assert.equal(desktop.project, "hh-show");
    assert.ok(desktop.directory.endsWith("/.local-demo/desktop"));
    assert.equal(config.GATEWAY_PORT, "18080");
    assert.equal(config.CLINIC_MANAGEMENT_WEB_PORT, "15174");
    assert.equal(config.NEXT_PUBLIC_API_BASE_URL, "http://localhost:18080");
    assert.equal(config.CORS_ORIGINS, "http://localhost:15174,http://127.0.0.1:15174");
    assert.throws(() => desktop.validateSettings(createSettings()));
    assert.throws(() => desktop.validateSettings({ ...config, GATEWAY_PORT: "8080" }));
  } finally {
    if (previous === undefined) delete process.env.HH_DESKTOP_DEMO;
    else process.env.HH_DESKTOP_DEMO = previous;
  }
});
