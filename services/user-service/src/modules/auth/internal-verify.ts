import type express from "express";
import type { UserRepository } from "../../repository.js";
import type { SessionService } from "../../session-service.js";
import type { AuthProvider } from "./provider.js";
import { success as ok, fail } from "../../http/responses.js";

export function createInternalVerifyHandler(
  provider: AuthProvider | null,
  repository: Pick<UserRepository, "findUserByAuthId" | "listActiveSessions">,
  sessions: Pick<SessionService, "buildVerifyResponse"> | null,
): express.RequestHandler {
  return async (req, res) => {
    if (!provider) return fail(res, 503, "AUTH_NOT_CONFIGURED", "Authentication is not configured");
    const accessToken = req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) return fail(res, 401, "AUTH_TOKEN_MISSING", "Access token is required");
    try {
      const authUserId = await provider.verify(accessToken);
      if (!authUserId) return fail(res, 401, "AUTH_TOKEN_INVALID", "Access token is invalid or expired");
      const profile = await repository.findUserByAuthId(authUserId);
      if (!profile) return fail(res, 404, "USER_PROFILE_NOT_FOUND", "No application profile is linked to this account");

      if (sessions && typeof repository.listActiveSessions === "function") {
        const activeSessions = await repository.listActiveSessions(profile.id);
        const session = activeSessions[0];
        if (session) {
          const verifyData = sessions.buildVerifyResponse(profile, session);
          return res.json(ok(verifyData));
        }
      }

      return res.json(ok({ id: profile.id, authUserId, role: profile.role, status: profile.status }));
    } catch {
      return fail(res, 503, "AUTH_SERVICE_UNAVAILABLE", "Authentication service is unavailable");
    }
  };
}
