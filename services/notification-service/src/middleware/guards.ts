import { timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler } from "express";
import type { ReadEnvironment } from "../clients/internal-token.js";
import { fail } from "./errors.js";

export const actor = (req: Request) => req.header("x-user-id");

export function createEventGuard(readEnvironment: ReadEnvironment): RequestHandler {
  return (req, res, next) => {
    const expected = readEnvironment("NOTIFICATION_INTERNAL_API_TOKEN") ?? "";
    const received = req.header("X-Internal-Token") ?? "";
    if (Buffer.byteLength(expected, "utf8") < 32 ||
        Buffer.byteLength(expected, "utf8") !== Buffer.byteLength(received, "utf8") ||
        !timingSafeEqual(Buffer.from(expected), Buffer.from(received)))
      return void fail(res, 401, "INTERNAL_AUTH_REQUIRED", "Internal credential required");
    next();
  };
}
