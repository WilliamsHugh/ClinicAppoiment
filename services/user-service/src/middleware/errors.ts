import type { ErrorRequestHandler, RequestHandler } from "express";
import { logServiceEvent } from "@clinic/request-logging";
import { PatientScopeUnavailableError } from "../patient-scope.js";
import { error } from "../http/responses.js";

export const publicRouteNotFound: RequestHandler = (req, res, next) => {
  if (req.path.startsWith("/api/v1/")) {
    return res.status(404).json(error("ROUTE_NOT_FOUND", "Route not found"));
  }
  next();
};

export const serviceErrorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  if (err instanceof PatientScopeUnavailableError) {
    return res.status(503).json(error("PATIENT_SCOPE_UNAVAILABLE", "Patient scope verification is unavailable"));
  }
  logServiceEvent("user-service", "error", "request.failed", {
    requestId: res.getHeader("X-Request-Id")?.toString(),
    code: "SERVICE_UNAVAILABLE"
  });
  return res.status(503).json(error("SERVICE_UNAVAILABLE", "User Service is temporarily unavailable"));
};
