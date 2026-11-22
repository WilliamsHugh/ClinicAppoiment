import express from "express";
import type { SessionService } from "../../session-service.js";
import type { SessionRecord } from "../../repository.js";
import { evaluateSessionStatus, formatSessionMetadata } from "../../session-service.js";
import { success as ok, fail } from "../../http/responses.js";
import { z } from "zod";
import type { UserRepository } from "../../repository.js";
import type { AuthProvider } from "./provider.js";
import { profileWithRetry, sessionPayload, authFailure } from "./helpers.js";

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(6).max(128) }).strict();
const registerSchema = loginSchema.extend({ fullName: z.string().trim().min(2).max(120) }).strict();
const refreshSchema = z.object({ refreshToken: z.string().min(1) }).strict();
const logoutSchema = z.object({
  refreshToken: z.string().min(1).optional(),
  scope: z.enum(["current", "all"]).optional(),
}).strict();

export function createAuthenticationRouter(provider: AuthProvider | null, repository: Pick<UserRepository, "findUserByAuthId" | "createUser">,
  sessions: Pick<SessionService, "createSessionForUser" | "getSessionByRefreshToken" | "rotateRefreshToken" | "revokeAllUserSessions" | "revokeSession" | "getSession"> | null) {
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
        sessionRecord = await sessions.createSessionForUser(
          profile.id,
          profile.role,
          tokens.refreshToken,
          req.header("user-agent"),
        );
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
        sessionRecord = await sessions.createSessionForUser(
          profile.id,
          profile.role,
          result.tokens.refreshToken,
          req.header("user-agent"),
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
        const rotated = await sessions.rotateRefreshToken(
          existingSession.id,
          parsed.data.refreshToken,
          tokens.refreshToken,
        );
        if (rotated) sessionRecord = rotated;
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
    const refreshToken = parsed.success ? parsed.data.refreshToken : undefined;
    const scope = (req.query.scope as string) ?? (parsed.success ? parsed.data.scope : undefined) ?? "current";

    if (!accessToken && !refreshToken) {
      return fail(res, 400, "VALIDATION_ERROR", "Access token or refresh token is required for logout");
    }

    try {
      if (sessions) {
        if (scope === "all" && accessToken) {
          const authUserId = await provider.verify(accessToken);
          if (authUserId) {
            const profile = await repository.findUserByAuthId(authUserId);
            if (profile) {
              await sessions.revokeAllUserSessions(profile.id);
            }
          }
        } else if (refreshToken) {
          const current = await sessions.getSessionByRefreshToken(refreshToken);
          if (current) {
            await sessions.revokeSession(current.id);
          }
        } else {
          const targetSessionId = (req.header("x-session-id") ?? req.body?.sessionId) as string | undefined;
          if (targetSessionId) {
            const current = await sessions.getSession(targetSessionId);
            if (current && (!accessToken || (await provider.verify(accessToken)) === current.userId)) {
              await sessions.revokeSession(current.id);
            }
          }
        }
      }

      if (accessToken && refreshToken) {
        await provider.signOut(accessToken, refreshToken);
      }
      return res.json(ok(null));
    } catch (error) {
      return authFailure(res, error);
    }
  });

  // Password endpoints (Section 10.3)
  router.post("/password/forgot", (_req, res) => {
    return fail(
      res,
      503,
      "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED",
      "Chức năng khôi phục mật khẩu qua email chưa được cấu hình nhà cung cấp SMTP",
    );
  });

  router.post("/password/recovery/exchange", (_req, res) => {
    return fail(
      res,
      503,
      "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED",
      "Dịch vụ khôi phục mật khẩu chưa sẵn sàng",
    );
  });

  router.post("/password/reset", (_req, res) => {
    return fail(
      res,
      503,
      "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED",
      "Dịch vụ đặt lại mật khẩu chưa sẵn sàng",
    );
  });

  router.post("/password/change", (_req, res) => {
    return fail(
      res,
      503,
      "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED",
      "Dịch vụ đổi mật khẩu chưa sẵn sàng",
    );
  });

  return router;
}
