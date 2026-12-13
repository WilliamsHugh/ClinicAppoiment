import type { MfaPurpose } from "../../types/internal-proof-verify.js";
import type { SessionRecord } from "../../repository.js";
import express from "express";
import type { SessionService } from "../../session-service.js";
import { formatSessionMetadata } from "../../session-service.js";
import { success as ok, fail } from "../../http/responses.js";
import { z } from "zod";
import type { MfaService } from "../../mfa-service.js";
import type { ResolveActor } from "../auth/resolve-actor.js";

const challengeCreateSchema = z.object({
  factorId: z.string().uuid().optional(),
  purpose: z.enum([
    "ENROLL_TOTP",
    "OPEN_CLINICAL_RECORDS",
    "FINALIZE_MEDICAL_RECORD",
    "STAFF_ADMIN_LOGIN",
    "UNLOCK_SESSION",
    "AUTHORIZE_SENSITIVE_OPERATION",
  ]),
  context: z.record(z.string(), z.unknown()).optional(),
}).strict();

const challengeVerifySchema = z.object({
  challengeId: z.string().uuid(),
  code: z.string().regex(/^[0-9]{6}$/, "TOTP code must be 6 digits"),
  sessionId: z.string().uuid().optional(),
}).strict();

function allowedPurposes(session: SessionRecord): readonly MfaPurpose[] {
  if (session.role === "STAFF" || session.role === "ADMIN") {
    if (session.status === "PENDING_MFA") return ["ENROLL_TOTP", "STAFF_ADMIN_LOGIN"];
    if (session.status === "LOCKED") return ["UNLOCK_SESSION"];
    if (session.status === "ACTIVE") return ["AUTHORIZE_SENSITIVE_OPERATION"];
  }
  if (session.role === "DOCTOR") {
    if (session.status === "PENDING_MFA") return ["ENROLL_TOTP", "STAFF_ADMIN_LOGIN"];
    if (session.status === "ACTIVE") return ["OPEN_CLINICAL_RECORDS", "FINALIZE_MEDICAL_RECORD", "AUTHORIZE_SENSITIVE_OPERATION"];
  }
  return [];
}

export function createMfaRouter(resolveActor: ResolveActor,
  sessions: Pick<SessionService, "activateMfaLogin" | "unlockSession" | "getSession"> | null,
  mfas: Pick<MfaService, "listFactors" | "enrollTotp" | "createChallenge" | "verifyChallenge"> | null,
) {
  const router = express.Router();
  const currentSession = async (req: express.Request, userId: string) => {
    const sessionId = req.header("x-session-id");
    const session = sessionId ? await sessions?.getSession(sessionId) : null;
    return session?.userId === userId ? session : null;
  };
  // GET /api/v1/auth/mfa/factors
  router.get("/mfa/factors", async (req, res) => {
    const actor = await resolveActor(req);
    if (!actor) return fail(res, 401, "AUTH_REQUIRED", "Valid authentication required");
    if (!mfas) return fail(res, 503, "MFA_SERVICE_UNAVAILABLE", "MFA service is unavailable");

    const items = await mfas.listFactors(actor.profile.id);
    return res.json(ok({ items }));
  });

  // POST /api/v1/auth/mfa/totp/enroll & POST /api/v1/auth/mfa/enroll
  const handleEnroll: express.RequestHandler = async (req, res) => {
    const actor = await resolveActor(req);
    if (!actor) return fail(res, 401, "AUTH_REQUIRED", "Valid authentication required");
    if (!mfas) return fail(res, 503, "MFA_SERVICE_UNAVAILABLE", "MFA service is unavailable");

    const session = await currentSession(req, actor.profile.id);
    if (!session || !allowedPurposes(session).includes("ENROLL_TOTP")) {
      return fail(res, 403, "MFA_ENROLLMENT_NOT_ALLOWED", "TOTP enrollment is not allowed for this session");
    }
    try {
      return res.status(201).json(ok(await mfas.enrollTotp(actor.profile.id, actor.profile.email)));
    } catch (error) {
      if (error instanceof Error && error.message === "MFA_ENROLLMENT_NOT_ALLOWED") {
        return fail(res, 403, "MFA_ENROLLMENT_NOT_ALLOWED", "A verified factor already exists");
      }
      throw error;
    }
  };
  router.post("/mfa/totp/enroll", handleEnroll);
  router.post("/mfa/enroll", handleEnroll);

  // POST /api/v1/auth/mfa/challenges & POST /api/v1/auth/mfa/challenge
  const handleChallenge: express.RequestHandler = async (req, res) => {
    const actor = await resolveActor(req);
    if (!actor) return fail(res, 401, "AUTH_REQUIRED", "Valid authentication required");
    if (!mfas) return fail(res, 503, "MFA_SERVICE_UNAVAILABLE", "MFA service is unavailable");

    const parsed = challengeCreateSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid request body", parsed.error.issues);

    const session = await currentSession(req, actor.profile.id);
    if (!session) return fail(res, 401, "AUTH_SESSION_INVALID", "A verified session is required");
    if (!allowedPurposes(session).includes(parsed.data.purpose)) {
      return fail(res, 403, "MFA_PURPOSE_NOT_ALLOWED", "Challenge purpose is not allowed for this session");
    }
    const sessionId = session.id;

    let factorId = parsed.data.factorId;
    if (!factorId) {
      const factors = await mfas.listFactors(actor.profile.id);
      const verified = factors.find(f => f.status === "verified") ?? factors[0];
      if (!verified) return fail(res, 404, "MFA_FACTOR_NOT_FOUND", "MFA factor not found");
      factorId = verified.factorId;
    }

    try {
      const challenge = await mfas.createChallenge({
        factorId,
        userId: actor.profile.id,
        sessionId,
        purpose: parsed.data.purpose,
        context: parsed.data.context,
      });
      return res.status(201).json(ok(challenge));
    } catch (err) {
      if (err instanceof Error && err.message === "MFA_FACTOR_NOT_FOUND") {
        return fail(res, 404, "MFA_FACTOR_NOT_FOUND", "MFA factor not found");
      }
      if (err instanceof Error && err.message === "MFA_FACTOR_NOT_VERIFIED") {
        return fail(res, 403, "MFA_FACTOR_NOT_VERIFIED", "Verified TOTP factor required");
      }
      return fail(res, 500, "MFA_CHALLENGE_FAILED", "Failed to create MFA challenge");
    }
  };
  router.post("/mfa/challenges", handleChallenge);
  router.post("/mfa/challenge", handleChallenge);

  // POST /api/v1/auth/mfa/verify
  router.post("/mfa/verify", async (req, res) => {
    if (!mfas) return fail(res, 503, "MFA_SERVICE_UNAVAILABLE", "MFA service is unavailable");
    const parsed = challengeVerifySchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid request body", parsed.error.issues);

    const actor = await resolveActor(req);
    if (!actor) return fail(res, 401, "AUTH_REQUIRED", "Valid authentication required");
    const session = await currentSession(req, actor.profile.id);
    if (!session || (parsed.data.sessionId && parsed.data.sessionId !== session.id)) {
      return fail(res, 401, "AUTH_SESSION_INVALID", "A verified session is required");
    }
    const sessionId = session.id;
    const result = await mfas.verifyChallenge({
      challengeId: parsed.data.challengeId,
      code: parsed.data.code,
      sessionId,
      userId: actor.profile.id,
      allowedPurposes: allowedPurposes(session),
    });

    if (!result.success) {
      if (result.error === "MFA_PURPOSE_NOT_ALLOWED") return fail(res, 403, result.error, "Challenge purpose is not allowed for this session");
      if (result.error === "MFA_CODE_INVALID") return fail(res, 403, "MFA_CODE_INVALID", "Mã xác thực TOTP không chính xác");
      if (result.error === "MFA_CHALLENGE_EXPIRED") return fail(res, 403, "MFA_CHALLENGE_EXPIRED", "Yêu cầu xác thực đã hết hạn");
      if (result.error === "MFA_RATE_LIMITED") return fail(res, 429, "MFA_RATE_LIMITED", "Đã vượt quá số lần thử cho phép. Vui lòng thử lại sau.");
      if (result.error === "MFA_CHALLENGE_NOT_FOUND") return fail(res, 404, "MFA_CHALLENGE_NOT_FOUND", "MFA challenge not found");
      if (result.error === "MFA_SESSION_MISMATCH") return fail(res, 403, "MFA_SESSION_MISMATCH", "MFA challenge belongs to another session");
      if (result.error === "MFA_CHALLENGE_USED") return fail(res, 409, "MFA_CHALLENGE_USED", "MFA challenge already verified");
      return fail(res, 400, "MFA_VERIFY_FAILED", "MFA verification failed");
    }

    let sessionMeta: Record<string, unknown> | null = null;
    if (sessions && sessionId) {
      if (result.purpose === "STAFF_ADMIN_LOGIN" ||
        (result.purpose === "ENROLL_TOTP" && session.role === "DOCTOR" && session.status === "PENDING_MFA")) {
        const updated = await sessions.activateMfaLogin(sessionId);
        if (updated) sessionMeta = formatSessionMetadata(updated);
      } else if (result.purpose === "UNLOCK_SESSION") {
        const updated = await sessions.unlockSession(sessionId);
        if (updated) sessionMeta = formatSessionMetadata(updated);
      } else {
        const current = await sessions.getSession(sessionId);
        if (current) sessionMeta = formatSessionMetadata(current);
      }
    }

    return res.json(ok({
      purpose: result.purpose,
      verifiedAt: new Date().toISOString(),
      ...(sessionMeta ? { session: sessionMeta } : {}),
      ...(result.proofId ? {
        authorization: {
          proofId: result.proofId,
          proof_token: result.proofId,
          purpose: result.purpose,
          expiresAt: result.expiresAt,
          context: result.context,
        },
      } : {}),
    }));
  });

  return router;
}
