# Notification Service — M2-NOTIFY-001

Set the service variables in `.env.example` using a dedicated, disposable Notification database for verification.

```bash
node scripts/with-env.mjs services/notification-service/.env npm run db:migrate -w @clinic/notification-service
node scripts/with-env.mjs services/notification-service/.env npm run dev -w @clinic/notification-service
```

Migration `001_m2_notification_reminders` records a SHA-256 checksum in `notification_service.schema_migrations`. It upgrades the older schema in place, including backfilling event IDs into `processed_events`; it does not delete existing notifications. A changed checksum for an applied version fails; future schema changes need a new migration version.

For a disposable database already migrated, run `TEST_DATABASE_URL=<notify-test-url> npm run test -w @clinic/notification-service`. Set `TEST_APPOINTMENT_DATABASE_URL=<appointment-test-url>` as well, after migrating that database, to run the real Appointment HTTP integration test. Without these variables, the corresponding PostgreSQL tests are skipped. `appointment.created` and `appointment.rescheduled` can notify while the booking is `PENDING`, but only a `CONFIRMED` booking arms a reminder; confirmation re-arms a previously cancelled reminder even when the slot is unchanged. Event ingestion requires `NOTIFICATION_INTERNAL_API_TOKEN`; the reminder worker uses `APPOINTMENT_NOTIFICATION_INTERNAL_API_TOKEN` to verify current appointment context. `/health` includes reminder status counts. `FAILED` reminders remain available for operator investigation; manual retry policy is a P1 follow-up.

This branch depends on PR #14 (`M2-BOOKING-003`). The complete Gateway workflow is verified by `M2-INTEGRATION-001` after dependent branches merge.

## Module structure (TV4 / M2-RECORD-005)

- `src/index.ts` starts the HTTP listener and reminder polling; it retains `app` and `dispatchReminders` exports for existing consumers.
- `src/runtime.ts` constructs the database pool, repository, Appointment client, guard, application and reminder dispatcher. `src/app.ts` composes middleware and routers with explicit dependencies; importing it does not open a pool, listen or start polling.
- `src/middleware/` owns actor parsing, the internal event credential guard, fallback routing and error envelopes. The guard receives an environment reader, preserving request-time credential behavior.
- `src/modules/notifications/` owns recipient list/detail/read routes, unread counts, bulk read and rejection of public notification creation. `src/modules/events/` owns authenticated event ingestion, delivery retry, event validation and message selection. Router dependencies are typed subsets of repository methods plus the specific Appointment lookup or guard they need.
- `src/modules/reminders/worker.ts` receives reminder persistence and the Appointment lookup explicitly. Deduplication, stale-event handling, reminder claims, cancellation and retries remain unchanged.
- `src/swagger/` owns the unchanged OpenAPI document and registration. `src/openapi.ts` reexports the document, preserving both source imports and the compiled `dist/openapi.js` entrypoint.

`app.ts` preserves the original registration order: `unread-count` and `read-all` precede `:id`; event ingestion, public creation rejection and delivery retry retain their order. Fallback and error middleware remain last. No API, database schema or migration changes are part of this refactor.
