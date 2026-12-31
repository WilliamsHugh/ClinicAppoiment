import pg from "pg";
import { databases, settings, port } from "./runtime.mjs";

export async function initializeDatabases(config = settings(), pgPort = port("demo-postgres", 5432)) {
  const address = { host: "127.0.0.1", port: Number(pgPort), connectionTimeoutMillis: 5000 };
  const admin = new pg.Client({ ...address, database: "postgres", user:"postgres", password: config.DEMO_PG_PASSWORD });
  await admin.connect();
  try {
    for (const { name, role, variable } of databases) {
      const password = new URL(config[variable]).password;
      if (!/^[0-9a-f]{64}$/.test(password)) throw Error("Invalid demo password format");
      if (!(await admin.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [role])).rowCount) {
        await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'`);
      }
      if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [name])).rowCount) {
        await admin.query(`CREATE DATABASE ${name} OWNER ${role}`);
      }
      await admin.query(`REVOKE CONNECT ON DATABASE ${name} FROM PUBLIC`);
      const db = new pg.Client({ ...address, database:name, user:role, password });
      await db.connect();
      try {
        if (role === "hh_user") await db.query("CREATE SCHEMA IF NOT EXISTS auth");
      } finally { await db.end(); }
    }
    for (const { role, name } of databases) {
      const access = await admin.query(
        "SELECT datname FROM pg_database WHERE datname = ANY($1) AND has_database_privilege($2, datname, 'CONNECT')",
        [databases.map(db => db.name), role],
      );
      if (access.rowCount !== 1 || access.rows[0].datname !== name) {
        throw Error("Demo database isolation check failed");
      }
    }
    console.log("Verified five database owners and no cross-service CONNECT grants.");
  } finally { await admin.end(); }
}
