// Compare only the approved business tables. Never write rows or print values.
import { compare, readSample } from "./sample-data.mjs";

process.env.HH_DESKTOP_DEMO = "1";
const { connections, transaction } = await import("./sample-databases.mjs");

try {
  console.log("Table | Demo | Supabase | Only in demo | Only in Supabase | Conflicts");
  for (const db of connections()) {
    const [demo, cloud] = await Promise.all([db.demo, db.cloud].map(config =>
      transaction(config, false, client => readSample(client, db, true))));
    for (const table of Object.keys(demo)) {
      const a = compare(table, demo[table], cloud[table]);
      const b = compare(table, cloud[table], demo[table]);
      const conflicts = Math.max(a.conflicts, b.conflicts);
      console.log([table, demo[table].length, cloud[table].length, a.missing.length,
        b.missing.length, conflicts].join(" | "));
      if (conflicts || a.missing.length || b.missing.length) process.exitCode = 1;
    }
  }
} catch (e) {
  console.error("Sample comparison failed. Check hh-show, .env and the CA.", e.code ?? "");
  process.exitCode = 2;
}
