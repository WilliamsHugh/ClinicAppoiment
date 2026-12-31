// Passed to node on stdin inside the gateway. No service ports need publishing.
const gateway = "http://127.0.0.1:8080";
const targets = [
  ["api-gateway", gateway],
  ...["USER", "DOCTOR", "APPOINTMENT", "MEDICAL_RECORD", "NOTIFICATION"].map(key => [
    key.toLowerCase().replaceAll("_", "-") + "-service", process.env[key + "_SERVICE_URL"],
  ]),
  ["clinic-management-web", "http://clinic-management-web:5174"],
];

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw Error("HTTP " + response.status);
  return response;
}

const results = await Promise.all(targets.map(async ([name, origin]) => {
  const web = name === "clinic-management-web";
  const start = performance.now();
  try {
    const health = await get(origin + (web ? "/" : "/health"));
    const payload = web ? await health.text() : (await health.json()).data;
    const ms = Math.round(performance.now() - start);
    if (web) return { name, ms, paths: "-" };
    if (payload?.status !== "ok" || payload.service !== name) throw Error("Unexpected health response");
    const queues = [];
    for (const kind of ["outbox", "reminders"]) {
      if (!payload[kind]) continue;
      const counts = Object.entries(payload[kind])
        .filter(([key, total]) => /^[A-Z_]{1,20}$/.test(key) && Number.isSafeInteger(total))
        .map(([key, total]) => `${key}=${total}`);
      queues.push(`${kind}  ${counts.join(" ") || "empty"}`);
    }
    const spec = await (await get(origin + "/openapi.json")).json();
    const paths = Object.keys(spec.paths ?? {});
    if (!spec.openapi || !paths.length || (origin === gateway && paths.some(p => p.startsWith("/internal/")))) {
      throw Error("Invalid OpenAPI");
    }
    const html = await (await get(origin + "/docs/")).text();
    if (!html.includes("swagger-ui")) throw Error("Missing Swagger UI");
    return { name, ms, paths: paths.length, queues };
  } catch (error) {
    process.exitCode = 1;
    return { name, error: /^(HTTP \d+|Invalid OpenAPI|Missing Swagger UI|Unexpected health response)$/.test(error.message)
      ? error.message : "unreachable or invalid response" };
  }
}));
console.log("From api-gateway  |  GET /health (Web GET /)  |  OpenAPI path count + Swagger UI");
for (const row of results) {
  console.log(row.name.padEnd(23), row.error ?? `ok   ${row.ms} ms    ${row.paths}`);
  for (const queue of row.queues ?? []) console.log(" ".repeat(24) + queue);
}
