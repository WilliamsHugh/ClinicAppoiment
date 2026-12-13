import { createNameSearch } from "./name-search.js";
import { UpstreamUnavailableError } from "../middleware/errors.js";
import { appointmentIdSchema } from "../validation.js";
import type { DoctorSummary } from "./types.js";

export function createDoctorClient(doctorServiceUrl: string) {
  async function verifyDoctorSlot(doctorId: string, startAt: string, endAt: string,
    requestId?: string): Promise<boolean | null> {
    const internalToken = process.env.DOCTOR_INTERNAL_API_TOKEN;
    if (!internalToken || Buffer.byteLength(internalToken, "utf8") < 32) return null;
    const forwardedRequestId = requestId && /^[a-zA-Z0-9-]{1,80}$/.test(requestId) ? requestId : undefined;
    try {
      const response = await fetch(`${doctorServiceUrl}/internal/v1/doctors/verify-slot`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json", "X-Internal-Token": internalToken,
          ...(forwardedRequestId ? { "X-Request-Id": forwardedRequestId } : {})
        },
        body: JSON.stringify({ doctorId, startAt, endAt }),
        redirect: "error",
        signal: AbortSignal.timeout(3000)
      });
      if (!response.ok) return null;
      const body: unknown = await response.json();
      if (typeof body !== "object" || body === null) return null;
      const envelope = body as { success?: unknown; data?: unknown };
      if (envelope.success !== true || typeof envelope.data !== "object" || envelope.data === null) return null;
      const data = envelope.data as Record<string, unknown>;
      return typeof data.valid === "boolean" ? data.valid : null;
    } catch {
      return null;
    }
  }

  async function doctorIdForUser(userId: string, requestId?: string) {
    const token = process.env.DOCTOR_INTERNAL_API_TOKEN;
    if (!token || Buffer.byteLength(token, "utf8") < 32)
      throw new UpstreamUnavailableError("Doctor internal credential is unavailable");
    const forwardedRequestId = requestId && /^[a-zA-Z0-9-]{1,80}$/.test(requestId) ? requestId : undefined;
    try {
      const response = await fetch(`${doctorServiceUrl}/internal/v1/doctors/by-user/${encodeURIComponent(userId)}`, {
        headers: {
          "X-Internal-Token": token,
          ...(forwardedRequestId ? { "X-Request-Id": forwardedRequestId } : {})
        },
        redirect: "error", signal: AbortSignal.timeout(3000)
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new UpstreamUnavailableError("Doctor Service unavailable");
      const body = await response.json() as {
        success?: boolean;
        data?: { id?: string; userId?: string; isActive?: boolean }
      };
      if (body.success !== true || body.data?.userId !== userId ||
        !appointmentIdSchema.safeParse(body.data.id).success || typeof body.data.isActive !== "boolean")
        throw new UpstreamUnavailableError("Invalid doctor lookup response");
      return body.data.isActive ? body.data.id! : null;
    } catch (caught) {
      if (caught instanceof UpstreamUnavailableError) throw caught;
      throw new UpstreamUnavailableError("Doctor Service unavailable");
    }
  }

  async function lookupDoctors(doctorIds: string[], requestId?: string): Promise<Map<string, DoctorSummary>> {
    const result = new Map<string, DoctorSummary>();
    if (!doctorIds.length) return result;
    const token = process.env.DOCTOR_INTERNAL_API_TOKEN;
    if (!token || Buffer.byteLength(token, "utf8") < 32) {
      throw new UpstreamUnavailableError("Doctor internal credential is unavailable");
    }
    const forwardedRequestId = requestId && /^[a-zA-Z0-9-]{1,80}$/.test(requestId) ? requestId : undefined;

    try {
      const response = await fetch(`${doctorServiceUrl}/internal/v1/doctors/lookup`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Token": token,
          ...(forwardedRequestId ? { "X-Request-Id": forwardedRequestId } : {})
        },
        body: JSON.stringify({ doctorIds }),
        redirect: "error",
        signal: AbortSignal.timeout(3000)
      });
      if (!response.ok) {
        throw new UpstreamUnavailableError("Doctor Service lookup failed");
      }
      const body = await response.json() as {
        success?: boolean;
        data?: { items?: Array<{ id: string; displayName: string; specialtyId?: string; specialtyName?: string }> }
      };
      if (body.success && Array.isArray(body.data?.items)) {
        for (const d of body.data.items) {
          result.set(d.id, {
            id: d.id,
            displayName: d.displayName,
            specialtyId: d.specialtyId,
            specialtyName: d.specialtyName ?? null
          });
        }
        return result;
      }
      throw new UpstreamUnavailableError("Invalid Doctor Service response");
    } catch (err) {
      if (err instanceof UpstreamUnavailableError) throw err;
      throw new UpstreamUnavailableError("Doctor Service unavailable");
    }
  }

  return { searchNames: createNameSearch(doctorServiceUrl, "/internal/v1/doctors/name-matches", "DOCTOR_INTERNAL_API_TOKEN"), verifyDoctorSlot, doctorIdForUser, lookupDoctors };
}
export type DoctorClient = ReturnType<typeof createDoctorClient>;
