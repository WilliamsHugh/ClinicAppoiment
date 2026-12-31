import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import pg from "pg";
import { checkTargets, compose, databases, directory, fixtureEnv, init, port } from "./runtime.mjs";
import { provisionReception } from "./reception.mjs";
import { restoreDesktopSamples } from "./restore-samples.mjs";
import { initializeDatabases } from "./database.mjs";
import { verifyRecovery } from "./resilience.mjs";
import { testClient } from "./clients.mjs";

function run(script, env) {
  execFileSync(process.execPath, ["scripts/" + script], {
    stdio: "inherit", env: { ...env, HH_LOCAL_DEMO: "1", PATH: process.env.PATH },
  });
}

async function provision() {
  const env = fixtureEnv();
  const client = new pg.Client({ connectionString: env.M2_E2E_DATABASE_URL_USER });
  await client.connect();
  try {
    const reception = env.HH_DESKTOP_DEMO === "1" &&
      (existsSync(directory + "/reception.json") || !existsSync(directory + "/samples.json"));
    if (reception) {
      if ((await client.query("SELECT 1 FROM auth.users LIMIT 1")).rowCount) {
        const { patient } = JSON.parse(readFileSync(env.M2_E2E_SEED_MANIFEST));
        if ((await client.query("SELECT 1 FROM user_service.patient_profiles WHERE id=$1", [patient.patientId])).rowCount) return;
        throw Error("Existing demo has a different dataset");
      }
      await provisionReception(env, directory);
      return;
    }
    const emails = ["PATIENT", "STAFF", "DOCTOR", "ADMIN"].map(role => env[`M2_E2E_${role}_EMAIL`]);
    const existing = (await client.query("SELECT email FROM auth.users WHERE email=ANY($1)", [emails])).rows;
    if (existing.length === emails.length && existsSync(env.M2_E2E_SEED_MANIFEST)) {
      const { patient } = JSON.parse(readFileSync(env.M2_E2E_SEED_MANIFEST));
      if ((await client.query("SELECT 1 FROM user_service.patient_profiles WHERE id=$1", [patient.patientId])).rowCount) return;
    }
    if (!existing.length && env.HH_DESKTOP_DEMO === "1" && existsSync(directory + "/samples.json")) {
      await restoreDesktopSamples(env, directory);
      return;
    }
    for (const email of emails) {
      if (existing.some(row => row.email === email)) continue;
      const res = await fetch(env.M2_E2E_SUPABASE_URL + "/auth/v1/signup", {
        method: "POST", headers: { "Content-Type": "application/json" }, redirect: "error",
        body: JSON.stringify({ email, password: env.M2_E2E_TEST_PASSWORD }), signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) throw Error("Local signup failed " + res.status);
    }
  } finally { await client.end(); }
  run("seed-m2-e2e-data.mjs", { ...env, M2_E2E_ALLOW_DATABASE_RESET: "1" });
}

async function main(command) {
  if (command === "up") init();
  if (!["down", "status"].includes(command)) checkTargets();
  if (command === "up") {
    compose(["build"]);
    compose(["up", "-d", "--wait", "--wait-timeout", "60", "demo-postgres"]);
    await initializeDatabases();
    compose(["up", "-d", "--wait", "--wait-timeout", "60", "demo-supabase"]);
    for (const { service } of databases) {
      compose(["run", "--rm", "--no-deps", service, "node", "dist/migrate.js"]);
    }
    await provision();
    compose(["up", "-d", "--wait", "--wait-timeout", "180", "clinic-management-web"]);
    const loginFile = existsSync(directory + "/reception-logins.json") ? "reception-logins.json" : "fixtures.env";
    console.log(`Demo ready. Synthetic logins are in ${directory}/${loginFile} (private).`);
  } else if (command === "down") {
    compose(["down"]);
    rmSync(directory + "/identities.json", { force: true });
    console.log(`Demo data removed. Private credentials stay in ${directory}/fixtures.env for your next run.`);
  } else if (command === "status") {
    compose(["ps"]);
  } else if (command === "openapi") {
    execFileSync(process.execPath, ["--test", "packages/openapi-contract-tests/test/live-openapi.mjs"], {
      stdio: "inherit", env: { ...process.env, HH_LOCAL_DEMO: "1" },
    });
  } else if (command === "health") {
    compose(["exec", "-T", "api-gateway", "node", "--input-type=module", "-"],
      false, readFileSync("scripts/demo/health.mjs"));
  } else if (command === "web" || command === "patient") {
    await testClient(command);
  } else if (command === "resilience") {
    await verifyRecovery();
  } else if (command === "test") {
    if (port("api-gateway", 8080) !== "8080") throw Error("Demo gateway is not running");
    run("run-m2-live-journey.mjs", { ...fixtureEnv(), M2_E2E_RUN_LIVE: "1", M2_E2E_ALLOW_DATABASE_WRITES: "1" });
  } else {
    throw Error("Unknown demo command");
  }
}

main(process.argv[2]).catch(error => {
  const hint = error.stack?.match(/scripts\/demo\/([a-z-]+\.mjs:\d+)/)?.[1];
  console.error("Local demo failed", error.code ?? error.status ?? "check fixture configuration", hint ?? "");
  if (!existsSync(directory + "/fixtures.env")) console.error("Start the local demo first.");
  process.exitCode = 1;
});
