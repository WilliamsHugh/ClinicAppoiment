import type { DoctorSummary, PatientSummary } from "../../clients/types.js";
import type { Appointment } from "../../repository.js";
export function toSummaryView(appointment: Appointment, namesMap?: { patients: Map<string, PatientSummary>; doctors: Map<string, DoctorSummary> }) {
  const item: Record<string, unknown> = {
    id: appointment.id,
    patientId: appointment.patientId,
    doctorId: appointment.doctorId,
    specialtyId: appointment.specialtyId ?? null,
    scheduledStartAt: appointment.scheduledStartAt,
    scheduledEndAt: appointment.scheduledEndAt,
    status: appointment.status
  };
  if (namesMap) {
    const p = namesMap.patients.get(appointment.patientId);
    item.patientSummary = p ? { id: p.id, fullName: p.fullName } : null;
    const d = namesMap.doctors.get(appointment.doctorId);
    item.doctorSummary = d ? { id: d.id, displayName: d.displayName } : null;
    item.specialtySummary = d?.specialtyId ? { id: d.specialtyId, name: d.specialtyName ?? null } : null;
  }
  return item;
}

export function toDetailView(appointment: Appointment, namesMap?: { patients: Map<string, PatientSummary>; doctors: Map<string, DoctorSummary> }) {
  const item: Record<string, unknown> = {
    id: appointment.id,
    patientId: appointment.patientId,
    doctorId: appointment.doctorId,
    specialtyId: appointment.specialtyId ?? null,
    scheduledStartAt: appointment.scheduledStartAt,
    scheduledEndAt: appointment.scheduledEndAt,
    reason: appointment.reason ?? null,
    status: appointment.status,
    createdBy: appointment.createdBy,
    updatedBy: appointment.updatedBy ?? null,
    createdAt: appointment.createdAt,
    updatedAt: appointment.updatedAt
  };
  if (namesMap) {
    const p = namesMap.patients.get(appointment.patientId);
    item.patientSummary = p ? { id: p.id, fullName: p.fullName } : null;
    const d = namesMap.doctors.get(appointment.doctorId);
    item.doctorSummary = d ? { id: d.id, displayName: d.displayName } : null;
    item.specialtySummary = d?.specialtyId ? { id: d.specialtyId, name: d.specialtyName ?? null } : null;
  }
  return item;
}
