import type { Express } from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import type { GatewayConfig } from "../config.js";
import type { GatewayRequest } from "../types.js";
import { requestContext, sendError, type GatewayLogger } from "./http.js";

export function registerPlatformMiddleware(app: Express, config: GatewayConfig, logger: GatewayLogger) {
  app.disable("x-powered-by");
  app.use(requestContext(logger));
  app.use(cors({
    credentials: true,
    exposedHeaders: ["X-Request-Id"],
    allowedHeaders: ["Authorization", "Content-Type", "Idempotency-Key", "X-Request-Id", "X-Clinical-Grant"],
    origin: (origin, callback) => callback(null, !origin || config.corsOrigins.includes(origin))
  }));
  app.use(rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: config.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req: GatewayRequest, res) => sendError(res, 429, "RATE_LIMIT_EXCEEDED", "Too many requests", [], req.requestId)
  }));
}
