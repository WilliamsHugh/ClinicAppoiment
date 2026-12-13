import { z } from "zod";
import { ApiError } from "./middleware/errors.js";
export const uuid = z.string().uuid();
export const pagination = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) });
export const booleanQuery = z.enum(["true", "false"]).transform((value) => value === "true");
export const specialtyQuery = pagination.extend({ q: z.string().trim().max(100).optional(), isActive: booleanQuery.optional() });
export const doctorQuery = specialtyQuery.extend({ specialtyId: uuid.optional() });
export const specialtyCreate = z.object({ name: z.string().trim().min(2).max(120), description: z.string().trim().max(2000).optional() }).strict();
export const specialtyUpdate = specialtyCreate.partial().extend({ isActive: z.boolean().optional() });
export const doctorCreate = z.object({ userId: uuid, specialtyId: uuid, displayName: z.string().trim().min(2).max(160), bio: z.string().trim().max(4000).optional() }).strict();
export const doctorUpdate = z.object({
  specialtyId: uuid.optional(), displayName: z.string().trim().min(2).max(160).optional(),
  bio: z.string().trim().max(4000).nullable().optional(), isActive: z.boolean().optional()
}).strict();
export const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const scheduleFields = z.object({
  weekday: z.number().int().min(0).max(6), startTime: clock,
  endTime: clock, slotDurationMinutes: z.number().int().min(5).max(240), isActive: z.boolean().optional()
}).strict();
export const scheduleCreate = scheduleFields.omit({ isActive: true });
export const scheduleUpdate = scheduleFields.partial();
export const timeOffFields = z.object({
  startAt: z.string().datetime(), endAt: z.string().datetime(),
  reason: z.string().trim().max(500).nullable().optional()
}).strict();
export const timeOffCreate = timeOffFields;
export const timeOffUpdate = timeOffFields.partial();
export const verifyBody = z.object({ doctorId: uuid, startAt: z.string().datetime(), endAt: z.string().datetime() }).strict();
export const doctorLookupBody = z.object({ doctorIds: z.array(uuid).max(100) }).strict();

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Request validation failed", parsed.error.issues);
  return parsed.data;
}
