## API (`api`)

**Purpose:** Fastify-based HTTP API that exposes data from the Git Activity Insights SQLite database to the UI (and other clients).

It provides:

- `GET /health` – simple liveness endpoint.
- `GET /docs` – Swagger UI with OpenAPI docs.
- `GET /api/authors` – list of distinct canonical authors.
- `GET /api/commits` – monthly commit counts per `(month, canonical_author)` for a given date range (and optional author).
- `GET /api/repos` – optional list of repo names, when the `repos` table is present.

### Key entrypoints

- `src/server.ts`
  - Loads environment via `loadApiEnv`.
  - Calls `createServer` to construct and configure a Fastify instance.
  - Listens on `0.0.0.0:{port}` and logs startup errors.
- `src/app/createServer.ts`
  - Creates the Fastify instance (`logger: true`).
  - Derives `dataDir` from `loadApiEnv` and opens the SQLite DB via `openDb`.
  - Registers:
    - a `onClose` hook to close the DB on server shutdown
    - the route plugin defined in `src/routes/index.ts`.
- `src/routes/index.ts`
  - Registers:
    - Swagger / Swagger UI (`registerDocs`).
    - `/health` liveness route.
    - `/api` sub-routes:
      - `authors.routes.ts`
      - `commits.routes.ts`
      - `repos.routes.ts`.

### Routes and DB access

- `src/routes/authors.routes.ts`
  - `GET /api/authors`
  - Selects `DISTINCT canonical_author` from `monthly_author_stats`.
  - Returns `{ meta: { total }, data: { authors: string[] } }`.

- `src/routes/commits.routes.ts`
  - `GET /api/commits`
  - Validates query parameters with zod:
    - `from`, `to`: `YYYY-MM` strings (`MonthYYYYMM` schema).
    - `author?`: optional `canonical_author`.
  - Enforces `from <= to` via `assertFromTo`.
  - On invalid input, returns a 400 with an `ApiError` body produced by `badRequest`.
  - On success, reads from `monthly_author_stats` and returns:
    - `meta: { from, to, author?, rows }`
    - `data: CommitRow[]` (`{ month, canonical_author, commit_count }`).

- `src/routes/repos.routes.ts`
  - `GET /api/repos`
  - Tries to read distinct repo names from the `repos` table.
  - On success, returns `{ meta: { total }, data: { repos: string[] } }`.
  - If the table is missing or the query fails, logs the error and returns a 501 with a simple `{ error: { code, message } }` payload.

- DB helpers:
  - `src/infra/db/db.ts` – `openDb(dataDir)` and `Db` type alias wrapping better-sqlite3.
  - `src/db.ts` – re-exports `Db` and `openDb` for use by the rest of the API.

### Validation and error shaping

- `src/infra/http/validators.ts`
  - `MonthYYYYMM` – zod validator for month strings (`YYYY-MM`).
  - `yyyymmToInt` – converts `YYYY-MM` to a sortable integer.
  - `assertFromTo` – throws when `from > to` after numeric comparison.
- `src/infra/http/httpErrors.ts`
  - `ApiError` type and `badRequest(code, message, details?)` helper.
  - Gives all error responses a consistent `{ error: { code, message, details? } }` envelope.

### How to run

From the repo root:

```bash
cd packages/api

export DATA_DIR=./data        # must match the collector's DATA_DIR
export API_PORT=3001          # optional; falls back to PORT or 3001

npm run dev                   # ts-node-dev, hot reload
```

For a compiled run:

```bash
cd packages/api
npm run build
npm start                     # runs dist/server.js
```

The UI (Vite) proxies `/api` requests to `http://localhost:3001` during development, so the API should be reachable there for the default setup.

