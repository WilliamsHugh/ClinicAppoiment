import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

export const directory = resolve(".local-demo/supabase");
export const project = "hh-supabase";
export const gatewayPort = "28080";
export const webPort = "25174";
const gateway = `http://localhost:${gatewayPort}`;
const web = `http://localhost:${webPort}`;
const services = ["user", "doctor", "appointment", "medical-record", "notification"];

export function compose(args, input) {
  const env = Object.fromEntries(["PATH", "HOME", "USERPROFILE", "SystemRoot", "DOCKER_CONFIG", "XDG_RUNTIME_DIR",
    "TMPDIR", "TEMP", "TMP", "LOCALAPPDATA", "APPDATA", "ProgramData", "PATHEXT"]
    .filter(key => process.env[key]).map(key => [key, process.env[key]]));
  Object.assign(env, {
    GATEWAY_PORT: gatewayPort, GATEWAY_BIND_HOST: "127.0.0.1", AUTH_DEV_MODE: "false",
    CLINIC_MANAGEMENT_WEB_PORT: webPort, CLINIC_WEB_BIND_HOST: "127.0.0.1",
    NEXT_PUBLIC_API_BASE_URL: gateway, CLINIC_MANAGEMENT_WEB_URL: web,
    CORS_ORIGINS: web + `,http://127.0.0.1:${webPort}`,
  });
  const samples = existsSync(resolve(directory, "reception-logins.json"))
    ? ["-f", "infrastructure/compose/docker-compose.sample-login.yml"] : [];
  return execFileSync("docker", ["compose", "-p", project, "--env-file", ".env",
    "-f", "infrastructure/compose/docker-compose.yml", "-f", "infrastructure/compose/docker-compose.supabase.yml", ...samples, ...args],
    { env, input, encoding: "utf8", stdio: "pipe", timeout: 1200000, maxBuffer: 16 * 1024 * 1024 }).trim();
}

export function validateCloud(model) {
  const apps = model.services;
  const auth = new URL(apps["user-service"].environment.SUPABASE_URL);
  if (model.name !== project || Object.keys(apps).length !== 7 ||
      auth.protocol !== "https:" || !auth.hostname.endsWith(".supabase.co") ||
      apps["api-gateway"].environment.AUTH_DEV_MODE !== "false" ||
      apps["clinic-management-web"].build.args.NEXT_PUBLIC_API_BASE_URL !== gateway ||
      apps["api-gateway"].ports[0].published !== gatewayPort ||
      apps["clinic-management-web"].ports[0].published !== webPort ||
      Object.values(apps).some(app => app.ports?.some(p => p.host_ip !== "127.0.0.1"))) {
    throw Error("Unexpected cloud configuration");
  }
  const owners = new Set();
  for (const name of services) {
    const service = apps[name + "-service"];
    const env = service.environment;
    const db = new URL(env.DATABASE_URL);
    const ca = service.volumes?.find(v => v.target === env.DATABASE_SSL_CA_PATH && v.read_only);
    if (service.ports?.length || !["postgres:", "postgresql:"].includes(db.protocol) ||
        !/\.supabase\.(co|com)$/.test(db.hostname) || [...db.searchParams.keys()].some(key => /^(ssl|host|options)/i.test(key)) ||
        env.DATABASE_SSL !== "true" || env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "true" || !ca ||
        (name !== "user" && (env.SUPABASE_URL || env.SUPABASE_ANON_KEY))) {
      throw Error("Unexpected database configuration for " + name);
    }
    owners.add(db.hostname + "/" + db.username + db.pathname);
  }
  if (owners.size !== services.length) throw Error("Expected five independent Supabase databases");
  return apps;
}

export function targets() {
  const apps = validateCloud(JSON.parse(compose(["config", "--format", "json"])));
  for (const name of services) {
    const app = apps[name + "-service"];
    if (!statSync(app.volumes.find(v => v.target === app.environment.DATABASE_SSL_CA_PATH).source).isFile()) {
      throw Error("Missing database certificate");
    }
  }
  return apps;
}

export function init() {
  targets();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
}

export function start(phase) {
  phase("Starting hh-supabase with existing databases");
  const build = process.env.HH_REBUILD === "1" ? ["--build"] : [];
  compose(["up", "-d", ...build, "--wait", "--wait-timeout", "240"]);
  phase("Checking cloud services");
  compose(["exec", "-T", "api-gateway", "node", "--input-type=module", "-"], readFileSync("scripts/demo/health.mjs"));
}
