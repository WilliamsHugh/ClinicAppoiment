import { receptionRoster, receptionRouting } from "./reception.js";
import { z } from "zod";
import { success, error } from "../../http/responses.js";
import { Router } from "express";
import type { UserRepository } from "../../repository.js";
import { requireInternalCaller, type InternalCredentials } from "../../middleware/internal-caller.js";
import { createDoctorEligibilityHandler } from "../../doctor-eligibility.js";

export function createInternalUsersRouter(repository: Pick<UserRepository, "findUserById" | "activeReception" | "activeAdminIds">, internalCredentials: InternalCredentials) {
  const router = Router();
  router.get("/internal/v1/users/:userId/doctor-eligibility",
    requireInternalCaller(["doctor"], internalCredentials), createDoctorEligibilityHandler(repository));

  router.get("/internal/v1/users/reception", requireInternalCaller(["appointment"], internalCredentials), async (req, res) => {
    const id = z.string().uuid().toLowerCase();
    const query = z.union([z.object({ staffId: id }).strict(), z.object({ doctorId: id }).strict()]).safeParse(req.query);
    if (!query.success) return res.status(400).json(error("VALIDATION_ERROR", "Expected staffId or doctorId"));
    if ("staffId" in query.data) {
      const staff = await repository.findUserById(query.data.staffId);
      if (staff?.role !== "STAFF" || staff.status !== "ACTIVE" || !staff.assignment)
        return res.json(success({ doctorIds: null }));
      const roster = await receptionRoster({ specialtyId: staff.assignment.specialtyId });
      if (!roster) return res.json(success({ doctorIds: null }));
      const routing = receptionRouting(await repository.activeReception(roster.specialtyId));
      return res.json(success({ doctorIds: routing.doctorsFor(staff.id, roster.doctors) }));
    }
    const roster = await receptionRoster(query.data);
    if (!roster) return res.status(404).json(error("DOCTOR_NOT_FOUND", "Doctor not found"));
    const routing = receptionRouting(await repository.activeReception(roster.specialtyId));
    const ids = routing.recipients(query.data.doctorId);
    return res.json(success({ recipientIds: ids.length ? ids : await repository.activeAdminIds() }));
  });

  return router;
}
