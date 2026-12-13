import type { AppointmentStatus } from "@clinic/shared-types";
import type { ApiClient } from "../../lib/api/client";
import type { Doctor, Specialty } from "../doctors/doctor-api";

export interface Appointment {
  id: string;
  patientId: string;
  doctorId: string;
  specialtyId?: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  reason?: string;
  status: AppointmentStatus;
  idempotencyKey?: string;
  createdBy: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
  patientName?: string;
  doctorName?: string;
  specialtyName?: string;
  patientSummary?: { id: string; fullName?: string | null } | null;
  doctorSummary?: { id: string; displayName?: string | null } | null;
  specialtySummary?: { id: string; name?: string | null } | null;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

export interface AppointmentQuery {
  page?: number;
  limit?: number;
  status?: AppointmentStatus;
  from?: string;
  to?: string;
  patientId?: string;
  doctorId?: string;
  include?: "names";
}

export interface PatientProfile {
  id: string;
  userId: string;
  fullName?: string;
  phoneNumber?: string;
  dateOfBirth?: string;
}

function listParams(query: AppointmentQuery) {
  return { ...query, page: query.page ?? 1, limit: query.limit ?? 20, view: "summary" };
}

export const appointmentApi = (client: ApiClient) => ({
  list: (query: AppointmentQuery = {}, forceRefresh = false) =>
    client.get<Page<Appointment>>("/api/v1/appointments", { query: listParams(query), forceRefresh }),

  cachedList: (query: AppointmentQuery) => {
    const cached = client.cached<Page<Appointment>>("/api/v1/appointments", listParams(query));
    return cached && Array.isArray(cached.result.data?.items) ? cached : undefined;
  },

  get: (id: string) => client.get<Appointment>(`/api/v1/appointments/${id}`),

  confirm: (id: string, reason?: string, idempotencyKey?: string) =>
    client.patch<Appointment>(`/api/v1/appointments/${id}/confirm`, {
      body: reason ? { reason } : {},
      idempotencyKey,
    }),

  cancel: (id: string, reason?: string, idempotencyKey?: string) =>
    client.patch<Appointment>(`/api/v1/appointments/${id}/cancel`, {
      body: reason ? { reason } : {},
      idempotencyKey,
    }),

  checkIn: (id: string, reason?: string, idempotencyKey?: string) =>
    client.patch<Appointment>(`/api/v1/appointments/${id}/check-in`, {
      body: reason ? { reason } : {},
      idempotencyKey,
    }),

  noShow: (id: string, reason?: string, idempotencyKey?: string) =>
    client.patch<Appointment>(`/api/v1/appointments/${id}/no-show`, {
      body: reason ? { reason } : {},
      idempotencyKey,
    }),

  getPatient: (patientId: string, appointmentId?: string) =>
    client.get<PatientProfile>(`/api/v1/patients/${patientId}`, {
      query: appointmentId ? { appointmentId } : undefined,
    }),

  doctors: () =>
    client.get<Page<Doctor>>("/api/v1/doctors", {
      query: { limit: 100 },
    }),

  specialties: () =>
    client.get<Page<Specialty>>("/api/v1/specialties", {
      query: { limit: 100 },
    }),
});
