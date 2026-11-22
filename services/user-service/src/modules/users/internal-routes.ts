import { Router } from "express";
import type { UserRepository } from "../../repository.js";
import { requireInternalCaller, type InternalCredentials } from "../../middleware/internal-caller.js";
import { createDoctorEligibilityHandler } from "../../doctor-eligibility.js";

export function createInternalUsersRouter(repository: Pick<UserRepository, "findUserById">, internalCredentials: InternalCredentials) {
  const router = Router();
  router.get("/internal/v1/users/:userId/doctor-eligibility",
    requireInternalCaller(["doctor"], internalCredentials), createDoctorEligibilityHandler(repository));

  return router;
}
