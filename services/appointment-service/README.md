# Appointment Service — M2-BOOKING-001 (TV3)

To run Web and Flutter together, see the [project setup](../../README.md) for local demo and live Supabase, including [Android Emulator setup on Windows, Linux and macOS](../../docs/android-setup.md). The commands below are for service development and testing.

The public request path is Gateway → Appointment Service → its own PostgreSQL database. Patient and Doctor references are checked through the owning services' internal HTTP APIs; this service never reads their databases.

Copy `services/appointment-service/.env.example` to `services/appointment-service/.env`, set `DATABASE_URL` to the Appointment database, and set the Doctor and User internal tokens. `USER_APPOINTMENT_INTERNAL_API_TOKEN` must match User Service's private Appointment caller credential. It is sent on every patient lookup, including outbox delivery; missing, rejected, or malformed lookup responses fail closed. Run `npm run db:migrate:appointment` at the repository root before `npm run dev:appointment`. The migration is repeatable and upgrades the scaffold tables without deleting appointments. It fails if legacy rows violate the new positive-interval or active-overlap constraints; resolve those rows explicitly before retrying.

The migration uses `btree_gist` and a GiST exclusion constraint on half-open ranges `[scheduled_start_at, scheduled_end_at)`. `PENDING`, `CONFIRMED`, and `CHECKED_IN` reserve the doctor; adjacent intervals and terminal rows do not conflict. Both creation and rescheduling use transactions. Creation stores the appointment, initial history, idempotency claim, and outbox event in one transaction. The idempotency key is scoped to `(actor_id, operation, key)` and the normalized booking payload; an exact retry returns the original appointment, while a changed payload returns `409`.

`GET /health` checks the database and migration version. The list endpoint filters and paginates in SQL with stable `(scheduled_start_at, id)` ordering. The internal occupancy endpoint reads the same persisted active appointments.

Run unit tests with `npm test -w @clinic/appointment-service`. To run PostgreSQL integration tests, provide a **disposable** database and set `APPOINTMENT_TEST_DATABASE_URL` plus `APPOINTMENT_TEST_DATABASE_DISPOSABLE=1`. Those tests apply the migration twice and truncate Appointment tables before testing concurrent overlapping creates and reschedules from independent pools, actor-scoped idempotency, replay after a new connection pool, history, occupancy, and rollback. They are skipped when no disposable test database is configured.

M2-BOOKING-002 (TV3) restricts patient access to the User Service profile linked to the actor and doctor access to the active Doctor Service profile linked to the actor. The Doctor lookup is `GET /internal/v1/doctors/by-user/{userId}` with the private `DOCTOR_INTERNAL_API_TOKEN`. STAFF and ADMIN can operate the contract's scheduling and reception routes; only the assigned DOCTOR can complete an appointment. Reschedule requires a future slot and `PENDING` or `CONFIRMED` status. State transitions are rechecked after locking the appointment row, so two concurrent commands cannot both advance from the same prior state.

For User Service's doctor-to-patient authorization check, use the separate `GET /internal/v1/appointments/{id}/patient-scope` route and `APPOINTMENT_USER_INTERNAL_API_TOKEN`; do not reuse the Medical Record verification route or its credential. It returns only appointment, patient and doctor IDs plus status. See [USER-PATIENT-SCOPE-CONTRACT.md](USER-PATIENT-SCOPE-CONTRACT.md) for the caller/provider contract.

The outbox writer is included so booking mutations are atomic. Processing, retry, and consumer delivery belong to M2-BOOKING-003. Gateway-to-service caller authentication remains a coordinated M2-PLATFORM-002 dependency; the Appointment role checks use identity that the Gateway must authenticate and forward.

## Backend modules (TV3 / M2-BOOKING-007)

`src/index.ts` preserves the legacy `app` and in-memory `repository` exports and delegates
production startup to `startup.ts`. `runtime.ts` selects PostgreSQL outside tests and
constructs HTTP clients. `startup.ts` starts the outbox immediately, schedules polling
and binds the listener. `app.ts` exports `createAppointmentApp(store, patient, doctor,
clinical)` for independently composed applications without workers or listeners.

- `modules/queries/`: list, summary, detail and response projections.
- `modules/booking/routes.ts`: creation, rescheduling and idempotency handling.
- `modules/transitions/`: public state commands and their transition handler factory.
- `modules/internal/routes.ts`: occupancy, patient scope, reminder context and Record callbacks.
- `clients/`: focused Patient, Doctor and Medical Record HTTP adapters.
- `middleware/guards.ts`, `access.ts`, `errors.ts`: caller/role guards, resource access and error translation.
- `store.ts`, `validation.ts`, `http.ts`: local storage capability type, schemas and response envelopes.
- `swagger/spec.ts`, `swagger/index.ts`: OpenAPI document and documentation registration.

Each router accepts only the storage methods, client capabilities and access checks it
uses. Credentials continue to be checked at request time. `src/openapi.ts` remains a
compatibility reexport for source imports and `dist/openapi.js` consumers. Persistence,
API behavior, outbox timing and existing test entrypoints are preserved.

The existing API suites cover authorization, internal callbacks, occupancy, idempotency
and v2 projections. `test/startup.test.ts` additionally checks listener wiring and outbox
polling with mocked dependencies and fake timers; it does not establish live delivery.
