import { z } from "zod";
import { Router } from "express";
import type { UserRepository } from "../../repository.js";
import { requireInternalCaller, type InternalCredentials } from "../../middleware/internal-caller.js";
import { createPatientLookupHandler, createBatchPatientLookupHandler } from "../../internal-patients.js";

export function createInternalPatientsRouter(repository: Pick<UserRepository, "findPatientById" | "findPatientByUserId" | "findPatients">, internalCredentials: InternalCredentials) {
  const router = Router();
  router.get("/internal/v1/patients/name-matches", requireInternalCaller(["appointment"], internalCredentials), async (req, res) => {
    const parsed = z.object({ q: z.string().trim().min(1).max(100),
      page: z.coerce.number().int().min(1).max(1000000).default(1) }).strict().safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ success: false, error: { code: "VALIDATION_ERROR",
      message: "Invalid name query", details: [] } });
    const result = await repository.findPatients({ ...parsed.data, limit: 100, nameOnly: true });
    return res.json({ success: true, data: { items: result.items.map(({ id }) => ({ id })), total: result.total } });
  });

  router.post("/internal/v1/patients/lookup",
    requireInternalCaller(["appointment", "record"], internalCredentials),
    createBatchPatientLookupHandler(repository));

  router.get("/internal/v1/patients/by-user/:userId",
    requireInternalCaller(["appointment", "record"], internalCredentials),
    createPatientLookupHandler(repository, "userId"));

  router.get("/internal/v1/patients/:id",
    requireInternalCaller(["appointment", "record"], internalCredentials),
    createPatientLookupHandler(repository, "id"));

  return router;
}
