import { createRequestLoggingMiddleware, logServiceEvent } from "@clinic/request-logging";
import express from "express";
import type { AppointmentOccupancy, UserDirectory } from "./dependencies.js";
import { fail, ok, wrap } from "./http.js";
import { onError } from "./middleware/errors.js";
import { createDoctorGuards } from "./middleware/guards.js";
import { createAvailabilityRouter } from "./modules/availability/routes.js";
import { createDoctorRouter } from "./modules/doctors/routes.js";
import { createInternalDoctorRouter } from "./modules/internal/routes.js";
import { createSchedulePolicy } from "./modules/schedules/policy.js";
import { createScheduleRouter } from "./modules/schedules/routes.js";
import { createSpecialtyRouter } from "./modules/specialties/routes.js";
import type { DoctorRepository } from "./repository.js";
import { registerSwagger } from "./swagger/index.js";

export function createDoctorApp(repository: DoctorRepository, users: UserDirectory,
  appointments: AppointmentOccupancy | null, internalToken: string) {
  const guards = createDoctorGuards(repository, internalToken);
  const policy = createSchedulePolicy(appointments);
  const app = express();
  app.use(createRequestLoggingMiddleware("doctor-service"));
  app.use(express.json());
  registerSwagger(app);
  app.get("/health", wrap(async (_req, res) => {
    try {
      await repository.health();
      ok(res, { service: "doctor-service", status: "ok" });
    } catch {
      logServiceEvent("doctor-service", "error", "health.check_failed", {
        requestId: String(res.getHeader("X-Request-Id") ?? "")
      });
      fail(res, 503, "DATABASE_UNAVAILABLE", "Database is unavailable");
    }
  }));

  app.use(createSpecialtyRouter(repository));
  app.use(createDoctorRouter(repository, users, policy.occupied));
  app.use(createScheduleRouter(repository, guards.canManage, policy));
  app.use(createAvailabilityRouter(repository, policy.occupied));
  app.use(createInternalDoctorRouter(repository, guards));
  app.use((_req, res) => fail(res, 404, "ROUTE_NOT_FOUND", "Route not found"));
  app.use(onError);
  return app;
}
