import { Router } from "express";
import type { DoctorClient } from "../../clients/doctor.js";
import type { PatientClient } from "../../clients/patient.js";
import { error, success } from "../../http.js";
import type { AppointmentAccess } from "../../middleware/access.js";
import { bookingError } from "../../middleware/errors.js";
import { currentRole, currentUserId, requireRoles } from "../../middleware/guards.js";
import type { BookingFingerprint } from "../../postgres-repository.js";
import { canReschedule } from "../../state-machine.js";
import type { AppointmentStore } from "../../store.js";
import { appointmentIdSchema, createAppointmentSchema, idempotencyKeySchema, normalized, rescheduleSchema, validInterval } from "../../validation.js";

export function createBookingRouter(store: Pick<AppointmentStore, "findReplay" | "createBooking" | "findById" | "rescheduleBooking">,
  patient: Pick<PatientClient, "patientIdForUser" | "patientExists">,
  verifyDoctorSlot: DoctorClient["verifyDoctorSlot"],
  canAccessAppointment: AppointmentAccess["canAccessAppointment"]) {
  const router = Router();
  const { patientIdForUser, patientExists } = patient;
  router.post("/api/v1/appointments", requireRoles("PATIENT", "STAFF", "ADMIN"), async (req, res) => {
    const parsed = createAppointmentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(error("VALIDATION_ERROR", "Invalid request body", parsed.error.issues));
    if (!validInterval(parsed.data.scheduledStartAt, parsed.data.scheduledEndAt))
      return res.status(422).json(error("APPOINTMENT_SLOT_INVALID", "End time must follow start time"));
    const key = idempotencyKeySchema.safeParse(req.header("idempotency-key"));
    if (!key.success)
      return res.status(400).json(error("VALIDATION_ERROR", "Idempotency-Key must be 16 to 255 characters"));
    const idempotencyKey = key.data;

    const patientId = currentRole(req) === "PATIENT"
      ? await patientIdForUser(currentUserId(req))
      : parsed.data.patientId;
    if (!patientId) {
      return res.status(422).json(error("PATIENT_PROFILE_REQUIRED", "Patient profile is required"));
    }
    if (currentRole(req) === "PATIENT" && parsed.data.patientId && parsed.data.patientId !== patientId)
      return res.status(403).json(error("ACCESS_DENIED", "Cannot book for another patient"));
    if (currentRole(req) === "STAFF" && !(await canAccessAppointment(req, { doctorId: parsed.data.doctorId, patientId })))
      return res.status(403).json(error("ACCESS_DENIED", "Doctor outside reception assignment"));
    if (currentRole(req) !== "PATIENT") {
      const exists = await patientExists(patientId);
      if (exists === null) return res.status(503).json(error("PATIENT_VERIFICATION_UNAVAILABLE", "Patient verification is unavailable"));
      if (!exists) return res.status(422).json(error("PATIENT_PROFILE_NOT_FOUND", "Patient profile not found"));
    }

    const fingerprint: BookingFingerprint = {
      patientId, doctorId: parsed.data.doctorId, specialtyId: parsed.data.specialtyId ?? null,
      scheduledStartAt: normalized(parsed.data.scheduledStartAt),
      scheduledEndAt: normalized(parsed.data.scheduledEndAt), reason: parsed.data.reason ?? null
    };
    try {
      const existing = await store.findReplay(currentUserId(req), idempotencyKey, fingerprint);
      if (existing) return res.status(200).json(success(existing));
    } catch (caught) { return bookingError(res, caught); }

    if (Date.parse(parsed.data.scheduledStartAt) <= Date.now())
      return res.status(422).json(error("APPOINTMENT_SLOT_INVALID", "Appointment slot must be in the future"));
    const slotValid = await verifyDoctorSlot(parsed.data.doctorId, parsed.data.scheduledStartAt,
      parsed.data.scheduledEndAt, req.header("X-Request-Id") ?? undefined);
    if (slotValid === null) return res.status(503).json(error("DOCTOR_VERIFICATION_UNAVAILABLE", "Doctor slot verification is unavailable"));
    if (!slotValid) return res.status(422).json(error("APPOINTMENT_SLOT_INVALID", "Khung gio khong thuoc lich lam viec cua bac si"));

    try {
      const result = await store.createBooking({ ...fingerprint, createdBy: currentUserId(req) },
        idempotencyKey, fingerprint);
      return res.status(result.replayed ? 200 : 201).json(success(result.appointment));
    } catch (caught) { return bookingError(res, caught); }
  });
  router.patch("/api/v1/appointments/:id/reschedule", requireRoles("PATIENT", "STAFF", "ADMIN"), async (req, res) => {
    const id = String(req.params.id);
    if (!appointmentIdSchema.safeParse(id).success)
      return res.status(400).json(error("VALIDATION_ERROR", "Invalid appointment ID"));
    const parsed = rescheduleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(error("VALIDATION_ERROR", "Invalid request body", parsed.error.issues));
    if (!validInterval(parsed.data.scheduledStartAt, parsed.data.scheduledEndAt))
      return res.status(422).json(error("APPOINTMENT_SLOT_INVALID", "End time must follow start time"));
    const key = idempotencyKeySchema.safeParse(req.header("idempotency-key"));
    if (!key.success)
      return res.status(400).json(error("VALIDATION_ERROR", "Idempotency-Key must be 16 to 255 characters"));
    const idempotencyKey = key.data;

    const appointment = await store.findById(id);
    if (!appointment) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
    if (!(await canAccessAppointment(req, appointment))) {
      return res.status(403).json(error("ACCESS_DENIED", "Appointment access denied"));
    }

    const fingerprint = idempotencyKey ? {
      appointmentId: id,
      scheduledStartAt: normalized(parsed.data.scheduledStartAt),
      scheduledEndAt: normalized(parsed.data.scheduledEndAt),
      reason: parsed.data.reason ?? null
    } : undefined;

    if (idempotencyKey && fingerprint) {
      try {
        const existing = await store.findReplay(currentUserId(req), "RESCHEDULE", idempotencyKey, fingerprint);
        if (existing) return res.status(200).json(success(existing));
      } catch (caught) { return bookingError(res, caught); }
    }

    if (Date.parse(parsed.data.scheduledStartAt) <= Date.now())
      return res.status(422).json(error("APPOINTMENT_SLOT_INVALID", "Rescheduled slot must be in the future"));
    if (!canReschedule(appointment.status))
      return res.status(409).json(error("APPOINTMENT_INVALID_STATUS_TRANSITION", "Appointment cannot be rescheduled in this status"));
    const slotValid = await verifyDoctorSlot(appointment.doctorId, parsed.data.scheduledStartAt,
      parsed.data.scheduledEndAt, req.header("X-Request-Id") ?? undefined);
    if (slotValid === null) return res.status(503).json(error("DOCTOR_VERIFICATION_UNAVAILABLE", "Doctor slot verification is unavailable"));
    if (!slotValid) return res.status(422).json(error("APPOINTMENT_SLOT_INVALID", "Khung gio khong hop le"));
    try {
      const result = await store.rescheduleBooking(appointment.id,
        normalized(parsed.data.scheduledStartAt), normalized(parsed.data.scheduledEndAt),
        currentUserId(req), parsed.data.reason, idempotencyKey, fingerprint);
      if (!result) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
      return res.json(success(result.appointment));
    } catch (caught) { return bookingError(res, caught); }
  });

  return router;
}
