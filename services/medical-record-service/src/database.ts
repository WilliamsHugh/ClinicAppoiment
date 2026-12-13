import { readFileSync } from "node:fs";
import { Pool } from "pg";

export function createDatabasePool(env: NodeJS.ProcessEnv = process.env) {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required by Medical Record Service");
  const databaseSsl = env.DATABASE_SSL === "true";
  const rejectUnauthorized = env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false";
  const databaseCaPath = env.DATABASE_SSL_CA_PATH;
  if (databaseCaPath && !databaseSsl) throw new Error("DATABASE_SSL_CA_PATH requires DATABASE_SSL=true");
  if (databaseCaPath && !rejectUnauthorized) throw new Error("DATABASE_SSL_CA_PATH requires certificate verification");
  return new Pool({
    connectionString: databaseUrl,
    ssl: databaseSsl
      ? { rejectUnauthorized, ...(databaseCaPath ? { ca: readFileSync(databaseCaPath, "utf8") } : {}) }
      : undefined,
  });
}
