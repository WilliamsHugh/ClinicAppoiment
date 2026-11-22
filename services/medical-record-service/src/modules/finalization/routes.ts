import { Router } from "express";
import { fail } from "../../middleware/errors.js";
import { actor } from "../../middleware/guards.js";
import type { MedicalRecordRepository } from "../../repository.js";
import type { ClinicalClients } from "../../clients/clinical.js";
import { finalizationContextSchema } from "./schemas.js";
import { computeContentDigest } from "../records/content-digest.js";

export function createFinalizationContextRouter(
  repository: Pick<MedicalRecordRepository, "createFinalizationContext" | "findByAppointmentId" | "findById">,
  clients: Pick<ClinicalClients, "doctorByUser" | "appointmentEligibility">
) {
  const { doctorByUser, appointmentEligibility } = clients;
  const router = Router();

  router.post("/api/v1/medical-records/finalization-contexts", async (req, res, next) => {
    const who = actor(req);
    if (!who) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    if (who.role !== "DOCTOR") return fail(res, 403, "ACCESS_DENIED", "Doctor role required");

    const parsed = finalizationContextSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid finalization context payload");

    try {
      const doctor = await doctorByUser(who.userId);
      if (!doctor || !doctor.isActive) return fail(res, 403, "ACCESS_DENIED", "Active doctor profile required");

      const booking = await appointmentEligibility(parsed.data.appointmentId);
      if (!booking) return fail(res, 422, "APPOINTMENT_NOT_ELIGIBLE", "Appointment not found");
      if (booking.doctorId !== doctor.id) return fail(res, 403, "ACCESS_DENIED", "Doctor does not match appointment");

      if (parsed.data.recordId) {
        const existing = await repository.findById(parsed.data.recordId);
        if (!existing) return fail(res, 404, "MEDICAL_RECORD_NOT_FOUND", "Record not found");
        if (existing.doctorId !== doctor.id) return fail(res, 403, "ACCESS_DENIED", "Doctor does not own this record");
        if (existing.status === "FINAL") return fail(res, 409, "MEDICAL_RECORD_FINAL", "Record is already FINAL");
        if (existing.version !== parsed.data.expectedVersion) {
          return fail(res, 409, "RECORD_VERSION_CONFLICT", "Record version conflict");
        }
      } else {
        if (parsed.data.expectedVersion !== 0) {
          return fail(res, 400, "VALIDATION_ERROR", "expectedVersion must be 0 for new record finalization");
        }
        const existingByAppt = await repository.findByAppointmentId(parsed.data.appointmentId);
        if (existingByAppt) {
          return fail(res, 409, "MEDICAL_RECORD_ALREADY_EXISTS", "Record already exists for appointment");
        }
      }

      const contentDigest = computeContentDigest(parsed.data.record);
      const sessionId = req.header("x-session-id");
      if (!sessionId) return fail(res, 401, "AUTH_SESSION_INVALID", "Verified session required for finalization context");
      const context = await repository.createFinalizationContext({
        appointmentId: parsed.data.appointmentId,
        recordId: parsed.data.recordId ?? null,
        doctorId: doctor.id,
        patientId: booking.patientId,
        sessionId,
        expectedVersion: parsed.data.expectedVersion,
        contentDigest,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000)
      });

      return res.status(201).json({
        success: true,
        data: {
          contextId: context.id,
          appointmentId: context.appointmentId,
          recordId: context.recordId,
          expectedVersion: context.expectedVersion,
          contentDigest: context.contentDigest,
          expiresAt: context.expiresAt
        }
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
