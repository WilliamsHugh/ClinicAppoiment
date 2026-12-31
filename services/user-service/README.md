# User Service

To run Web and Flutter together, see the [project setup](../../README.md) for local demo and live Supabase, including [Android Emulator setup on Windows, Linux and macOS](../../docs/android-setup.md). The commands below are for service development and testing.

Member 2 owns this service. The [refactor notes](../../docs/archive/2026-12-14-consolidation/backend-refactor.md)
record the completed M2-USER-005 work. Dependencies include User PostgreSQL, Supabase Auth,
Gateway caller credentials, and authenticated Doctor/Appointment patient-scope APIs.

## Run the service locally

Copy `services/user-service/.env.example` to `services/user-service/.env` and configure a dedicated User database, Supabase Auth and caller credentials. After `npm ci`, run `npm run dev:user` from the repository root against a migrated database. Review the [database audit](../../docs/database-audit-report.md) before applying migrations to an existing project.

## Source structure

- `src/index.ts`: runtime bootstrap, exported `app`, and listener. Importing this
  legacy entrypoint still requires `DATABASE_URL`; tests suppress listening with
  `NODE_ENV=test`.
- `src/runtime.ts`: environment validation, database pool, provider and service
  construction. This is the production dependency composition root.
- `src/app.ts`: `createApp(dependencies)` assembles Express middleware and routers.
  Importing this factory does not read runtime configuration or open connections.
- `src/middleware/`: forwarded-role guard, internal caller guard, public API
  not-found response, and centralized error handling.
- `src/swagger/document.ts` and `register.ts`: OpenAPI document and HTTP registration
  for `/openapi.json`, `/docs/`, and `/api-docs/`.
- `src/modules/auth/`: Supabase adapter, credential routes, actor resolution,
  provider error translation, and internal token verification.
- `src/modules/sessions/`: session/activity routes and internal invalidation.
- `src/modules/mfa/`: factor enrollment, challenge verification, and both internal
  proof verification aliases.
- `src/modules/users/`: self-profile and administrative routes, public profile
  projection, and internal doctor eligibility registration.
- `src/modules/patients/`: scoped patient routes and guarded internal lookups.
- `src/modules/health/`: readiness route receiving an explicit database probe.
- `src/http/responses.ts`: service-local JSON envelope helpers.

Route factories receive typed dependencies limited to the methods they use.
Feature routers do not read environment variables or construct repositories,
providers, or services. Existing repository, session, MFA, and patient-scope
implementations retain their entrypoints and persistence behavior.

`src/auth.ts` is a compatibility facade for legacy imports and test fixtures,
including optional session/MFA inference. Production composition supplies these
services explicitly. `src/internal-auth.ts` reexports the caller guard, and
`src/openapi.ts` reexports the document so `dist/openapi.js` remains usable by the
integration contract harness. Public/internal paths, aliases, validation, guard
policies, response envelopes, and existing error mappings are preserved.

## API v2 release configuration

- Run `npm run db:migrate:user` with the User Service database selected before starting the new User Service. Migration `005_session_and_mfa_binding` adds the provider session binding, the TOTP counter, and the password recovery context table. Sessions created before this migration require a fresh login. Existing verified TOTP enrollments still work.
- Set `RECORD_USER_INTERNAL_API_TOKEN` to the same distinct secret in User and Medical Record. Set `MEDICAL_RECORD_SERVICE_URL` in User to the private Record address. A doctor opens the assigned, checked-in encounter and sends its grant as `X-Clinical-Grant` when reading the patient profile through Gateway.
- Use the next six-digit TOTP after using one to enroll, open an encounter, or authorize a separate operation. A TOTP time step can succeed once per factor, even across different challenges.
- For password recovery, set `PASSWORD_RECOVERY_REDIRECT_URL` to an HTTPS recovery page on the release client and allowlist it in Supabase Auth. Configure the recovery email to send the token hash to that page. The client exchanges the hash through Gateway and sends the returned context to `/api/v1/auth/password/reset`. Configure SMTP and store `PASSWORD_RECOVERY_CONTEXT_KEY` as a random 32-byte secret encoded as 64 hex characters. The recovery context expires after five minutes and can be taken once. New passwords in change/reset must contain 8–128 characters. Password changes by doctors, staff and admins require an `AUTHORIZE_SENSITIVE_OPERATION` proof with context `{ "operation": "CHANGE_PASSWORD", "targetUserId": "<actor-user-id>" }`.
- Verify SMTP delivery and the recovery callback in staging, then confirm an old client session is rejected after reset. See [Supabase Auth password recovery](https://supabase.com/docs/guides/auth/passwords).

## Verification

Run from the workspace root:

```sh
npm run lint --workspace=@clinic/user-service
npm run build --workspace=@clinic/user-service
npm test --workspace=@clinic/user-service
```

Most tests use synthetic fixtures. For the PostgreSQL security transaction suite, migrate a disposable database and run the User Service tests with `USER_TEST_DATABASE_URL` pointing to it and `USER_TEST_DATABASE_DISPOSABLE=1`. Test email delivery and Supabase Auth separately in staging.
