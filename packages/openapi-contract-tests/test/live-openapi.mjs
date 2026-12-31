import assert from "node:assert/strict";
import test from "node:test";
import SwaggerParser from "@apidevtools/swagger-parser";
import { checkTargets, compose } from "../../../scripts/demo/runtime.mjs";

const services = [
  ["API Gateway", "GATEWAY", 8080],
  ["User Service", "USER_SERVICE", 3001],
  ["Doctor Service", "DOCTOR_SERVICE", 3002],
  ["Appointment Service", "APPOINTMENT_SERVICE", 3003],
  ["Medical Record Service", "MEDICAL_RECORD_SERVICE", 3004],
  ["Notification Service", "NOTIFICATION_SERVICE", 3005],
];

const demo = process.env.HH_LOCAL_DEMO === "1";
if (demo) checkTargets();

function readFromDemo(envName, path) {
  // Only public documentation paths are requested. No backend port is published.
  const result = compose(["exec", "-T", "api-gateway", "node", "--input-type=module", "-e", `
    const [key, path] = process.argv.slice(1);
    const origin = key === "GATEWAY" ? "http://127.0.0.1:8080" : process.env[key + "_URL"];
    const res = await fetch(origin + path, { signal: AbortSignal.timeout(5000) });
    console.log(JSON.stringify({
      status: res.status, type: res.headers.get("content-type"), body: await res.text(),
    }));
  `, envName, path], true);
  const { status, type, body } = JSON.parse(result);
  return new Response(body, { status, headers: { "content-type": type } });
}

for (const [name, envName, port] of services) {
  const baseUrl = process.env[`OPENAPI_${envName}_URL`] ?? `http://127.0.0.1:${port}`;
  const get = path => demo ? readFromDemo(envName, path) : fetch(baseUrl + path, { signal: AbortSignal.timeout(5000) });

  test(`${name} serves a valid /openapi.json`, async () => {
    const response = await get("/openapi.json");
    assert.equal(response.status, 200, `${name} returned HTTP ${response.status}`);
    assert.match(response.headers.get("content-type") ?? "", /application\/json/i);
    const document = await response.json();
    const validated = await SwaggerParser.validate(document);
    assert.match(validated.openapi, /^3\.0\./);
  });

  for (const path of ["/docs/", "/api-docs/"]) {
    test(`${name} serves the Swagger UI at ${path}`, async () => {
      const response = await get(path);
      assert.equal(response.status, 200, `${name} returned HTTP ${response.status}`);
      assert.match(response.headers.get("content-type") ?? "", /text\/html/i);
    });
  }
}
