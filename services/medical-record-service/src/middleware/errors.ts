import type { Request, Response, NextFunction, RequestHandler, ErrorRequestHandler } from "express";
import { logServiceEvent } from "@clinic/request-logging";

export function fail(res: Response, status: number, code: string, message: string) {
  return res.status(status).json({
    success: false,
    error: { code, message, details: [] },
    requestId: res.getHeader("X-Request-Id")
  });
}

export const notFound: RequestHandler = (req, res, next) => {
  if (req.path.startsWith("/api/v1/")) return void fail(res, 404, "ROUTE_NOT_FOUND", "Route not found");
  next();
};

export const errorHandler: ErrorRequestHandler = (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  logServiceEvent("medical-record-service", "error", "request.failed", {
    requestId: String(res.getHeader("X-Request-Id") ?? ""),
    code: error instanceof Error ? error.name : "INTERNAL_SERVER_ERROR"
  });
  return fail(res, 503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable");
};
