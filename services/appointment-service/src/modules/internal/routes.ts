import { Router } from "express";
import type { ClinicalClient } from "../../clients/clinical.js";
import type { DoctorClient } from "../../clients/doctor.js";
import { error, success } from "../../http.js";
import { bookingError } from "../../middleware/errors.js";
import { requireInternalToken } from "../../middleware/guards.js";
import type { AppointmentStore } from "../../store.js";
import { appointmentIdSchema, completionSchema, occupiedSlotsQuerySchema } from "../../validation.js";

export function createInternalAppointmentRouter(store: Pick<AppointmentStore, "occupiedSlots" | "findById" | "findCompletion" | "completeFromRecord">,
  doctorIdForUser: DoctorClient["doctorIdForUser"],
  lookupFinalRecord: ClinicalClient["lookupFinalRecord"]) {
  const router = Router();
  router.get("/internal/v1/appointments/occupied-slots", requireInternalToken("DOCTOR_INTERNAL_API_TOKEN"), async (req, res) => {
    const parsed = occupiedSlotsQuerySchema.safeParse(req.query);
    if (!parsed.success || (parsed.data.to && Date.parse(parsed.data.to) <= Date.parse(parsed.data.from))) {
      return res.status(400).json(error("VALIDATION_ERROR", "Invalid occupied slots query",
        parsed.success ? [] : parsed.error.issues));
    }
    const requestId = req.header("X-Request-Id");
    if (requestId) res.setHeader("X-Request-Id", requestId);
    try { return res.json(success(await store.occupiedSlots(parsed.data.doctorId, parsed.data.from, parsed.data.to))); }
    catch (caught) { return bookingError(res, caught); }
  });
  router.get("/internal/v1/appointments/:id/verify-for-medical-record", requireInternalToken("APPOINTMENT_RECORD_INTERNAL_API_TOKEN"), async (req, res) => {
    const id = String(req.params.id);
    if (!appointmentIdSchema.safeParse(id).success)
      return res.status(400).json(error("VALIDATION_ERROR", "Invalid appointment ID"));
    const appointment = await store.findById(id);
    if (!appointment) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
    return res.json(success({
      valid: ["CHECKED_IN", "COMPLETED"].includes(appointment.status),
      appointment: {
        id: appointment.id, patientId: appointment.patientId,
        doctorId: appointment.doctorId, status: appointment.status
      }
    }));
  });

  router.get("/internal/v1/appointments/:id/patient-scope",
    requireInternalToken("APPOINTMENT_USER_INTERNAL_API_TOKEN", ["APPOINTMENT_RECORD_INTERNAL_API_TOKEN",
      "APPOINTMENT_NOTIFICATION_INTERNAL_API_TOKEN", "DOCTOR_INTERNAL_API_TOKEN",
      "USER_APPOINTMENT_INTERNAL_API_TOKEN", "NOTIFICATION_INTERNAL_API_TOKEN"]), async (req, res) => {
        const id = String(req.params.id);
        if (!appointmentIdSchema.safeParse(id).success)
          return res.status(400).json(error("VALIDATION_ERROR", "Invalid appointment ID"));
        const appointment = await store.findById(id);
        if (!appointment) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
        return res.json(success({
          id: appointment.id, patientId: appointment.patientId,
          doctorId: appointment.doctorId, status: appointment.status
        }));
      });

  router.get("/internal/v1/appointments/:id/reminder-context",
    requireInternalToken("APPOINTMENT_NOTIFICATION_INTERNAL_API_TOKEN"), async (req, res) => {
      const id = String(req.params.id);
      if (!appointmentIdSchema.safeParse(id).success)
        return res.status(400).json(error("VALIDATION_ERROR", "Invalid appointment ID"));
      const item = await store.findById(id);
      if (!item) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
      return res.json(success({
        id: item.id, patientId: item.patientId,
        status: item.status, scheduledStartAt: item.scheduledStartAt
      }));
    });

  router.post("/internal/v1/appointments/:id/check-eligibility",
    requireInternalToken("APPOINTMENT_RECORD_INTERNAL_API_TOKEN"), async (req, res) => {
      const id = String(req.params.id);
      if (!appointmentIdSchema.safeParse(id).success)
        return res.status(400).json(error("VALIDATION_ERROR", "Invalid appointment ID"));
      const appointment = await store.findById(id);
      if (!appointment) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
      let eligible = appointment.status === "CHECKED_IN";
      const body = (typeof req.body === "object" && req.body !== null) ? req.body as Record<string, unknown> : {};
      if (typeof body.doctorId === "string" && body.doctorId !== appointment.doctorId) {
        eligible = false;
      }
      if (typeof body.patientId === "string" && body.patientId !== appointment.patientId) {
        eligible = false;
      }
      return res.json(success({
        eligible,
        status: appointment.status,
        doctorId: appointment.doctorId,
        patientId: appointment.patientId
      }));
    });

  router.post("/internal/v1/appointments/:id/complete-from-record",
    requireInternalToken("APPOINTMENT_RECORD_INTERNAL_API_TOKEN"), async (req, res) => {
      const id = String(req.params.id);
      const parsed = completionSchema.safeParse(req.body);
      if (!appointmentIdSchema.safeParse(id).success || !parsed.success)
        return res.status(400).json(error("VALIDATION_ERROR", "Invalid completion request"));
      const recordId = (parsed.data.record_id ?? parsed.data.recordId)!;
      const providedDoctorId = parsed.data.doctor_id ?? parsed.data.doctorId;
      const existing = await store.findCompletion(id);
      if (existing?.recordId === recordId) return res.json(success({ id, status: "COMPLETED", recordId }));
      if (existing) return res.status(409).json(error("APPOINTMENT_INVALID_STATUS_TRANSITION", "Appointment already completed"));
      const item = await store.findById(id);
      if (!item) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
      if (item.status !== "CHECKED_IN")
        return res.status(409).json(error("APPOINTMENT_INVALID_STATUS_TRANSITION", "Appointment must be checked in"));
      if (providedDoctorId && providedDoctorId !== item.doctorId)
        return res.status(422).json(error("RECORD_CONTEXT_MISMATCH", "Record doctor does not match appointment"));
      let record: {
        id?: string; appointmentId?: string; patientId?: string; doctorId?: string;
        status?: string; createdBy?: string; updatedBy?: string
      };
      try {
        record = await lookupFinalRecord(id);
      } catch { return res.status(503).json(error("DEPENDENCY_UNAVAILABLE", "Medical Record Service unavailable")); }
      if (record.id !== recordId || record.appointmentId !== id || record.patientId !== item.patientId ||
        record.doctorId !== item.doctorId || record.status !== "FINAL" ||
        !appointmentIdSchema.safeParse(record.updatedBy ?? record.createdBy).success)
        return res.status(422).json(error("RECORD_CONTEXT_MISMATCH", "Final record does not match appointment"));
      const doctorUserId = record.updatedBy ?? record.createdBy!;
      let doctorId: string | null;
      try { doctorId = await doctorIdForUser(doctorUserId); }
      catch { return res.status(503).json(error("DEPENDENCY_UNAVAILABLE", "Doctor Service unavailable")); }
      if (doctorId !== item.doctorId)
        return res.status(422).json(error("RECORD_CONTEXT_MISMATCH", "Record doctor does not match appointment"));
      try {
        const result = await store.completeFromRecord(id, recordId, doctorUserId);
        if (!result) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
        return res.json(success({ id, status: result.appointment.status, recordId }));
      } catch (caught) { return bookingError(res, caught); }
    });

  return router;
}
