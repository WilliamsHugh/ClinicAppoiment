import { staffDoctors } from "./reception.js";
import { createNameSearch } from "./name-search.js";
import { UpstreamUnavailableError } from "../middleware/errors.js";
import { appointmentIdSchema } from "../validation.js";
import type { PatientSummary } from "./types.js";

export function createPatientClient(userServiceUrl: string) {
  async function patientIdForUser(userId: string) {
    try {
      const token = process.env.USER_APPOINTMENT_INTERNAL_API_TOKEN;
      if (!token || Buffer.byteLength(token, "utf8") < 32)
        throw new UpstreamUnavailableError("User internal credential is unavailable");
      const response = await fetch(
        `${userServiceUrl}/internal/v1/patients/by-user/${encodeURIComponent(userId)}`,
        { headers: { "X-Internal-Token": token }, redirect: "error", signal: AbortSignal.timeout(4000) });
      if (response.status === 404) return null;
      if (!response.ok) throw new UpstreamUnavailableError("User Service unavailable");
      const body = await response.json() as { success?: boolean; data?: { id?: string; userId?: string } };
      if (body.success !== true || body.data?.userId !== userId ||
        !appointmentIdSchema.safeParse(body.data.id).success)
        throw new UpstreamUnavailableError("Invalid patient lookup response");
      return body.data.id;
    } catch (caught) {
      if (caught instanceof UpstreamUnavailableError) throw caught;
      throw new UpstreamUnavailableError("User Service unavailable");
    }
  }

  async function patientExists(patientId: string): Promise<boolean | null> {
    try {
      const token = process.env.USER_APPOINTMENT_INTERNAL_API_TOKEN;
      if (!token || Buffer.byteLength(token, "utf8") < 32) return null;
      const response = await fetch(`${userServiceUrl}/internal/v1/patients/${encodeURIComponent(patientId)}`,
        { headers: { "X-Internal-Token": token }, redirect: "error", signal: AbortSignal.timeout(4000) });
      if (response.status === 404) return false;
      if (!response.ok) return null;
      const body = await response.json() as { success?: boolean; data?: { id?: string; userId?: string } };
      return body.success === true && body.data?.id === patientId &&
        appointmentIdSchema.safeParse(body.data.userId).success ? true : null;
    } catch { return null; }
  }

  async function lookupPatients(patientIds: string[], requestId?: string): Promise<Map<string, PatientSummary>> {
    const result = new Map<string, PatientSummary>();
    if (!patientIds.length) return result;
    const token = process.env.USER_APPOINTMENT_INTERNAL_API_TOKEN;
    if (!token || Buffer.byteLength(token, "utf8") < 32) {
      throw new UpstreamUnavailableError("User internal credential is unavailable");
    }
    const forwardedRequestId = requestId && /^[a-zA-Z0-9-]{1,80}$/.test(requestId) ? requestId : undefined;

    try {
      const response = await fetch(`${userServiceUrl}/internal/v1/patients/lookup`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Token": token,
          ...(forwardedRequestId ? { "X-Request-Id": forwardedRequestId } : {})
        },
        body: JSON.stringify({ patientIds }),
        redirect: "error",
        signal: AbortSignal.timeout(3000)
      });
      if (response.ok) {
        const body = await response.json() as { success?: boolean; data?: { items?: Array<{ id: string; fullName: string }> } };
        if (body.success && Array.isArray(body.data?.items)) {
          for (const p of body.data.items) {
            result.set(p.id, { id: p.id, fullName: p.fullName });
          }
          return result;
        }
      } else if (response.status !== 404) {
        throw new UpstreamUnavailableError("User Service lookup failed");
      }
    } catch (err) {
      if (err instanceof UpstreamUnavailableError) throw err;
      throw new UpstreamUnavailableError("User Service unavailable");
    }

    for (const pid of patientIds) {
      try {
        const response = await fetch(`${userServiceUrl}/internal/v1/patients/${encodeURIComponent(pid)}`, {
          headers: {
            "X-Internal-Token": token,
            ...(forwardedRequestId ? { "X-Request-Id": forwardedRequestId } : {})
          },
          redirect: "error",
          signal: AbortSignal.timeout(3000)
        });
        if (response.ok) {
          const body = await response.json() as { success?: boolean; data?: { id?: string; fullName?: string } };
          if (body.success && body.data?.id) {
            result.set(pid, { id: pid, fullName: body.data.fullName ?? "Patient" });
          }
        } else if (response.status !== 404) {
          throw new UpstreamUnavailableError("User Service lookup failed");
        }
      } catch (err) {
        if (err instanceof UpstreamUnavailableError) throw err;
        throw new UpstreamUnavailableError("User Service unavailable");
      }
    }
    return result;
  }

  return { staffDoctors: (id: string) => staffDoctors(userServiceUrl, id),
    searchNames: createNameSearch(userServiceUrl, "/internal/v1/patients/name-matches", "USER_APPOINTMENT_INTERNAL_API_TOKEN"), patientIdForUser, patientExists, lookupPatients };
}
export type PatientClient = ReturnType<typeof createPatientClient>;
