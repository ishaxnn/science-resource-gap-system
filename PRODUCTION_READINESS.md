# Production and integration readiness

## Supabase PostgreSQL TLS

Remote database connections verify the server certificate in every environment. Production also requires the project's root certificate:

1. In the Supabase dashboard, open **Database Settings** and download the root certificate.
2. Store the PEM file outside the repository and set `DATABASE_SSL_CA_PATH` to its absolute path in the backend environment.
3. Restart the backend and run `npm run test:integration`.

Do not disable certificate verification to work around a TLS error. Supabase documents the certificate download and verification settings in its [PostgreSQL connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres).

## Background auto-close job

The API runs the hourly auto-close task in-process. A PostgreSQL transaction-scoped advisory lock ensures only one API instance processes overdue requirements at a time. This requires no separate queue service.

`/ready` returns `200` when PostgreSQL responds. When the API is stopped, automatic closure pauses and resumes on the next scheduled hour after restart.

## Checks

```sh
npm run build
npm test
npm run test:integration
```

Start the frontend in live mode at `http://localhost:5173` before running the Playwright suite:

```sh
npm run dev
npm run test:e2e
```

The Supabase integration suite is read-only. The browser suite checks the live-mode sign-in screen and unauthenticated route handling without signing in or changing production data.
