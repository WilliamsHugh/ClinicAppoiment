import type { AppointmentStatus } from "@clinic/shared-types";
import type express from "express";
import { error, success } from "../../http.js";
import type { AppointmentAccess } from "../../middleware/access.js";
import { bookingError } from "../../middleware/errors.js";
import { currentUserId } from "../../middleware/guards.js";
import { canTransition } from "../../state-machine.js";
import type { AppointmentStore } from "../../store.js";
import { appointmentIdSchema, transitionBodySchema } from "../../validation.js";

export function createTransitionHandler(
  store: Pick<AppointmentStore, "findById" | "findReplay" | "transition">,
  canAccessAppointment: AppointmentAccess["canAccessAppointment"]
) {
  function transition(toStatus: AppointmentStatus, operationName: string) {
    return async (req: express.Request, res: express.Response) => {
      const id = String(req.params.id);
      if (!appointmentIdSchema.safeParse(id).success)
        return res.status(400).json(error("VALIDATION_ERROR", "Invalid appointment ID"));
      const parsed = transitionBodySchema.safeParse(req.body ?? {});
      if (!parsed.success)
        return res.status(400).json(error("VALIDATION_ERROR", "Invalid request body", parsed.error.issues));
      const idempotencyKey = req.header("idempotency-key")?.trim();
      if (idempotencyKey !== undefined && (idempotencyKey.length === 0 || idempotencyKey.length > 255))
        return res.status(400).json(error("VALIDATION_ERROR", "Idempotency-Key must be at most 255 characters"));

      const appointment = await store.findById(id);
      if (!appointment) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
      if (!(await canAccessAppointment(req, appointment))) {
        return res.status(403).json(error("ACCESS_DENIED", "Appointment access denied"));
      }

      const fingerprint = idempotencyKey ? {
        appointmentId: id,
        toStatus,
        reason: parsed.data.reason ?? null
      } : undefined;

      if (idempotencyKey && fingerprint) {
        try {
          const existing = await store.findReplay(currentUserId(req), operationName, idempotencyKey, fingerprint);
          if (existing) return res.status(200).json(success(existing));
        } catch (caught) { return bookingError(res, caught); }
      }

      if (!canTransition(appointment.status, toStatus)) {
        return res.status(409).json(error("APPOINTMENT_INVALID_STATUS_TRANSITION", "Invalid appointment status transition"));
      }
      let updated;
      try {
        updated = await store.transition(id, toStatus, currentUserId(req), parsed.data.reason, appointment.status, idempotencyKey, fingerprint, operationName);
      } catch (caught) { return bookingError(res, caught); }
      if (!updated) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
      return res.json(success(updated));
    };
  }

  return transition;
}
