import { Router } from "express";
import { fail } from "../../middleware/errors.js";
import { actor } from "../../middleware/guards.js";
import type { MedicalRecordRepository } from "../../repository.js";
import type { ClinicalClients } from "../../clients/clinical.js";
import { grantSchema } from "./schemas.js";

export function createAccessGrantRouter(
  repository: Pick<MedicalRecordRepository, "createGrant" | "findById">,
  clients: Pick<ClinicalClients, "doctorByUser" | "appointmentEligibility" | "verifyMfaProof" | "verifyClinicalSession">
) {
  const { doctorByUser, appointmentEligibility, verifyMfaProof, verifyClinicalSession } = clients;
  const router = Router();

  router.post("/api/v1/medical-records/access-grants", async (req, res, next) => {
    const who = actor(req);
    if (!who) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");
    if (who.role !== "DOCTOR") return fail(res, 403, "ACCESS_DENIED", "Doctor role required for clinical grants");

    const parsed = grantSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid grant request parameters");

    try {
      const doctor = await doctorByUser(who.userId);
      if (!doctor || !doctor.isActive) return fail(res, 403, "ACCESS_DENIED", "Active doctor profile required");

      if (parsed.data.accessMode === "AUTHORED_HISTORY") {
        if (!parsed.data.recordId) return fail(res, 400, "VALIDATION_ERROR", "recordId is required for authored history grant");
        const authored = await repository.findById(parsed.data.recordId);
        if (!authored || authored.doctorId !== doctor.id || authored.patientId !== parsed.data.patientId ||
          authored.appointmentId !== parsed.data.appointmentId ||
          !(Date.parse(authored.createdAt) >= Date.now() - 180 * 24 * 60 * 60 * 1000)) {
          return fail(res, 403, "CLINICAL_ACCESS_DENIED", "Authored record is outside the permitted history window");
        }
      }
      // Current encounter grants require an active checked-in appointment.
      const booking = await appointmentEligibility(parsed.data.appointmentId);
      if (!booking) return fail(res, 422, "APPOINTMENT_NOT_ELIGIBLE", "Appointment not found or invalid");
      if (booking.doctorId !== doctor.id || booking.patientId !== parsed.data.patientId) {
        return fail(res, 403, "ACCESS_DENIED", "Doctor or patient does not match appointment assignment");
      }
      if (parsed.data.accessMode === "CURRENT_ENCOUNTER" && booking.status !== "CHECKED_IN") {
        return fail(res, 422, "APPOINTMENT_NOT_ELIGIBLE", `Appointment status ${booking.status} is not eligible for encounter grant`);
      }

      const sessionId = req.header("x-session-id");
      if (!sessionId) return fail(res, 401, "AUTH_SESSION_INVALID", "Verified session required for clinical grant");
      const proofId = parsed.data.verificationProofId;
      let expiresAt: Date;
      if (proofId) {
        const proof = await verifyMfaProof({
          proofId,
          purpose: "OPEN_CLINICAL_RECORDS",
          actorUserId: who.userId,
          sessionId,
          context: {
            appointmentId: parsed.data.appointmentId,
            patientId: parsed.data.patientId,
            accessMode: parsed.data.accessMode,
            ...(parsed.data.recordId ? { recordId: parsed.data.recordId } : {})
          }
        });
        if (!proof.valid) return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "Valid OPEN_CLINICAL_RECORDS proof required");
        expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      } else {
        const session = await verifyClinicalSession(req.header("authorization"), who.userId, sessionId, req.header("x-request-id"));
        if (!session) {
          return fail(res, 403, "CLINICAL_VERIFICATION_REQUIRED", "An MFA-verified doctor session is required for clinical access");
        }
        expiresAt = session.expiresAt;
      }

      const grant = await repository.createGrant({
        sessionId,
        doctorId: doctor.id,
        patientId: parsed.data.patientId,
        appointmentId: parsed.data.appointmentId,
        recordId: parsed.data.recordId ?? null,
        accessMode: parsed.data.accessMode,
        expiresAt
      }, proofId);

      return res.status(201).json({ success: true, data: { ...grant, grantId: grant.id } });
    } catch (error) {
      if (error instanceof Error && error.message === "PROOF_ALREADY_CONSUMED") {
        return fail(res, 409, "PROOF_ALREADY_CONSUMED", "Verification proof has already been used");
      }
      next(error);
    }
  });

  return router;
}
