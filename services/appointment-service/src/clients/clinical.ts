import type { Request } from "express";
import { UpstreamUnavailableError } from "../middleware/errors.js";

export function createClinicalClient(medicalRecordServiceUrl: string) {
  async function verifyClinicalGrant(req: Request, grantId: string, patientId: string,
    appointmentId: string | undefined, doctorId: string): Promise<string | false | null> {
    const token = process.env.RECORD_APPOINTMENT_INTERNAL_API_TOKEN;
    const sessionId = req.header("X-Session-Id");
    if (!sessionId) return false;
    if (!token || Buffer.byteLength(token, "utf8") < 32) return null;
    try {
      const response = await fetch(`${medicalRecordServiceUrl}/internal/v1/medical-records/access-grants/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Internal-Token": token },
        body: JSON.stringify({ grantId, patientId, appointmentId, doctorId, sessionId }),
        redirect: "error", signal: AbortSignal.timeout(3000)
      });
      if (!response.ok) return null;
      const body = await response.json() as { success?: boolean; data?: { valid?: boolean; appointmentId?: string } };
      if (body.success !== true || typeof body.data?.valid !== "boolean") return null;
      if (!body.data.valid) return false;
      return typeof body.data.appointmentId === "string" ? body.data.appointmentId : null;
    } catch { return null; }
  }

  async function lookupFinalRecord(id: string): Promise<FinalRecord> {
    const token = process.env.APPOINTMENT_RECORD_INTERNAL_API_TOKEN!;
    const response = await fetch(`${medicalRecordServiceUrl}/internal/v1/medical-records/by-appointment/${id}`,
      { headers: { "X-Internal-Token": token }, redirect: "error", signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new UpstreamUnavailableError("Medical record lookup failed");
    const body = await response.json() as { success?: boolean; data?: FinalRecord };
    if (body.success !== true || !body.data) throw new UpstreamUnavailableError("Invalid medical record response");
    return body.data;
  }
  return { verifyClinicalGrant, lookupFinalRecord };
}
export type ClinicalClient = ReturnType<typeof createClinicalClient>;

export type FinalRecord = {
  id?: string; appointmentId?: string; patientId?: string; doctorId?: string;
  status?: string; createdBy?: string; updatedBy?: string
};
