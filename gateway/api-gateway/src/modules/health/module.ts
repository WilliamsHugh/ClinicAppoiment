import type { Express } from "express";
import { serviceNames, type ServiceName, type GatewayConfig } from "../../config.js";
import { requireRoles, type AuthenticatedMiddleware } from "../../middleware/auth.js";
import type { GatewayRequest } from "../../types.js";

export type HealthState = "ok" | "unavailable";
export type HealthChecker = (service: ServiceName, target: string) => Promise<HealthState>;

export function defaultHealthChecker(timeoutMs: number): HealthChecker {
  return async (_service, target) => {
    try {
      const response = await fetch(`${target}/health`, { signal: AbortSignal.timeout(timeoutMs) });
      return response.ok ? "ok" : "unavailable";
    } catch {
      return "unavailable";
    }
  };
}

export function registerHealthModule(app: Express, config: GatewayConfig, authenticate: AuthenticatedMiddleware, checkHealth: HealthChecker) {
  app.get("/health", (_req, res) => res.json({ success: true, data: { service: "api-gateway", status: "ok" } }));
  app.get("/api/v1/system/health", authenticate, requireRoles("ADMIN"), async (req: GatewayRequest, res) => {
    const entries = await Promise.all(serviceNames.map(async (service) => [service, await checkHealth(service, config.serviceTargets[service])] as const));
    const services = Object.fromEntries(entries) as Record<ServiceName, HealthState>;
    const status = Object.values(services).every((state) => state === "ok") ? "ok" : "degraded";
    res.json({ success: true, data: { gateway: "ok", status, services }, requestId: req.requestId });
  });
}
