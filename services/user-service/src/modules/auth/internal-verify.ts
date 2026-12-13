import type express from "express";
import type { UserRepository } from "../../repository.js";
import type { SessionService } from "../../session-service.js";
import { providerSessionId, type AuthProvider } from "./provider.js";
import { success as ok, fail } from "../../http/responses.js";

export function createInternalVerifyHandler(
  provider: AuthProvider | null,
  repository: Pick<UserRepository, "findUserByAuthId" | "findSessionByProviderId">,
  sessions: Pick<SessionService, "buildVerifyResponse"> | null,
  clinicalOnly = false,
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

      const providerId = providerSessionId(accessToken);
      const session = providerId && sessions
        ? await repository.findSessionByProviderId(profile.id, providerId)
        : null;
      if (!session || !sessions || session.role !== profile.role) {
        return fail(res, 401, "AUTH_TOKEN_INVALID", "Token is not bound to an application session");
      }
      const verified = sessions.buildVerifyResponse(profile, session);
      if (clinicalOnly && (verified.role !== "DOCTOR" || verified.status !== "ACTIVE" ||
        verified.accountStatus !== "ACTIVE" || !verified.mfaVerifiedAt)) {
        return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "An MFA-verified doctor session is required");
      }
      return res.json(ok(verified));
    } catch {
      return fail(res, 503, "AUTH_SERVICE_UNAVAILABLE", "Authentication service is unavailable");
    }
  };
}
