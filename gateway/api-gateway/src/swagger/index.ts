import type { Express } from "express";
import swaggerUi from "swagger-ui-express";
import { gatewayOpenApiDocument } from "./document.js";

export function registerSwagger(app: Express) {
  app.get("/openapi.json", (_req, res) => res.json(gatewayOpenApiDocument));
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(gatewayOpenApiDocument));
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(gatewayOpenApiDocument));
}
