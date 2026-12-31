import { z } from "zod";
import { Router } from "express";
import { ok, wrap } from "../../http.js";
import { ApiError } from "../../middleware/errors.js";
import type { DoctorGuards } from "../../middleware/guards.js";
import type { DoctorRepository } from "../../repository.js";
import { localDateOf, validExactSlot } from "../../slots.js";
import { doctorLookupBody, parse, uuid, verifyBody } from "../../validation.js";
import { dayWindow } from "../availability/day-window.js";

type RouteRepository = Pick<DoctorRepository,
  "receptionRoster" | "allSchedules" | "allTimeOffs" | "findDoctor" | "findDoctorByUser" | "findDoctorsByIds" | "listDoctors"
>;

export function createInternalDoctorRouter(
  repository: RouteRepository,
  guards: Pick<DoctorGuards, "requireInternalCaller" | "requireDoctorByUserCaller">) {
  const router = Router();
  const { requireInternalCaller, requireDoctorByUserCaller } = guards;
  router.get("/internal/v1/doctors/reception", wrap(async (req, res) => {
    requireDoctorByUserCaller(req);
    const query = parse(z.union([z.object({ doctorId: uuid }).strict(), z.object({ specialtyId: uuid }).strict()]), req.query);
    const roster = await repository.receptionRoster(query);
    if (!roster) throw new ApiError(404, "SPECIALTY_NOT_FOUND", "Specialty not found");
    ok(res, roster);
  }));

  router.get("/internal/v1/doctors/name-matches", wrap(async (req, res) => {
    requireInternalCaller(req);
    const query = parse(z.object({ q: z.string().trim().min(1).max(100),
      page: z.coerce.number().int().min(1).max(1000000).default(1) }).strict(), req.query);
    const result = await repository.listDoctors({ ...query, limit: 100, literalNameMatch: true });
    ok(res, { items: result.items.map(({ id }) => ({ id })), total: result.total });
  }));

  router.post("/internal/v1/doctors/verify-slot", wrap(async (req, res) => {
    requireInternalCaller(req);
    const input = parse(verifyBody, req.body);
    const doctor = await repository.findDoctor(input.doctorId);
    if (!doctor?.isActive) { ok(res, { valid: false, reason: "DOCTOR_NOT_AVAILABLE" }); return; }
    const window = dayWindow(localDateOf(input.startAt));
    const schedules = await repository.allSchedules(input.doctorId);
    const timeOffs = await repository.allTimeOffs(input.doctorId, window.from, window.to);
    const valid = validExactSlot(input.startAt, input.endAt, schedules, timeOffs);
    ok(res, { valid, ...(valid ? {} : { reason: "SLOT_OUTSIDE_SCHEDULE" }) });
  }));

  router.get("/internal/v1/doctors/by-user/:userId", wrap(async (req, res) => {
    requireDoctorByUserCaller(req);
    const userId = parse(uuid, req.params.userId);
    const doctor = await repository.findDoctorByUser(userId);
    if (!doctor) throw new ApiError(404, "DOCTOR_NOT_FOUND", "Doctor profile not found");
    ok(res, { id: doctor.id, userId: doctor.userId, isActive: doctor.isActive });
  }));

  router.post("/internal/v1/doctors/lookup", wrap(async (req, res) => {
    requireInternalCaller(req);
    const input = parse(doctorLookupBody, req.body);
    const doctors = await repository.findDoctorsByIds(input.doctorIds);
    ok(res, {
      items: doctors.map((d) => ({
        id: d.id,
        displayName: d.displayName,
        specialtyId: d.specialtyId,
        isActive: d.isActive
      }))
    });
  }));

  return router;
}
