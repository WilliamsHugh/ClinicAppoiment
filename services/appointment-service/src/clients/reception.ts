import { z } from "zod";
import { UpstreamUnavailableError } from "../middleware/errors.js";

const ids = z.array(z.string().uuid());

async function lookup(base: string, query: { staffId: string } | { doctorId: string }, send: typeof fetch) {
  try {
    const token = process.env.USER_APPOINTMENT_INTERNAL_API_TOKEN;
    if (!token || Buffer.byteLength(token) < 32) throw new Error();
    const response = await send(`${base}/internal/v1/users/reception?${new URLSearchParams(query)}`, {
      headers: { "X-Internal-Token": token }, redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error();
    const envelope = z.object({ success: z.literal(true),
      data: "staffId" in query ? z.object({ doctorIds: ids.nullable() }) : z.object({ recipientIds: ids.min(1) }),
    });
    return envelope.parse(await response.json()).data;
  } catch {
    throw new UpstreamUnavailableError("Reception lookup unavailable");
  }
}

export async function staffDoctors(base: string, staffId: string) {
  const data = await lookup(base, { staffId }, fetch);
  return "doctorIds" in data ? data.doctorIds : null;
}

export async function receptionRecipients(base: string, doctorId: string, send: typeof fetch) {
  const data = await lookup(base, { doctorId }, send);
  if (!("recipientIds" in data)) throw new UpstreamUnavailableError("Invalid recipients");
  return data.recipientIds;
}
