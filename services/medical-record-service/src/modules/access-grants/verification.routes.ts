import { Router, type RequestHandler } from "express";
import { fail } from "../../middleware/errors.js";
import type { MedicalRecordRepository } from "../../repository.js";

export function createGrantVerificationRouter(
  repository: Pick<MedicalRecordRepository, "findGrantById">,
  requireAppointmentToken: RequestHandler
) {
  const router = Router();

  router.post("/internal/v1/medical-records/access-grants/verify", requireAppointmentToken, async (req, res, next) => {
    const { grantId, patientId, appointmentId, doctorId, sessionId } = req.body as {
      grantId?: string;
      patientId?: string;
      appointmentId?: string;
      doctorId?: string;
      sessionId?: string;
    };
    if (!grantId || !patientId || !appointmentId || !doctorId || !sessionId)
      return fail(res, 400, "VALIDATION_ERROR", "Grant, patient, appointment, doctor and session are required");

    try {
      const grant = await repository.findGrantById(grantId);
      if (!grant) {
        return res.json({ success: true, data: { valid: false, reason: "GRANT_NOT_FOUND_OR_EXPIRED" } });
      }
      if (patientId && grant.patientId !== patientId) {
        return res.json({ success: true, data: { valid: false, reason: "PATIENT_MISMATCH" } });
      }
      if (appointmentId && grant.appointmentId !== appointmentId) {
        return res.json({ success: true, data: { valid: false, reason: "APPOINTMENT_MISMATCH" } });
      }
      if (doctorId && grant.doctorId !== doctorId) {
        return res.json({ success: true, data: { valid: false, reason: "DOCTOR_MISMATCH" } });
      }
      if (sessionId && grant.sessionId !== sessionId) {
        return res.json({ success: true, data: { valid: false, reason: "SESSION_MISMATCH" } });
      }
      return res.json({
        success: true,
        data: { valid: true, accessMode: grant.accessMode, expiresAt: grant.expiresAt }
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
