import { createTokenReader, type ReadEnvironment } from "./internal-token.js";

type Appointment = { id: string; patientId: string; doctorId: string; status: string };
// Doctor Service can spend up to 10 seconds opening a PostgreSQL connection.
const DOCTOR_LOOKUP_TIMEOUT_MS = 11_000;

export function createClinicalClients(
  urls: { appointmentUrl: string; doctorUrl: string; userUrl: string },
  readEnvironment: ReadEnvironment
) {
  const { appointmentUrl, doctorUrl, userUrl } = urls;
  const requiredInternalToken = createTokenReader(readEnvironment);
  async function internalGet<T>(url: string, token?: string, timeoutMs = 4000): Promise<T | null> {
    const response = await fetch(url, {
      headers: token ? { "X-Internal-Token": token } : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Internal lookup failed: ${response.status}`);
    const body = await response.json() as { success: boolean; data: T };
    if (!body.success || !body.data) throw new Error("Invalid internal response");
    return body.data;
  }

  const patientByUser = (id: string) => internalGet<{ id: string; userId: string }>(
    `${userUrl}/internal/v1/patients/by-user/${encodeURIComponent(id)}`,
    requiredInternalToken("USER_RECORD_INTERNAL_API_TOKEN")
  );

  const patientById = (id: string) => internalGet<{ id: string; userId: string }>(
    `${userUrl}/internal/v1/patients/${encodeURIComponent(id)}`,
    requiredInternalToken("USER_RECORD_INTERNAL_API_TOKEN")
  );

  async function doctorByUser(id: string) {
    try {
      return await internalGet<{ id: string; userId: string; isActive: boolean }>(
        `${doctorUrl}/internal/v1/doctors/by-user/${encodeURIComponent(id)}`,
        requiredInternalToken("DOCTOR_INTERNAL_API_TOKEN"),
        DOCTOR_LOOKUP_TIMEOUT_MS
      );
    } catch (cause) {
      const error = new Error("Doctor Service profile lookup failed", { cause });
      error.name = "DoctorProfileLookupError";
      throw error;
    }
  }

  async function appointment(id: string) {
    const result = await internalGet<{ valid: boolean; appointment: Appointment }>(
      `${appointmentUrl}/internal/v1/appointments/${encodeURIComponent(id)}/verify-for-medical-record`,
      requiredInternalToken("APPOINTMENT_RECORD_INTERNAL_API_TOKEN")
    );
    return result?.valid ? result.appointment : null;
  }

  async function appointmentEligibility(id: string): Promise<Appointment | null> {
    const token = requiredInternalToken("APPOINTMENT_RECORD_INTERNAL_API_TOKEN");
    try {
      const postRes = await fetch(`${appointmentUrl}/internal/v1/appointments/${encodeURIComponent(id)}/check-eligibility`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Internal-Token": token },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(4000)
      });
      if (postRes.ok) {
        const data = await postRes.json() as { success?: boolean; data?: { eligible?: boolean; status?: string; doctorId?: string; patientId?: string } };
        if (data.data?.status && data.data?.doctorId && data.data?.patientId) {
          return { id, patientId: data.data.patientId, doctorId: data.data.doctorId, status: data.data.status };
        }
      }
    } catch {
      // fallback to verify-for-medical-record
    }
    return appointment(id);
  }

  async function allowedDoctor(userId: string, doctorId: string) {
    const doctor = await doctorByUser(userId);
    return doctor?.isActive && doctor.id === doctorId;
  }

  async function verifyMfaProof(params: {
    proofId: string;
    purpose: "OPEN_CLINICAL_RECORDS" | "FINALIZE_MEDICAL_RECORD";
    actorUserId: string;
    sessionId: string;
    context: Record<string, unknown>;
  }): Promise<{ valid: boolean; reason?: string }> {
    try {
      const response = await fetch(`${userUrl}/internal/v1/auth/mfa/proofs/verify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Token": requiredInternalToken("USER_RECORD_INTERNAL_API_TOKEN")
        },
        body: JSON.stringify({
          proofId: params.proofId,
          proof_token: params.proofId,
          purpose: params.purpose,
          actorUserId: params.actorUserId,
          actor_id: params.actorUserId,
          sessionId: params.sessionId,
          session_id: params.sessionId,
          context: params.context
        }),
        signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) {
        if (response.status === 401 || response.status === 403 || response.status === 404) {
          return { valid: false, reason: "PROOF_INVALID" };
        }
        throw new Error(`User Service proof verify returned ${response.status}`);
      }
      const body = await response.json() as { success?: boolean; data?: { valid?: boolean; reason?: string } };
      return { valid: body.success === true && body.data?.valid === true, reason: body.data?.reason };
    } catch (error) {
      if (error instanceof Error && error.message.includes("User Service proof verify returned")) throw error;
      throw new Error(`User Service unavailable: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }

  async function verifyClinicalSession(authorization: string | undefined, userId: string, sessionId: string, requestId?: string) {
    if (!authorization || !/^Bearer \S+$/i.test(authorization)) return null;
    const response = await fetch(`${userUrl}/internal/v1/auth/clinical-session`, {
      headers: {
        Authorization: authorization,
        "X-Internal-Token": requiredInternalToken("USER_RECORD_INTERNAL_API_TOKEN"),
        ...(requestId ? { "X-Request-Id": requestId } : {})
      },
      redirect: "error", signal: AbortSignal.timeout(11_000)
    });
    if (response.status === 401 || response.status === 403 || response.status === 404) return null;
    if (!response.ok) throw new Error(`User Service session verification failed: ${response.status}`);
    const body = await response.json() as { success?: boolean; data?: {
      userId?: string; sessionId?: string; role?: string; status?: string; accountStatus?: string; mfaVerifiedAt?: string | null;
      idleExpiresAt?: string; absoluteExpiresAt?: string;
    } };
    const session = body.data;
    if (body.success !== true || session?.userId !== userId || session.sessionId !== sessionId ||
      session.role !== "DOCTOR" || session.status !== "ACTIVE" || session.accountStatus !== "ACTIVE" ||
      !session.mfaVerifiedAt || !session.idleExpiresAt || !session.absoluteExpiresAt) return null;
    const expiresAt = new Date(session.absoluteExpiresAt);
    if (!(Math.min(expiresAt.getTime(), Date.parse(session.idleExpiresAt)) > Date.now())) return null;
    return { expiresAt };
  }

  return { patientByUser, patientById, doctorByUser, appointmentEligibility, allowedDoctor, verifyMfaProof, verifyClinicalSession };
}

export type ClinicalClients = ReturnType<typeof createClinicalClients>;
