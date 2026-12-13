import { timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler } from "express";
import type { ReadEnvironment } from "../clients/internal-token.js";
import { fail } from "./errors.js";

export type Actor = { userId: string; role: "PATIENT" | "DOCTOR" | "STAFF" | "ADMIN" };

export function actor(req: Request): Actor | null {
  const userId = req.header("x-user-id");
  const role = req.header("x-role");
  return userId && (role === "PATIENT" || role === "DOCTOR" || role === "STAFF" || role === "ADMIN")
    ? { userId, role }
    : null;
}

export function createRecordGuards(readEnvironment: ReadEnvironment) {
  const requireInternalToken: RequestHandler = (req, res, next) => {
    const appointmentToken = readEnvironment("APPOINTMENT_RECORD_INTERNAL_API_TOKEN") ?? "";
    const userToken = readEnvironment("USER_RECORD_INTERNAL_API_TOKEN") ?? "";
    const doctorToken = readEnvironment("DOCTOR_INTERNAL_API_TOKEN") ?? "";
    const received = req.header("X-Internal-Token") ?? "";

    const isValid = [appointmentToken, userToken, doctorToken].some(expected => {
      if (Buffer.byteLength(expected, "utf8") < 32 || Buffer.byteLength(expected, "utf8") !== Buffer.byteLength(received, "utf8")) {
        return false;
      }
      return timingSafeEqual(Buffer.from(expected), Buffer.from(received));
    });

    if (!isValid) return void fail(res, 401, "INTERNAL_AUTH_REQUIRED", "Internal credential required");
    next();
  };

  const requireGrantVerifier: RequestHandler = (req, res, next) => {
    const received = Buffer.from(req.header("X-Internal-Token") ?? "");
    const valid = ["RECORD_APPOINTMENT_INTERNAL_API_TOKEN", "RECORD_USER_INTERNAL_API_TOKEN"].some(name => {
      const expected = Buffer.from(readEnvironment(name) ?? "");
      return expected.length >= 32 && expected.length === received.length && timingSafeEqual(expected, received);
    });
    if (!valid) return void fail(res, 401, "INTERNAL_AUTH_REQUIRED", "Grant verifier credential required");
    next();
  };
  return { requireInternalToken, requireGrantVerifier };
}
