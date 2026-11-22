import { z } from "zod";

export const paging = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20), status: z.enum(["UNREAD", "READ", "FAILED"]).optional() });
export const readAllSchema = z.object({ readBefore: z.string().datetime().optional() }).optional();
