import { sampleLoginRouter, type SampleLogin } from "./modules/auth/sample-login.js";
import { createPasswordRouter, type PasswordRecoveryConfig } from "./modules/password/routes.js";
import cors from "cors";
import express from "express";
import { createRequestLoggingMiddleware } from "@clinic/request-logging";
import type { UserRepository } from "./repository.js";
import type { SessionService } from "./session-service.js";
import type { MfaService } from "./mfa-service.js";
import type { AuthProvider } from "./modules/auth/provider.js";
import type { PatientScopeVerifier } from "./patient-scope.js";
import { requireInternalCaller, type InternalCredentials } from "./middleware/internal-caller.js";
import { publicRouteNotFound, serviceErrorHandler } from "./middleware/errors.js";
import { registerSwagger } from "./swagger/register.js";
import { createAuthenticationRouter } from "./modules/auth/routes.js";
import { createActorResolver } from "./modules/auth/resolve-actor.js";
import { createInternalVerifyHandler } from "./modules/auth/internal-verify.js";
import { createSessionsRouter } from "./modules/sessions/routes.js";
import { createMfaRouter } from "./modules/mfa/routes.js";
import { createUsersRouter } from "./modules/users/routes.js";
import { createPatientsRouter } from "./modules/patients/routes.js";
import { createHealthRouter } from "./modules/health/routes.js";
import { createInternalSessionsRouter } from "./modules/sessions/internal-routes.js";
import { createInternalMfaRouter } from "./modules/mfa/internal-routes.js";
import { createInternalUsersRouter } from "./modules/users/internal-routes.js";
import { createInternalPatientsRouter } from "./modules/patients/internal-routes.js";

export interface AppDependencies {
  repository: UserRepository;
  sessionService: SessionService;
  mfaService: MfaService;
  authProvider: AuthProvider | null;
  internalCredentials: InternalCredentials;
  patientScope: PatientScopeVerifier;
  checkDatabase: () => Promise<unknown>;
  sampleLogin?: SampleLogin;
  passwordRecovery?: PasswordRecoveryConfig;
}

export function createApp({ repository, sessionService, mfaService, authProvider,
  internalCredentials, patientScope, checkDatabase, passwordRecovery, sampleLogin }: AppDependencies) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(createRequestLoggingMiddleware("user-service"));
  registerSwagger(app);

  const resolveActor = createActorResolver(authProvider, repository);
  app.use("/api/v1/auth", createAuthenticationRouter(authProvider, repository, sessionService, sampleLogin));
  app.use("/api/v1/auth", createPasswordRouter(authProvider, repository, sessionService, mfaService, passwordRecovery));
  app.use("/api/v1/auth", createSessionsRouter(resolveActor, sessionService));
  app.use("/api/v1/auth", createMfaRouter(resolveActor, sessionService, mfaService));
  app.get("/internal/v1/auth/verify", requireInternalCaller(["gateway"], internalCredentials),
    createInternalVerifyHandler(authProvider, repository, sessionService));
  app.get("/internal/v1/auth/clinical-session", requireInternalCaller(["record"], internalCredentials),
    createInternalVerifyHandler(authProvider, repository, sessionService, true));
  app.use(createInternalUsersRouter(repository, internalCredentials));
  app.use(createInternalSessionsRouter(sessionService, internalCredentials));
  app.use(createInternalMfaRouter(mfaService, internalCredentials));
  app.use(createInternalPatientsRouter(repository, internalCredentials));
  app.use(createHealthRouter(checkDatabase));
  app.use(sampleLoginRouter(resolveActor, sessionService, mfaService, sampleLogin));
  app.use(createUsersRouter(repository));
  app.use(createPatientsRouter(repository, patientScope));
  app.use(publicRouteNotFound);
  app.use(serviceErrorHandler);
  return app;
}
