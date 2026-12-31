import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SampleLogin, sampleLoginRouter } from "../src/modules/auth/sample-login.js";
import type { SessionRecord, UserProfile } from "../src/repository.js";
import { generateTotpSecret } from "../src/totp.js";

const path = "/api/v1/users/settings/sample-login";
const proofId = "00000000-0000-4000-8000-000000000001";
const headers = { "x-user-id": "a", "x-session-id": "s", "x-role": "ADMIN" };
const admin = { id: "a", status: "ACTIVE", email: "admin@hh-demo.test", role: "ADMIN" } as UserProfile;
const pending = { id: "s", userId: "a", role: "ADMIN", status: "PENDING_MFA", mfaState: "PENDING" } as SessionRecord;
const active = { ...pending, status: "ACTIVE", mfaState: "VERIFIED" } as SessionRecord;

function setup(available = true) {
  const mfa = {
    listFactors: vi.fn(async () => [{ factorId: "f", type: "totp" as const, status: "verified" as const, createdAt: "" }]),
    createChallenge: vi.fn(async () => ({ challengeId: "c", purpose: "STAFF_ADMIN_LOGIN" as const, expiresAt: "" })),
    verifyChallenge: vi.fn(async () => ({ success: true, factorId: "f", purpose: "STAFF_ADMIN_LOGIN" as const })),
    verifyProof: vi.fn(async () => ({ valid: true })),
    consumeProof: vi.fn(async () => true),
  };
  const sessions = { getSession: vi.fn(async () => active), activateMfaLogin: vi.fn(async () => active) };
  const keys = new Map(["admin", "doctor1", "staff1", "other"].map(name => [name + "@hh-demo.test", generateTotpSecret()]));
  const policy = new SampleLogin(keys, mfa, sessions);
  const app = express().use(express.json()).use(sampleLoginRouter(
    async () => ({ profile: admin, authUserId: "test" }), sessions, mfa, available ? policy : undefined));
  return { app, policy, mfa, sessions };
}

afterEach(() => vi.useRealTimers());

describe("Supabase desktop sample login", () => {
  it("denies non-admins, missing identity, wrong session owner and locked sessions", async () => {
    const { app, sessions } = setup();
    await request(app).get(path).expect(401);
    for (const role of ["PATIENT", "STAFF", "DOCTOR"]) {
      await request(app).patch(path).set({ ...headers, "x-role": role }).send({ requireTotp: true }).expect(403);
    }
    sessions.getSession.mockResolvedValueOnce({ ...active, userId: "other" }).mockResolvedValueOnce({ ...active, status: "LOCKED" });
    await request(app).get(path).set(headers).expect(403);
    await request(app).patch(path).set(headers).send({ requireTotp: true }).expect(403);
  });

  it("does not offer a toggle in regular deployments", async () => {
    const { app } = setup(false);
    const status = await request(app).get(path).set(headers).expect(200);
    expect(status.body.data).toEqual({ available: false, requireTotp: true, expiresAt: null });
    await request(app).patch(path).set(headers).send({ requireTotp: false, verificationProofId: proofId }).expect(403);
  });

  it("requires a fresh single-use proof bound to the action and actor, then can restore immediately", async () => {
    const { app, policy, mfa } = setup();
    const pause = { requireTotp: false, verificationProofId: proofId };
    await request(app).patch(path).set(headers).send({ requireTotp: false }).expect(400);
    await request(app).patch(path).set(headers).send({ ...pause, hours: 24 }).expect(400);
    mfa.verifyProof.mockResolvedValueOnce({ valid: false });
    await request(app).patch(path).set(headers).send(pause).expect(403);
    expect(mfa.consumeProof).not.toHaveBeenCalled();
    mfa.consumeProof.mockResolvedValueOnce(false);
    await request(app).patch(path).set(headers).send(pause).expect(403);
    expect(policy.status().requireTotp).toBe(true);
    const paused = await request(app).patch(path).set(headers).send(pause).expect(200);
    expect(mfa.verifyProof).toHaveBeenCalledWith({ proofId, sessionId: "s", actorUserId: "a",
      purpose: "AUTHORIZE_SENSITIVE_OPERATION", context: { operation: "PAUSE_SAMPLE_LOGIN_TOTP" } });
    expect(paused.body.data.requireTotp).toBe(false);
    await request(app).patch(path).set(headers).send({ requireTotp: true }).expect(200);
    expect(policy.status().requireTotp).toBe(true);
  });

  it("does not extend the two-hour window and automatically restores the login prompt", async () => {
    vi.useFakeTimers();
    const { policy, mfa } = setup();
    expect(await policy.complete(admin, pending)).toBe(pending);
    const start = Date.now();
    const first = policy.setRequired(false);
    expect(Date.parse(first.expiresAt!)).toBe(start + 7200000);
    vi.setSystemTime(start + 7199999);
    expect(policy.setRequired(false)).toEqual(first);
    vi.setSystemTime(start + 7200000);
    expect(policy.status().requireTotp).toBe(true);
    expect(await policy.complete(admin, pending)).toBe(pending);
    expect(mfa.createChallenge).not.toHaveBeenCalled();
  });

  it.each([["ADMIN", "admin"], ["DOCTOR", "doctor1"], ["STAFF", "staff1"]] as const)(
    "only activates %s after successful TOTP verification for the same login", async (role, name) => {
      const { policy, mfa, sessions } = setup();
      policy.setRequired(false);
      const user = { ...admin, role, email: name + "@hh-demo.test" };
      const session = { ...pending, role };
      mfa.verifyChallenge.mockResolvedValueOnce({ success: false, factorId: "f", purpose: "STAFF_ADMIN_LOGIN" });
      expect(await policy.complete(user, session)).toBe(session);
      expect(sessions.activateMfaLogin).not.toHaveBeenCalled();
      await policy.complete(user, session);
      expect(mfa.verifyChallenge).toHaveBeenCalledWith({ sessionId: "s", userId: "a", challengeId: "c",
        allowedPurposes: ["STAFF_ADMIN_LOGIN"], code: expect.stringMatching(/^\d{6}$/) });
      expect(sessions.activateMfaLogin).toHaveBeenCalledTimes(1);
    });

  it("does not activate changed roles, unrelated accounts, missing factors or in-flight logins after restore", async () => {
    const { policy, sessions, mfa } = setup();
    policy.setRequired(false);
    for (const email of ["other@hh-demo.test", "staff1@hh-demo.test", "admin@other.test"]) {
      expect(await policy.complete({ ...admin, email }, pending)).toBe(pending);
    }
    expect(await policy.complete({ ...admin, status: "LOCKED" }, pending)).toBe(pending);
    expect(mfa.listFactors).not.toHaveBeenCalled();
    mfa.listFactors.mockResolvedValueOnce([]);
    expect(await policy.complete(admin, pending)).toBe(pending);
    const login = policy.complete(admin, pending);
    policy.setRequired(true);
    expect(await login).toBe(pending);
    expect(sessions.activateMfaLogin).not.toHaveBeenCalled();
  });
});
