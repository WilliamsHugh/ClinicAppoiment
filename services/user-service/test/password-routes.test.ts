import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createPasswordRouter } from "../src/modules/password/routes.js";
import { hashToken } from "../src/session-service.js";
import type { AuthProvider } from "../src/modules/auth/provider.js";
import type { SessionRecord, UserProfile } from "../src/repository.js";

const profile: UserProfile = {
  id: "11111111-1111-4111-8111-111111111111", supabaseAuthUserId: "22222222-2222-4222-8222-222222222222",
  email: "doctor@example.invalid", fullName: "Test Doctor", role: "DOCTOR", status: "ACTIVE",
};
const providerSessionId = "33333333-3333-4333-8333-333333333333";
const sessionId = "44444444-4444-4444-8444-444444444444";

function setup() {
  const contexts = new Map<string, { userId: string; credential: string }>();
  const tokens = { authUserId: profile.supabaseAuthUserId, accessToken: "provider-test-token", refreshToken: "unused", expiresIn: 3600 };
  const provider = {
    signIn: vi.fn().mockResolvedValue(tokens),
    signUp: vi.fn(), refresh: vi.fn(), verify: vi.fn(), signOut: vi.fn(),
    requestPasswordRecovery: vi.fn().mockResolvedValue(undefined),
    exchangePasswordRecovery: vi.fn().mockResolvedValue(tokens),
    updatePassword: vi.fn().mockResolvedValue(undefined),
  } satisfies AuthProvider;
  const repository = {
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
  const mfa = { verifyProof: vi.fn().mockResolvedValue({ valid: true }), consumeProof: vi.fn().mockResolvedValue(true) };
  const app = express();
  app.use(express.json());
  app.use("/api/v1/auth", createPasswordRouter(provider, repository, sessions, mfa, {
    redirectTo: "https://clinic.example.invalid/recovery", contextKey: "2a".repeat(32),
  }));
  return { app, provider, repository, sessions, mfa, contexts };
}

describe("User password routes", () => {
  it("seals a provider credential in a one-time recovery context and revokes business sessions on reset", async () => {
    const { app, provider, sessions, contexts } = setup();
    const forgot = await request(app).post("/api/v1/auth/password/forgot").send({ email: profile.email });
    expect(forgot.body.data).toEqual({ accepted: true });
    expect(provider.requestPasswordRecovery).toHaveBeenCalledWith(profile.email, "https://clinic.example.invalid/recovery");

    const exchanged = await request(app).post("/api/v1/auth/password/recovery/exchange").send({ tokenHash: "test-token-hash" });
    expect(exchanged.status).toBe(200);
    const { recoveryContextId } = exchanged.body.data;
    expect(exchanged.body.data).toEqual({ recoveryContextId, expiresIn: 300 });
    const saved = contexts.get(hashToken(recoveryContextId));
    expect(saved?.credential).toBeTruthy();
    expect(saved?.credential).not.toContain("provider-test-token");

    const reset = () => request(app).post("/api/v1/auth/password/reset").send({ recoveryContextId, newPassword: "synthetic-new-password" });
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
