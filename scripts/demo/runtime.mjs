import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { m2E2EDatabaseNames, m2E2ETokenNames } from "../m2-e2e-config.mjs";

const desktop = process.env.HH_DESKTOP_DEMO === "1";
export const directory = resolve(".local-demo", desktop ? "desktop" : ".");
export const project = desktop ? "hh-show" : "hh-demo";
export const gatewayPort = desktop ? "18080" : "8080";
export const webPort = desktop ? "15174" : "5174";
const configFile = resolve(directory, "fixtures.env");
const receptionFile = resolve(directory, "reception.json");
const random = () => randomBytes(32).toString("hex");
export const databases = Object.entries(m2E2EDatabaseNames).map(([key, name]) => ({
  key, name, role: "hh_" + key, service: name.replace("_service_test", "-service").replaceAll("_", "-"),
  variable: name.replace("_service_test", "").toUpperCase() + "_DATABASE_URL",
}));

const constants = {
  SUPABASE_URL: "http://demo-supabase:9999",
  GATEWAY_BIND_HOST: "127.0.0.1", RATE_LIMIT_MAX: "1000",
  CORS_ORIGINS: `http://localhost:${webPort},http://127.0.0.1:${webPort}`,
  ...(desktop && {
    GATEWAY_PORT: gatewayPort, CLINIC_MANAGEMENT_WEB_PORT: webPort,
    CLINIC_MANAGEMENT_WEB_URL: `http://localhost:${webPort}`,
    NEXT_PUBLIC_API_BASE_URL: `http://localhost:${gatewayPort}`,
  }),
};
for (const role of ["patient", "staff", "doctor", "admin"]) {
  constants[`M2_E2E_${role.toUpperCase()}_EMAIL`] = `demo-${role}@clinic.test`;
}
const secrets = [
  "DEMO_PG_PASSWORD", "DEMO_JWT_SECRET", "SUPABASE_ANON_KEY",
  ...m2E2ETokenNames,
];

// Only the private desktop roster may supply a shared account password.
// Infrastructure and service credentials are always generated independently.
function desktopLogin() {
  if (!desktop || !existsSync(receptionFile)) return {};
  const { password, autoVerifyLoginTotp } = JSON.parse(readFileSync(receptionFile, "utf8"));
  if (password !== undefined && (typeof password !== "string" || password.length < 8 || password.length > 128)) {
    throw Error("Invalid desktop demo account password");
  }
  return { password, autoVerifyLoginTotp: autoVerifyLoginTotp === true };
}

export function createSettings() {
  const values = { ...constants };
  for (const key of secrets) values[key] = random();
  if (desktopLogin().password === undefined) values.M2_E2E_TEST_PASSWORD = random();
  values.M2_E2E_TEST_TOTP_SECRET = Array.from(randomBytes(32), b => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b % 32]).join("");
  for (const { name, role, variable } of databases) {
    values[variable] = `postgresql://${role}:${random()}@demo-postgres:5432/${name}`;
  }
  return values;
}

export function validateSettings(values) {
  const invalid = () => { throw Error("Invalid demo configuration. Use the generated fixtures.env only."); };
  const { password } = desktopLogin();
  if (password !== undefined) values = { ...values, M2_E2E_TEST_PASSWORD: password };
  if (Object.keys(values).length !== Object.keys(constants).length + secrets.length + databases.length + 2) invalid();
  if (Object.entries(constants).some(([k,v]) => values[k] !== v)) invalid();
  if (!/^[A-Z2-7]{32}$/.test(values.M2_E2E_TEST_TOTP_SECRET)) invalid();
  if (secrets.some(k => !/^[0-9a-f]{64}$/.test(values[k]))) invalid();
  if (password === undefined && !/^[0-9a-f]{64}$/.test(values.M2_E2E_TEST_PASSWORD)) invalid();
  if (new Set([...secrets.map(k => values[k]), values.M2_E2E_TEST_PASSWORD]).size !== secrets.length + 1) invalid();
  for (const { name, role, variable } of databases) {
    const pattern = new RegExp(`^postgresql://${role}:[0-9a-f]{64}@demo-postgres:5432/${name}$`);
    if (!pattern.test(values[variable])) invalid();
  }
  return values;
}

export function init() {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (existsSync(configFile)) return;
  const values = createSettings();
  writeFileSync(configFile, Object.entries(values).map(([k,v]) => `${k}=${v}\n`).join(""), { mode: 0o600, flag: "wx" });
}

export function settings() {
  if (!existsSync(configFile)) throw Error("Run npm run demo:up first.");
  return validateSettings(parseEnv(readFileSync(configFile, "utf8")));
}

export function compose(args, capture = false, input) {
  const env = Object.fromEntries(["PATH", "HOME", "USERPROFILE", "SystemRoot", "DOCKER_CONFIG", "XDG_RUNTIME_DIR",
    "TMPDIR", "TEMP", "TMP", "LOCALAPPDATA", "APPDATA", "ProgramData", "PATHEXT"]
    .filter(k => process.env[k]).map(k => [k, process.env[k]]));
  // The roster is created during provisioning. Never mount reception.json or fixtures.env.
  const login = desktopLogin().autoVerifyLoginTotp && existsSync(resolve(directory, "reception-logins.json"))
    ? ["-f", "infrastructure/compose/docker-compose.desktop-login.yml"] : [];
  return execFileSync("docker", ["compose", "-p", project, "--env-file", configFile,
    "-f", "infrastructure/compose/docker-compose.yml", "-f", "infrastructure/compose/docker-compose.demo.yml", ...login, ...args],
    { env, encoding: "utf8", input, stdio: capture ? "pipe" : input ? ["pipe", "inherit", "inherit"] : "inherit" })?.trim();
}

// Check Compose's *effective* targets before starting any worker or migration.
export function checkTargets() {
  const expected = settings();
  const { services } = JSON.parse(compose(["config", "--format", "json"], true));
  for (const { service, variable } of databases) {
    if (services[service].environment.DATABASE_URL !== expected[variable] || services[service].ports?.length) {
      throw Error("Unexpected service target");
    }
  }
  if (services["api-gateway"].ports[0].published !== gatewayPort ||
      services["clinic-management-web"].ports[0].published !== webPort ||
      services["clinic-management-web"].build.args.NEXT_PUBLIC_API_BASE_URL !== `http://localhost:${gatewayPort}` ||
      services["user-service"].environment.SUPABASE_URL !== expected.SUPABASE_URL ||
      services["demo-auth"].environment.GOTRUE_DB_DATABASE_URL !== expected.USER_DATABASE_URL + "?search_path=auth" ||
      services["api-gateway"].environment.AUTH_DEV_MODE !== "false" ||
      Object.values(services).some(s => s.ports?.some(p => p.host_ip !== "127.0.0.1"))) {
    throw Error("Unexpected demo environment");
  }
}

export function port(service, internal) {
  const result = compose(["port", service, String(internal)], true);
  if (!/^127\.0\.0\.1:\d+$/.test(result)) throw Error("Expected a loopback-only fixture port.");
  return result.split(":")[1];
}

// The seed and E2E runners receive only this project's loopback fixture URLs.
export function fixtureEnv() {
  const config = settings();
  const pgPort = port("demo-postgres", 5432);
  const env = {
    ...config,
    HH_DESKTOP_DEMO: desktop ? "1" : "0",
    M2_E2E_SUPABASE_URL: "http://127.0.0.1:" + port("demo-supabase", 9999),
    M2_E2E_SUPABASE_ANON_KEY: config.SUPABASE_ANON_KEY,
    M2_E2E_SEED_MANIFEST: resolve(directory, "identities.json"),
  };
  for (const { key, name, role, variable } of databases) {
    const password = new URL(config[variable]).password;
    if (!/^[0-9a-f]{64}$/.test(password)) throw Error("Invalid fixture credentials");
    env["M2_E2E_DATABASE_URL_" + key.toUpperCase()] =
      `postgresql://${role}:${password}@127.0.0.1:${pgPort}/${name}`;
  }
  return env;
}
