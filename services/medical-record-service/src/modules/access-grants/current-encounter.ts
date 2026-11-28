import type { ClinicalClients } from "../../clients/clinical.js";
import type { ClinicalGrant } from "../../repository.js";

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
