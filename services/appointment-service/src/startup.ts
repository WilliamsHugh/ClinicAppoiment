import { logServiceEvent } from "@clinic/request-logging";
import { AppointmentOutboxWorker } from "./outbox-worker.js";
import { PostgresAppointmentRepository } from "./postgres-repository.js";
import { app, store } from "./runtime.js";

export function startAppointmentService() {
  const port = Number(process.env.APPOINTMENT_SERVICE_PORT ?? 3003);
  const userServiceUrl = process.env.USER_SERVICE_URL ?? "http://localhost:3001";
  const notificationServiceUrl = process.env.NOTIFICATION_SERVICE_URL ?? "http://localhost:3005";
  const worker = new AppointmentOutboxWorker(store as PostgresAppointmentRepository,
    userServiceUrl, notificationServiceUrl);
  void worker.dispatchBatch().catch(() => logServiceEvent("appointment-service", "error", "outbox.poll_failed"));
  const configuredPollMs = Number(process.env.APPOINTMENT_OUTBOX_POLL_MS ?? 5000);
  const pollMs = Number.isFinite(configuredPollMs) ? Math.max(1000, configuredPollMs) : 5000;
  setInterval(() => void worker.dispatchBatch().catch(() => logServiceEvent("appointment-service", "error", "outbox.poll_failed")),
    pollMs);
  app.listen(port, process.env.HOST ?? "0.0.0.0", () => {
    logServiceEvent("appointment-service", "info", "service.started", { port });
  });
}
