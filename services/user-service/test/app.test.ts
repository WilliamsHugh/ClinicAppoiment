import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp, type AppDependencies } from "../src/app.js";
import type { UserProfile, UserRepository } from "../src/repository.js";
import { SessionService } from "../src/session-service.js";
import { MfaService } from "../src/mfa-service.js";
import { PatientScopeUnavailableError } from "../src/patient-scope.js";
import { swaggerDocument } from "../src/openapi.js";

const user: UserProfile = {
  id: "10000000-0000-4000-8000-000000000001",
  supabaseAuthUserId: "20000000-0000-4000-8000-000000000001",
  email: "patient@example.com",
  fullName: "Patient One",
  role: "PATIENT",
  status: "ACTIVE",
};
const patientId = "30000000-0000-4000-8000-000000000001";
const appointmentId = "40000000-0000-4000-8000-000000000001";
const credentials = {
  gateway: "g".repeat(32), doctor: "d".repeat(32),
  appointment: "a".repeat(32), record: "r".repeat(32),
};

function fixture() {
  const repository = {
    findUserById: vi.fn(async () => user),
    findUserByAuthId: vi.fn(async () => user),
    findPatientByUserId: vi.fn(async () => null),
    findPatientById: vi.fn(async () => ({ id: patientId, userId: user.id })),
    findPatients: vi.fn(async () => ({ items: [], page: 1, limit: 20, total: 0 })),
  };
  const dependencies: AppDependencies = {
    repository: repository as unknown as UserRepository,
    sessionService: new SessionService(repository as unknown as UserRepository),
    mfaService: new MfaService(repository as unknown as UserRepository),
    authProvider: null,
    internalCredentials: credentials,
    patientScope: { patientIdForDoctorAppointment: vi.fn(async () => patientId) },
    checkDatabase: vi.fn(async () => undefined),
  };
  return { dependencies, repository, app: createApp(dependencies) };
}

describe("User Service application composition", () => {
  it("keeps app dependencies isolated and /users/me ahead of the ID route", async () => {
    const first = fixture();
    const second = fixture();
    second.repository.findUserById.mockResolvedValue({ ...user, fullName: "Patient Two" });
    const responses = await Promise.all([first, second].map(({ app }) => request(app)
      .get("/api/v1/users/me").set("X-User-Id", user.id).set("X-Role", "PATIENT")));
    expect(responses.map(response => response.status)).toEqual([200, 200]);
    expect(responses.map(response => response.body.data.fullName)).toEqual(["Patient One", "Patient Two"]);
    for (const response of responses) {
      expect(response.body.data).toHaveProperty("patientProfile", null);
      expect(response.body.data).not.toHaveProperty("supabaseAuthUserId");
    }
  });

  it("uses the injected readiness check and preserves the database error envelope", async () => {
    const { app, dependencies } = fixture();
    expect((await request(app).get("/health")).body).toEqual({
      success: true, data: { service: "user-service", status: "ok" },
    });
    vi.mocked(dependencies.checkDatabase).mockRejectedValue(new Error("private database failure"));
    const failed = await request(app).get("/health");
    expect(failed.status).toBe(503);
    expect(failed.body).toEqual({ success: false, error: {
      code: "DATABASE_UNAVAILABLE", message: "Database is unavailable", details: [],
    } });
  });

  it("checks internal caller credentials before accessing patient data", async () => {
    const { app, repository } = fixture();
    const path = `/internal/v1/patients/${patientId}`;
    for (const token of [undefined, credentials.doctor]) {
      const pending = request(app).get(path);
      if (token) pending.set("X-Internal-Token", token);
      expect((await pending).status).toBe(401);
    }
    expect(repository.findPatientById).not.toHaveBeenCalled();
    const allowed = await request(app).get(path).set("X-Internal-Token", credentials.appointment);
    expect(allowed.status).toBe(200);
    expect(allowed.body.data).toEqual({ id: patientId, userId: user.id });
  });

  it.each(["/internal/v1/auth/mfa/proofs/verify", "/internal/v1/mfa/verify-proof"])(
    "preserves proof verification and caller guards at %s", async path => {
      const { app, dependencies } = fixture();
      const verify = vi.spyOn(dependencies.mfaService, "verifyProof").mockResolvedValue({
        valid: false, reason: "INVALID_PROOF",
      });
      const body = { proof_token: "proof", purpose: "AUTHORIZE_SENSITIVE_OPERATION",
        actor_id: user.id, session_id: "session", context: { operation: "UPDATE_USER_STATUS" } };
      expect((await request(app).post(path).send(body)).status).toBe(401);
      expect(verify).not.toHaveBeenCalled();
      const result = await request(app).post(path).set("X-Internal-Token", credentials.record).send(body);
      expect(result.status).toBe(200);
      expect(result.body.data).toMatchObject({ valid: false, proofId: "proof", proof_token: "proof" });
      expect(verify).toHaveBeenCalledWith({ proofId: "proof", purpose: body.purpose,
        actorUserId: user.id, sessionId: "session", context: body.context });
    },
  );

  it("enforces patient scope and maps dependency failures without querying patient lists", async () => {
    const { app, dependencies, repository } = fixture();
    const scope = vi.mocked(dependencies.patientScope.patientIdForDoctorAppointment);
    scope.mockResolvedValueOnce(null).mockRejectedValueOnce(new PatientScopeUnavailableError());
    const get = () => request(app).get(`/api/v1/patients?appointmentId=${appointmentId}`)
      .set("X-User-Id", user.id).set("X-Role", "DOCTOR").set("X-Request-Id", "scope-check")
      .set("X-Clinical-Grant", "60000000-0000-4000-8000-000000000001").set("X-Session-Id", "70000000-0000-4000-8000-000000000001");
    const denied = await get();
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe("PATIENT_SCOPE_DENIED");
    const unavailable = await get();
    expect(unavailable.status).toBe(503);
    expect(unavailable.body.error.code).toBe("PATIENT_SCOPE_UNAVAILABLE");
    expect(scope).toHaveBeenCalledWith(user.id, appointmentId, "scope-check", { id: "60000000-0000-4000-8000-000000000001", sessionId: "70000000-0000-4000-8000-000000000001" });
    expect(repository.findPatients).not.toHaveBeenCalled();
  });

  it("preserves public not-found responses and redacts unexpected route failures", async () => {
    const { app, repository } = fixture();
    const missing = await request(app).get("/api/v1/missing");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("ROUTE_NOT_FOUND");
    repository.findUserById.mockRejectedValue(new Error("private persistence details"));
    const failed = await request(app).get("/api/v1/auth/me").set("X-User-Id", user.id);
    expect(failed.status).toBe(503);
    expect(failed.body).toEqual({ success: false, error: {
      code: "SERVICE_UNAVAILABLE", message: "User Service is temporarily unavailable", details: [],
    } });
  });

  it("serves the compatibility OpenAPI document and both Swagger UI aliases", async () => {
    const { app } = fixture();
    const spec = await request(app).get("/openapi.json");
    expect(spec.status).toBe(200);
    expect(spec.body).toEqual(swaggerDocument);
    for (const path of ["/docs/", "/api-docs/"]) {
      const response = await request(app).get(path);
      expect(response.status).toBe(200);
      expect(response.text).toContain("swagger-ui");
    }
  });
});
