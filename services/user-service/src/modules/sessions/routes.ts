import express from "express";
import type { SessionService } from "../../session-service.js";
import type { SessionRecord } from "../../repository.js";
import { evaluateSessionStatus, formatSessionMetadata } from "../../session-service.js";
import { success as ok, fail } from "../../http/responses.js";
import type { ResolveActor } from "../auth/resolve-actor.js";

export function createSessionsRouter(resolveActor: ResolveActor, sessions: Pick<SessionService, "getSession" | "listActiveSessions" | "recordActivity" | "revokeSession"> | null) {
  const router = express.Router();
  // GET /api/v1/auth/session
  router.get("/session", async (req, res) => {
    const actor = await resolveActor(req);
    if (!actor) return fail(res, 401, "AUTH_REQUIRED", "Valid authentication required");
    if (!sessions) return fail(res, 503, "SESSION_SERVICE_UNAVAILABLE", "Session service is unavailable");

    const headerSessionId = (req.header("x-session-id") ?? (req.query?.sessionId as string | undefined));
    let currentSession: SessionRecord | null = null;
    if (headerSessionId) {
      currentSession = await sessions.getSession(headerSessionId);
      if (currentSession && currentSession.userId !== actor.profile.id) {
        currentSession = null;
      }
    }

    if (!currentSession) {
      const activeSessions = await sessions.listActiveSessions(actor.profile.id);
      if (activeSessions.length === 0) return fail(res, 404, "SESSION_NOT_FOUND", "No active session found");
      currentSession = await sessions.getSession(activeSessions[0].sessionId);
    }
    if (!currentSession) return fail(res, 404, "SESSION_NOT_FOUND", "No active session found");

    return res.json(ok(formatSessionMetadata(currentSession)));
  });

  // POST /api/v1/auth/session/activity & POST /api/v1/auth/activity
  const handleActivity: express.RequestHandler = async (req, res) => {
    const actor = await resolveActor(req);
    if (!actor) return fail(res, 401, "AUTH_REQUIRED", "Valid authentication required");
    if (!sessions) return fail(res, 503, "SESSION_SERVICE_UNAVAILABLE", "Session service is unavailable");

    const targetSessionId = (req.header("x-session-id") ?? req.body?.sessionId) as string | undefined;
    let session: SessionRecord | null = null;
    if (targetSessionId) {
      session = await sessions.getSession(targetSessionId);
      if (session && session.userId !== actor.profile.id) {
        session = null;
      }
    }

    if (!session) {
      const activeList = await sessions.listActiveSessions(actor.profile.id);
      if (activeList.length === 0) return fail(res, 404, "SESSION_NOT_FOUND", "No active session found");
      session = await sessions.getSession(activeList[0].sessionId);
      if (!session) return fail(res, 404, "SESSION_NOT_FOUND", "No active session found");
    }

    const state = evaluateSessionStatus(session);
    if (state === "LOCKED") return fail(res, 403, "AUTH_SESSION_LOCKED", "Phiên đăng nhập đang bị khóa do không hoạt động");
    if (state === "EXPIRED") {
      const code = session.role === "PATIENT" || session.role === "DOCTOR"
        ? "AUTH_SESSION_IDLE_EXPIRED"
        : "AUTH_SESSION_EXPIRED";
      return fail(res, 401, code, "Phiên đăng nhập đã hết hạn");
    }
    if (state === "REVOKED") return fail(res, 401, "AUTH_SESSION_REVOKED", "Phiên đăng nhập đã bị thu hồi");

    const touched = await sessions.recordActivity(session.id);
    if (!touched) {
      return fail(res, 401, "AUTH_SESSION_IDLE_EXPIRED", "Phiên đăng nhập đã hết hạn");
    }

    return res.json(ok(formatSessionMetadata(touched)));
  };

  router.post("/session/activity", handleActivity);
  router.post("/activity", handleActivity);

  // GET /api/v1/auth/sessions
  router.get("/sessions", async (req, res) => {
    const actor = await resolveActor(req);
    if (!actor) return fail(res, 401, "AUTH_REQUIRED", "Valid authentication required");
    if (!sessions) return fail(res, 503, "SESSION_SERVICE_UNAVAILABLE", "Session service is unavailable");

    const items = await sessions.listActiveSessions(actor.profile.id);
    return res.json(ok({ items, page: 1, limit: items.length, total: items.length }));
  });

  // DELETE /api/v1/auth/sessions/:sessionId
  router.delete("/sessions/:sessionId", async (req, res) => {
    const actor = await resolveActor(req);
    if (!actor) return fail(res, 401, "AUTH_REQUIRED", "Valid authentication required");
    if (!sessions) return fail(res, 503, "SESSION_SERVICE_UNAVAILABLE", "Session service is unavailable");

    const sessionId = req.params.sessionId;
    const session = await sessions.getSession(sessionId);
    if (!session || session.userId !== actor.profile.id) {
      return fail(res, 404, "SESSION_NOT_FOUND", "Session not found or outside user ownership");
    }

    await sessions.revokeSession(sessionId);
    return res.json(ok({ sessionId, revoked: true }));
  });

  return router;
}
