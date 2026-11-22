# User Service

Refactor assignment: TV2 / M2-USER-005, base `2603b5d`, branch
`feat/m2-integration-006-backend-api-v2`. Scope: `services/user-service/**`.
Dependencies remain the existing User PostgreSQL database, Supabase Auth,
Gateway caller credentials, and authenticated Doctor/Appointment patient-scope APIs.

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

## Verification

Run from the workspace root:

```sh
npm run lint --workspace=@clinic/user-service
npm run build --workspace=@clinic/user-service
npm test --workspace=@clinic/user-service
```

Tests use synthetic fixtures and mocked persistence/provider dependencies. They do
not establish live PostgreSQL, Supabase, or end-to-end integration acceptance.
