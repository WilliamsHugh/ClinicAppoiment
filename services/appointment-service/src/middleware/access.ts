import type { Request, RequestHandler } from "express";
import { error } from "../http.js";
import { appointmentIdSchema } from "../validation.js";
import type { DoctorClient } from "../clients/doctor.js";
import type { PatientClient } from "../clients/patient.js";
import { currentRole, currentUserId } from "./guards.js";

const scopes = new WeakMap<Request, string[]>();

export function staffScope(req: Request) {
  return currentRole(req) === "STAFF" ? scopes.get(req) ?? [] : undefined;
}

export function loadStaffScope(lookup: PatientClient["staffDoctors"]): RequestHandler {
  return async (req, res, next) => {
    if (currentRole(req) === "STAFF" && appointmentIdSchema.safeParse(currentUserId(req)).success) {
      const ids = await lookup(currentUserId(req));
      if (!ids) return res.status(403).json(error("STAFF_UNASSIGNED", "Bạn cần được quản trị viên phân khoa để xử lý lịch."));
      scopes.set(req, ids);
    }
    next();
  };
}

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
    return currentRole(req) === "ADMIN" || Boolean(staffScope(req)?.includes(appointment.doctorId));
  }

  return { patientCanAccess, canAccessAppointment };
}
export type AppointmentAccess = ReturnType<typeof createAppointmentAccess>;
