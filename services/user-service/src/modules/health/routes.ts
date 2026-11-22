import { Router } from "express";
import { success, error } from "../../http/responses.js";

export function createHealthRouter(checkDatabase: () => Promise<unknown>) {
  const router = Router();
  router.get("/health", async (_req, res) => {
    try {
      await checkDatabase();
      return res.json(success({ service: "user-service", status: "ok" }));
    } catch {
      return res.status(503).json(error("DATABASE_UNAVAILABLE", "Database is unavailable"));
    }
  });

  return router;
}
