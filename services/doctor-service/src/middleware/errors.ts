import { logServiceEvent } from "@clinic/request-logging";
import type { ErrorRequestHandler } from "express";
import { DependencyError } from "../dependencies.js";
import { fail } from "../http.js";
import { ScheduleOverlapError } from "../repository.js";
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details: unknown[] = []) {
    super(message);
  }
}

export const onError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof SyntaxError && "body" in error) { fail(res, 400, "VALIDATION_ERROR", "Invalid JSON body"); return; }
  if (error instanceof ApiError) { fail(res, error.status, error.code, error.message, error.details); return; }
  if (error instanceof ScheduleOverlapError) { fail(res, 409, "SCHEDULE_OVERLAP", "Doctor schedules overlap"); return; }
  if (error instanceof DependencyError) { fail(res, 502, "UPSTREAM_SERVICE_UNAVAILABLE", `${error.service} service is unavailable`); return; }
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = String(error.code);
    if (code === "23505") { fail(res, 409, "RESOURCE_CONFLICT", "Resource already exists"); return; }
    if (code === "23503") { fail(res, 422, "REFERENCE_INVALID", "Referenced resource does not exist"); return; }
  }
  logServiceEvent("doctor-service", "error", "request.failed", {
    requestId: String(res.getHeader("X-Request-Id") ?? ""),
    code: typeof error === "object" && error !== null && "code" in error ? String(error.code) : "INTERNAL_SERVER_ERROR"
  });
  fail(res, 500, "INTERNAL_SERVER_ERROR", "Unexpected server error");
};
