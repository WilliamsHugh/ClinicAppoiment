# Doctor Service

To run Web and Flutter together, see the [project setup](../../README.md) for local demo and live Supabase, including [Android Emulator setup on Windows, Linux and macOS](../../docs/android-setup.md). The commands below are for service development and testing.

Doctor Service owns a separate PostgreSQL database (a separate Supabase project in the shared deployment). Within that database it owns the `doctor_service` schema. Its repository never queries another service's database.

## Local setup

Copy `services/doctor-service/.env.example` to the ignored `services/doctor-service/.env` file. Set `DATABASE_URL` to the **Doctor project** PostgreSQL connection string and configure SSL for that database. From the repository root, run:

```bash
npm ci
npm run db:migrate:doctor
npm run dev:doctor
```

Both root scripts load `services/doctor-service/.env` on Windows and Unix. The single Doctor migration is `infrastructure/supabase/doctor-service/schema.sql`; run it only against the Doctor database. The script is rerunnable and adds constraints and indexes to the earlier Doctor scaffold when present. The root `.env.example` uses `DOCTOR_DATABASE_URL` for Docker Compose, which passes it to Doctor Service as `DATABASE_URL`. Do not put a real connection string in Git.

Generate a random secret of at least 32 bytes, for example with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Set `DOCTOR_INTERNAL_API_TOKEN` to that same value in the ignored Doctor and Appointment service `.env` files for local runs, or in the ignored root `.env` for Compose. `npm run dev:appointment` loads its service `.env`. Doctor Service refuses to start without a sufficiently long token. Keep it out of frontend configuration and Git.

`USER_SERVICE_URL` defaults to `http://localhost:3001`. Doctor creation reads User Service's internal `GET /internal/v1/users/{userId}/doctor-eligibility` with `USER_DOCTOR_INTERNAL_API_TOKEN` and requires an active account with role `DOCTOR`. The User Service team owns that API and the account lifecycle. Missing, weak, rejected, or timed-out credentials fail closed as a User dependency error. Set the same private 32+ byte token on User Service; never expose it to a frontend.

User Service's doctor-to-patient authorization check uses the existing read-only `GET /internal/v1/doctors/by-user/{userId}` endpoint with its own `DOCTOR_USER_INTERNAL_API_TOKEN`. Appointment and Medical Record continue using `DOCTOR_INTERNAL_API_TOKEN`; the reverse-direction `USER_DOCTOR_INTERNAL_API_TOKEN` is separate. The minimal response contains only Doctor profile ID, application User ID and active flag.

Docker Compose passes `USER_SERVICE_URL=http://user-service:3001` and `APPOINTMENT_SERVICE_URL=http://appointment-service:3003` on its private network. Doctor Service waits for User Service health at startup. It cannot wait for Appointment Service health because Appointment Service already waits for Doctor Service; its calls to Appointment Service happen only when needed.

Doctor public routes require `X-User-Id` and `X-Role` supplied by the authenticated Gateway; clients must call Gateway, not this service directly. `/health`, `/docs`, and `/openapi.json` are available on the internal service port.

`POST /internal/v1/doctors/verify-slot` requires the Appointment Service to send `X-Internal-Token`; missing or incorrect credentials return `401 INTERNAL_AUTH_REQUIRED`. Gateway never routes `/internal/v1/*` and strips this header from public requests. Standard Compose only exposes Doctor Service inside its private network; the debug override binds its port to `127.0.0.1`. The `/health` endpoint returns `503 DATABASE_UNAVAILABLE` if the Doctor database cannot be queried.

## Appointment integration

`APPOINTMENT_SERVICE_URL` configures the required read-only call to `GET /internal/v1/appointments/occupied-slots`. The response is `{ "success": true, "data": [{ "startAt": "...Z", "endAt": "...Z" }] }`, with active appointments only and no patient data. Available-slots returns `503 APPOINTMENT_AVAILABILITY_UNAVAILABLE` when this URL is unset, or `502 UPSTREAM_SERVICE_UNAVAILABLE` when the occupancy request fails or returns an invalid response. Creating appointments remains the final decision in Appointment Service.

Editing a schedule, adding/editing time off, or deactivating a doctor requires the occupancy check. These writes fail closed with `503` when `APPOINTMENT_SERVICE_URL` is unset, or `502` when the endpoint is unavailable. A `409 SCHEDULE_CONFLICT_WITH_APPOINTMENTS` response contains the number of future bookings that would become invalid. This cross-service check needs coordination with Booking for concurrent booking versus schedule changes before production use.

Gateway forwards `GET/POST /api/v1/doctors/{doctorId}/time-offs` and `PATCH /api/v1/doctors/{doctorId}/time-offs/{timeOffId}` through its existing `/api/v1/doctors` prefix. The update route verifies that the time off belongs to the doctor in the path.

## Checks

```bash
npm run lint -w @clinic/doctor-service
npm run test -w @clinic/doctor-service
npm run build -w @clinic/doctor-service
```

For PostgreSQL integration tests, use a disposable Doctor database and set
`DOCTOR_TEST_DATABASE_URL` and `DOCTOR_TEST_DATABASE_DISPOSABLE=1`. The test applies
the migration twice and clears Doctor tables in that database before checking
persistence, constraints, and concurrent schedule writes. Without these variables,
the database tests are skipped.

## Live smoke test through Gateway

Use a dedicated **test** Doctor database and fresh active User accounts: one ADMIN, two
DOCTOR accounts not yet linked to Doctor profiles, and one PATIENT with a patient profile.
Start User, Appointment, Doctor and Gateway with their private `.env` files. Doctor and
Appointment must share `DOCTOR_INTERNAL_API_TOKEN`; Doctor must point to the running
User and Appointment services. Run the Doctor migration twice to check that it is
rerunnable before testing the public API:

```bash
npm run db:migrate:doctor
npm run db:migrate:doctor
```

Provide raw access tokens through environment variables (without a `Bearer ` prefix):
`SMOKE_ADMIN_TOKEN`, `SMOKE_DOCTOR_TOKEN`, `SMOKE_OTHER_DOCTOR_TOKEN`, and
`SMOKE_PATIENT_TOKEN`. `SMOKE_GATEWAY_URL` defaults to `http://localhost:8080`.
An ignored `.env.smoke` file at the repository root can hold these values; run it with
`node --env-file=.env.smoke scripts/smoke-doctor.mjs`. Alternatively, export the variables
in the shell and run `npm run smoke:doctor`. Never commit tokens or database URLs.

The smoke command creates specialties, two Doctor profiles, a schedule, a time off and
an appointment through Gateway. It checks patient search/detail/slots, Doctor ownership,
User eligibility, Appointment occupancy, and `409` responses that leave Doctor data
unchanged. Doctor and Appointment test records remain in their separate databases.
Stop Appointment Service separately to verify dependent schedule/time-off writes return
`502`/`503` without changing persisted Doctor data, then restart it; the automated
smoke command does not stop services or alter their network settings.

## Backend modules (TV3 / M2-BOOKING-007)

`src/index.ts` wires production storage and HTTP dependencies and starts the listener.
`src/app.ts` composes middleware and routers without starting a server. Its existing
`createDoctorApp(repository, users, appointments, internalToken)` signature is preserved.

- `modules/specialties/routes.ts`: specialty reads and administration.
- `modules/doctors/routes.ts`: doctor directory, account linking, profile updates.
- `modules/schedules/routes.ts`: schedule and time-off operations; `policy.ts` protects booked intervals.
- `modules/availability/routes.ts`: available slots; `day-window.ts` computes the local-day boundary.
- `modules/internal/routes.ts`: authenticated slot verification, user lookup and batch lookup.
- `middleware/guards.ts` and `middleware/errors.ts`: actor/caller checks and error translation.
- `validation.ts` and `http.ts`: service-local request schemas and response helpers.
- `swagger/spec.ts` and `swagger/index.ts`: OpenAPI document and HTTP registration.

Router factories declare the repository methods and dependency capabilities they consume.
The legacy `src/openapi.ts` reexports the document so source imports and
`dist/openapi.js` consumers remain compatible. This refactor leaves persistence,
request/response contracts and credential policies unchanged.
