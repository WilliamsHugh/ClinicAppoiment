import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { UserProfile, UserRepository } from "../../repository.js";
import { hashToken, type SessionService } from "../../session-service.js";
import type { MfaService } from "../../mfa-service.js";
import { fail, success } from "../../http/responses.js";
import type { AuthProvider } from "../auth/provider.js";
import { AuthProviderError, providerSessionId } from "../auth/provider.js";
import { authFailure } from "../auth/helpers.js";

const password = z.string().min(8).max(128);
const email = z.string().trim().email().max(254).toLowerCase();
const forgot = z.object({ email, otp: z.string().regex(/^[0-9]{6}$/).optional() }).strict();
const exchange = z.object({ tokenHash: z.string().min(1).max(512) }).strict();
const requestId = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const reset = z.object({ recoveryContextId: requestId, newPassword: password, recoveryRequestId: requestId.optional() }).strict();
const otpReset = z.object({
  email,
  temporaryPassword: z.string().regex(/^[0-9]{6,10}$/),
  newPassword: password,
  confirmPassword: password,
  recoveryRequestId: requestId.optional(),
}).strict();
const change = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: password,
  verificationProofId: z.string().uuid().optional(),
}).strict();

export type PasswordRecoveryConfig = { mode?: string; redirectTo?: string; contextKey?: string };

// Supplement the Gateway IP limiter and Supabase Auth quotas. Count attempts
// before contacting Auth, including concurrent requests for the same address.
function emailLimit(windowMs: number, limit: number, skipFailedRequests = false) {
  return rateLimit({
    windowMs, limit, skipFailedRequests, standardHeaders: false, legacyHeaders: false,
    skip: req => !email.safeParse(req.body?.email).success,
    keyGenerator: req => hashToken((req.body.otp === undefined ? "email:" : "totp:") + email.parse(req.body.email)),
    handler: (_req, res) => fail(res, 429, "AUTH_RATE_LIMITED", "Too many recovery attempts. Try again later."),
  });
}

// Use a separate namespace from link tokens. Changing email, role or
// Supabase identity invalidates the short-lived approval.
function approvalHash(user: UserProfile, id: string) {
  return hashToken(JSON.stringify(["recovery-totp", user.id, user.supabaseAuthUserId, user.role, user.email, id]));
}

function recoveryFailure(res: Response, error: unknown) {
  if (error instanceof AuthProviderError && error.status === 429) {
    return fail(res, 429, "AUTH_RATE_LIMITED", "Too many recovery attempts. Try again later.");
  }
  if (error instanceof AuthProviderError && error.status && error.status >= 400 && error.status < 500) {
    if (error.message === "AUTH_RECOVERY_INVALID") {
      return fail(res, 400, "AUTH_RECOVERY_INVALID", "Invalid or expired recovery credential");
    }
    if (error.message === "AUTH_PASSWORD_UPDATE_FAILED") {
      return fail(res, 400, "AUTH_PASSWORD_UPDATE_FAILED", "Password update rejected. Request a new recovery email.");
    }
  }
  return fail(res, 503, "AUTH_SERVICE_UNAVAILABLE", "Password recovery is temporarily unavailable");
}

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
  repository: Pick<UserRepository, "findUserByAuthId" | "findUserById" | "findUserByEmail" | "createRecoveryContext" | "takeRecoveryContext">,
  sessions: Pick<SessionService, "getSession" | "revokeAllUserSessions">,
  mfa: Pick<MfaService, "verifyProof" | "consumeProof" | "verifyRecoveryTotp">,
  config: PasswordRecoveryConfig = {},
) {
  const router = Router();
  const otpMode = config.mode === "email_otp";
  const linkMode = !config.mode || config.mode === "link";
  const redirect = z.url({ protocol: /^https?$/ }).safeParse(config.redirectTo);
  const key = linkMode && config.contextKey && /^[a-f0-9]{64}$/i.test(config.contextKey)
    ? Buffer.from(config.contextKey, "hex") : null;

  router.post("/password/forgot", emailLimit(5 * 60_000, 5), emailLimit(60_000, 1, true));
  if (otpMode) router.post("/password/reset", emailLimit(5 * 60_000, 5));

  router.post("/password/forgot", async (req, res) => {
    const input = forgot.safeParse(req.body);
    if (!input.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid recovery request");
    const ready = otpMode ? provider?.verifyRecoveryCode : redirect.success && key;
    if (!provider?.requestPasswordRecovery || !ready) {
      return fail(res, 503, "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED", "Password recovery is unavailable");
    }
    const { email, otp } = input.data;
    const accepted = { accepted: true, mode: otpMode ? "email_otp" : "link" };
    res.setHeader("Cache-Control", "no-store");
    try {
      const user = await repository.findUserByEmail(email);
      if (otp) {
        if (user?.status !== "ACTIVE" || user.role === "PATIENT" || !await mfa.verifyRecoveryTotp(user.id, otp)) {
          return fail(res, 403, "MFA_CODE_INVALID", "Check your email and authenticator code");
        }
      } else if (user?.status !== "ACTIVE" || user.role !== "PATIENT") {
        // An email-only request must not reveal or trigger mail for a staff account.
        return res.json(success(accepted));
      }
      const recoveryRequestId = otp ? randomBytes(32).toString("base64url") : undefined;
      if (recoveryRequestId) {
        await repository.createRecoveryContext(approvalHash(user, recoveryRequestId), user.id, "TOTP_VERIFIED");
      }
      if (otpMode) await provider.requestPasswordRecovery(email);
      else await provider.requestPasswordRecovery(email, redirect.data);
      return res.json(success({ ...accepted, recoveryRequestId }));
    } catch (error) {
      // Do not distinguish unknown accounts or per-address delivery cooldowns.
      if (!otp && error instanceof AuthProviderError &&
        (error.providerCode === "user_not_found" || error.providerCode === "over_email_send_rate_limit")) {
        return res.json(success(accepted));
      }
      return recoveryFailure(res, error);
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

  async function finishReset(res: Response, user: UserProfile, credential: string, newPassword: string, recoveryRequestId?: string) {
    if (!provider?.updatePassword) {
      return fail(res, 503, "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED", "Password recovery is unavailable");
    }
    if (user.role !== "PATIENT") {
      const approval = recoveryRequestId && await repository.takeRecoveryContext(approvalHash(user, recoveryRequestId));
      if (!approval || approval.userId !== user.id || approval.credential !== "TOTP_VERIFIED") {
        return fail(res, 403, "STEP_UP_MFA_REQUIRED", "Verify your authenticator before requesting another email");
      }
    }
    await provider.updatePassword(credential, newPassword);
    res.setHeader("X-Clinic-Invalidate-User", user.id);
    await sessions.revokeAllUserSessions(user.id);
    return res.json(success(null));
  }

  router.post("/password/reset", async (req, res) => {
    if (otpMode) {
      const input = otpReset.safeParse(req.body);
      if (!input.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid password reset request");
      const { email, temporaryPassword, newPassword, confirmPassword } = input.data;
      if (newPassword !== confirmPassword) {
        return fail(res, 400, "PASSWORD_CONFIRMATION_MISMATCH", "Passwords do not match");
      }
      if (newPassword === temporaryPassword) {
        return fail(res, 400, "VALIDATION_ERROR", "Choose a password different from the recovery code");
      }
      if (!provider?.verifyRecoveryCode || !provider.updatePassword) {
        return fail(res, 503, "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED", "Password recovery is unavailable");
      }
      try {
        const verified = await provider.verifyRecoveryCode(email, temporaryPassword);
        const user = await repository.findUserByAuthId(verified.authUserId);
        if (user?.status !== "ACTIVE" || user.email.toLowerCase() !== email) {
          return fail(res, 400, "AUTH_RECOVERY_INVALID", "Invalid or expired recovery credential");
        }
        return await finishReset(res, user, verified.accessToken, newPassword, input.data.recoveryRequestId);
      } catch (error) {
        return recoveryFailure(res, error);
      }
    }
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
      return await finishReset(res, user, open(context.credential, key, contextHash), input.data.newPassword, input.data.recoveryRequestId);
    } catch (error) {
      return recoveryFailure(res, error);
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
