// Existing service suites include destructive fixtures. Give them their own fresh
// PostgreSQL server, separate even from the demo. Never pass on host DB settings.
import { execFileSync, spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { createSettings, databases } from "./runtime.mjs";
import { initializeDatabases } from "./database.mjs";

const config = createSettings();
const docker = args => execFileSync("docker", args, {
  encoding: "utf8", stdio: "pipe",
  env: { ...process.env, POSTGRES_PASSWORD: config.DEMO_PG_PASSWORD },
}).trim();

async function run() {
  const id = docker(["run", "-d", "--rm", "-e", "POSTGRES_PASSWORD", "--tmpfs",
    "/var/lib/postgresql/data", "-p", "127.0.0.1::5432", "postgres:16-alpine"]);
  try {
    const address = docker(["port", id, "5432/tcp"]);
    if (!/^127\.0\.0\.1:\d+$/.test(address)) throw Error("Invalid port");
    for (let i = 0; i < 60; i++) {
      try {
        docker(["exec", id, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]);
        break;
      } catch { await wait(500); }
    }
    await initializeDatabases(config, address.split(":")[1]);
    const urls = Object.fromEntries(databases.map(({ key, variable }) =>
      [key, config[variable].replace("demo-postgres:5432", address)]));
    const env = {
      PATH: process.env.PATH, NODE_ENV: "test", NO_COLOR: "1", DATABASE_SSL: "false",
      DATABASE_SSL_CA_PATH: "", TEST_USER_PROVIDER_ROOT: process.cwd(),
      USER_TEST_DATABASE_URL: urls.user, USER_TEST_DATABASE_DISPOSABLE: "1",
      DOCTOR_TEST_DATABASE_URL: urls.doctor, DOCTOR_TEST_DATABASE_DISPOSABLE: "1",
      APPOINTMENT_TEST_DATABASE_URL: urls.appointment, APPOINTMENT_TEST_DATABASE_DISPOSABLE: "1",
      TEST_APPOINTMENT_DATABASE_URL: urls.appointment, TEST_DOCTOR_DATABASE_URL: urls.doctor,
    };
    for (const [key, value] of Object.entries(config)) {
      if (key.endsWith("_INTERNAL_API_TOKEN")) env[key] = value;
    }
    for (const { key, service } of databases) {
      console.log("Apply and repeat migrations:", service);
      for (let pass = 0; pass < 2; pass++) {
        execFileSync(process.execPath, ["dist/migrate.js"], {
          cwd: "services/" + service, stdio: "pipe", env: { ...env, DATABASE_URL: urls[key] },
        });
      }
    }
    for (const { key, service } of databases) {
      const result = spawnSync(process.execPath,
        [resolve("node_modules/vitest/vitest.mjs"), "run", ".integration.test.ts",
          "--no-file-parallelism", "--reporter=dot"], {
          cwd: "services/" + service, stdio: "inherit",
          env: { ...env, DATABASE_URL: urls[key], TEST_DATABASE_URL: urls[key] },
        });
      if (result.status !== 0) process.exitCode = 1;
    }
    // Exercise the public recovery flow against the same isolated User DB.
    const recovery = spawnSync(process.execPath,
      [resolve("node_modules/vitest/vitest.mjs"), "run", "test/password-recovery.postgres.integration.test.ts"],
      { cwd: "packages/openapi-contract-tests", stdio: "inherit", env });
    if (recovery.status !== 0) process.exitCode = 1;
  } finally {
    docker(["rm", "--force", id]);
  }
}

run().catch(error => {
  console.error("Isolated PostgreSQL tests failed", error.code ?? error.status ?? "check Docker and migrations");
  process.exitCode = 1;
});
