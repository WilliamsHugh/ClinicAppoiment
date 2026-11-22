import type { NextFunction, Request, Response } from "express";
type Handler = (req: Request, res: Response) => Promise<void>;
export function wrap(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction) => { Promise.resolve(handler(req, res)).catch(next); };
}

export function ok(res: Response, data: unknown, status = 200) {
  res.status(status).json({ success: true, data, requestId: res.getHeader("X-Request-Id") });
}
export function fail(res: Response, status: number, code: string, message: string, details: unknown[] = []) {
  const extra: Record<string, unknown> = {};
  if (details.length > 0 && typeof details[0] === "object" && details[0] !== null && "conflictingAppointmentCount" in details[0]) {
    extra.conflictingAppointmentCount = (details[0] as Record<string, unknown>).conflictingAppointmentCount;
  }
  res.status(status).json({ success: false, error: { code, message, details, ...extra }, requestId: res.getHeader("X-Request-Id") });
}
