import type { Express } from "express";
import type { GatewayConfig, ServiceName } from "../../config.js";
import type { AuthenticatedMiddleware } from "../../middleware/auth.js";
import type { GatewayRequest } from "../../types.js";
import { proxyTo } from "./proxy.js";

export function registerRoutingModule(app: Express, config: GatewayConfig, authenticate: AuthenticatedMiddleware) {
  const routeGroups: Array<{ prefix: string; service: ServiceName }> = [
    { prefix: "/api/v1/users", service: "users" },
    { prefix: "/api/v1/patients", service: "users" },
    { prefix: "/api/v1/specialties", service: "doctors" },
    { prefix: "/api/v1/doctors", service: "doctors" },
    { prefix: "/api/v1/schedules", service: "doctors" },
    { prefix: "/api/v1/appointments", service: "appointments" },
    { prefix: "/api/v1/medical-records", service: "medicalRecords" },
    { prefix: "/api/v1/notifications", service: "notifications" }
  ];
  const publicAuthPaths = new Set([
    "/login",
    "/register",
    "/refresh",
    "/password/forgot",
    "/password/recovery/exchange",
    "/password/reset"
  ]);
  app.use(
    "/api/v1/auth",
    (req, res, next) => req.method === "POST" && publicAuthPaths.has(req.path)
      ? next()
      : authenticate(req as GatewayRequest, res, next),
      proxyTo(
        config.serviceTargets.users,
        "/api/v1/auth",
        config.proxyTimeoutMs,
        config.corsOrigins,
        (req) => {
          const path = req.originalUrl.split("?", 1)[0];
          const revokedSessionMatch = path.match(/^\/api\/v1\/auth\/sessions\/([^/]+)$/);
          if (
            (req.method === "POST" && (path === "/api/v1/auth/logout" || path === "/api/v1/auth/mfa/verify")) ||
            (req.method === "DELETE" && revokedSessionMatch)
          ) {
            const token = req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
            if (token) authenticate.invalidateToken(token);
            if (req.method === "DELETE" && revokedSessionMatch) {
              authenticate.invalidateBySession(decodeURIComponent(revokedSessionMatch[1]));
            } else if (req.user?.sessionId) {
              authenticate.invalidateBySession(req.user.sessionId);
            }
          }
        },
        userId => authenticate.invalidateByUser(userId),
        sessionId => authenticate.invalidateBySession(sessionId),
      )
  );
  for (const route of routeGroups) {
    app.use(
      route.prefix,
      authenticate,
      proxyTo(config.serviceTargets[route.service], route.prefix, config.proxyTimeoutMs, config.corsOrigins,
        undefined, route.service === "users" ? userId => authenticate.invalidateByUser(userId) : undefined)
    );
  }

}
