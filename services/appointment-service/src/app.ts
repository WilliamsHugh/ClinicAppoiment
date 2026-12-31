import { createRequestLoggingMiddleware } from "@clinic/request-logging";
import cors from "cors";
import express from "express";
import type { ClinicalClient } from "./clients/clinical.js";
import type { DoctorClient } from "./clients/doctor.js";
import type { PatientClient } from "./clients/patient.js";
import { error, success } from "./http.js";
import { createAppointmentAccess, loadStaffScope } from "./middleware/access.js";
import { onError } from "./middleware/errors.js";
import { createBookingRouter } from "./modules/booking/routes.js";
import { createInternalAppointmentRouter } from "./modules/internal/routes.js";
import { createAppointmentQueryRouter } from "./modules/queries/routes.js";
import { createTransitionRouter } from "./modules/transitions/routes.js";
import { PostgresAppointmentRepository } from "./postgres-repository.js";
import type { AppointmentStore } from "./store.js";
import { registerSwagger } from "./swagger/index.js";

export function createAppointmentApp(store: AppointmentStore,
  patient: PatientClient, doctor: DoctorClient, clinical: ClinicalClient) {
  const app = express();
  const access = createAppointmentAccess(patient.patientIdForUser, doctor.doctorIdForUser);
  app.use(cors());
  app.use(express.json());
  app.use(createRequestLoggingMiddleware("appointment-service"));
  registerSwagger(app);
  app.get("/health", async (_req, res) => {
    try {
      if (store instanceof PostgresAppointmentRepository) {
        await store.health();
        return res.json(success({ service: "appointment-service", status: "ok", outbox: await store.outboxCounts() }));
      }
      return res.json(success({ service: "appointment-service", status: "ok" }));
    } catch { return res.status(503).json(error("APPOINTMENT_STORAGE_UNAVAILABLE", "Appointment database is unavailable")); }
  });

  app.use("/api/v1/appointments", loadStaffScope(patient.staffDoctors));
  app.use(createAppointmentQueryRouter(store, patient, doctor, clinical.verifyClinicalGrant, access.canAccessAppointment));
  app.use(createBookingRouter(store, patient, doctor.verifyDoctorSlot, access.canAccessAppointment));
  app.use(createTransitionRouter(store, access.canAccessAppointment));
  app.use(createInternalAppointmentRouter(store, doctor.doctorIdForUser, clinical.lookupFinalRecord));
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/v1/")) {
      return res.status(404).json(error("ROUTE_NOT_FOUND", "Route not found"));
    }
    next();
  });

  app.use(onError);
  return app;
}
