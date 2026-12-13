import { z } from "zod";
import { prescription } from "../records/schemas.js";

export const finalizationContextSchema = z.object({
  appointmentId: z.string().uuid(),
  recordId: z.string().uuid().optional(),
  expectedVersion: z.number().int().min(0),
  record: z.object({
    symptoms: z.string().optional(),
    diagnosis: z.string().optional(),
    notes: z.string().optional(),
    treatmentPlan: z.string().optional(),
    prescription: z.array(prescription).default([])
  })
});

export const finalizeSchema = z.object({
  contextId: z.string().min(1),
  verificationProofId: z.string().min(1).optional(),
  expectedVersion: z.number().int().min(1),
  record: z.object({
    symptoms: z.string().optional(),
    diagnosis: z.string().optional(),
    notes: z.string().optional(),
    treatmentPlan: z.string().optional(),
    prescription: z.array(prescription).default([])
  }).optional()
});
