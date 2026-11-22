import { Router } from "express";
import { error } from "../../http.js";
import type { AppointmentAccess } from "../../middleware/access.js";
import { requireRoles } from "../../middleware/guards.js";
import type { AppointmentStore } from "../../store.js";
import { createTransitionHandler } from "./handler.js";

export function createTransitionRouter(store: Pick<AppointmentStore, "findById" | "findReplay" | "transition">,
  canAccessAppointment: AppointmentAccess["canAccessAppointment"]) {
  const router = Router();
  const transition = createTransitionHandler(store, canAccessAppointment);
  router.patch("/api/v1/appointments/:id/cancel", requireRoles("PATIENT", "STAFF", "ADMIN"), transition("CANCELLED", "CANCEL"));
  router.patch("/api/v1/appointments/:id/confirm", requireRoles("STAFF", "ADMIN"), transition("CONFIRMED", "CONFIRM"));
  router.patch("/api/v1/appointments/:id/check-in", requireRoles("STAFF", "ADMIN"), transition("CHECKED_IN", "CHECK_IN"));
  // Completion is reserved for the authenticated Medical Record callback below.
  router.patch("/api/v1/appointments/:id/complete", requireRoles("DOCTOR"), (_req, res) =>
    res.status(409).json(error("MEDICAL_RECORD_REQUIRED", "Complete a final medical record first")));
  router.get("/api/v1/appointments/:id/complete", requireRoles("DOCTOR"), (_req, res) =>
    res.status(409).json(error("MEDICAL_RECORD_REQUIRED", "Complete a final medical record first")));
  router.patch("/api/v1/appointments/:id/no-show", requireRoles("STAFF", "ADMIN"), transition("NO_SHOW", "NO_SHOW"));

  return router;
}
