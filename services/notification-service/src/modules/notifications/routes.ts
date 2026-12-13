import { Router } from "express";
import type { NotificationRepository } from "../../repository.js";
import { actor } from "../../middleware/guards.js";
import { fail } from "../../middleware/errors.js";
import { ok } from "../../responses.js";
import { paging, readAllSchema } from "./schemas.js";

export function createNotificationRouter(
  repository: Pick<NotificationRepository, "countUnread" | "findAll" | "findById" | "markAllRead" | "markRead">
) {
  const router = Router();
  router.get("/api/v1/notifications/unread-count", async (req, res, next) => {
    const userId = actor(req);
    if (!userId) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    try {
      const unreadCount = await repository.countUnread(userId);
      return res.json(ok({ unreadCount }));
    } catch (error) {
      next(error);
    }
  });


  router.patch("/api/v1/notifications/read-all", async (req, res, next) => {
    const userId = actor(req);
    if (!userId) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    const parsed = readAllSchema.safeParse(req.body ?? {});
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid readBefore timestamp");
    const serverNow = new Date();
    let readBeforeDate = serverNow;
    if (parsed.data?.readBefore) {
      const parsedDate = new Date(parsed.data.readBefore);
      if (isNaN(parsedDate.getTime()) || parsedDate.getTime() > serverNow.getTime()) {
        return fail(res, 400, "VALIDATION_ERROR", "readBefore cannot be in the future");
      }
      readBeforeDate = parsedDate;
    }
    try {
      const result = await repository.markAllRead(userId, readBeforeDate, serverNow);
      return res.json(ok(result));
    } catch (error) {
      next(error);
    }
  });


  router.get("/api/v1/notifications", async (req, res) => {
    const userId = actor(req);
    if (!userId) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    const parsed = paging.safeParse(req.query);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid pagination");
    return res.json(ok(await repository.findAll(userId, parsed.data.page, parsed.data.limit, parsed.data.status)));
  });


  router.get("/api/v1/notifications/:id", async (req, res) => {
    const userId = actor(req);
    if (!userId) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    const notification = await repository.findById(req.params.id);
    if (!notification) return fail(res, 404, "NOTIFICATION_NOT_FOUND", "Notification not found");
    return notification.recipientUserId === userId ? res.json(ok(notification)) : fail(res, 403, "ACCESS_DENIED", "Access denied");
  });


  router.patch("/api/v1/notifications/:id/read", async (req, res) => {
    const userId = actor(req);
    if (!userId) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    const notification = await repository.markRead(req.params.id, userId);
    if (notification) return res.json(ok(notification));
    return (await repository.findById(req.params.id)) ? fail(res, 403, "ACCESS_DENIED", "Access denied") : fail(res, 404, "NOTIFICATION_NOT_FOUND", "Notification not found");
  });


  return router;
}

export function createNotificationWriteGuardRouter() {
  const router = Router();
  router.post("/api/v1/notifications", (_req, res) => fail(res, 403, "ACCESS_DENIED", "Notifications are created by internal events"));
  return router;
}
