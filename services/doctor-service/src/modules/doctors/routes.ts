import { Router } from "express";
import type { UserDirectory } from "../../dependencies.js";
import { ok, wrap } from "../../http.js";
import { ApiError } from "../../middleware/errors.js";
import { actor, requireRole } from "../../middleware/guards.js";
import type { DoctorRepository } from "../../repository.js";
import { doctorCreate, doctorQuery, doctorUpdate, parse, uuid } from "../../validation.js";
import type { SchedulePolicy } from "../schedules/policy.js";

type RouteRepository = Pick<DoctorRepository,
  "createDoctor" | "findDoctor" | "findDoctorByUser" | "findSpecialty" | "listDoctors" | "updateDoctor"
>;

export function createDoctorRouter(repository: RouteRepository, users: UserDirectory, occupied: SchedulePolicy["occupied"]) {
  const router = Router();
  router.get("/api/v1/doctors", wrap(async (req, res) => {
    const user = actor(req), query = parse(doctorQuery, req.query);
    ok(res, await repository.listDoctors({ ...query, isActive: user.role === "ADMIN" ? query.isActive : true }));
  }));
  router.get("/api/v1/doctors/me", wrap(async (req, res) => {
    const user = actor(req);
    requireRole(user, "DOCTOR");
    if (!uuid.safeParse(user.id).success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Invalid user ID");
    }
    const item = await repository.findDoctorByUser(user.id);
    if (!item || !item.isActive) {
      throw new ApiError(404, "DOCTOR_NOT_FOUND", "Doctor profile not found");
    }
    ok(res, item);
  }));
  router.post("/api/v1/doctors", wrap(async (req, res) => {
    requireRole(actor(req), "ADMIN");
    const input = parse(doctorCreate, req.body);
    const account = await users.findDoctorAccount(input.userId, String(res.getHeader("X-Request-Id")));
    if (!account || account.role !== "DOCTOR" || account.status !== "ACTIVE") {
      throw new ApiError(422, "DOCTOR_ACCOUNT_INVALID", "User must be an active doctor account");
    }
    const specialty = await repository.findSpecialty(input.specialtyId);
    if (!specialty?.isActive) throw new ApiError(422, "SPECIALTY_INVALID", "Specialty must be active");
    ok(res, await repository.createDoctor(input), 201);
  }));
  router.get("/api/v1/doctors/:id", wrap(async (req, res) => {
    const user = actor(req), id = parse(uuid, req.params.id);
    const item = await repository.findDoctor(id);
    if (!item || (!item.isActive && user.role !== "ADMIN")) throw new ApiError(404, "DOCTOR_NOT_FOUND", "Doctor not found");
    ok(res, item);
  }));
  router.patch("/api/v1/doctors/:id", wrap(async (req, res) => {
    requireRole(actor(req), "ADMIN");
    const id = parse(uuid, req.params.id), input = parse(doctorUpdate, req.body);
    const current = await repository.findDoctor(id);
    if (!current) throw new ApiError(404, "DOCTOR_NOT_FOUND", "Doctor not found");
    if (input.specialtyId) {
      const specialty = await repository.findSpecialty(input.specialtyId);
      if (!specialty?.isActive) throw new ApiError(422, "SPECIALTY_INVALID", "Specialty must be active");
    }
    if (input.isActive === false && current.isActive) {
      const booked = await occupied(id, new Date().toISOString(), undefined, String(res.getHeader("X-Request-Id")));
      if (booked.length) throw new ApiError(409, "SCHEDULE_CONFLICT_WITH_APPOINTMENTS",
        "Doctor has upcoming appointments", [{ count: booked.length, conflictingAppointmentCount: booked.length, affectedAppointmentsCount: booked.length }]);
    }
    ok(res, await repository.updateDoctor(id, input));
  }));

  return router;
}
