import express from "express";
import { z } from "zod";
import type { UserRepository } from "../../repository.js";
import { actor, requireRoles } from "../../middleware/guards.js";
import { success, error } from "../../http/responses.js";
import type { PatientScopeVerifier } from "../../patient-scope.js";

const idSchema = z.string().uuid();
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

const updatePatientSchema = z.object({
  dateOfBirth: z.preprocess(
    (val) => (typeof val === "string" && val.includes("T") ? val.split("T")[0] : val),
    z.string().date().nullable().optional(),
  ),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).nullable().optional(),
  address: optionalText(500),
  emergencyContact: optionalText(120),
  insuranceNumber: optionalText(50)
}).strict();

const listPatientsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().optional(),
  appointmentId: idSchema.optional(),
});

export function createPatientsRouter(
  repository: Pick<UserRepository, "findPatients" | "findPatientById" | "updatePatient">,
  patientScope: PatientScopeVerifier,
) {
  const router = express.Router();
  router.get("/api/v1/patients", requireRoles("DOCTOR", "STAFF", "ADMIN"), async (req, res) => {
    const parsed = listPatientsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json(error("VALIDATION_ERROR", "Invalid query parameters", parsed.error.issues));
    }
    const who = actor(req)!;
    if (who.role === "DOCTOR") {
      if (!parsed.data.appointmentId) {
        return res.status(400).json(error("APPOINTMENT_SCOPE_REQUIRED", "appointmentId is required for doctor patient access"));
      }
      const grantId = idSchema.safeParse(req.header("x-clinical-grant"));
      const sessionId = idSchema.safeParse(req.header("x-session-id"));
      if (!grantId.success || !sessionId.success) {
        return res.status(403).json(error("CLINICAL_VERIFICATION_REQUIRED", "A clinical grant and verified session are required"));
      }
      const patientId = await patientScope.patientIdForDoctorAppointment(who.userId, parsed.data.appointmentId,
        req.header("X-Request-Id"), { id: grantId.data, sessionId: sessionId.data });
      if (!patientId) {
        return res.status(403).json(error("PATIENT_SCOPE_DENIED", "Patient is outside the doctor's appointment scope"));
      }
      const result = await repository.findPatients({ ...parsed.data, patientId });
      return res.json(success(result));
    }
    const { appointmentId: _appointmentId, ...filter } = parsed.data;
    const result = await repository.findPatients(filter);
    return res.json(success(result));
  });

  router.get("/api/v1/patients/:id", requireRoles("PATIENT", "DOCTOR", "STAFF", "ADMIN"), async (req, res) => {
    const patientId = idSchema.safeParse(req.params.id);
    if (!patientId.success) return res.status(400).json(error("VALIDATION_ERROR", "Invalid patient ID"));
    const who = actor(req)!;
    if (who.role === "DOCTOR") {
      const appointmentId = idSchema.safeParse(req.query.appointmentId);
      if (!appointmentId.success) {
        return res.status(400).json(error("APPOINTMENT_SCOPE_REQUIRED", "A valid appointmentId is required for doctor patient access"));
      }
      const grantId = idSchema.safeParse(req.header("x-clinical-grant"));
      const sessionId = idSchema.safeParse(req.header("x-session-id"));
      if (!grantId.success || !sessionId.success) {
        return res.status(403).json(error("CLINICAL_VERIFICATION_REQUIRED", "A clinical grant and verified session are required"));
      }
      const scopedPatientId = await patientScope.patientIdForDoctorAppointment(who.userId, appointmentId.data,
        req.header("X-Request-Id"), { id: grantId.data, sessionId: sessionId.data });
      if (scopedPatientId !== patientId.data) {
        return res.status(403).json(error("PATIENT_SCOPE_DENIED", "Patient is outside the doctor's appointment scope"));
      }
    }
    const patient = await repository.findPatientById(patientId.data);
    if (!patient) return res.status(404).json(error("PATIENT_NOT_FOUND", "Patient not found"));
    if (who.role === "PATIENT" && patient.userId !== who.userId) {
      return res.status(403).json(error("ACCESS_DENIED", "Access denied"));
    }
    return res.json(success(patient));
  });

  router.patch("/api/v1/patients/:id", requireRoles("PATIENT", "ADMIN"), async (req, res) => {
    const id = idSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json(error("VALIDATION_ERROR", "Invalid patient ID"));
    const patientId = id.data;
    const parsed = updatePatientSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(error("VALIDATION_ERROR", "Invalid request body", parsed.error.issues));
    const existing = await repository.findPatientById(patientId);
    if (!existing) return res.status(404).json(error("PATIENT_NOT_FOUND", "Patient not found"));
    const who = actor(req)!;
    if (who.role === "PATIENT" && existing.userId !== who.userId) {
      return res.status(403).json(error("ACCESS_DENIED", "Access denied"));
    }
    const patient = await repository.updatePatient(patientId, parsed.data);
    if (!patient) return res.status(404).json(error("PATIENT_NOT_FOUND", "Patient not found"));
    return res.json(success(patient));
  });

  return router;
}
