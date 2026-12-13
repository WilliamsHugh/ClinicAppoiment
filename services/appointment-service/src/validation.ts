import { z } from "zod";
export const createAppointmentSchema = z.object({
  patientId: z.string().uuid().optional(),
  doctorId: z.string().uuid(),
  specialtyId: z.string().uuid().optional(),
  scheduledStartAt: z.string().datetime(),
  scheduledEndAt: z.string().datetime(),
  reason: z.string().trim().max(500).optional()
}).strict();
export const statusEnum = z.enum(["PENDING", "CONFIRMED", "CHECKED_IN", "COMPLETED", "CANCELLED", "NO_SHOW"]);
export const statusQuery = z.preprocess((val) => {
  if (val === undefined) return undefined;
  const rawList = Array.isArray(val) ? val : [val];
  const items: string[] = [];
  for (const raw of rawList) {
    if (typeof raw !== "string") return "__INVALID__";
    for (const part of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
      items.push(part);
    }
  }
  if (items.length === 0) return "__INVALID__";
  return items.length === 1 ? items[0] : items;
}, z.union([statusEnum, z.array(statusEnum)]).optional());

export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  patientId: z.string().uuid().optional(),
  doctorId: z.string().uuid().optional(),
  status: statusQuery,
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  q: z.string().trim().min(1).max(100).optional(),
  include: z.enum(["names"]).optional(),
  view: z.enum(["summary", "detail"]).default("summary"),
  sort: z.enum(["scheduledStartAt:asc", "scheduledStartAt:desc"]).optional()
}).strict();
export const summaryQuerySchema = z.object({
  from: z.string().datetime(),
  to: z.string().datetime(),
  doctorId: z.string().uuid().optional(),
  status: statusQuery
}).strict();
export const rescheduleSchema = z.object({
  scheduledStartAt: z.string().datetime(),
  scheduledEndAt: z.string().datetime(), reason: z.string().trim().max(500).optional()
}).strict();
export const transitionBodySchema = z.object({ reason: z.string().trim().max(500).optional() }).strict();
export const appointmentIdSchema = z.string().uuid();
export const completionSchema = z.object({
  record_id: z.string().uuid().optional(),
  recordId: z.string().uuid().optional(),
  doctor_id: z.string().uuid().optional(),
  doctorId: z.string().uuid().optional(),
  proof_token: z.string().optional(),
  proofToken: z.string().optional()
}).refine((data) => Boolean(data.record_id || data.recordId), {
  message: "record_id is required"
});

export function validInterval(start: string, end: string) { return Date.parse(start) < Date.parse(end); }
export function normalized(value: string) { return new Date(value).toISOString(); }
export const occupiedSlotsQuerySchema = z.object({
  doctorId: z.string().uuid(),
  from: z.string().datetime(),
  to: z.string().datetime().optional()
});

export const idempotencyKeySchema = z.string().trim().min(16).max(255);
