import { isCurrentEncounter } from "../access-grants/current-encounter.js";
import { Router } from "express";
import { fail } from "../../middleware/errors.js";
import { actor } from "../../middleware/guards.js";
import type { MedicalRecordRepository } from "../../repository.js";
import type { ClinicalClients } from "../../clients/clinical.js";

export function createRecordDetailRouter(
  repository: Pick<MedicalRecordRepository, "findById" | "findGrantById">,
  clients: Pick<ClinicalClients, "patientByUser" | "doctorByUser" | "appointmentEligibility">
) {
  const { patientByUser, doctorByUser } = clients;
  const router = Router();

  router.get("/api/v1/medical-records/:id", async (req, res, next) => {
    const who = actor(req);
    if (!who) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    if (who.role === "STAFF" || who.role === "ADMIN") {
      return fail(res, 403, "ACCESS_DENIED", "Access denied for Staff/Admin");
    }

    try {
      const record = await repository.findById(req.params.id);
      if (!record) return fail(res, 404, "MEDICAL_RECORD_NOT_FOUND", "Record not found");

      if (who.role === "PATIENT") {
        if (record.status !== "FINAL") return fail(res, 404, "MEDICAL_RECORD_NOT_FOUND", "Record not found");
        const patient = await patientByUser(who.userId);
        if (patient?.id !== record.patientId) return fail(res, 403, "ACCESS_DENIED", "Access denied");
        return res.json({ success: true, data: record });
      }

      if (who.role === "DOCTOR") {
        const doctor = await doctorByUser(who.userId);
        if (!doctor || !doctor.isActive) return fail(res, 403, "ACCESS_DENIED", "Access denied");

        if (record.doctorId === doctor.id && req.query.view === "summary" &&
          Date.parse(record.createdAt) >= Date.now() - 180 * 24 * 60 * 60 * 1000) {
          const { id, appointmentId, patientId, doctorId, status, version, appointmentCompletion, createdAt, updatedAt } = record;
          return res.json({ success: true, data: { id, appointmentId, patientId, doctorId, status, version, appointmentCompletion, createdAt, updatedAt } });
        }
        // Other doctor's record: requires grant and must be FINAL
        if (record.doctorId !== doctor.id && record.status !== "FINAL") {
          return fail(res, 403, "CLINICAL_ACCESS_DENIED", "Draft records of other doctors cannot be accessed");
        }
        const grantId = req.header("x-clinical-grant");
        if (!grantId) {
          return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "Clinical access grant required to view another doctor's record");
        }
        const grant = await repository.findGrantById(grantId);
        if (!grant || grant.doctorId !== doctor.id || grant.patientId !== record.patientId ||
          grant.sessionId !== req.header("x-session-id") ||
          (grant.accessMode === "AUTHORED_HISTORY" && (record.doctorId !== doctor.id || grant.recordId !== record.id ||
            !(Date.parse(record.createdAt) >= Date.now() - 180 * 24 * 60 * 60 * 1000))) ||
          (grant.accessMode === "CURRENT_ENCOUNTER" && ((grant.recordId && grant.recordId !== record.id) ||
            (record.status === "DRAFT" && (record.doctorId !== doctor.id || record.appointmentId !== grant.appointmentId))))) {
          return fail(res, 403, "CLINICAL_ACCESS_DENIED", "Valid CURRENT_ENCOUNTER grant required");
        }
        if (grant.accessMode === "CURRENT_ENCOUNTER" && !await isCurrentEncounter(grant, clients.appointmentEligibility)) {
          return fail(res, 403, "CLINICAL_ACCESS_DENIED", "The encounter is no longer active");
        }
        return res.json({ success: true, data: record });
      }

      return fail(res, 403, "ACCESS_DENIED", "Access denied");
    } catch (error) {
      next(error);
    }
  });

  return router;
}
