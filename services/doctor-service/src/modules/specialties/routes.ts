import { Router } from "express";
import { ok, wrap } from "../../http.js";
import { ApiError } from "../../middleware/errors.js";
import { actor, requireRole } from "../../middleware/guards.js";
import type { DoctorRepository } from "../../repository.js";
import { parse, specialtyCreate, specialtyQuery, specialtyUpdate, uuid } from "../../validation.js";

type RouteRepository = Pick<DoctorRepository,
  "createSpecialty" | "listSpecialties" | "updateSpecialty"
>;

export function createSpecialtyRouter(repository: RouteRepository) {
  const router = Router();
  router.get("/api/v1/specialties", wrap(async (req, res) => {
    const user = actor(req), query = parse(specialtyQuery, req.query);
    ok(res, await repository.listSpecialties({ ...query, isActive: user.role === "ADMIN" ? query.isActive : true }));
  }));
  router.post("/api/v1/specialties", wrap(async (req, res) => {
    requireRole(actor(req), "ADMIN");
    ok(res, await repository.createSpecialty(parse(specialtyCreate, req.body)), 201);
  }));
  router.patch("/api/v1/specialties/:id", wrap(async (req, res) => {
    requireRole(actor(req), "ADMIN");
    const id = parse(uuid, req.params.id), input = parse(specialtyUpdate, req.body);
    const result = await repository.updateSpecialty(id, input);
    if (!result) throw new ApiError(404, "SPECIALTY_NOT_FOUND", "Specialty not found");
    ok(res, result);
  }));

  return router;
}
