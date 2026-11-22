import { z } from "zod";

export const prescription = z.object({
  medicineName: z.string().min(1),
  dosage: z.string().min(1),
  frequency: z.string().min(1),
  duration: z.string().min(1)
});

export const createSchema = z.object({
  appointmentId: z.string().uuid(),
  patientId: z.string().uuid(),
  doctorId: z.string().uuid(),
  symptoms: z.string().optional(),
  diagnosis: z.string().optional(),
  notes: z.string().optional(),
  treatmentPlan: z.string().optional(),
  prescription: z.array(prescription).default([]),
  status: z.enum(["DRAFT", "FINAL"]).default("DRAFT"),
  verificationProofId: z.string().optional(),
  contextId: z.string().uuid().optional(),
  expectedVersion: z.number().int().min(0).optional()
});

export const updateSchema = z.object({
  symptoms: z.string().optional(),
  diagnosis: z.string().optional(),
  notes: z.string().optional(),
  treatmentPlan: z.string().optional(),
  prescription: z.array(prescription).optional(),
  status: z.enum(["DRAFT", "FINAL"]).optional(),
  expectedVersion: z.number().int().min(1),
  verificationProofId: z.string().optional(),
  contextId: z.string().uuid().optional()
}).strict();

export const pagingSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  patientId: z.string().uuid().optional(),
  doctorId: z.string().uuid().optional(),
  appointmentId: z.string().uuid().optional(),
  status: z.enum(["DRAFT", "FINAL"]).optional(),
  scope: z.enum(["authored", "patient-history"]).optional(),
  view: z.enum(["summary", "detail"]).optional()
});
