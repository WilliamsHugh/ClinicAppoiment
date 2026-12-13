import { isCurrentEncounter } from "../access-grants/current-encounter.js";
import { Router } from "express";
import { fail } from "../../middleware/errors.js";
import { actor } from "../../middleware/guards.js";
import type { MedicalRecordRepository } from "../../repository.js";
import type { ClinicalClients } from "../../clients/clinical.js";
import { pagingSchema } from "../records/schemas.js";

export function createRecordListRouter(
  repository: Pick<MedicalRecordRepository, "findAll" | "findGrantById">,
  clients: Pick<ClinicalClients, "patientByUser" | "doctorByUser" | "appointmentEligibility">
) {
  const { patientByUser, doctorByUser } = clients;
  const router = Router();

  router.get("/api/v1/medical-records", async (req, res, next) => {
    const who = actor(req);
    if (!who) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    if (who.role === "STAFF" || who.role === "ADMIN") {
      return fail(res, 403, "ACCESS_DENIED", "Staff and Admin roles do not have clinical record read access");
    }

    const parsed = pagingSchema.safeParse(req.query);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid pagination or query parameters");

    try {
      if (who.role === "PATIENT") {
        const patient = await patientByUser(who.userId);
        if (!patient || (parsed.data.patientId && parsed.data.patientId !== patient.id)) {
          return fail(res, 403, "ACCESS_DENIED", "Patient record access denied");
        }
        const result = await repository.findAll({
          patientId: patient.id,
          appointmentId: parsed.data.appointmentId,
          status: "FINAL"
        }, parsed.data.page, parsed.data.limit, "detail");
        return res.json({ success: true, data: result });
      }

      if (who.role === "DOCTOR") {
        const doctor = await doctorByUser(who.userId);
        if (!doctor || !doctor.isActive) return fail(res, 403, "ACCESS_DENIED", "Doctor record access denied");

        const scope = parsed.data.scope ?? "authored";
        const view = parsed.data.view ?? (scope === "authored" ? "summary" : "detail");

        if (scope === "authored") {
          if (parsed.data.doctorId && parsed.data.doctorId !== doctor.id) {
            return fail(res, 403, "ACCESS_DENIED", "Doctor cannot view authored records of another doctor");
          }
          if (view === "detail") return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "Use a record-specific grant to read authored detail");
          const result = await repository.findAll({
            doctorId: doctor.id,
            patientId: parsed.data.patientId,
            appointmentId: parsed.data.appointmentId,
            status: parsed.data.status,
            createdAfter: new Date(Date.now() - 180 * 24 * 60 * 60 * 1000)
          }, parsed.data.page, parsed.data.limit, view);
          return res.json({ success: true, data: result });
        }

        if (scope === "patient-history") {
          if (!parsed.data.patientId) {
            return fail(res, 400, "VALIDATION_ERROR", "patientId is required for patient-history scope");
          }
          const grantId = req.header("x-clinical-grant");
          if (!grantId) {
            return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "Clinical access grant required for patient history");
          }
          const grant = await repository.findGrantById(grantId);
          if (!grant || grant.doctorId !== doctor.id || grant.patientId !== parsed.data.patientId ||
            grant.sessionId !== req.header("x-session-id") || grant.accessMode !== "CURRENT_ENCOUNTER") {
            return fail(res, 403, "CLINICAL_ACCESS_DENIED", "Valid and unexpired CURRENT_ENCOUNTER grant required");
          }
          if (!await isCurrentEncounter(grant, clients.appointmentEligibility)) {
            return fail(res, 403, "CLINICAL_ACCESS_DENIED", "The encounter is no longer active");
          }
          const result = await repository.findAll({
            patientId: parsed.data.patientId,
            appointmentId: parsed.data.appointmentId,
            includeOtherDoctorsFinalForPatient: true,
            currentDoctorId: doctor.id,
            currentAppointmentId: grant.appointmentId,
            recordId: grant.recordId ?? undefined
          }, parsed.data.page, parsed.data.limit, view);
          return res.json({ success: true, data: result });
        }
      }

      return fail(res, 403, "ACCESS_DENIED", "Access denied");
    } catch (error) {
      next(error);
    }
  });

  return router;
}
