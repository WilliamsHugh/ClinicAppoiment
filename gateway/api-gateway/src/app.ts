import express from "express";
import { createAuthenticate, createUserServiceVerifier } from "./middleware/auth.js";
import { createErrorHandler, notFoundHandler, type GatewayLogger } from "./middleware/http.js";
import { registerPlatformMiddleware } from "./middleware/platform.js";
import { defaultHealthChecker, registerHealthModule, type HealthChecker } from "./modules/health/module.js";
import { registerRoutingModule } from "./modules/routing/module.js";
import { registerSwagger } from "./swagger/index.js";
import type { GatewayConfig } from "./config.js";
import type { AccessTokenVerifier } from "./types.js";

type CreateGatewayAppOptions = {
  config: GatewayConfig;
  authVerifier?: AccessTokenVerifier | null;
  healthChecker?: HealthChecker;
  logger?: GatewayLogger;
};

export function createGatewayApp(options: CreateGatewayAppOptions) {
  const { config } = options;
  const logger = options.logger ?? console;
  const verifier = options.authVerifier === undefined ? createUserServiceVerifier(config) : options.authVerifier;
  const authenticate = createAuthenticate(config, verifier);
  const checkHealth = options.healthChecker ?? defaultHealthChecker(config.healthTimeoutMs);
  const app = express();
  registerPlatformMiddleware(app, config, logger);
  registerSwagger(app);
  registerHealthModule(app, config, authenticate, checkHealth);
  registerRoutingModule(app, config, authenticate);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
