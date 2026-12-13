import { Router } from "express";
import type { UserRepository } from "./repository.js";
import { SessionService } from "./session-service.js";
import { MfaService } from "./mfa-service.js";
import type { AuthProvider } from "./modules/auth/provider.js";
import { createAuthenticationRouter } from "./modules/auth/routes.js";
import { createActorResolver } from "./modules/auth/resolve-actor.js";
import { createSessionsRouter } from "./modules/sessions/routes.js";
import { createMfaRouter } from "./modules/mfa/routes.js";

export { AuthProviderError, createSupabaseAuthProvider, type AuthProvider } from "./modules/auth/provider.js";
import { createInternalVerifyHandler as createVerifyHandler } from "./modules/auth/internal-verify.js";
export {
  evaluateSessionStatus, formatSessionMetadata, PATIENT_IDLE_TIMEOUT_SECONDS,
  DOCTOR_IDLE_TIMEOUT_SECONDS, STAFF_ADMIN_ABSOLUTE_TIMEOUT_SECONDS, STAFF_ADMIN_IDLE_LOCK_SECONDS,
} from "./session-service.js";

// Legacy callers may supply repositories without session or MFA support.
export function createAuthRouter(
  provider: AuthProvider | null,
  repository: UserRepository,
  sessionService?: SessionService,
  mfaService?: MfaService,
) {
  const sessions = sessionService ?? (typeof repository.createSession === "function" ? new SessionService(repository) : null);
  const mfas = mfaService ?? (typeof repository.createMfaFactor === "function" ? new MfaService(repository) : null);
  const resolveActor = createActorResolver(provider, repository);
  const router = Router();
  router.use(createAuthenticationRouter(provider, repository, sessions));
  router.use(createSessionsRouter(resolveActor, sessions));
  router.use(createMfaRouter(resolveActor, sessions, mfas));
  return router;
}

export function createInternalVerifyHandler(
  provider: AuthProvider | null,
  repository: UserRepository,
  sessionService?: SessionService,
) {
  const sessions = sessionService ?? (typeof repository.listActiveSessions === "function" ? new SessionService(repository) : null);
  return createVerifyHandler(provider, repository, sessions);
}
