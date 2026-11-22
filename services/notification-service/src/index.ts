import { logServiceEvent } from "@clinic/request-logging";
import { app, dispatchReminders } from "./runtime.js";

export { app, dispatchReminders } from "./runtime.js";
export { createApp } from "./app.js";

if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.NOTIFICATION_SERVICE_PORT ?? 3005);
  const timer = setInterval(() => { void dispatchReminders().catch(() => logServiceEvent("notification-service", "error", "reminder.poll_failed")); }, 60_000);
  timer.unref();
  app.listen(port, process.env.HOST ?? "0.0.0.0", () => logServiceEvent("notification-service", "info", "service.started", { port }));
}
