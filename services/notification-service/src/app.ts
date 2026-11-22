import express, { type RequestHandler } from "express";
import { createRequestLoggingMiddleware } from "@clinic/request-logging";
import type { NotificationRepository } from "./repository.js";
import type { createReminderContextClient } from "./clients/appointment.js";
import { errorHandler, fail, notFound } from "./middleware/errors.js";
import { ok } from "./responses.js";
import { registerSwagger } from "./swagger/register.js";
import { createNotificationRouter, createNotificationWriteGuardRouter } from "./modules/notifications/routes.js";
import { createEventRouter, createDeliveryRetryRouter } from "./modules/events/routes.js";

export function createApp(
  repository: NotificationRepository,
  reminderContext: ReturnType<typeof createReminderContextClient>,
  checkDatabase: () => Promise<unknown>,
  requireEventToken: RequestHandler
) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "32kb" }));
  app.use(createRequestLoggingMiddleware("notification-service"));
  app.get("/health", async (_req, res) => {
    try { await checkDatabase();
      return res.json(ok({ service: "notification-service", status: "ok", reminders: await repository.reminderStatusCounts() })); }
    catch { return fail(res, 503, "DATABASE_UNAVAILABLE", "Database is unavailable"); }
  });
  registerSwagger(app);
  app.use(createNotificationRouter(repository));
  app.use(createEventRouter(repository, reminderContext, requireEventToken));
  app.use(createNotificationWriteGuardRouter());
  app.use(createDeliveryRetryRouter(repository, requireEventToken));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
