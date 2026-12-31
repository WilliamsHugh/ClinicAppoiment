// Compare the five Supabase catalogs against the freshly migrated demo.
// The only application rows examined are the service's migration ledger.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import pg from "pg";
import { databases, fixtureEnv } from "./runtime.mjs";

async function catalog(options, schema) {
  const client = new pg.Client({ ...options, connectionTimeoutMillis: 16000, query_timeout: 12000 });
  client.on("error", () => {});
  try {
    await client.connect();
    if (options.ssl && !client.connection.stream.authorized) throw Error("TLS");
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '10s'");
    const query = async sql => (await client.query(sql, [schema])).rows;
    const columns = await query(`
      SELECT c.relname || '.' || a.attname AS name, format_type(a.atttypid,a.atttypmod) AS type,
        a.attnotnull AS required, pg_get_expr(d.adbin,d.adrelid) AS default_value
      FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON a.attrelid=c.oid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
      WHERE n.nspname=$1 AND c.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped`);
    const constraints = await query(`
      SELECT c.relname || '.' || k.conname AS name, pg_get_constraintdef(k.oid) AS definition,
        k.convalidated AS valid, k.contype='f' AND p.relnamespace<>c.relnamespace AS external
      FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_class c ON k.conrelid=c.oid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      LEFT JOIN pg_catalog.pg_class p ON k.confrelid=p.oid
      WHERE n.nspname=$1 AND k.contype IN ('p','u','f','x','c')`);
    const indexes = await query(`
      SELECT c.relname AS name, pg_get_indexdef(i.indexrelid) AS definition, i.indisvalid AS valid
      FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid=i.indexrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1`);
    const triggers = await query(`
      SELECT t.tgname AS name, pg_get_triggerdef(t.oid) AS definition, t.tgenabled AS enabled
      FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_proc p ON t.tgfoid=p.oid
      JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=$1 AND NOT t.tgisinternal`);
    const migrations = columns.some(c => c.name === "schema_migrations.version")
      ? (await client.query(`SELECT version AS name, ${columns.some(c => c.name === "schema_migrations.checksum") ? "checksum" : "NULL AS checksum"} FROM ${schema}.schema_migrations`)).rows : [];
    await client.query("ROLLBACK");
    return { columns, constraints, indexes, triggers, migrations };
  } finally { await client.end(); }
}

function compare(local, remote) {
  const changes = [];
  for (const [kind, entries] of Object.entries(local)) {
    const actual = new Map(remote[kind].map(r => [r.name, JSON.stringify(r)]));
    for (const row of entries) {
      if (!actual.has(row.name)) changes.push(`missing ${kind}: ${row.name}`);
      else if (actual.get(row.name) !== JSON.stringify(row)) changes.push(`changed ${kind}: ${row.name}`);
      actual.delete(row.name);
    }
    if (actual.size) changes.push(`extra ${kind}: ${actual.size}`);
  }
  return changes;
}

async function audit() {
  const demo = fixtureEnv();
  const config = JSON.parse(execFileSync("docker", ["compose","config","--format","json"], { stdio: "pipe" }));
  for (const { service, key, name } of databases) {
    const schema = name.replace(/_test$/, "");
    try {
      const db = config.services[service];
      const url = new URL(db.environment.DATABASE_URL);
      if (!["postgresql:", "postgres:"].includes(url.protocol) ||
          [...url.searchParams.keys()].some(k => /^(ssl|host|options)/i.test(k))) {
        throw Error("Unexpected PostgreSQL options");
      }
      const ca = readFileSync(db.volumes.find(v => v.target === "/run/certs/database-ca.crt").source, "utf8");
      const reference = await catalog({ connectionString: demo["M2_E2E_DATABASE_URL_" + key.toUpperCase()] }, schema);
      if (!reference.columns.length) throw Error("Unmigrated reference");
      const remote = await catalog({ connectionString: url.href, ssl: { rejectUnauthorized: true, ca } }, schema);
      const changes = compare(reference, remote);
      console.log(service, `${new Set(remote.columns.map(c => c.name.split(".")[0])).size} tables`,
        Object.keys(remote).map(k => `${k}=${remote[k].length}/${reference[k].length}`).join(" "),
        `externalFK=${remote.constraints.filter(c => c.external).length}`);
      for (const change of changes) console.log("  " + change);
      if (changes.length && !process.exitCode) process.exitCode = 1;
    } catch (err) {
      console.error(service, "catalog check failed", err.code ?? "check configuration/CA and demo state");
      process.exitCode = 2;
    }
  }
}
audit().catch(() => { console.error("Audit unavailable. Check Compose configuration and start demo fixtures first."); process.exitCode = 2; });
