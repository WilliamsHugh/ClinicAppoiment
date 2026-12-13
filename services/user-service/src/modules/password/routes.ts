import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { UserRepository } from "../../repository.js";
import { hashToken, type SessionService } from "../../session-service.js";
import type { MfaService } from "../../mfa-service.js";
import { fail, success } from "../../http/responses.js";
import type { AuthProvider } from "../auth/provider.js";
import { AuthProviderError, providerSessionId } from "../auth/provider.js";
import { authFailure } from "../auth/helpers.js";

const password = z.string().min(8).max(128);
const forgot = z.object({ email: z.string().email().max(254) }).strict();
const exchange = z.object({ tokenHash: z.string().min(1).max(512) }).strict();
const reset = z.object({ recoveryContextId: z.string().regex(/^[A-Za-z0-9_-]{43}$/), newPassword: password }).strict();
const change = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: password,
  verificationProofId: z.string().uuid().optional(),
}).strict();

function seal(credential: string, key: Buffer, contextHash: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce).setAAD(Buffer.from(contextHash));
  const ciphertext = Buffer.concat([cipher.update(credential, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

function open(envelope: string, key: Buffer, contextHash: string) {
  const data = Buffer.from(envelope, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(contextHash));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}

export function createPasswordRouter(
  provider: AuthProvider | null,
  repository: Pick<UserRepository, "findUserByAuthId" | "findUserById" | "createRecoveryContext" | "takeRecoveryContext">,
  sessions: Pick<SessionService, "getSession" | "revokeAllUserSessions">,
  mfa: Pick<MfaService, "verifyProof" | "consumeProof">,
  config: { redirectTo?: string; contextKey?: string } = {},
) {
  const router = Router();
  const redirect = z.url({ protocol: /^https?$/ }).safeParse(config.redirectTo);
  const key = config.contextKey && /^[a-f0-9]{64}$/i.test(config.contextKey)
    ? Buffer.from(config.contextKey, "hex") : null;

  router.post("/password/forgot", async (req, res) => {
    const input = forgot.safeParse(req.body);
    if (!input.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid email");
    if (!provider?.requestPasswordRecovery || !redirect.success || !key) {
      return fail(res, 503, "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED", "Password recovery is unavailable");
    }
    try {
      await provider.requestPasswordRecovery(input.data.email, redirect.data);
      return res.json(success({ accepted: true }));
    } catch (error) {
      return authFailure(res, error);
    }
  });

  router.post("/password/recovery/exchange", async (req, res) => {
    const input = exchange.safeParse(req.body);
    if (!input.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid recovery token");
    if (!provider?.exchangePasswordRecovery || !key) {
      return fail(res, 503, "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED", "Password recovery is unavailable");
    }
    try {
      const tokens = await provider.exchangePasswordRecovery(input.data.tokenHash);
      const user = await repository.findUserByAuthId(tokens.authUserId);
      if (user?.status !== "ACTIVE") return fail(res, 400, "AUTH_RECOVERY_INVALID", "Invalid recovery token");
      const recoveryContextId = randomBytes(32).toString("base64url");
      const contextHash = hashToken(recoveryContextId);
      await repository.createRecoveryContext(contextHash, user.id, seal(tokens.accessToken, key, contextHash));
      return res.json(success({ recoveryContextId, expiresIn: 300 }));
    } catch (error) {
      if (error instanceof AuthProviderError && error.status && error.status < 500 && error.status !== 429) {
        return fail(res, 400, "AUTH_RECOVERY_INVALID", "Invalid or expired recovery token");
      }
      return authFailure(res, error);
    }
  });

  router.post("/password/reset", async (req, res) => {
    const input = reset.safeParse(req.body);
    if (!input.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid password reset request");
    if (!provider?.updatePassword || !key) {
      return fail(res, 503, "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED", "Password recovery is unavailable");
    }
    const contextHash = hashToken(input.data.recoveryContextId);
    const context = await repository.takeRecoveryContext(contextHash);
    const user = context ? await repository.findUserById(context.userId) : null;
    if (!context || user?.status !== "ACTIVE") return fail(res, 400, "AUTH_RECOVERY_INVALID", "Invalid or expired recovery context");
    try {
      await provider.updatePassword(open(context.credential, key, contextHash), input.data.newPassword);
      await sessions.revokeAllUserSessions(user.id);
      res.setHeader("X-Clinic-Invalidate-User", user.id);
      return res.json(success(null));
    } catch (error) {
      if (error instanceof AuthProviderError && error.status && error.status < 500 && error.status !== 429) {
        return fail(res, 400, "AUTH_PASSWORD_UPDATE_FAILED", "Password update rejected. Request a new recovery link.");
      }
      return authFailure(res, error);
    }
  });

  router.post("/password/change", async (req, res) => {
    const input = change.safeParse(req.body);
    if (!input.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid password change request");
    if (!provider?.updatePassword) return fail(res, 503, "AUTH_NOT_CONFIGURED", "Authentication is unavailable");
    const sessionId = req.header("x-session-id");
    const userId = req.header("x-user-id");
    const token = req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    const session = sessionId ? await sessions.getSession(sessionId) : null;
    const user = userId ? await repository.findUserById(userId) : null;
    if (!token || !session || user?.status !== "ACTIVE" || session.userId !== user.id ||
      session.status !== "ACTIVE" || session.role !== user.role || !session.providerSessionId ||
      session.providerSessionId !== providerSessionId(token)) {
      return fail(res, 401, "AUTH_SESSION_INVALID", "An active session is required");
    }
    try {
      const credential = await provider.signIn(user.email, input.data.currentPassword);
      if (credential.authUserId !== user.supabaseAuthUserId) {
        return fail(res, 401, "AUTH_INVALID_CREDENTIALS", "Current password is invalid");
      }
      if (user.role === "STAFF" || user.role === "ADMIN" || user.role === "DOCTOR") {
        const proofId = input.data.verificationProofId;
        if (!proofId || !(await mfa.verifyProof({
          proofId, purpose: "AUTHORIZE_SENSITIVE_OPERATION", actorUserId: user.id, sessionId: session.id,
          context: { operation: "CHANGE_PASSWORD", targetUserId: user.id },
        })).valid || !await mfa.consumeProof(proofId, "user-service")) {
          return fail(res, 403, "STEP_UP_MFA_REQUIRED", "A current password change proof is required");
        }
      }
      await provider.updatePassword(credential.accessToken, input.data.newPassword);
      await sessions.revokeAllUserSessions(user.id);
      res.setHeader("X-Clinic-Invalidate-User", user.id);
      return res.json(success(null));
    } catch (error) {
      if (error instanceof AuthProviderError && error.message === "AUTH_PASSWORD_UPDATE_FAILED" &&
        error.status && error.status < 500 && error.status !== 429) {
        return fail(res, 400, "AUTH_PASSWORD_UPDATE_FAILED", "Password update rejected");
      }
      return authFailure(res, error);
    }
  });
  return router;
}
