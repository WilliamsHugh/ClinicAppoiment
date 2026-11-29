import type { Request } from "express";
import type { ClinicalClients } from "../../clients/clinical.js";
import type { ClinicalGrant, MedicalRecordRepository } from "../../repository.js";

export async function isCurrentEncounter(
  grant: Pick<ClinicalGrant, "appointmentId" | "doctorId" | "patientId">,
  lookup: ClinicalClients["appointmentEligibility"],
): Promise<boolean> {
  const appointment = await lookup(grant.appointmentId);
  return appointment?.id === grant.appointmentId &&
    appointment.status === "CHECKED_IN" &&
    appointment.doctorId === grant.doctorId &&
    appointment.patientId === grant.patientId;
}

export async function findDraftGrant(
  req: Request,
  scope: Pick<ClinicalGrant, "appointmentId" | "doctorId" | "patientId">,
  repository: Pick<MedicalRecordRepository, "findGrantById">,
  recordId?: string
): Promise<ClinicalGrant | null> {
  const grantId = req.header("x-clinical-grant");
  const sessionId = req.header("x-session-id");
  if (!grantId || !sessionId) return null;
  const grant = await repository.findGrantById(grantId);
  if (!grant || grant.accessMode !== "CURRENT_ENCOUNTER" || grant.sessionId !== sessionId ||
      grant.appointmentId !== scope.appointmentId || grant.doctorId !== scope.doctorId ||
      grant.patientId !== scope.patientId || (grant.recordId !== null && grant.recordId !== recordId)) {
    return null;
  }
  return grant;
}
