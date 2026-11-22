import { Router } from "express";
import { z } from "zod";
import { ok, wrap } from "../../http.js";
import { ApiError } from "../../middleware/errors.js";
import { actor } from "../../middleware/guards.js";
import type { DoctorRepository } from "../../repository.js";
import { candidateSlots, overlaps } from "../../slots.js";
import { parse, uuid } from "../../validation.js";
import type { SchedulePolicy } from "../schedules/policy.js";
import { dayWindow } from "./day-window.js";

type RouteRepository = Pick<DoctorRepository,
  "allSchedules" | "allTimeOffs" | "findDoctor"
>;

export function createAvailabilityRouter(repository: RouteRepository, occupied: SchedulePolicy["occupied"]) {
  const router = Router();
  router.get("/api/v1/doctors/:id/available-slots", wrap(async (req, res) => {
    actor(req);
    const id = parse(uuid, req.params.id), date = parse(z.string(), req.query.date);
    const window = dayWindow(date);
    const doctor = await repository.findDoctor(id);
    if (!doctor?.isActive) throw new ApiError(404, "DOCTOR_NOT_FOUND", "Doctor not found");
    const schedules = await repository.allSchedules(id);
    const timeOffs = await repository.allTimeOffs(id, window.from, window.to);
    const candidates = candidateSlots(date, schedules, timeOffs);
    const booked = await occupied(id, window.from, window.to, String(res.getHeader("X-Request-Id")));
    ok(res, candidates.filter((slot) => !booked.some((occupiedSlot) => overlaps(slot, occupiedSlot))));
  }));

  return router;
}
