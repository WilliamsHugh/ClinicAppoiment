import { Router } from "express";
import { ok, wrap } from "../../http.js";
import { ApiError } from "../../middleware/errors.js";
import type { DoctorGuards } from "../../middleware/guards.js";
import { actor } from "../../middleware/guards.js";
import type { DoctorTimeOff, Slot } from "../../models.js";
import type { DoctorRepository } from "../../repository.js";
import { overlaps } from "../../slots.js";
import { pagination, parse, scheduleCreate, scheduleUpdate, timeOffCreate, timeOffUpdate, uuid } from "../../validation.js";
import { validateSchedule, validateTimeOff, type SchedulePolicy } from "./policy.js";

type RouteRepository = Pick<DoctorRepository,
  "allSchedules" | "allTimeOffs" | "createSchedule" | "createTimeOff" | "findDoctor" | "findSchedule" | "findTimeOff" | "listSchedules" | "listTimeOffs" | "updateSchedule" | "updateTimeOff"
>;

export function createScheduleRouter(repository: RouteRepository, canManage: DoctorGuards["canManage"], policy: SchedulePolicy) {
  const router = Router();
  const { occupied, protectExistingAppointments } = policy;
  router.get("/api/v1/doctors/:id/schedules", wrap(async (req, res) => {
    const user = actor(req);
    const id = parse(uuid, req.params.id), query = parse(pagination, req.query);
    const doctor = await repository.findDoctor(id);
    if (!doctor || (!doctor.isActive && user.role !== "ADMIN")) throw new ApiError(404, "DOCTOR_NOT_FOUND", "Doctor not found");
    ok(res, await repository.listSchedules(id, query));
  }));
  router.post("/api/v1/doctors/:id/schedules", wrap(async (req, res) => {
    const doctorId = parse(uuid, req.params.id);
    await canManage(req, doctorId);
    const input = parse(scheduleCreate, req.body);
    validateSchedule(input);
    const result = await repository.createSchedule({ doctorId, ...input });
    if (!result) throw new ApiError(404, "DOCTOR_NOT_FOUND", "Doctor not found");
    ok(res, result, 201);
  }));
  router.patch("/api/v1/schedules/:id", wrap(async (req, res) => {
    const id = parse(uuid, req.params.id), input = parse(scheduleUpdate, req.body);
    const current = await repository.findSchedule(id);
    if (!current) throw new ApiError(404, "SCHEDULE_NOT_FOUND", "Schedule not found");
    await canManage(req, current.doctorId);
    const proposed = { ...current, ...input };
    validateSchedule(proposed);
    const schedules = await repository.allSchedules(current.doctorId);
    const proposedSchedules = schedules.filter((item) => item.id !== id);
    if (proposed.isActive) proposedSchedules.push(proposed);
    const timeOffs = await repository.allTimeOffs(current.doctorId, new Date().toISOString(), "9999-12-31T23:59:59.999Z");
    await protectExistingAppointments(current.doctorId, proposedSchedules, timeOffs, String(res.getHeader("X-Request-Id")));
    ok(res, await repository.updateSchedule(id, proposed));
  }));

  router.get("/api/v1/doctors/:id/time-offs", wrap(async (req, res) => {
    const id = parse(uuid, req.params.id), query = parse(pagination, req.query);
    await canManage(req, id);
    if (!await repository.findDoctor(id)) throw new ApiError(404, "DOCTOR_NOT_FOUND", "Doctor not found");
    ok(res, await repository.listTimeOffs(id, query));
  }));
  router.post("/api/v1/doctors/:id/time-offs", wrap(async (req, res) => {
    const doctorId = parse(uuid, req.params.id);
    await canManage(req, doctorId);
    if (!await repository.findDoctor(doctorId)) throw new ApiError(404, "DOCTOR_NOT_FOUND", "Doctor not found");
    const input = parse(timeOffCreate, req.body);
    validateTimeOff(input);
    const proposed: Slot = { startAt: input.startAt, endAt: input.endAt };
    const booked = await occupied(doctorId, input.startAt, input.endAt, String(res.getHeader("X-Request-Id")));
    const conflicts = booked.filter((slot) => overlaps(slot, proposed));
    if (conflicts.length) throw new ApiError(409, "SCHEDULE_CONFLICT_WITH_APPOINTMENTS",
      "Time off overlaps existing appointments", [{ count: conflicts.length, conflictingAppointmentCount: conflicts.length, affectedAppointmentsCount: conflicts.length }]);
    ok(res, await repository.createTimeOff({ doctorId, ...input, reason: input.reason ?? undefined }), 201);
  }));
  router.patch("/api/v1/doctors/:doctorId/time-offs/:timeOffId", wrap(async (req, res) => {
    const doctorId = parse(uuid, req.params.doctorId);
    const timeOffId = parse(uuid, req.params.timeOffId);
    const input = parse(timeOffUpdate, req.body);
    await canManage(req, doctorId);
    const current = await repository.findTimeOff(timeOffId);
    if (!current) throw new ApiError(404, "TIME_OFF_NOT_FOUND", "Time off not found");
    if (current.doctorId !== doctorId) throw new ApiError(404, "TIME_OFF_NOT_FOUND", "Time off not found");
    const proposed: DoctorTimeOff = { ...current, ...input };
    validateTimeOff(proposed);
    const booked = await occupied(current.doctorId, proposed.startAt, proposed.endAt, String(res.getHeader("X-Request-Id")));
    const conflicts = booked.filter((slot) => overlaps(slot, proposed));
    if (conflicts.length) throw new ApiError(409, "SCHEDULE_CONFLICT_WITH_APPOINTMENTS",
      "Time off overlaps existing appointments", [{ count: conflicts.length, conflictingAppointmentCount: conflicts.length, affectedAppointmentsCount: conflicts.length }]);
    ok(res, await repository.updateTimeOff(timeOffId, proposed));
  }));

  return router;
}
