import { isCurrentEncounter } from "./current-encounter.js";
import type { ClinicalClients } from "../../clients/clinical.js";
import { Router, type RequestHandler } from "express";
import { fail } from "../../middleware/errors.js";
import type { MedicalRecordRepository } from "../../repository.js";

export function createGrantVerificationRouter(
  repository: Pick<MedicalRecordRepository, "findGrantById">,
  requireGrantVerifier: RequestHandler,
  appointmentEligibility: ClinicalClients["appointmentEligibility"]
) {
  const router = Router();

  router.post("/internal/v1/medical-records/access-grants/verify", requireGrantVerifier, async (req, res, next) => {
    const { grantId, patientId, appointmentId, doctorId, sessionId } = req.body as {
      grantId?: string;
      patientId?: string;
      appointmentId?: string;
      doctorId?: string;
      sessionId?: string;
    };
    if (!grantId || !patientId || !doctorId || !sessionId)
      return fail(res, 400, "VALIDATION_ERROR", "Grant, patient, doctor and session are required");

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
      if (grant.accessMode !== "CURRENT_ENCOUNTER" || !await isCurrentEncounter(grant, appointmentEligibility)) {
        return res.json({ success: true, data: { valid: false, reason: "ENCOUNTER_NOT_ACTIVE" } });
      }
      return res.json({
        success: true,
        data: { valid: true, appointmentId: grant.appointmentId, accessMode: grant.accessMode, expiresAt: grant.expiresAt }
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
