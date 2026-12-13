import { Router } from "express";
import { fail } from "../../middleware/errors.js";
import { actor } from "../../middleware/guards.js";
import { IdempotencyMismatchError, type MedicalRecordRepository } from "../../repository.js";
import type { ClinicalClients } from "../../clients/clinical.js";
import { createSchema } from "../records/schemas.js";
import { computeContentDigest } from "../records/content-digest.js";
import { findDraftGrant } from "../access-grants/current-encounter.js";

export function createRecordCreateRouter(
  repository: Pick<MedicalRecordRepository, "create" | "findFinalizationContext" | "findGrantById" | "findReplay">,
  clients: Pick<ClinicalClients, "patientById" | "appointmentEligibility" | "allowedDoctor" | "verifyMfaProof" | "verifyClinicalSession">
) {
  const { patientById, appointmentEligibility, allowedDoctor, verifyMfaProof, verifyClinicalSession } = clients;
  const router = Router();

  router.post("/api/v1/medical-records", async (req, res, next) => {
    const who = actor(req);
    if (!who) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    if (who.role !== "DOCTOR") return fail(res, 403, "ACCESS_DENIED", "Doctor access required");

    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid medical record");

    const idempotencyKey = req.header("idempotency-key")?.trim();
    if (!idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 255) {
      return fail(res, 400, "VALIDATION_ERROR", "Idempotency-Key must be 16 to 255 characters");
    }

    const isDraft = parsed.data.status === "DRAFT";
    const sessionId = req.header("x-session-id");
    const sessionAuthorized = !isDraft && !parsed.data.verificationProofId;
    const fingerprint = {
      appointmentId: parsed.data.appointmentId,
      patientId: parsed.data.patientId,
      doctorId: parsed.data.doctorId,
      symptoms: parsed.data.symptoms,
      diagnosis: parsed.data.diagnosis,
      notes: parsed.data.notes,
      treatmentPlan: parsed.data.treatmentPlan,
      prescription: parsed.data.prescription,
      status: parsed.data.status,
      ...(sessionAuthorized ? { sessionId, contextId: parsed.data.contextId } : {})
    };

    try {
      if (isDraft && !await findDraftGrant(req, parsed.data, repository)) {
        return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "An active encounter grant is required to create a draft");
      }
      const booking = await appointmentEligibility(parsed.data.appointmentId);
      if (!booking || booking.id !== parsed.data.appointmentId ||
          (booking.status !== "CHECKED_IN" && (isDraft || booking.status !== "COMPLETED"))) {
        return fail(res, 422, "APPOINTMENT_NOT_ELIGIBLE", "Appointment is not eligible");
      }
      if (booking.patientId !== parsed.data.patientId || booking.doctorId !== parsed.data.doctorId || !(await allowedDoctor(who.userId, booking.doctorId))) {
        return fail(res, 403, "ACCESS_DENIED", "Doctor or patient does not match appointment");
      }
      if (sessionAuthorized) {
        if (!sessionId || !await verifyClinicalSession(req.header("authorization"), who.userId, sessionId, req.header("x-request-id"))) {
          return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "An MFA-verified doctor session is required to finalize");
        }
      }
      const replay = await repository.findReplay(who.userId, "CREATE", idempotencyKey, fingerprint);
      if (replay) return res.status(200).json({ success: true, data: replay });

      const patient = await patientById(booking.patientId);
      if (!patient) return fail(res, 422, "PATIENT_NOT_FOUND", "Patient profile does not exist");

      if (parsed.data.status === "FINAL") {
        if (!parsed.data.contextId) {
          return fail(res, 400, "VALIDATION_ERROR", "Creating a FINAL record requires a finalization context");
        }
        const context = await repository.findFinalizationContext(parsed.data.contextId);
        if (!context) return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Finalization context not found or expired");
        if (!sessionId || context.sessionId !== sessionId || context.appointmentId !== parsed.data.appointmentId ||
          context.patientId !== parsed.data.patientId || context.doctorId !== parsed.data.doctorId ||
          context.recordId !== null || context.expectedVersion !== 0) {
          return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Finalization context no longer matches this encounter");
        }
        const contentDigest = computeContentDigest(parsed.data);
        if (contentDigest !== context.contentDigest) {
          return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Content digest mismatch");
        }
        if (parsed.data.verificationProofId) {
          const proof = await verifyMfaProof({
            proofId: parsed.data.verificationProofId,
            purpose: "FINALIZE_MEDICAL_RECORD",
            actorUserId: who.userId,
            sessionId,
            context: { contextId: context.id, contentDigest }
          });
          if (!proof.valid) return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "Valid proof required");
        }
      }

      const recordData = {
        ...parsed.data,
        createdBy: who.userId,
        version: 1,
        appointmentCompletion: (parsed.data.status === "FINAL" ? "PENDING" : "NOT_REQUESTED") as "PENDING" | "NOT_REQUESTED"
      };
      const finalization = parsed.data.status === "FINAL" ? {
        proofId: parsed.data.verificationProofId ?? parsed.data.contextId!, contextId: parsed.data.contextId!
      } : undefined;
      const record = idempotencyKey
        ? await repository.create(recordData, patient.userId, idempotencyKey, fingerprint, finalization)
        : await repository.create(recordData, patient.userId, finalization);
      return res.status(201).json({ success: true, data: record });
    } catch (error) {
      if (error instanceof IdempotencyMismatchError) {
        return fail(res, 409, "IDEMPOTENCY_KEY_REUSED", "Idempotency key was used for another request");
      }
      if (error instanceof Error && error.message === "PROOF_ALREADY_CONSUMED") {
        return fail(res, 409, "PROOF_ALREADY_CONSUMED", "Verification proof has already been used");
      }
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        return fail(res, 409, "MEDICAL_RECORD_ALREADY_EXISTS", "Record already exists for appointment");
      }
      next(error);
    }
  });

  return router;
}
