import { Router, type RequestHandler } from "express";
import { fail } from "../../middleware/errors.js";
import type { MedicalRecordRepository } from "../../repository.js";

export function createInternalRecordRouter(
  repository: Pick<MedicalRecordRepository, "findByAppointmentId">,
  requireInternalToken: RequestHandler
) {
  const router = Router();

  router.get("/internal/v1/medical-records/by-appointment/:appointmentId", requireInternalToken, async (req, res, next) => {
    try {
      const record = await repository.findByAppointmentId(String(req.params.appointmentId));
      if (!record) return fail(res, 404, "MEDICAL_RECORD_NOT_FOUND", "Record not found");
      const { id, appointmentId, patientId, doctorId, status, version, appointmentCompletion, createdBy, updatedBy } = record;
      return res.json({
        success: true,
        data: { id, appointmentId, patientId, doctorId, status, version, appointmentCompletion, createdBy, updatedBy }
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
