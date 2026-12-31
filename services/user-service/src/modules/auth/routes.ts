import type { SampleLogin } from "./sample-login.js";
import express from "express";
import type { SessionService } from "../../session-service.js";
import type { SessionRecord } from "../../repository.js";
import { evaluateSessionStatus, formatSessionMetadata } from "../../session-service.js";
import { success as ok, fail } from "../../http/responses.js";
import { z } from "zod";
import type { UserRepository } from "../../repository.js";
import { providerSessionId, type AuthProvider } from "./provider.js";
import { profileWithRetry, sessionPayload, authFailure } from "./helpers.js";

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(6).max(128) }).strict();
const registerSchema = loginSchema.extend({ fullName: z.string().trim().min(2).max(120) }).strict();
const refreshSchema = z.object({ refreshToken: z.string().min(1) }).strict();
const logoutSchema = z.object({
  refreshToken: z.string().min(1).optional(),
  scope: z.enum(["current", "all"]).optional(),
}).strict();

export function createAuthenticationRouter(provider: AuthProvider | null, repository: Pick<UserRepository, "findUserByAuthId" | "createUser">,
  sessions: Pick<SessionService, "createSessionForUser" | "getSessionByRefreshToken" | "rotateRefreshToken" | "revokeAllUserSessions" | "revokeSession" | "getSession"> | null, sampleLogin?: SampleLogin) {
  const router = express.Router();
  // POST /api/v1/auth/login
  router.post("/login", async (req, res) => {
    if (!provider) return fail(res, 503, "AUTH_NOT_CONFIGURED", "Authentication is not configured");
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid request body", parsed.error.issues);
    try {
      const tokens = await provider.signIn(parsed.data.email, parsed.data.password);
      const profile = await profileWithRetry(repository, tokens.authUserId);
      if (!profile) return fail(res, 403, "USER_PROFILE_NOT_FOUND", "No application profile is linked to this account");
      if (profile.status === "LOCKED") return fail(res, 403, "ACCOUNT_LOCKED", "Tài khoản của bạn đã bị khóa");
      if (profile.status !== "ACTIVE") return fail(res, 403, "ACCOUNT_INACTIVE", "User account is not active");

      let sessionRecord: SessionRecord | null = null;
      if (sessions) {
        if (!tokens.providerSessionId) return fail(res, 503, "AUTH_SESSION_UNAVAILABLE", "Missing provider session");
        sessionRecord = await sessions.createSessionForUser(
          profile.id,
          profile.role,
          tokens.refreshToken,
          req.header("user-agent"),
          undefined,
          tokens.providerSessionId,
        );
        if (sampleLogin) sessionRecord = await sampleLogin.complete(profile, sessionRecord);
      }

      return res.json(ok(sessionPayload(tokens, profile, sessionRecord)));
    } catch (error) {
      return authFailure(res, error);
    }
  });

  // POST /api/v1/auth/register
  router.post("/register", async (req, res) => {
    if (!provider) return fail(res, 503, "AUTH_NOT_CONFIGURED", "Authentication is not configured");
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid request body", parsed.error.issues);
    try {
      const result = await provider.signUp(parsed.data.fullName, parsed.data.email, parsed.data.password);
      if (!result.tokens) return res.status(201).json(ok({ requiresEmailConfirmation: true }));
      let profile = await profileWithRetry(repository, result.authUserId);
      if (!profile && typeof repository.createUser === "function") {
        try {
          profile = await repository.createUser({
            supabaseAuthUserId: result.authUserId,
            email: parsed.data.email,
            fullName: parsed.data.fullName,
            role: "PATIENT",
            status: "ACTIVE",
          });
        } catch {
          profile = await repository.findUserByAuthId(result.authUserId);
        }
      }
      if (!profile) return fail(res, 503, "USER_PROFILE_PROVISIONING_PENDING", "User profile is still being provisioned");

      let sessionRecord: SessionRecord | null = null;
      if (sessions && result.tokens) {
        if (!result.tokens.providerSessionId) return fail(res, 503, "AUTH_SESSION_UNAVAILABLE", "Missing provider session");
        sessionRecord = await sessions.createSessionForUser(
          profile.id,
          profile.role,
          result.tokens.refreshToken,
          req.header("user-agent"),
          undefined,
          result.tokens.providerSessionId,
        );
      }

      return res.status(201).json(ok({
        ...sessionPayload(result.tokens, profile, sessionRecord),
        requiresEmailConfirmation: false,
      }));
    } catch (error) {
      return authFailure(res, error);
    }
  });

  // POST /api/v1/auth/refresh
  router.post("/refresh", async (req, res) => {
    if (!provider) return fail(res, 503, "AUTH_NOT_CONFIGURED", "Authentication is not configured");
    const parsed = refreshSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid request body", parsed.error.issues);
    try {
      let existingSession: SessionRecord | null = null;
      if (sessions) {
        existingSession = await sessions.getSessionByRefreshToken(parsed.data.refreshToken);
        if (!existingSession?.providerSessionId) return fail(res, 401, "AUTH_REFRESH_INVALID", "Sign in again to renew this session");
        if (existingSession) {
          const evaluated = evaluateSessionStatus(existingSession);
          if (evaluated === "EXPIRED") {
            const code = existingSession.role === "PATIENT" || existingSession.role === "DOCTOR"
              ? "AUTH_SESSION_IDLE_EXPIRED"
              : "AUTH_SESSION_EXPIRED";
            return fail(res, 401, code, "Phiên đăng nhập đã hết hạn");
          }
          if (evaluated === "REVOKED") {
            return fail(res, 401, "AUTH_SESSION_REVOKED", "Phiên đăng nhập đã bị thu hồi");
          }
        }
      }

      const tokens = await provider.refresh(parsed.data.refreshToken);
      const profile = await profileWithRetry(repository, tokens.authUserId);
      if (!profile) return fail(res, 403, "USER_PROFILE_NOT_FOUND", "No application profile is linked to this account");
      if (profile.status === "LOCKED") return fail(res, 403, "ACCOUNT_LOCKED", "Tài khoản của bạn đã bị khóa");
      if (profile.status !== "ACTIVE") return fail(res, 403, "ACCOUNT_INACTIVE", "User account is not active");

      let sessionRecord = existingSession;
      if (sessions && existingSession) {
        if (existingSession.userId !== profile.id || existingSession.role !== profile.role ||
          existingSession.providerSessionId !== tokens.providerSessionId) {
          return fail(res, 401, "AUTH_REFRESH_INVALID", "Provider session mismatch");
        }
        const rotated = await sessions.rotateRefreshToken(
          existingSession.id,
          parsed.data.refreshToken,
          tokens.refreshToken,
        );
        if (!rotated) return fail(res, 401, "AUTH_REFRESH_INVALID", "Refresh token already rotated");
        sessionRecord = rotated;
      }

      return res.json(ok(sessionPayload(tokens, profile, sessionRecord)));
    } catch (error) {
      return authFailure(res, error);
    }
  });

  // POST /api/v1/auth/logout
  router.post("/logout", async (req, res) => {
    if (!provider) return fail(res, 503, "AUTH_NOT_CONFIGURED", "Authentication is not configured");
    const accessToken = req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    const parsed = logoutSchema.safeParse(req.body ?? {});
    const scope = z.enum(["current", "all"]).safeParse(req.query.scope ?? (parsed.success ? parsed.data.scope : undefined) ?? "current");
    if (!parsed.success || !scope.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid logout request");

    try {
      const refreshToken = parsed.data.refreshToken;
      if (sessions) {
        const sessionId = req.header("x-session-id");
        const userId = req.header("x-user-id");
        const current = sessionId && userId ? await sessions.getSession(sessionId) : null;
        if (!current || current.userId !== userId || !accessToken || !current.providerSessionId ||
          current.providerSessionId !== providerSessionId(accessToken)) {
          return fail(res, 401, "AUTH_SESSION_INVALID", "A verified application session is required");
        }
        if (refreshToken && (await sessions.getSessionByRefreshToken(refreshToken))?.id !== current.id) {
          return fail(res, 401, "AUTH_SESSION_INVALID", "Refresh token belongs to another session");
        }
        if (scope.data === "all") {
          await sessions.revokeAllUserSessions(current.userId);
          res.setHeader("X-Clinic-Invalidate-User", current.userId);
        } else {
          await sessions.revokeSession(current.id);
          res.setHeader("X-Clinic-Invalidate-Session", current.id);
        }
      }
      if (accessToken) {
        await provider.signOut(accessToken, refreshToken, scope.data === "all" ? "global" : "local");
      }
      return res.json(ok(null));
    } catch (error) {
      return authFailure(res, error);
    }
  });

  return router;
}
