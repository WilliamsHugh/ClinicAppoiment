import { loadSampleLogin } from "./modules/auth/sample-login.js";
import { readFileSync } from "node:fs";
import { Pool, types } from "pg";
import { UserRepository } from "./repository.js";
import { SessionService } from "./session-service.js";
import { MfaService } from "./mfa-service.js";
import { createSupabaseAuthProvider } from "./modules/auth/provider.js";
import { internalCredentialsFromEnv } from "./middleware/internal-caller.js";
import { createPatientScopeVerifier } from "./patient-scope.js";
import { createApp } from "./app.js";

export function createRuntimeApp() {
  types.setTypeParser(1082, (val: string) => val);

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required by User Service");
  const databaseSsl = process.env.DATABASE_SSL === "true";
  const rejectUnauthorized = process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false";
  const databaseCaPath = process.env.DATABASE_SSL_CA_PATH;
  if (databaseCaPath && !databaseSsl) throw new Error("DATABASE_SSL_CA_PATH requires DATABASE_SSL=true");
  if (databaseCaPath && !rejectUnauthorized) throw new Error("DATABASE_SSL_CA_PATH requires certificate verification");
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: databaseSsl
      ? { rejectUnauthorized, ...(databaseCaPath ? { ca: readFileSync(databaseCaPath, "utf8") } : {}) }
      : undefined,
  });
  const repository = new UserRepository(pool);
  const sessionService = new SessionService(repository);
  const mfaService = new MfaService(repository);
  const authProviderTimeoutMs = Number(process.env.AUTH_PROVIDER_TIMEOUT_MS ?? 15_000);
  if (!Number.isInteger(authProviderTimeoutMs) || authProviderTimeoutMs <= 0) {
    throw new Error("AUTH_PROVIDER_TIMEOUT_MS must be a positive integer");
  }
  const authProvider = createSupabaseAuthProvider(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY,
    authProviderTimeoutMs
  );
  const internalCredentials = internalCredentialsFromEnv();
  const patientScope = createPatientScopeVerifier({
    doctorServiceUrl: process.env.DOCTOR_SERVICE_URL ?? "http://localhost:3002",
    appointmentServiceUrl: process.env.APPOINTMENT_SERVICE_URL ?? "http://localhost:3003",
    doctorInternalToken: process.env.DOCTOR_USER_INTERNAL_API_TOKEN,
    appointmentInternalToken: process.env.APPOINTMENT_USER_INTERNAL_API_TOKEN,
    medicalRecordServiceUrl: process.env.MEDICAL_RECORD_SERVICE_URL ?? "http://localhost:3004",
    medicalRecordInternalToken: process.env.RECORD_USER_INTERNAL_API_TOKEN,
    reservedTokens: Object.values(internalCredentials).filter((token): token is string => Boolean(token)),
  });

  return createApp({ repository, sessionService, mfaService, authProvider, internalCredentials,
    sampleLogin: loadSampleLogin(mfaService, sessionService), patientScope, passwordRecovery: {
      mode: process.env.PASSWORD_RECOVERY_MODE || "link",
      redirectTo: process.env.PASSWORD_RECOVERY_REDIRECT_URL,
      contextKey: process.env.PASSWORD_RECOVERY_CONTEXT_KEY,
    }, checkDatabase: () => pool.query("SELECT 1") });
}
