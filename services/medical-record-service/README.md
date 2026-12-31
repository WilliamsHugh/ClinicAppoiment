# Medical Record Service — M2-RECORD-001

To run Web and Flutter together, see the [project setup](../../README.md) for local demo and live Supabase, including [Android Emulator setup on Windows, Linux and macOS](../../docs/android-setup.md). The commands below are for service development and testing.

## Run the service locally

Copy `services/medical-record-service/.env.example` to `services/medical-record-service/.env`. Configure a dedicated, disposable Medical Record database. After `npm ci`, run these commands from the repository root.

```sh
npm run db:migrate:medical-record
npm run dev:medical-record
```

Migration `001_m2_record_completion_outbox` records a SHA-256 checksum in `medical_record_service.schema_migrations`. It applies the idempotent schema to a fresh database or an older Record schema without deleting records. A changed checksum for an applied version fails; future schema changes need a new migration version.

For a disposable database already migrated, run `TEST_DATABASE_URL=<record-test-url> npm run test -w @clinic/medical-record-service`. Set `TEST_APPOINTMENT_DATABASE_URL=<appointment-test-url>` and `TEST_DOCTOR_DATABASE_URL=<doctor-test-url>` as well, after migrating each separate database, to run the real Appointment/Doctor HTTP completion test. Without these variables, the corresponding PostgreSQL tests are skipped. Final records queue `appointment.complete` with the record ID; the outbox sends the patient notification only after that callback succeeds. `FAILED` outbox rows and counts are visible through the Record database and `/health`. Manual retry policy remains an operational P1 follow-up.

Both Patient lookups to User Service send `USER_RECORD_INTERNAL_API_TOKEN` in `X-Internal-Token`. Configure the same distinct backend-only credential on User Service; missing or weak Record configuration fails closed. To run the guarded User caller test, set `TEST_USER_PROVIDER_ROOT` to the absolute path of the repository root for the Record test command.

## Module structure (TV4 / M2-RECORD-005)

- `src/index.ts` starts the HTTP listener and outbox polling; it retains `app`, `sendOutbox`, `verifyMfaProof`, and `computeContentDigest` exports for existing consumers.
- `src/runtime.ts` constructs the database pool, repository, internal clients, guards, application and outbox dispatcher. `src/app.ts` composes middleware and routers with explicit dependencies; importing it does not open a pool, listen or start polling.
- `src/middleware/` owns identity parsing, internal credential guards, fallback routing and error envelopes. Guard factories receive an environment reader so credentials retain their existing request-time behavior.
- `src/modules/access-grants/` issues and verifies clinical grants. `finalization/` owns context issuance and finalization. `records/` owns list, detail, create and update routes, record validation and the canonical content digest. `internal-records/` exposes the existing appointment lookup. Each router accepts typed subsets of repository methods and clinical clients.
- `src/clients/` owns authenticated User, Doctor and Appointment lookups. `src/modules/outbox/worker.ts` receives its repository, delivery URLs and credential reader explicitly; completion-before-notification and retry behavior remain unchanged.
- `src/swagger/` owns the unchanged OpenAPI document and registration. `src/openapi.ts` reexports the document, preserving both source imports and the compiled `dist/openapi.js` entrypoint.

`app.ts` preserves the original registration order, including static clinical paths before `:id`, followed by fallback and error middleware. No API, database schema or migration changes are part of this refactor.
