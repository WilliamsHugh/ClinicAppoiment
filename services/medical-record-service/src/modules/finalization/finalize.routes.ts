import { Router } from "express";
import { fail } from "../../middleware/errors.js";
import { actor } from "../../middleware/guards.js";
import { IdempotencyMismatchError, type MedicalRecordRepository } from "../../repository.js";
import type { ClinicalClients } from "../../clients/clinical.js";
import { finalizeSchema } from "./schemas.js";
import { computeContentDigest } from "../records/content-digest.js";

export function createFinalizeRouter(
  repository: Pick<MedicalRecordRepository, "finalizeRecord" | "findById" | "findFinalizationContext" | "findReplay">,
  clients: Pick<ClinicalClients, "patientById" | "doctorByUser" | "verifyMfaProof" | "verifyClinicalSession">
) {
  const { patientById, doctorByUser, verifyMfaProof, verifyClinicalSession } = clients;
  const router = Router();

  router.post("/api/v1/medical-records/:id/finalize", async (req, res, next) => {
    const who = actor(req);
    if (!who) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    if (who.role !== "DOCTOR") return fail(res, 403, "ACCESS_DENIED", "Doctor access required");

    const parsed = finalizeSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid finalize request payload");

    const idempotencyKey = req.header("idempotency-key")?.trim();
    if (!idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 255) {
      return fail(res, 400, "VALIDATION_ERROR", "Idempotency-Key must be 16 to 255 characters");
    }

    try {
      const doctor = await doctorByUser(who.userId);
      if (!doctor || !doctor.isActive) return fail(res, 403, "ACCESS_DENIED", "Active doctor profile required");

      const sessionId = req.header("x-session-id");
      if (!parsed.data.verificationProofId &&
        (!sessionId || !await verifyClinicalSession(req.header("authorization"), who.userId, sessionId, req.header("x-request-id")))) {
        return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "An MFA-verified doctor session is required to finalize");
      }
      const fingerprint = {
        recordId: req.params.id,
        expectedVersion: parsed.data.expectedVersion,
        contextId: parsed.data.contextId,
        verificationProofId: parsed.data.verificationProofId,
        ...(!parsed.data.verificationProofId ? { sessionId } : {}),
        record: parsed.data.record
      };

      if (idempotencyKey) {
        try {
          const replay = await repository.findReplay(who.userId, "FINALIZE", idempotencyKey, fingerprint);
          if (replay) {
            return res.status(200).json({ success: true, data: replay });
          }
        } catch (error) {
          if (error instanceof IdempotencyMismatchError) {
            return fail(res, 409, "IDEMPOTENCY_KEY_REUSED", "Idempotency key was used for another request");
          }
          throw error;
        }
      }

      const existing = await repository.findById(req.params.id);
      if (!existing) return fail(res, 404, "MEDICAL_RECORD_NOT_FOUND", "Record not found");
      if (existing.doctorId !== doctor.id) return fail(res, 403, "ACCESS_DENIED", "Doctor does not own this record");
      if (existing.status === "FINAL") return fail(res, 409, "MEDICAL_RECORD_FINAL", "Final record is immutable");
      if (existing.version !== parsed.data.expectedVersion) {
        return fail(res, 409, "RECORD_VERSION_CONFLICT", "Record version conflict");
      }

      const context = await repository.findFinalizationContext(parsed.data.contextId);
      if (!context) return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Finalization context not found or expired");
      if (context.recordId && context.recordId !== existing.id) {
        return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Finalization context record mismatch");
      }
      if (context.doctorId !== doctor.id) return fail(res, 403, "ACCESS_DENIED", "Context doctor mismatch");
      if (!sessionId || context.sessionId !== sessionId ||
        context.appointmentId !== existing.appointmentId || context.patientId !== existing.patientId) {
        return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Finalization context no longer matches this encounter");
      }
      if (context.expectedVersion !== parsed.data.expectedVersion) {
        return fail(res, 409, "RECORD_VERSION_CONFLICT", "Context expected version mismatch");
      }

      const candidate = parsed.data.record ? { ...existing, ...parsed.data.record } : existing;
      const currentDigest = computeContentDigest(candidate);
      if (currentDigest !== context.contentDigest) {
        return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Clinical content or prescription changed after context was issued");
      }

      if (parsed.data.verificationProofId) {
        const proof = await verifyMfaProof({
          proofId: parsed.data.verificationProofId,
          purpose: "FINALIZE_MEDICAL_RECORD",
          actorUserId: who.userId,
          sessionId,
          context: {
            contextId: context.id,
            recordId: existing.id,
            contentDigest: context.contentDigest
          }
        });
        if (!proof.valid) {
          return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "Valid FINALIZE proof required");
        }
      }

      const patient = await patientById(existing.patientId);
      if (!patient) return fail(res, 422, "PATIENT_NOT_FOUND", "Patient profile does not exist");

      const finalResult = await repository.finalizeRecord({
        recordId: existing.id,
        expectedVersion: parsed.data.expectedVersion,
        proofId: parsed.data.verificationProofId ?? context.id,
        contextId: context.id,
        actorId: who.userId,
        recipientUserId: patient.userId,
        updates: parsed.data.record,
        idempotencyKey,
        fingerprint
      });

      if ("conflict" in finalResult) {
        if (finalResult.conflict === "IDEMPOTENCY_MISMATCH") {
          return fail(res, 409, "IDEMPOTENCY_KEY_REUSED", "Idempotency key was used for another request");
        }
        if (finalResult.conflict === "PROOF_ALREADY_CONSUMED") {
          return fail(res, 409, "PROOF_ALREADY_CONSUMED", "Verification proof has already been used");
        }
        if (finalResult.conflict === "VERSION_CONFLICT") {
          return fail(res, 409, "RECORD_VERSION_CONFLICT", "Record version conflict");
        }
        return fail(res, 409, "MEDICAL_RECORD_FINAL", "Record is already FINAL");
      }
      if ("notFound" in finalResult) return fail(res, 404, "MEDICAL_RECORD_NOT_FOUND", "Record not found");

      return res.json({ success: true, data: finalResult.record });
    } catch (error) {
      if (error instanceof IdempotencyMismatchError) {
        return fail(res, 409, "IDEMPOTENCY_KEY_REUSED", "Idempotency key was used for another request");
      }
      next(error);
    }
  });

  return router;
}
