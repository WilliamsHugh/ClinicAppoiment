import type { Express } from "express";
import swaggerUi from "swagger-ui-express";
import { swaggerDocument } from "./document.js";

export function registerSwagger(app: Express): void {
  app.get("/openapi.json", (_req, res) => res.json(swaggerDocument));
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}
