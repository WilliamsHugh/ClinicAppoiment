import { logServiceEvent } from "@clinic/request-logging";
import type { ErrorRequestHandler, Response } from "express";
import { error } from "../http.js";
import {
  ConcurrentChangeError,
  IdempotencyMismatchError,
  InvalidTransitionError,
  RescheduleStateError,
  SlotConflictError
} from "../postgres-repository.js";
export class UpstreamUnavailableError extends Error { }
export function bookingError(res: Response, caught: unknown) {
  if (caught instanceof SlotConflictError) return res.status(409).json(error("APPOINTMENT_SLOT_UNAVAILABLE", "Khung gio da duoc dat"));
  if (caught instanceof IdempotencyMismatchError) return res.status(409).json(error("IDEMPOTENCY_KEY_REUSED", "Idempotency key was used for another request"));
  if (caught instanceof RescheduleStateError || caught instanceof ConcurrentChangeError || caught instanceof InvalidTransitionError)
    return res.status(409).json(error("APPOINTMENT_INVALID_STATUS_TRANSITION", "Appointment state changed"));
  logServiceEvent("appointment-service", "error", "storage.failure", {
    code: typeof caught === "object" && caught !== null && "code" in caught
      ? String(caught.code) : "APPOINTMENT_STORAGE_UNAVAILABLE"
  });
  return res.status(503).json(error("APPOINTMENT_STORAGE_UNAVAILABLE", "Appointment storage is unavailable"));
}

export const onError: ErrorRequestHandler = (caught: unknown, _req, res, _next) => {
  if (caught instanceof UpstreamUnavailableError)
    return void res.status(503).json(error("DEPENDENCY_UNAVAILABLE", "Required service is unavailable"));
  if (caught instanceof SyntaxError && typeof caught === "object" && "body" in caught)
    return void res.status(400).json(error("VALIDATION_ERROR", "Invalid JSON body"));
  logServiceEvent("appointment-service", "error", "request.failed", {
    requestId: String(res.getHeader("X-Request-Id") ?? ""),
    code: typeof caught === "object" && caught !== null && "code" in caught
      ? String(caught.code) : "APPOINTMENT_STORAGE_UNAVAILABLE"
  });
  return void res.status(503).json(error("APPOINTMENT_STORAGE_UNAVAILABLE", "Appointment storage is unavailable"));
};
