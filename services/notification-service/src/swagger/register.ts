import type { Express } from "express";
import swaggerUi from "swagger-ui-express";
import { openapi } from "./openapi.js";

export function registerSwagger(app: Express) {
  app.get("/openapi.json", (_req, res) => res.json(openapi));
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(openapi));
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openapi));
}
