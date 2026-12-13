import { z } from "zod";

export const grantSchema = z.object({
  verificationProofId: z.string().min(1).optional(),
  accessMode: z.enum(["CURRENT_ENCOUNTER", "AUTHORED_HISTORY"]),
  appointmentId: z.string().uuid(),
  patientId: z.string().uuid(),
  recordId: z.string().uuid().optional()
});
