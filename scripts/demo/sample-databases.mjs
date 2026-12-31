import pg from "pg";
import { readFileSync } from "node:fs";
import { targets } from "./supabase.mjs";
import { checkTargets, databases, fixtureEnv, project } from "./runtime.mjs";

export function connections() {
  if (project !== "hh-show") throw Error("Expected desktop demo");
  checkTargets();
  const local = fixtureEnv();
  const cloud = targets();
  return databases.map(({ service, name, key }) => {
    const app = cloud[service];
    const ca = readFileSync(app.volumes.find(v => v.target === app.environment.DATABASE_SSL_CA_PATH).source);
    return {
      key, schema: name.replace(/_test$/, ""),
      demo: { connectionString: local["M2_E2E_DATABASE_URL_" + key.toUpperCase()] },
      cloud: { connectionString: app.environment.DATABASE_URL, ssl: { ca, rejectUnauthorized: true } },
    };
  });
}

export async function transaction(config, writable, action) {
  if (writable && (config.ssl || new URL(config.connectionString).hostname !== "127.0.0.1" ||
      new URL(config.connectionString).search)) throw Error("Sample restore requires a local fixture database");
  const client = new pg.Client({ ...config, connectionTimeoutMillis: 16000, query_timeout: 20000 });
  client.on("error", () => {});
  await client.connect();
  try {
    if (config.ssl && !client.connection.stream.authorized) throw Error("TLS");
    await client.query(writable ? "BEGIN ISOLATION LEVEL SERIALIZABLE" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query("SET LOCAL lock_timeout = '4s'");
    const result = await action(client);
    await client.query(writable ? "COMMIT" : "ROLLBACK");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { await client.end(); }
}
