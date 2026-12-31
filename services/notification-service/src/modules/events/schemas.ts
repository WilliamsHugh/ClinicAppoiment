import { z } from "zod";

export const eventSchema = z.object({ eventId: z.string().min(1), type: z.enum(["appointment.created", "appointment.confirmed", "appointment.rescheduled", "appointment.cancelled", "appointment.checked_in", "medical-record.created", "medical-record.updated"]), payload: z.object({ audience: z.literal("reception").optional(), recipientUserId: z.string().uuid(), patientId: z.string().uuid().optional(), appointmentId: z.string().uuid().optional(), recordId: z.string().uuid().optional(), scheduledStartAt: z.string().datetime().optional() }) });
