import type { Express } from "express";
import swaggerUi from "swagger-ui-express";
import { appointmentOpenApi } from "./spec.js";

export function registerSwagger(app: Express) {
  app.get("/openapi.json", (_req, res) => res.json(appointmentOpenApi));
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(appointmentOpenApi));
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(appointmentOpenApi));
}
