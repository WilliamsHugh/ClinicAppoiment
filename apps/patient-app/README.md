# Health&Human Patient App

Flutter Android client for PATIENT accounts. Start the isolated stack with
`npm run demo:up` from the repository root. See the [demo guide](../../docs/demo-scenarios.md).

## Runtime configuration

The Gateway base URL is supplied at build or run time. Android emulator builds
default to `http://10.0.2.2:8080`.

```sh
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:8080
```

For Android builds point `JAVA_HOME` to a local JDK 17 installation.

## Integration points

- `lib/main.dart` injects `GatewaySessionProvider`. All authentication requests
  go through the Gateway. Credentials for Supabase and the business databases
  stay on the backend.
- `lib/core/api/clinic_api_client.dart` accepts a `TokenProvider` and an
  injectable HTTP transport. It supports GET, POST, PATCH, query parameters,
  idempotency keys, cancellation, timeout, request IDs, structured errors, and
  pagination metadata. It never sends client-provided identity or role headers.
- `lib/app/app_routes.dart` registers the patient routes and role metadata.
  Booking reads `available-slots` for the selected clinic date. Recurring shifts
  and time off are restricted to the management Web client.

| Route | Module owner |
| --- | --- |
| `/profile` | users/patient profile |
| `/doctors` | specialties, doctors, available slots |
| `/appointments` | appointment booking and management |
| `/records` | patient medical records |
| `/notifications` | patient notifications |

## Verification

```sh
flutter analyze
flutter test
flutter build apk --debug --dart-define=API_BASE_URL=http://10.0.2.2:8080
```

From the repository root, `npm run demo:patient` runs the four opt-in tests
against the local Gateway with generated accounts.
