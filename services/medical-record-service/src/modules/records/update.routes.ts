import { Router } from "express";
import { fail } from "../../middleware/errors.js";
import { actor } from "../../middleware/guards.js";
import { IdempotencyMismatchError, type MedicalRecordRepository } from "../../repository.js";
import type { ClinicalClients } from "../../clients/clinical.js";
import { updateSchema } from "../records/schemas.js";
import { computeContentDigest } from "../records/content-digest.js";
import { findDraftGrant, isCurrentEncounter } from "../access-grants/current-encounter.js";

export function createRecordUpdateRouter(
  repository: Pick<MedicalRecordRepository, "finalizeRecord" | "findById" | "findFinalizationContext" | "findGrantById" | "findReplay" | "update">,
  clients: Pick<ClinicalClients, "patientById" | "appointmentEligibility" | "allowedDoctor" | "verifyMfaProof" | "verifyClinicalSession">
) {
  const { patientById, allowedDoctor, verifyMfaProof, verifyClinicalSession } = clients;
  const router = Router();

  router.patch("/api/v1/medical-records/:id", async (req, res, next) => {
    const who = actor(req);
    if (!who) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    if (who.role !== "DOCTOR") return fail(res, 403, "ACCESS_DENIED", "Doctor access required");

    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid update");

    const idempotencyKey = req.header("idempotency-key")?.trim();
    if (!idempotencyKey || idempotencyKey.length < 16 || idempotencyKey.length > 255) {
      return fail(res, 400, "VALIDATION_ERROR", "Idempotency-Key must be 16 to 255 characters");
    }

    try {
      const existing = await repository.findById(req.params.id);
      if (!existing) return fail(res, 404, "MEDICAL_RECORD_NOT_FOUND", "Record not found");
      if (!(await allowedDoctor(who.userId, existing.doctorId))) return fail(res, 403, "ACCESS_DENIED", "Access denied");

      // If finalizing via PATCH
      if (parsed.data.status === "FINAL") {
        if (!parsed.data.contextId || parsed.data.expectedVersion === undefined) {
          return fail(res, 400, "VALIDATION_ERROR", "Finalizing via PATCH requires contextId and expectedVersion");
        }

        const sessionId = req.header("x-session-id");
        if (!parsed.data.verificationProofId &&
          (!sessionId || !await verifyClinicalSession(req.header("authorization"), who.userId, sessionId, req.header("x-request-id")))) {
          return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "An MFA-verified doctor session is required to finalize");
        }
        const finalizeFingerprint = {
          recordId: req.params.id,
          expectedVersion: parsed.data.expectedVersion,
          contextId: parsed.data.contextId,
          verificationProofId: parsed.data.verificationProofId,
          ...(!parsed.data.verificationProofId ? { sessionId } : {}),
          record: {
            symptoms: parsed.data.symptoms,
            diagnosis: parsed.data.diagnosis,
            notes: parsed.data.notes,
            treatmentPlan: parsed.data.treatmentPlan,
            prescription: parsed.data.prescription
          }
        };

        if (idempotencyKey) {
          try {
            const replay = await repository.findReplay(who.userId, "FINALIZE", idempotencyKey, finalizeFingerprint);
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

        const context = await repository.findFinalizationContext(parsed.data.contextId);
        if (!context) return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Finalization context not found or expired");
        if (!sessionId || context.sessionId !== sessionId || context.appointmentId !== existing.appointmentId ||
          context.patientId !== existing.patientId || context.doctorId !== existing.doctorId ||
          context.expectedVersion !== parsed.data.expectedVersion) {
          return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Finalization context no longer matches this encounter");
        }
        if (context.recordId && context.recordId !== existing.id) {
          return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Context record mismatch");
        }
        const candidate = {
          symptoms: parsed.data.symptoms !== undefined ? parsed.data.symptoms : existing.symptoms,
          diagnosis: parsed.data.diagnosis !== undefined ? parsed.data.diagnosis : existing.diagnosis,
          notes: parsed.data.notes !== undefined ? parsed.data.notes : existing.notes,
          treatmentPlan: parsed.data.treatmentPlan !== undefined ? parsed.data.treatmentPlan : existing.treatmentPlan,
          prescription: parsed.data.prescription !== undefined ? parsed.data.prescription : existing.prescription
        };
        const digest = computeContentDigest(candidate);
        if (digest !== context.contentDigest) {
          return fail(res, 409, "FINALIZATION_CONTEXT_CHANGED", "Clinical content or prescription changed after context was issued");
        }
        if (parsed.data.verificationProofId) {
          const proof = await verifyMfaProof({
            proofId: parsed.data.verificationProofId,
            purpose: "FINALIZE_MEDICAL_RECORD",
            actorUserId: who.userId,
            sessionId,
            context: { contextId: context.id, recordId: existing.id, contentDigest: digest }
          });
          if (!proof.valid) return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "Valid proof required");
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
          updates: parsed.data,
          idempotencyKey,
          fingerprint: finalizeFingerprint
        });

        if ("conflict" in finalResult) {
          if (finalResult.conflict === "IDEMPOTENCY_MISMATCH") return fail(res, 409, "IDEMPOTENCY_KEY_REUSED", "Idempotency key was used for another request");
          if (finalResult.conflict === "PROOF_ALREADY_CONSUMED") return fail(res, 409, "PROOF_ALREADY_CONSUMED", "Proof already used");
          if (finalResult.conflict === "VERSION_CONFLICT") return fail(res, 409, "RECORD_VERSION_CONFLICT", "Version conflict");
          return fail(res, 409, "MEDICAL_RECORD_FINAL", "Record already FINAL");
        }
        if ("notFound" in finalResult) return fail(res, 404, "MEDICAL_RECORD_NOT_FOUND", "Record not found");
        return res.json({ success: true, data: finalResult.record });
      }

      const grant = await findDraftGrant(req, existing, repository, existing.id);
      if (!grant || !await isCurrentEncounter(grant, clients.appointmentEligibility)) {
        return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "An active encounter grant is required to update a draft");
      }

      const updateFingerprint = {
        recordId: req.params.id,
        expectedVersion: parsed.data.expectedVersion,
        symptoms: parsed.data.symptoms,
        diagnosis: parsed.data.diagnosis,
        notes: parsed.data.notes,
        treatmentPlan: parsed.data.treatmentPlan,
        prescription: parsed.data.prescription
      };

      if (idempotencyKey) {
        try {
          const replay = await repository.findReplay(who.userId, "UPDATE", idempotencyKey, updateFingerprint);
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

      const patient = await patientById(existing.patientId);
      if (!patient) return fail(res, 422, "PATIENT_NOT_FOUND", "Patient profile does not exist");

      const result = await repository.update(existing.id, parsed.data, who.userId, patient.userId, parsed.data.expectedVersion, idempotencyKey, updateFingerprint);
      if (result && "conflict" in result) {
        if (result.reason === "RECORD_VERSION_CONFLICT") {
          return fail(res, 409, "RECORD_VERSION_CONFLICT", "Record version conflict");
        }
        return fail(res, 409, "MEDICAL_RECORD_FINAL", "Final record cannot return to draft");
      }
      if (!result || !("record" in result)) return fail(res, 404, "MEDICAL_RECORD_NOT_FOUND", "Record not found");
      return res.json({ success: true, data: result.record });
    } catch (error) {
      if (error instanceof IdempotencyMismatchError) {
        return fail(res, 409, "IDEMPOTENCY_KEY_REUSED", "Idempotency key was used for another request");
      }
      next(error);
    }
  });

  return router;
}
