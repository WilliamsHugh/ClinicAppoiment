import { logServiceEvent } from "@clinic/request-logging";
import { createRuntimeApp } from "./runtime.js";

export const app = createRuntimeApp();

if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.USER_SERVICE_PORT ?? 3001);
  app.listen(port, process.env.HOST ?? "0.0.0.0", () => {
    logServiceEvent("user-service", "info", "service.started", { port });
  });
}
