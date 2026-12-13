import express from "express";
import type { RequestHandler } from "express";
import { createRequestLoggingMiddleware } from "@clinic/request-logging";
import type { MedicalRecordRepository } from "./repository.js";
import type { ClinicalClients } from "./clients/clinical.js";
import { errorHandler, fail, notFound } from "./middleware/errors.js";
import { registerSwagger } from "./swagger/register.js";
import { createAccessGrantRouter } from "./modules/access-grants/routes.js";
import { createFinalizationContextRouter } from "./modules/finalization/routes.js";
import { createInternalRecordRouter } from "./modules/internal-records/routes.js";
import { createRecordListRouter } from "./modules/records/read.routes.js";
import { createRecordCreateRouter } from "./modules/records/create.routes.js";
import { createGrantVerificationRouter } from "./modules/access-grants/verification.routes.js";
import { createFinalizeRouter } from "./modules/finalization/finalize.routes.js";
import { createRecordDetailRouter } from "./modules/records/detail.routes.js";
import { createRecordUpdateRouter } from "./modules/records/update.routes.js";

export function createApp(
  repository: MedicalRecordRepository,
  clients: ClinicalClients,
  checkDatabase: () => Promise<unknown>,
  guards: { requireInternalToken: RequestHandler; requireGrantVerifier: RequestHandler }
) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));
  app.use(createRequestLoggingMiddleware("medical-record-service"));
  app.get("/health", async (_req, res) => {
    try {
      await checkDatabase();
      return res.json({
        success: true,
        data: {
          service: "medical-record-service",
          status: "ok",
          outbox: await repository.outboxStatusCounts()
        }
      });
    } catch {
      return fail(res, 503, "DATABASE_UNAVAILABLE", "Database is unavailable");
    }
  });
  registerSwagger(app);
  app.use(createAccessGrantRouter(repository, clients));
  app.use(createFinalizationContextRouter(repository, clients));
  app.use(createGrantVerificationRouter(repository, guards.requireGrantVerifier, clients.appointmentEligibility));
  app.use(createInternalRecordRouter(repository, guards.requireInternalToken));
  app.use(createRecordListRouter(repository, clients));
  app.use(createFinalizeRouter(repository, clients));
  app.use(createRecordDetailRouter(repository, clients));
  app.use(createRecordCreateRouter(repository, clients));
  app.use(createRecordUpdateRouter(repository, clients));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
