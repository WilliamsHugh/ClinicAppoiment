import { Router } from "express";
import type { SessionService } from "../../session-service.js";
import type { InvalidationPayload } from "../../types/invalidation-payload.js";
import { requireInternalCaller, type InternalCredentials } from "../../middleware/internal-caller.js";
import { success, error } from "../../http/responses.js";

export function createInternalSessionsRouter(
  sessionService: Pick<SessionService, "revokeAllUserSessions" | "revokeSession">,
  internalCredentials: InternalCredentials,
) {
  const router = Router();
  router.post("/internal/v1/auth/invalidate",
    requireInternalCaller(["gateway"], internalCredentials),
    async (req, res) => {
      const payload = req.body as InvalidationPayload;
      if (!payload || !payload.userId || !payload.scope) {
        return res.status(400).json(error("VALIDATION_ERROR", "Invalid invalidation payload"));
      }
      if (payload.scope === "ALL" || payload.scope === "ACCOUNT") {
        await sessionService.revokeAllUserSessions(payload.userId);
      } else if (payload.sessionId) {
        await sessionService.revokeSession(payload.sessionId);
      }
      return res.json(success({ processed: true, payload }));
    });

  return router;
}
