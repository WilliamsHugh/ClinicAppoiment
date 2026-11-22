import { Router } from "express";
import type { UserRepository } from "../../repository.js";
import { requireInternalCaller, type InternalCredentials } from "../../middleware/internal-caller.js";
import { createPatientLookupHandler, createBatchPatientLookupHandler } from "../../internal-patients.js";

export function createInternalPatientsRouter(repository: Pick<UserRepository, "findPatientById" | "findPatientByUserId">, internalCredentials: InternalCredentials) {
  const router = Router();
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
