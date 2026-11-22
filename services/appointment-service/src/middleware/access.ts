import type { Request } from "express";
import type { DoctorClient } from "../clients/doctor.js";
import type { PatientClient } from "../clients/patient.js";
import { currentRole, currentUserId } from "./guards.js";

export function createAppointmentAccess(
  patientIdForUser: PatientClient["patientIdForUser"],
  doctorIdForUser: DoctorClient["doctorIdForUser"]
) {
  async function patientCanAccess(req: Request, patientId: string) {
    if (currentRole(req) !== "PATIENT") return true;
    return await patientIdForUser(currentUserId(req)) === patientId;
  }

  async function canAccessAppointment(req: Request, appointment: { patientId: string; doctorId: string }) {
    if (currentRole(req) === "PATIENT") return patientCanAccess(req, appointment.patientId);
    if (currentRole(req) === "DOCTOR")
      return await doctorIdForUser(currentUserId(req), req.header("X-Request-Id") ?? undefined) === appointment.doctorId;
    return currentRole(req) === "STAFF" || currentRole(req) === "ADMIN";
  }

  return { patientCanAccess, canAccessAppointment };
}
export type AppointmentAccess = ReturnType<typeof createAppointmentAccess>;
