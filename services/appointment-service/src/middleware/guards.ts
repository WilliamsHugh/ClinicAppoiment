import type { Request, RequestHandler } from "express";
import { timingSafeEqual } from "node:crypto";
import { error } from "../http.js";
import { appointmentIdSchema } from "../validation.js";
export function requireInternalToken(variable: string, distinctFrom: string[] = []): RequestHandler {
  return (req, res, next) => {
    const expected = process.env[variable];
    const received = req.header("X-Internal-Token") ?? "";
    if (distinctFrom.length && (!expected || Buffer.byteLength(expected, "utf8") < 32))
      return res.status(503).json(error("INTERNAL_AUTH_NOT_CONFIGURED", "Internal credential is unavailable"));
    if (expected && distinctFrom.some((other) => process.env[other] === expected))
      return res.status(503).json(error("INTERNAL_AUTH_NOT_CONFIGURED", "Internal credentials must be distinct"));
    if (!expected || Buffer.byteLength(expected, "utf8") < 32 ||
      Buffer.byteLength(expected, "utf8") !== Buffer.byteLength(received, "utf8") ||
      !timingSafeEqual(Buffer.from(expected), Buffer.from(received)))
      return res.status(401).json(error("INTERNAL_AUTH_REQUIRED", "Internal credential required"));
    next();
  };
}

export function currentUserId(req: Request) {
  return req.header("x-user-id") ?? "";
}

export function currentRole(req: Request) {
  return req.header("x-role") ?? "";
}

export function requireRoles(...roles: string[]): RequestHandler {
  return (req, res, next) => {
    if (!appointmentIdSchema.safeParse(currentUserId(req)).success) {
      return res.status(401).json(error("AUTH_REQUIRED", "Authentication required"));
    }
    if (!roles.includes(currentRole(req))) {
      return res.status(403).json(error("ACCESS_DENIED", "Role is not allowed for this action"));
    }
    next();
  };
}
