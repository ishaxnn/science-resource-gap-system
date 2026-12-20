# Science Resource Gap Assessment System

A role-based portal for recording science resource gaps in schools, prioritizing requirements, and coordinating interventions. The frontend uses the live API by default; demo data is available only when mock mode is explicitly selected.

## Requirements

- Node.js 24 (the version used by CI)
- A PostgreSQL database, such as Supabase
- The Supabase root CA certificate for verified remote database TLS

Redis is not required. Hourly requirement auto-closure runs in the backend and uses a PostgreSQL advisory lock to avoid duplicate processing across API instances.

## Local setup

Install dependencies from the repository root:

```sh
npm ci
npm ci --prefix backend
npm ci --prefix frontend
```

Create the backend environment file from the example:

```powershell
Copy-Item backend/.env.example backend/.env
```

Set `DATABASE_URL`, unique `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values, and the appropriate `CORS_ORIGIN`. For a remote Supabase database, download the root certificate from **Supabase Dashboard → Database Settings**, save it as `backend/certs/supabase-root-ca.crt`, and set:

```env
DATABASE_SSL_CA_PATH=certs/supabase-root-ca.crt
```

Remote PostgreSQL connections always verify the server certificate. Production requires `DATABASE_SSL_CA_PATH`; do not disable TLS verification to work around a connection error. See [Supabase's PostgreSQL connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres).

Create the frontend environment file:

```powershell
Copy-Item frontend/.env.example frontend/.env
```

Keep `VITE_API_MODE=live` and `VITE_API_BASE_URL=/api/v1` for the real backend. `API_PROXY_TARGET` should point to the backend during local development.

Run database migrations, then start both services:

```sh
npm run migrate --prefix backend
npm run dev
```

The frontend is at [http://localhost:5173](http://localhost:5173). The API is at [http://localhost:3000](http://localhost:3000); `/ready` returns `200` when PostgreSQL is reachable.

Create the first administrator with `npm run seed:admin --prefix backend`; set the `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME` variables first. Live mode does not have shared demo credentials. Create or reset other users through the application’s account-management workflow.

## Features

- School profiles, assessments, resource gap analysis, and prioritized requirements
- NGO intervention workflows, reports, and audit history
- Role-based access for schools, NGOs, administrators, and field coordinators
- Administrator task assignment and field coordinator task lifecycle management
- Hourly auto-close for requirements that have passed the school confirmation window

## Tests and builds

```sh
npm run build
npm test
npm run test:coverage
npm run test:integration
```

The integration suite uses the configured Supabase database and performs read-only checks. It needs network access and a trusted CA certificate. To run browser checks, start the application with `npm run dev`, then run:

```sh
npm run test:e2e
```

The browser suite checks the live-mode login screen and unauthenticated route handling. GitHub Actions runs the build, unit tests, and browser tests on pushes and pull requests.

## Deployment

1. Configure the backend environment with `NODE_ENV=production`, `DATABASE_URL`, both JWT secrets, `DATABASE_SSL_CA_PATH`, and the production `CORS_ORIGIN`.
2. Store the Supabase certificate and secrets in the hosting provider; do not commit `.env` files or certificate files.
3. Run `npm run migrate --prefix backend` against the target database before starting the backend.
4. Build with `npm run build`. Deploy the backend from `backend/dist` and serve the frontend from `frontend/dist`.
5. Route `/api/v1` from the frontend origin to the backend, or set `VITE_API_BASE_URL` to the API origin and configure CORS accordingly.
6. Verify the deployed backend’s `/ready` endpoint returns `200`.

For the detailed TLS setup and readiness behavior, see [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md).

### Vercel

The root build compiles both packages. The repository's `vercel.json` makes Vercel install dependencies from all three lockfiles, including the backend's TypeScript build dependency. Keep the Vercel Build Command as `npm run build`.

Set the Vercel Output Directory to `frontend/dist` for a static frontend deployment. This does not deploy the Express API. Deploy the backend separately as a Node service (or a separate Vercel backend project), then set the frontend build environment variable `VITE_API_BASE_URL` to `<backend-origin>/api/v1` and set the backend `CORS_ORIGIN` to the Vercel frontend origin. The hourly auto-close scheduler runs inside the backend process, so use a persistent Node service unless you replace that scheduler with a platform cron job.
