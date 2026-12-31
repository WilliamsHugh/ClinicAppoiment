import { Router } from "express";
import type { ClinicalClient } from "../../clients/clinical.js";
import type { DoctorClient } from "../../clients/doctor.js";
import type { PatientClient } from "../../clients/patient.js";
import type { DoctorSummary, PatientSummary } from "../../clients/types.js";
import { error, success } from "../../http.js";
import { staffScope, type AppointmentAccess } from "../../middleware/access.js";
import { bookingError, UpstreamUnavailableError } from "../../middleware/errors.js";
import { currentRole, currentUserId, requireRoles } from "../../middleware/guards.js";
import type { AppointmentStore } from "../../store.js";
import { appointmentIdSchema, listQuerySchema, summaryQuerySchema, validInterval } from "../../validation.js";
import { toDetailView, toSummaryView } from "./views.js";

export function createAppointmentQueryRouter(store: Pick<AppointmentStore, "list" | "summary" | "findById">,
  patient: Pick<PatientClient, "patientIdForUser" | "lookupPatients" | "searchNames">,
  doctor: Pick<DoctorClient, "doctorIdForUser" | "lookupDoctors" | "searchNames">,
  verifyClinicalGrant: ClinicalClient["verifyClinicalGrant"],
  canAccessAppointment: AppointmentAccess["canAccessAppointment"]) {
  const router = Router();
  const { patientIdForUser, lookupPatients } = patient;
  const { doctorIdForUser, lookupDoctors } = doctor;
  router.get("/api/v1/appointments", requireRoles("PATIENT", "DOCTOR", "STAFF", "ADMIN"), async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success || (parsed.data.from && parsed.data.to && !validInterval(parsed.data.from, parsed.data.to)))
      return res.status(400).json(error("VALIDATION_ERROR", "Invalid list query", parsed.success ? [] : parsed.error.issues));
    const role = currentRole(req);
    const ownPatientId = role === "PATIENT"
      ? await patientIdForUser(currentUserId(req))
      : undefined;
    const ownDoctorId = role === "DOCTOR"
      ? await doctorIdForUser(currentUserId(req), req.header("X-Request-Id") ?? undefined)
      : undefined;
    if (role === "PATIENT" && !ownPatientId) {
      return res.status(403).json(error("PATIENT_PROFILE_NOT_FOUND", "Patient profile not found"));
    }
    if (role === "DOCTOR" && !ownDoctorId) {
      return res.status(403).json(error("DOCTOR_PROFILE_NOT_FOUND", "Doctor profile not found"));
    }

    const { page, limit, view, include, q, sort, ...filters } = parsed.data;

    const doctorDetail = view === "detail" && role === "DOCTOR";
    if (doctorDetail && !filters.patientId)
      return res.status(400).json(error("VALIDATION_ERROR", "patientId is required for doctor detail view"));

    try {
      let appointmentId: string | undefined;
      if (doctorDetail) {
        const grant = req.header("X-Clinical-Grant");
        if (!grant) return res.status(403).json(error("CLINICAL_VERIFICATION_REQUIRED", "Clinical access grant is required"));
        const verified = await verifyClinicalGrant(req, grant, filters.patientId!, undefined, ownDoctorId!);
        if (verified === null) return res.status(503).json(error("DEPENDENCY_UNAVAILABLE", "Clinical grant verification is unavailable"));
        if (!verified) return res.status(403).json(error("CLINICAL_VERIFICATION_REQUIRED", "Clinical grant is invalid for this encounter"));
        appointmentId = verified;
      }
      const requestId = req.header("X-Request-Id");
      const [matchedPatientIds, matchedDoctorIds] = q
        ? await Promise.all([patient.searchNames(q, requestId), doctor.searchNames(q, requestId)])
        : [undefined, undefined];
      const listResult = await store.list({
        matchedPatientIds,
        matchedDoctorIds,
        appointmentId,
        ...filters,
        patientId: ownPatientId ?? filters.patientId,
        allowedDoctorIds: staffScope(req),
        doctorId: ownDoctorId ?? filters.doctorId,
        q,
        sort,
        allowedReasonSearch: role !== "DOCTOR" || doctorDetail
      }, page, limit);

      let namesMap: { patients: Map<string, PatientSummary>; doctors: Map<string, DoctorSummary> } | undefined;
      if (include === "names") {
        const patientIds = Array.from(new Set(listResult.items.map((i) => i.patientId)));
        const doctorIds = Array.from(new Set(listResult.items.map((i) => i.doctorId)));
        const [patients, doctors] = await Promise.all([
          lookupPatients(patientIds, req.header("X-Request-Id") ?? undefined),
          lookupDoctors(doctorIds, req.header("X-Request-Id") ?? undefined)
        ]);
        namesMap = { patients, doctors };
      }

      const items = listResult.items.map((item) =>
        view === "detail" ? toDetailView(item, namesMap) : toSummaryView(item, namesMap)
      );

      return res.json(success({
        items,
        page: listResult.page,
        limit: listResult.limit,
        total: listResult.total
      }));
    } catch (caught) {
      if (caught instanceof UpstreamUnavailableError) {
        return res.status(503).json(error("DEPENDENCY_UNAVAILABLE", caught.message));
      }
      return bookingError(res, caught);
    }
  });

  router.get("/api/v1/appointments/summary", requireRoles("DOCTOR", "STAFF", "ADMIN"), async (req, res) => {
    const parsed = summaryQuerySchema.safeParse(req.query);
    if (!parsed.success || !validInterval(parsed.data.from, parsed.data.to)) {
      return res.status(400).json(error("VALIDATION_ERROR", "Invalid summary query", parsed.success ? [] : parsed.error.issues));
    }
    const role = currentRole(req);
    const ownDoctorId = role === "DOCTOR"
      ? await doctorIdForUser(currentUserId(req), req.header("X-Request-Id") ?? undefined)
      : undefined;
    if (role === "DOCTOR" && !ownDoctorId) {
      return res.status(403).json(error("DOCTOR_PROFILE_NOT_FOUND", "Doctor profile not found"));
    }

    try {
      const summaryData = await store.summary({
        allowedDoctorIds: staffScope(req),
        doctorId: ownDoctorId ?? parsed.data.doctorId,
        status: parsed.data.status
      }, parsed.data.from, parsed.data.to);

      return res.json(success(summaryData));
    } catch (caught) {
      if (caught instanceof UpstreamUnavailableError) {
        return res.status(503).json(error("DEPENDENCY_UNAVAILABLE", caught.message));
      }
      return bookingError(res, caught);
    }
  });
  router.get("/api/v1/appointments/:id", requireRoles("PATIENT", "DOCTOR", "STAFF", "ADMIN"), async (req, res) => {
    const id = String(req.params.id);
    if (!appointmentIdSchema.safeParse(id).success)
      return res.status(400).json(error("VALIDATION_ERROR", "Invalid appointment ID"));
    const appointment = await store.findById(id);
    if (!appointment) return res.status(404).json(error("APPOINTMENT_NOT_FOUND", "Appointment not found"));
    if (!(await canAccessAppointment(req, appointment))) {
      return res.status(403).json(error("ACCESS_DENIED", "Appointment access denied"));
    }

    const role = currentRole(req);
    const view = req.query.view === "detail" ? "detail" : "summary";
    const include = req.query.include;

    if (view === "detail" && role === "DOCTOR") {
      if (appointment.status === "CANCELLED" || appointment.status === "NO_SHOW") {
        return res.status(403).json(error("CLINICAL_ACCESS_DENIED", "Cancelled or no-show appointments do not grant clinical access"));
      }
      const grant = req.header("X-Clinical-Grant");
      if (!grant) {
        return res.status(403).json(error("CLINICAL_VERIFICATION_REQUIRED", "Clinical access grant is required for detail view"));
      }
      const valid = await verifyClinicalGrant(req, grant, appointment.patientId, appointment.id, appointment.doctorId);
      if (valid === null) return res.status(503).json(error("DEPENDENCY_UNAVAILABLE", "Clinical grant verification is unavailable"));
      if (valid !== appointment.id) return res.status(403).json(error("CLINICAL_VERIFICATION_REQUIRED", "Clinical grant is invalid for this appointment"));
    }

    let namesMap: { patients: Map<string, PatientSummary>; doctors: Map<string, DoctorSummary> } | undefined;
    if (include === "names") {
      try {
        const [patients, doctors] = await Promise.all([
          lookupPatients([appointment.patientId], req.header("X-Request-Id") ?? undefined),
          lookupDoctors([appointment.doctorId], req.header("X-Request-Id") ?? undefined)
        ]);
        namesMap = { patients, doctors };
      } catch (caught) {
        if (caught instanceof UpstreamUnavailableError) {
          return res.status(503).json(error("DEPENDENCY_UNAVAILABLE", caught.message));
        }
        throw caught;
      }
    }

    const result = view === "detail" ? toDetailView(appointment, namesMap) : toSummaryView(appointment, namesMap);
    return res.json(success(result));
  });

  return router;
}
