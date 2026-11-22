import { logServiceEvent } from "@clinic/request-logging";
import { app, sendOutbox } from "./runtime.js";

export { app, sendOutbox, verifyMfaProof } from "./runtime.js";
export { computeContentDigest } from "./modules/records/content-digest.js";
export { createApp } from "./app.js";

if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.MEDICAL_RECORD_SERVICE_PORT ?? 3004);
  const timer = setInterval(() => {
    void sendOutbox().catch(() => logServiceEvent("medical-record-service", "error", "outbox.poll_failed"));
  }, 5000);
  timer.unref();
  app.listen(port, process.env.HOST ?? "0.0.0.0", () => logServiceEvent("medical-record-service", "info", "service.started", { port }));
}
