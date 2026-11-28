import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@clinic/shared-types";
import { createGatewayApp } from "../src/app.js";
import type { GatewayConfig } from "../src/config.js";

type UpstreamHandler = (req: IncomingMessage, res: ServerResponse) => void;
type RunningUpstream = { url: string; close: () => Promise<void> };

const running: RunningUpstream[] = [];

async function startUpstream(handler: UpstreamHandler): Promise<RunningUpstream> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const upstream = {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => {
      if (!server.listening) return resolve();
      server.close((error) => error ? reject(error) : resolve());
    })
  };
  running.push(upstream);
  return upstream;
}

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.close()));
});

function configFor(target: string, overrides: Partial<GatewayConfig> = {}): GatewayConfig {
  return {
    port: 8080,
    nodeEnv: "test",
    authDevMode: false,
    corsOrigins: ["http://localhost:5174"],
    rateLimitWindowMs: 60_000,
    rateLimitMax: 1_000,
    authTimeoutMs: 50,
    identityCacheTtlMs: 300_000,
    identityCacheMaxEntries: 5_000,
    userGatewayInternalApiToken: "gateway-test-credential-at-least-32-bytes",
    healthTimeoutMs: 50,
    proxyTimeoutMs: 50,
    serviceTargets: {
      users: target,
      doctors: target,
      appointments: target,
      medicalRecords: target,
      notifications: target
    },
    ...overrides
  };
}

function appFor(target: string, role: Role = "PATIENT", overrides: Partial<GatewayConfig> = {}) {
  return createGatewayApp({
    config: configFor(target, overrides),
    authVerifier: async () => ({ id: "verified-user", authUserId: "verified-auth-user", role, status: "ACTIVE" }),
    logger: { info: vi.fn(), error: vi.fn() }
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

describe("Gateway authentication dependency handling", () => {
  it("fails closed when the Gateway credential is missing", async () => {
    const upstream = await startUpstream((_req, res) => sendJson(res, 200, { success: true, data: {} }));
    const app = createGatewayApp({
      config: configFor(upstream.url, { userGatewayInternalApiToken: undefined }),
      logger: { info: vi.fn(), error: vi.fn() }
    });
    const response = await request(app).get("/api/v1/users/me").set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("AUTH_SERVICE_UNAVAILABLE");
  });

  it("treats a rejected Gateway credential as an unavailable auth dependency", async () => {
    const upstream = await startUpstream((_req, res) => sendJson(res, 401, {
      success: false, error: { code: "INTERNAL_AUTH_REQUIRED", message: "Internal credential required", details: [] }
    }));
    const app = createGatewayApp({
      config: configFor(upstream.url, { userGatewayInternalApiToken: "wrong-gateway-credential-at-least-32-bytes" }),
      logger: { info: vi.fn(), error: vi.fn() }
    });
    const response = await request(app).get("/api/v1/users/me").set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("AUTH_SERVICE_UNAVAILABLE");
  });

  it("keeps an invalid patient access token distinct from service authentication failure", async () => {
    const upstream = await startUpstream((_req, res) => sendJson(res, 401, {
      success: false, error: { code: "AUTH_TOKEN_INVALID", message: "Access token is invalid", details: [] }
    }));
    const app = createGatewayApp({ config: configFor(upstream.url), logger: { info: vi.fn(), error: vi.fn() } });
    const response = await request(app).get("/api/v1/users/me").set("Authorization", "Bearer invalid-token");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTH_TOKEN_INVALID");
  });

  it("rejects a token with no application profile without treating User Service as unavailable", async () => {
    const upstream = await startUpstream((_req, res) => sendJson(res, 404, {
      success: false, error: { code: "USER_PROFILE_NOT_FOUND", message: "Profile not found", details: [] }
    }));
    const app = createGatewayApp({ config: configFor(upstream.url), logger: { info: vi.fn(), error: vi.fn() } });
    const response = await request(app).get("/api/v1/users/me").set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTH_TOKEN_INVALID");
  });

  it("times out token verification with a controlled 503 response", async () => {
    const app = createGatewayApp({
      config: configFor("http://127.0.0.1:1", { authTimeoutMs: 15 }),
      authVerifier: () => new Promise(() => undefined),
      logger: { info: vi.fn(), error: vi.fn() }
    });

    const response = await request(app)
      .get("/api/v1/system/health")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("AUTH_SERVICE_UNAVAILABLE");
  });

  it("evicts a token identity after the User Service confirms logout", async () => {
    const upstream = await startUpstream((req, res) => {
      if (req.url === "/api/v1/auth/logout" && req.method === "POST") {
        return sendJson(res, 200, { success: true, data: {} });
      }
      return sendJson(res, 404, { success: false, error: { code: "ROUTE_NOT_FOUND", message: "Not found", details: [] } });
    });
    const identity: VerifiedIdentity = {
      id: "verified-admin",
      authUserId: "verified-auth-user",
      role: "ADMIN",
      status: "ACTIVE",
    };
    const authVerifier = vi.fn(async () => identity);
    const app = createGatewayApp({
      config: configFor(upstream.url),
      authVerifier,
      healthChecker: async () => "ok",
      logger: { info: vi.fn(), error: vi.fn() },
    });
    const token = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 60 })).toString("base64url")}.signature`;

    await request(app).get("/api/v1/system/health").set("Authorization", `Bearer ${token}`).expect(200);
    await request(app)
      .post("/api/v1/auth/logout")
      .set("Authorization", `Bearer ${token}`)
      .send({ refreshToken: "refresh-token" })
      .expect(200);
    await request(app).get("/api/v1/system/health").set("Authorization", `Bearer ${token}`).expect(200);

    expect(authVerifier).toHaveBeenCalledTimes(2);
  });

  it("drops only the revoked session cache when upstream logout reports a provider error", async () => {
    const sessionId = "11111111-1111-4111-8111-111111111111";
    const otherSessionId = "22222222-2222-4222-8222-222222222222";
    let revoked = false;
    const upstream = await startUpstream((req, res) => {
      if (req.url === "/api/v1/auth/logout" && req.method === "POST") {
        revoked = true;
        res.setHeader("X-Clinic-Invalidate-Session", sessionId);
        return sendJson(res, 503, { success: false, error: { code: "AUTH_SERVICE_UNAVAILABLE", message: "Provider unavailable", details: [] } });
      }
      return sendJson(res, 200, { success: true, data: {} });
    });
    const tokenFor = (session: string) => `header.${Buffer.from(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 60, session_id: session,
    })).toString("base64url")}.signature`;
    const currentToken = tokenFor(sessionId);
    const otherToken = tokenFor(otherSessionId);
    const authVerifier = vi.fn(async (token: string): Promise<VerifiedIdentity> => ({
      id: "verified-user", authUserId: "verified-auth-user", role: "PATIENT",
      sessionId: token === currentToken ? sessionId : otherSessionId,
      status: token === currentToken && revoked ? "REVOKED" : "ACTIVE",
    }));
    const app = createGatewayApp({
      config: configFor(upstream.url), authVerifier, healthChecker: async () => "ok",
      logger: { info: vi.fn(), error: vi.fn() },
    });
    const protectedRequest = (token: string) => request(app).get("/api/v1/appointments").set("Authorization", `Bearer ${token}`);
    await protectedRequest(currentToken).expect(200);
    await protectedRequest(otherToken).expect(200);
    const logout = await request(app).post("/api/v1/auth/logout").set("Authorization", `Bearer ${currentToken}`).send({}).expect(503);
    expect(logout.headers["x-clinic-invalidate-session"]).toBeUndefined();
    await protectedRequest(currentToken).expect(401);
    await protectedRequest(otherToken).expect(200);
    expect(authVerifier.mock.calls.filter(([token]) => token === otherToken)).toHaveLength(1);
  });

  it("invalidates a revoked session after the User Service confirms session deletion", async () => {
    const sessionId = "session-to-revoke";
    const upstream = await startUpstream((req, res) => {
      if (req.url === `/api/v1/auth/sessions/${sessionId}` && req.method === "DELETE") {
        return sendJson(res, 200, { success: true, data: { revoked: true } });
      }
      return sendJson(res, 404, { success: false, error: { code: "ROUTE_NOT_FOUND", message: "Not found", details: [] } });
    });
    const identity: VerifiedIdentity = {
      id: "verified-admin",
      authUserId: "verified-auth-user",
      role: "ADMIN",
      status: "ACTIVE",
      sessionId,
    };
    const authVerifier = vi.fn(async () => identity);
    const app = createGatewayApp({
      config: configFor(upstream.url),
      authVerifier,
      healthChecker: async () => "ok",
      logger: { info: vi.fn(), error: vi.fn() },
    });
    const token = `header.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 60 })).toString("base64url")}.signature`;

    await request(app).get("/api/v1/system/health").set("Authorization", `Bearer ${token}`).expect(200);
    await request(app)
      .delete(`/api/v1/auth/sessions/${sessionId}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    await request(app).get("/api/v1/system/health").set("Authorization", `Bearer ${token}`).expect(200);

    expect(authVerifier).toHaveBeenCalledTimes(2);
  });

  it("normalizes User Service verification failures", async () => {
    const app = createGatewayApp({
      config: configFor("http://127.0.0.1:1"),
      authVerifier: async () => { throw new Error("private upstream URL"); },
      logger: { info: vi.fn(), error: vi.fn() }
    });
    const response = await request(app)
      .get("/api/v1/system/health")
      .set("Authorization", "Bearer valid-token");
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain("private upstream URL");
  });

  it("returns inactive identities as a controlled 403 response", async () => {
    const app = createGatewayApp({
      config: configFor("http://127.0.0.1:1"),
      authVerifier: async () => ({ id: "user-1", authUserId: "auth-user", role: "PATIENT", status: "LOCKED" }),
      logger: { info: vi.fn(), error: vi.fn() }
    });
    const response = await request(app)
      .get("/api/v1/system/health")
      .set("Authorization", "Bearer valid-token");
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("ACCOUNT_INACTIVE");
  });
});

describe("Gateway health aggregation", () => {
  it("marks Doctor unavailable when its database health endpoint returns 503", async () => {
    const healthy = await startUpstream((_req, res) => sendJson(res, 200, { success: true, data: { status: "ok" } }));
    const unavailable = await startUpstream((_req, res) => sendJson(res, 503, {
      success: false, error: { code: "DATABASE_UNAVAILABLE", message: "Database is unavailable", details: [] }
    }));
    const targets = configFor(healthy.url).serviceTargets;
    const app = appFor(healthy.url, "ADMIN", {
      healthTimeoutMs: 1000,
      serviceTargets: { ...targets, doctors: unavailable.url }
    });

    const response = await request(app).get("/api/v1/system/health").set("Authorization", "Bearer token");
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe("degraded");
    expect(response.body.data.services.doctors).toBe("unavailable");
    expect(JSON.stringify(response.body)).not.toContain(unavailable.url);
  });
});

describe("Gateway prefix routing", () => {
  it("proxies public auth endpoints to User Service without handling credentials", async () => {
    const upstream = await startUpstream((req, res) => {
      expect(req.headers["x-internal-token"]).toBeUndefined();
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => sendJson(res, 201, {
        success: true,
        data: { method: req.method, url: req.url, body: JSON.parse(body) }
      }));
    });
    const app = createGatewayApp({
      config: configFor(upstream.url),
      authVerifier: null,
      logger: { info: vi.fn(), error: vi.fn() }
    });

    const response = await request(app)
      .post("/api/v1/auth/register")
      .set("X-Internal-Token", "spoofed-service-credential")
      .send({ fullName: "Patient One", email: "patient@example.com", password: "secret12" });

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({ method: "POST", url: "/api/v1/auth/register" });
    expect(response.body.data.body.email).toBe("patient@example.com");
  });

  it("uses User Service internal verification before proxying protected routes", async () => {
    const paths: string[] = [];
    const upstream = await startUpstream((req, res) => {
      paths.push(req.url ?? "");
      if (req.url === "/internal/v1/auth/verify") {
        expect(req.headers.authorization).toBe("Bearer valid-token");
        expect(req.headers["x-internal-token"]).toBe("gateway-test-credential-at-least-32-bytes");
        return sendJson(res, 200, {
          success: true,
          data: { id: "verified-user", authUserId: "auth-user", role: "PATIENT", status: "ACTIVE" }
        });
      }
      return sendJson(res, 200, {
        success: true,
        data: { userId: req.headers["x-user-id"], role: req.headers["x-role"] }
      });
    });
    const app = createGatewayApp({
      config: configFor(upstream.url),
      logger: { info: vi.fn(), error: vi.fn() }
    });

    const response = await request(app)
      .get("/api/v1/users/me")
      .set("Authorization", "Bearer valid-token");

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ userId: "verified-user", role: "PATIENT" });
    expect(paths).toEqual(["/internal/v1/auth/verify", "/api/v1/users/me"]);
  });

  it("forwards roots and arbitrary descendants without matching similar prefixes", async () => {
    const upstream = await startUpstream((_req, res) => sendJson(res, 200, { success: true, data: {} }));
    const cases = [
      { root: "/api/v1/users", nested: "/api/v1/users/new-endpoint", similar: "/api/v1/users-other" },
      { root: "/api/v1/doctors", nested: "/api/v1/doctors/doctor-1/slots", similar: "/api/v1/doctors-other" },
      { root: "/api/v1/appointments", nested: "/api/v1/appointments/appt-1/audit", similar: "/api/v1/appointments-old" },
      { root: "/api/v1/medical-records", nested: "/api/v1/medical-records/record-1/export", similar: "/api/v1/medical-records-old" },
      { root: "/api/v1/notifications", nested: "/api/v1/notifications/preferences", similar: "/api/v1/notifications-old" }
    ];

    for (const item of cases) {
      const app = appFor(upstream.url);
      const root = await request(app).get(item.root).set("Authorization", "Bearer token");
      const nested = await request(app).get(item.nested).set("Authorization", "Bearer token");
      const similar = await request(app).get(item.similar).set("Authorization", "Bearer token");
      expect(root.status, `root ${item.root}`).toBe(200);
      expect(nested.status, `nested ${item.nested}`).toBe(200);
      expect(similar.status, `similar prefix ${item.similar}`).toBe(404);
    }
  });
});

describe("Gateway proxy boundary", () => {
  it("forwards the doctors root and nested time-off update through the existing prefix", async () => {
    const upstream = await startUpstream((req, res) => {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => sendJson(res, 200, { success: true,
        data: { method: req.method, url: req.url, body: body ? JSON.parse(body) : null } }));
    });
    const app = appFor(upstream.url, "ADMIN");
    const root = await request(app).get("/api/v1/doctors").set("Authorization", "Bearer token");
    const update = await request(app).patch("/api/v1/doctors/doctor-1/time-offs/off-1")
      .set("Authorization", "Bearer token").send({ reason: "Training" });

    expect(root.status).toBe(200);
    expect(root.body.data).toEqual({ method: "GET", url: "/api/v1/doctors/", body: null });
    expect(update.status).toBe(200);
    expect(update.body.data).toEqual({ method: "PATCH",
      url: "/api/v1/doctors/doctor-1/time-offs/off-1", body: { reason: "Training" } });
  });

  it("forwards method, JSON body, query, and authorization to a new endpoint inside an owned prefix", async () => {
    const upstream = await startUpstream((req, res) => {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => sendJson(res, 201, {
        success: true,
        data: { method: req.method, url: req.url, body: JSON.parse(body), authorization: req.headers.authorization }
      }));
    });
    const response = await request(appFor(upstream.url))
      .post("/api/v1/doctors/new-capability?notify=true")
      .set("Authorization", "Bearer token")
      .send({ enabled: true });

    expect(response.status).toBe(201);
    expect(response.body.data).toEqual({
      method: "POST",
      url: "/api/v1/doctors/new-capability?notify=true",
      body: { enabled: true },
      authorization: "Bearer token"
    });
  });

  it("forwards the route and query while replacing spoofed identity headers", async () => {
    const upstream = await startUpstream((req, res) => sendJson(res, 200, {
      success: true,
      data: { url: req.url, headers: req.headers }
    }));
    const response = await request(appFor(upstream.url, "ADMIN"))
      .get("/api/v1/appointments/appt-1?view=compact")
      .set("Authorization", "Bearer private-token")
      .set("X-User-Id", "spoofed-user")
      .set("X-Role", "PATIENT")
      .set("X-Supabase-Auth-User-Id", "spoofed-auth-user")
      .set("X-Internal-Token", "spoofed-service-credential")
      .set("X-Request-Id", "request-123");

    expect(response.status).toBe(200);
    expect(response.body.data.url).toBe("/api/v1/appointments/appt-1?view=compact");
    expect(response.body.data.headers.authorization).toBe("Bearer private-token");
    expect(response.body.data.headers["x-user-id"]).toBe("verified-user");
    expect(response.body.data.headers["x-role"]).toBe("ADMIN");
    expect(response.body.data.headers["x-supabase-auth-user-id"]).toBeUndefined();
    expect(response.body.data.headers["x-internal-token"]).toBeUndefined();
    expect(response.body.data.headers["x-request-id"]).toBe("request-123");
  });

  it("does not expose Doctor internal routes through Gateway", async () => {
    const paths: string[] = [];
    const upstream = await startUpstream((req, res) => {
      paths.push(req.url ?? "");
      sendJson(res, 200, { success: true, data: {} });
    });
    const response = await request(appFor(upstream.url))
      .post("/internal/v1/doctors/verify-slot")
      .set("Authorization", "Bearer token")
      .set("X-Internal-Token", "spoofed-internal-token")
      .send({ doctorId: "doctor-1" });
    expect(response.status).toBe(404);
    expect(paths).toEqual([]);
  });

  it("redacts resource identifiers from structured request logs", async () => {
    const upstream = await startUpstream((_req, res) => sendJson(res, 200, { success: true, data: {} }));
    const logger = { info: vi.fn(), error: vi.fn() };
    const app = createGatewayApp({
      config: configFor(upstream.url),
      authVerifier: async () => ({ id: "verified-user", authUserId: "verified-auth-user", role: "PATIENT", status: "ACTIVE" }),
      logger
    });
    await request(app)
      .get("/api/v1/appointments/patient-sensitive-appointment")
      .set("Authorization", "Bearer token");

    const log = logger.info.mock.calls.at(-1)?.[0] as string;
    expect(log).toContain("GET /api/v1/appointments/:id");
    expect(log).not.toContain("patient-sensitive-appointment");
    expect(log).not.toContain("verified-user");
    expect(log).not.toContain("verified-auth-user");
  });

  it("keeps gateway CORS and request-id headers across proxied responses", async () => {
    const upstream = await startUpstream((_req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "https://malicious.example");
      res.setHeader("X-Request-Id", "upstream-id");
      sendJson(res, 200, { success: true, data: {} });
    });
    const response = await request(appFor(upstream.url))
      .get("/api/v1/specialties")
      .set("Authorization", "Bearer token")
      .set("Origin", "http://localhost:5174")
      .set("X-Request-Id", "gateway-id");

    expect(response.headers["access-control-allow-origin"]).toBe("http://localhost:5174");
    expect(response.headers["access-control-expose-headers"]).toBe("X-Request-Id");
    expect(response.headers["x-request-id"]).toBe("gateway-id");
  });

  it("normalizes an upstream error that does not use the API envelope", async () => {
    const upstream = await startUpstream((_req, res) => {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("database connection secret");
    });
    const response = await request(appFor(upstream.url))
      .get("/api/v1/specialties")
      .set("Authorization", "Bearer token");

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("UPSTREAM_INVALID_RESPONSE");
    expect(JSON.stringify(response.body)).not.toContain("database connection secret");
  });

  it("preserves an upstream route miss as a standardized 404", async () => {
    const upstream = await startUpstream((_req, res) => {
      res.writeHead(404, { "Content-Type": "text/html" });
      res.end("missing internal route");
    });
    const response = await request(appFor(upstream.url))
      .get("/api/v1/doctors/not-implemented")
      .set("Authorization", "Bearer token");

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("ROUTE_NOT_FOUND");
  });

  it("preserves a valid upstream error while replacing its request ID", async () => {
    const upstream = await startUpstream((_req, res) => sendJson(res, 409, {
      success: false,
      error: { code: "APPOINTMENT_SLOT_UNAVAILABLE", message: "Slot unavailable", details: [] },
      requestId: "untrusted-upstream-id"
    }));
    const response = await request(appFor(upstream.url))
      .patch("/api/v1/appointments/appt-1/cancel")
      .set("Authorization", "Bearer token")
      .set("X-Request-Id", "gateway-error-id");

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("APPOINTMENT_SLOT_UNAVAILABLE");
    expect(response.body.requestId).toBe("gateway-error-id");
  });

  it("returns a controlled error when the upstream network connection fails", async () => {
    const upstream = await startUpstream((_req, res) => sendJson(res, 200, { success: true, data: {} }));
    await upstream.close();
    const response = await request(appFor(upstream.url))
      .get("/api/v1/specialties")
      .set("Authorization", "Bearer token");

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("UPSTREAM_SERVICE_UNAVAILABLE");
  });

  it("returns a controlled error when an upstream times out", async () => {
    const upstream = await startUpstream((_req, res) => {
      setTimeout(() => sendJson(res, 200, { success: true, data: {} }), 100);
    });
    const response = await request(appFor(upstream.url, "PATIENT", { proxyTimeoutMs: 15 }))
      .get("/api/v1/specialties")
      .set("Authorization", "Bearer token");

    expect(response.status).toBe(504);
    expect(response.body.error.code).toBe("UPSTREAM_SERVICE_TIMEOUT");
  });
});
