import type { Express } from "express";
import swaggerUi from "swagger-ui-express";
import { doctorOpenApi } from "./spec.js";

export function registerSwagger(app: Express) {
  app.get("/openapi.json", (_req, res) => res.json(doctorOpenApi));
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(doctorOpenApi));
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(doctorOpenApi));
}
