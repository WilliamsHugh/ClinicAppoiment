import type { Request } from "express";
import { timingSafeEqual } from "node:crypto";
import type { DoctorRepository } from "../repository.js";
import { uuid } from "../validation.js";
import { ApiError } from "./errors.js";
export type Role = "PATIENT" | "DOCTOR" | "STAFF" | "ADMIN";
export type Actor = { id: string; role: Role };
export function actor(req: Request): Actor {
  const id = req.header("x-user-id");
  const role = req.header("x-role");
  if (!id || !role || !["PATIENT", "DOCTOR", "STAFF", "ADMIN"].includes(role)) {
    throw new ApiError(401, "AUTH_TOKEN_MISSING", "Authenticated actor is required");
  }
  return { id, role: role as Role };
}

export function requireRole(user: Actor, ...roles: Role[]) {
  if (!roles.includes(user.role)) throw new ApiError(403, "ACCESS_DENIED", "Access denied");
}

export function createDoctorGuards(repository: Pick<DoctorRepository, "findDoctorByUser">, internalToken: string) {
  const internalCredential = Buffer.from(internalToken, "utf8");
  if (internalCredential.length < 32) {
    throw new Error("DOCTOR_INTERNAL_API_TOKEN must contain at least 32 bytes");
  }
  async function canManage(req: Request, doctorId: string) {
    const user = actor(req);
    requireRole(user, "DOCTOR", "STAFF", "ADMIN");
    if (user.role === "DOCTOR") {
      if (!uuid.safeParse(user.id).success) throw new ApiError(403, "ACCESS_DENIED", "Doctor profile is not linked to this account");
      const ownDoctor = await repository.findDoctorByUser(user.id);
      if (ownDoctor?.id !== doctorId) throw new ApiError(403, "ACCESS_DENIED", "This is not your schedule");
    }
    return user;
  }

  function requireInternalCaller(req: Request) {
    const supplied = req.header("X-Internal-Token");
    const actual = Buffer.from(supplied ?? "", "utf8");
    if (actual.length !== internalCredential.length || !timingSafeEqual(actual, internalCredential)) {
      throw new ApiError(401, "INTERNAL_AUTH_REQUIRED", "Internal service credential is required");
    }
  }

  function requireDoctorByUserCaller(req: Request) {
    const configured = process.env.DOCTOR_USER_INTERNAL_API_TOKEN;
    const supplied = Buffer.from(req.header("X-Internal-Token") ?? "", "utf8");
    if (!supplied.length)
      throw new ApiError(401, "INTERNAL_AUTH_REQUIRED", "Internal service credential is required");
    if (configured && (configured === internalToken ||
      configured === process.env.USER_DOCTOR_INTERNAL_API_TOKEN)) {
      throw new ApiError(503, "INTERNAL_AUTH_NOT_CONFIGURED", "User patient-scope credential is unavailable");
    }
    if (supplied.length === internalCredential.length && timingSafeEqual(supplied, internalCredential)) return;
    const credential = Buffer.from(configured ?? "", "utf8");
    if (credential.length < 32 || configured === internalToken ||
      configured === process.env.USER_DOCTOR_INTERNAL_API_TOKEN) {
      throw new ApiError(503, "INTERNAL_AUTH_NOT_CONFIGURED", "User patient-scope credential is unavailable");
    }
    const actualUserToken = Buffer.from(req.header("X-Internal-Token") ?? "", "utf8");
    if (actualUserToken.length !== credential.length || !timingSafeEqual(actualUserToken, credential)) {
      throw new ApiError(401, "INTERNAL_AUTH_REQUIRED", "Internal service credential is required");
    }
  }

  return { canManage, requireInternalCaller, requireDoctorByUserCaller };
}
export type DoctorGuards = ReturnType<typeof createDoctorGuards>;
