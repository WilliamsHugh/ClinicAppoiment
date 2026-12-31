import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createPasswordRouter } from "../src/modules/password/routes.js";
import { hashToken } from "../src/session-service.js";
import { AuthProviderError, type AuthProvider } from "../src/modules/auth/provider.js";
import type { SessionRecord, UserProfile } from "../src/repository.js";

const profile: UserProfile = {
  id: "11111111-1111-4111-8111-111111111111", supabaseAuthUserId: "22222222-2222-4222-8222-222222222222",
  email: "doctor@example.invalid", fullName: "Test Doctor", role: "DOCTOR", status: "ACTIVE",
};
const providerSessionId = "33333333-3333-4333-8333-333333333333";
const sessionId = "44444444-4444-4444-8444-444444444444";

function setup(mode = "link") {
  const contexts = new Map<string, { userId: string; credential: string }>();
  const tokens = { authUserId: profile.supabaseAuthUserId, accessToken: "provider-test-token", refreshToken: "unused", expiresIn: 3600 };
  const provider = {
    signIn: vi.fn().mockResolvedValue(tokens),
    signUp: vi.fn(), refresh: vi.fn(), verify: vi.fn(), signOut: vi.fn(),
    requestPasswordRecovery: vi.fn().mockResolvedValue(undefined),
    verifyRecoveryCode: vi.fn().mockResolvedValue(tokens),
    exchangePasswordRecovery: vi.fn().mockResolvedValue(tokens),
    updatePassword: vi.fn().mockResolvedValue(undefined),
  } satisfies AuthProvider;
  const repository = {
    findUserByEmail: vi.fn().mockResolvedValue(profile),
    findUserByAuthId: vi.fn().mockResolvedValue(profile),
    findUserById: vi.fn().mockResolvedValue(profile),
    createRecoveryContext: vi.fn(async (hash: string, userId: string, credential: string) => { contexts.set(hash, { userId, credential }); }),
    takeRecoveryContext: async (hash: string) => {
      const value = contexts.get(hash);
      contexts.delete(hash);
      return value ?? null;
    },
  };
  const sessions = {
    getSession: vi.fn().mockResolvedValue({
      id: sessionId, userId: profile.id, role: profile.role, status: "ACTIVE", providerSessionId,
    } satisfies Partial<SessionRecord>),
    revokeAllUserSessions: vi.fn().mockResolvedValue(1),
  };
  const mfa = {
    verifyProof: vi.fn().mockResolvedValue({ valid: true }), consumeProof: vi.fn().mockResolvedValue(true),
    verifyRecoveryTotp: vi.fn().mockResolvedValue(true),
  };
  const app = express();
  app.use(express.json());
  app.use("/api/v1/auth", createPasswordRouter(provider, repository, sessions, mfa, {
    mode, redirectTo: "https://clinic.example.invalid/recovery", contextKey: "2a".repeat(32),
  }));
  return { app, provider, repository, sessions, mfa, contexts };
}

describe("User password routes", () => {
  it("seals a provider credential in a one-time recovery context and revokes business sessions on reset", async () => {
    const { app, provider, sessions, contexts } = setup();
    const forgot = await request(app).post("/api/v1/auth/password/forgot").send({ email: profile.email, otp: "012345" });
    const { recoveryRequestId } = forgot.body.data;
    expect(forgot.body.data).toEqual({ accepted: true, mode: "link", recoveryRequestId: expect.any(String) });
    expect(provider.requestPasswordRecovery).toHaveBeenCalledWith(profile.email, "https://clinic.example.invalid/recovery");

    const exchanged = await request(app).post("/api/v1/auth/password/recovery/exchange").send({ tokenHash: "test-token-hash" });
    expect(exchanged.status).toBe(200);
    const { recoveryContextId } = exchanged.body.data;
    expect(exchanged.body.data).toEqual({ recoveryContextId, expiresIn: 300 });
    const saved = contexts.get(hashToken(recoveryContextId));
    expect(saved?.credential).toBeTruthy();
    expect(saved?.credential).not.toContain("provider-test-token");

    const reset = () => request(app).post("/api/v1/auth/password/reset").send({ recoveryContextId, newPassword: "synthetic-new-password", recoveryRequestId });
    expect((await reset()).status).toBe(200);
    expect((await reset()).status).toBe(400);
    expect(provider.updatePassword).toHaveBeenCalledExactlyOnceWith("provider-test-token", "synthetic-new-password");
    expect(sessions.revokeAllUserSessions).toHaveBeenCalledExactlyOnceWith(profile.id);
  });

  it("requires a password change proof tied to the doctor's active session", async () => {
    const { app, provider, mfa } = setup();
    const jwt = `test.${Buffer.from(JSON.stringify({ session_id: providerSessionId })).toString("base64url")}.test`;
    const change = (proof?: string) => request(app).post("/api/v1/auth/password/change")
      .set("Authorization", `Bearer ${jwt}`).set("X-Session-Id", sessionId).set("X-User-Id", profile.id)
      .send({ currentPassword: "old-password", newPassword: "synthetic-new-password", verificationProofId: proof });
    expect((await change()).status).toBe(403);
    expect(provider.updatePassword).not.toHaveBeenCalled();

    const proofId = "55555555-5555-4555-8555-555555555555";
    expect((await change(proofId)).status).toBe(200);
    expect(mfa.verifyProof).toHaveBeenCalledWith({
      proofId, purpose: "AUTHORIZE_SENSITIVE_OPERATION", actorUserId: profile.id, sessionId,
      context: { operation: "CHANGE_PASSWORD", targetUserId: profile.id },
    });
    expect(mfa.consumeProof).toHaveBeenCalledOnce();
  });
});

describe("Email recovery", () => {
  const reset = "/api/v1/auth/password/reset";
  const forgot = "/api/v1/auth/password/forgot";
  const body = {
    email: profile.email, temporaryPassword: "001234",
    newPassword: "new-password-test", confirmPassword: "new-password-test",
  };

  it("requests email without changing credentials or disclosing account existence", async () => {
    const { app, provider, sessions, repository, mfa } = setup("email_otp");
    repository.findUserByEmail.mockResolvedValueOnce({ ...profile, role: "PATIENT" }).mockResolvedValue(null);
    const accepted = { success: true, data: { accepted: true, mode: "email_otp" } };
    await request(app).post(forgot).send({ email: " DOCTOR@example.invalid " }).expect(200, accepted);
    expect(provider.requestPasswordRecovery).toHaveBeenCalledExactlyOnceWith(profile.email);
    await request(app).post(forgot).send({ email: "unknown@example.invalid" }).expect(200, accepted);
    await request(app).post(forgot).send({ email: profile.email }).expect(429);
    expect(provider.requestPasswordRecovery).toHaveBeenCalledOnce();
    expect(mfa.verifyRecoveryTotp).not.toHaveBeenCalled();
    expect(provider.updatePassword).not.toHaveBeenCalled();
    expect(provider.signIn).not.toHaveBeenCalled();
    expect(sessions.revokeAllUserSessions).not.toHaveBeenCalled();
  });

  it.each([
    { temporaryPassword: 123456 }, { temporaryPassword: "12345" }, { temporaryPassword: undefined },
    { newPassword: undefined }, { confirmPassword: undefined }, { email: undefined },
    { newPassword: "short", confirmPassword: "short" }, { userId: profile.id },
    { temporaryPassword: "12345678", newPassword: "12345678", confirmPassword: "12345678" },
  ])("rejects invalid input before consuming a code (%#)", async fields => {
    const { app, provider } = setup("email_otp");
    await request(app).post(reset).send({ ...body, ...fields }).expect(400);
    expect(provider.verifyRecoveryCode).not.toHaveBeenCalled();
    expect(provider.updatePassword).not.toHaveBeenCalled();
  });

  it("allows correcting confirmation, then resets once and clears sessions without returning tokens", async () => {
    const { app, provider, sessions, contexts, repository, mfa } = setup("email_otp");
    repository.findUserByAuthId.mockResolvedValue({ ...profile, role: "PATIENT" });
    const invalid = await request(app).post(reset).send({ ...body, confirmPassword: "other-password" }).expect(400);
    expect(invalid.body.error.code).toBe("PASSWORD_CONFIRMATION_MISMATCH");
    expect(provider.verifyRecoveryCode).not.toHaveBeenCalled();
    const response = await request(app).post(reset).send(body).expect(200, { success: true, data: null });
    expect(provider.verifyRecoveryCode).toHaveBeenCalledExactlyOnceWith(profile.email, "001234");
    expect(provider.updatePassword).toHaveBeenCalledExactlyOnceWith("provider-test-token", body.newPassword);
    expect(response.headers["x-clinic-invalidate-user"]).toBe(profile.id);
    expect(sessions.revokeAllUserSessions).toHaveBeenCalledExactlyOnceWith(profile.id);
    expect(contexts.size).toBe(0);
    expect(mfa.verifyRecoveryTotp).not.toHaveBeenCalled();
    provider.verifyRecoveryCode.mockRejectedValueOnce(new AuthProviderError("AUTH_RECOVERY_INVALID", "otp_expired", 403));
    const replay = await request(app).post(reset).send(body).expect(400);
    expect(replay.body.error.code).toBe("AUTH_RECOVERY_INVALID");
    expect(provider.updatePassword).toHaveBeenCalledOnce();
  });

  it.each([null, { ...profile, status: "LOCKED" }, { ...profile, status: "INACTIVE" },
    { ...profile, email: "someone@example.invalid" }])("denies invalid profile (%#)", async user => {
    const { app, provider, repository, sessions } = setup("email_otp");
    repository.findUserByAuthId.mockResolvedValue(user);
    const response = await request(app).post(reset).send(body).expect(400);
    expect(response.body.error.code).toBe("AUTH_RECOVERY_INVALID");
    expect(provider.updatePassword).not.toHaveBeenCalled();
    expect(sessions.revokeAllUserSessions).not.toHaveBeenCalled();
  });

  it.each(["DOCTOR", "STAFF", "ADMIN"])("checks %s TOTP before mail and binds the approval to a single reset", async role => {
    const { app, provider, repository, mfa } = setup("email_otp");
    repository.findUserByEmail.mockResolvedValue({ ...profile, role });
    repository.findUserByAuthId.mockResolvedValue({ ...profile, role });
    const address = { email: profile.email };
    await request(app).post(forgot).set("X-Role", "PATIENT").send(address)
      .expect(200, { success: true, data: { accepted: true, mode: "email_otp" } });
    mfa.verifyRecoveryTotp.mockResolvedValueOnce(false);
    await request(app).post(forgot).send({ ...address, otp: "012345" }).expect(403);
    expect(provider.requestPasswordRecovery).not.toHaveBeenCalled();
    const response = await request(app).post(forgot).send({ ...address, otp: "123456" }).expect(200);
    const { recoveryRequestId } = response.body.data;
    expect(recoveryRequestId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(provider.requestPasswordRecovery).toHaveBeenCalledExactlyOnceWith(profile.email);
    expect(mfa.verifyRecoveryTotp).toHaveBeenLastCalledWith(profile.id, "123456");
    expect(mfa.verifyRecoveryTotp.mock.invocationCallOrder[1]).toBeLessThan(provider.requestPasswordRecovery.mock.invocationCallOrder[0]);
    const missing = await request(app).post(reset).set("X-Role", "PATIENT").send(body).expect(403);
    expect(missing.body.error.code).toBe("STEP_UP_MFA_REQUIRED");
    repository.findUserByAuthId.mockResolvedValueOnce({ ...profile, role, id: sessionId });
    await request(app).post(reset).send({ ...body, recoveryRequestId }).expect(403);
    expect(provider.updatePassword).not.toHaveBeenCalled();
    await request(app).post(reset).send({ ...body, recoveryRequestId }).expect(200);
    await request(app).post(reset).send({ ...body, recoveryRequestId }).expect(403);
    expect(mfa.verifyRecoveryTotp).toHaveBeenCalledTimes(2);
    expect(provider.updatePassword).toHaveBeenCalledOnce();
  });

  it.each([null, { ...profile, status: "LOCKED" }, { ...profile, status: "INACTIVE" }])(
    "never sends recovery email for unavailable accounts (%#)", async user => {
      const { app, repository, mfa, provider } = setup("email_otp");
      repository.findUserByEmail.mockResolvedValue(user);
      await request(app).post(forgot).send({ email: profile.email }).expect(200);
      await request(app).post(forgot).send({ email: profile.email, otp: "012345" }).expect(403);
      expect(mfa.verifyRecoveryTotp).not.toHaveBeenCalled();
      expect(provider.requestPasswordRecovery).not.toHaveBeenCalled();
    },
  );

  it("does not disclose an approval or retry delivery on a mail failure", async () => {
    const { app, provider } = setup("email_otp");
    provider.requestPasswordRecovery.mockRejectedValueOnce(new Error("mail unavailable"));
    const response = await request(app).post(forgot).send({ email: profile.email, otp: "123456" }).expect(503);
    expect(response.body.data).toBeUndefined();
    expect(provider.requestPasswordRecovery).toHaveBeenCalledOnce();
  });

  it("limits incorrect TOTP submissions even when no email was sent", async () => {
    const { app, mfa, provider } = setup("email_otp");
    mfa.verifyRecoveryTotp.mockResolvedValue(false);
    for (let i = 0; i < 6; i++) {
      await request(app).post(forgot).send({ email: profile.email, otp: "012345" }).expect(i < 5 ? 403 : 429);
    }
    expect(mfa.verifyRecoveryTotp).toHaveBeenCalledTimes(5);
    expect(provider.requestPasswordRecovery).not.toHaveBeenCalled();
  });

  it("limits parallel attempts for the same address regardless of casing", async () => {
    const { app, provider } = setup("email_otp");
    provider.verifyRecoveryCode.mockRejectedValue(new AuthProviderError("AUTH_RECOVERY_INVALID", "otp_expired", 403));
    const responses = await Promise.all(Array.from({ length: 6 }, (_, i) =>
      request(app).post(reset).send({ ...body, email: i % 2 ? profile.email.toUpperCase() : profile.email })));
    expect(responses.map(r => r.status).sort()).toEqual([400, 400, 400, 400, 400, 429]);
    expect(provider.verifyRecoveryCode).toHaveBeenCalledTimes(5);
  });

  it("blocks link exchange and context reset even if legacy settings remain present", async () => {
    const { app, provider } = setup("email_otp");
    await request(app).post("/api/v1/auth/password/recovery/exchange").send({ tokenHash: "unused" }).expect(503);
    await request(app).post(reset).send({ recoveryContextId: "a".repeat(43), newPassword: body.newPassword }).expect(400);
    expect(provider.exchangePasswordRecovery).not.toHaveBeenCalled();
    expect(provider.updatePassword).not.toHaveBeenCalled();
  });

  it("never retries writes or signals success on revocation failure", async () => {
    const { app, provider, sessions, repository } = setup("email_otp");
    repository.findUserByAuthId.mockResolvedValue({ ...profile, role: "PATIENT" });
    provider.updatePassword.mockRejectedValueOnce(new AuthProviderError("AUTH_PASSWORD_UPDATE_FAILED", "weak_password", 422));
    const rejected = await request(app).post(reset).send(body).expect(400);
    expect(rejected.body.error.code).toBe("AUTH_PASSWORD_UPDATE_FAILED");
    expect(provider.updatePassword).toHaveBeenCalledOnce();
    expect(sessions.revokeAllUserSessions).not.toHaveBeenCalled();
    sessions.revokeAllUserSessions.mockRejectedValueOnce(new Error("sensitive failure details"));
    const unavailable = await request(app).post(reset).send(body).expect(503);
    expect(unavailable.text).not.toContain("sensitive");
    expect(unavailable.headers["x-clinic-invalidate-user"]).toBe(profile.id);
    expect(provider.updatePassword).toHaveBeenCalledTimes(2);
  });
});
