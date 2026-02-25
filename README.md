## Git Activity Insights

Git Activity Insights is a small monorepo that:

- **collects** commit activity from a GitHub organisation into a local SQLite database
- **serves** that data via a Fastify **API**
- **visualises** monthly commit activity per author in a React **UI**

It is intentionally minimal and focused on a single workflow: _populate SQLite from GitHub → query it via HTTP → inspect trends in a browser_.

---

## Monorepo layout

- `packages/collector`: Node.js + TypeScript **collector** that:
  - discovers GitHub repos for an org
  - clones/syncs them locally
  - extracts commits via `git log` (concurrent per repo; one DB transaction per repo)
  - filters bots
  - aggregates monthly author stats into SQLite.
- `packages/api`: Fastify **API** that reads from the same SQLite DB and exposes `/api/authors`, `/api/commits`, and `/api/repos`.
- `packages/ui`: React + Vite **UI** that calls the API and renders a stacked/filtered commits-per-month chart.
- `packages/shared` (future): reserved for cross-package types and pure utilities. This bootstrap does not yet ship a compiled shared package, but the layout leaves room for it.

All packages are wired via npm workspaces from the repo root.

---

## Prerequisites

- **Node.js**: v20+ (LTS recommended)
- **npm**: v9+ with workspaces enabled (the repo uses `"workspaces": ["packages/*"]`)
- **git**: installed on your host and inside the collector Docker image (if you run via Docker)
- **SQLite CLI** (optional but useful for inspecting the DB)
- **Docker** (optional): for containerised runs of the collector and API

---

## Environment configuration (`.env`)

From the repo root:

```bash
cp .env.example .env
```

Then edit `.env`:

```bash
ORG_NAME=wix        # or your target GitHub org
N_MONTHS=6          # months of history to extract per run

# GitHub PAT with read access to the org's repos
GITHUB_TOKEN=ghp_your_token_here
```

`.env` is git-ignored, so real tokens are **not** committed.

The collector reads the token from `process.env.GITHUB_TOKEN`. If the token is missing/empty it:

- logs `"github.auth.missing_token_running_unauthenticated"`
- continues in **unauthenticated** mode (public orgs only, stricter rate limits)

The raw token is never logged. When logging overall collector config only a boolean `githubTokenProvided` flag is emitted.

---

## Data directories

Both **collector** and **API** share a SQLite database under a common `DATA_DIR`:

- DB file: `DATA_DIR/db/app.sqlite`
- Cloned repos (collector only): `COLLECTOR_DATA_DIR/repos`

Defaults:

- `DATA_DIR` – `/data` (inside containers). For local development you’ll typically set `DATA_DIR=./data`.
- `COLLECTOR_DATA_DIR` – defaults to `DATA_DIR` if unset. In Docker, the collector usually mounts a separate volume like `/collector-data` and uses that for clones.

Make sure **collector and API use the same `DATA_DIR`** so the API can see the database the collector populates.

---

## Quickstart: run everything locally

1. **Install dependencies (root, once):**

   ```bash
   npm install
   ```

2. **Configure environment:**

   ```bash
   cp .env.example .env
   # then edit .env to set ORG_NAME, N_MONTHS, and GITHUB_TOKEN
   ```

3. **Run the collector (one-off pipeline):**

   ```bash
   # from repo root
   cd packages/collector

   # Optional: choose local data dirs (recommended for dev)
   export DATA_DIR=./data
   export COLLECTOR_DATA_DIR=./collector-data

   npm run build
   npm start
   ```

   This will:

   - create `DATA_DIR/db/app.sqlite` if missing
   - discover repos for `ORG_NAME`
   - clone/sync repos into `COLLECTOR_DATA_DIR/repos`
   - extract commits for the last `N_MONTHS`
   - filter bot commits
   - aggregate monthly author stats into `monthly_author_stats` in SQLite.

4. **Run the API (reads from the same DB):**

   ```bash
   cd packages/api
   export DATA_DIR=./data        # must match the collector's DATA_DIR

   npm run dev                   # or: npm run build && npm start
   ```

   The API listens on `http://localhost:3001` by default (see `API_PORT` / `PORT`).

5. **Run the UI (Vite dev server with proxy to API):**

   ```bash
   cd packages/ui
   npm run dev
   ```

   - The UI runs on `http://localhost:5173`.
   - Vite is configured in `vite.config.ts` to proxy `/api` to `http://localhost:3001`, so API calls are made via the same origin as the UI.

6. **Verify data and UI:**

   - Check DB contents:

     ```bash
     sqlite3 ./data/db/app.sqlite "SELECT COUNT(*) FROM repos;"
     sqlite3 ./data/db/app.sqlite "SELECT COUNT(*) FROM monthly_author_stats;"
     ```

   - Open `http://localhost:5173` in a browser to see the chart and filters.

---

## Common commands

From the **repo root**:

- **Install all workspaces**:

  ```bash
  npm install
  ```

- **Build all packages (collector + api + ui)**:

  ```bash
  npm run build
  ```

- **Run all tests**:

  ```bash
  npm run test
  ```

Package-specific:

- **Collector**
  - `cd packages/collector`
  - `npm run build` – compile TypeScript
  - `npm start` – run `dist/run.js` (collector pipeline)
  - `npm test` – run Vitest tests

- **API**
  - `cd packages/api`
  - `npm run dev` – Fastify dev server with ts-node-dev
  - `npm run build && npm start` – compile then run from `dist/server.js`
  - `npm test` – run Vitest tests

- **UI**
  - `cd packages/ui`
  - `npm run dev` – Vite dev server
  - `npm run build` – production build
  - `npm run preview` – preview built assets

---

## Running the collector in Docker

The collector is designed to run safely in Docker, with SQLite on a mounted volume and GitHub authentication handled via Docker secrets or env vars.

With `.env` and secrets configured:

```bash
docker compose build collector
docker compose run --rm collector
```

You should see logs for:

- `discoverRepos.fetch.start` / `discoverRepos.fetch.done`
- `discoverRepos.db.upsert.done`
- `clone.stage.start` / `clone.repo.done` / `clone.stage.done`
- final summary (`collector.summary`) plus:

```text
OK: initialized sqlite at /data/db/app.sqlite
```

On the host (assuming `DATA_DIR` is bound to `./data`):

```bash
sqlite3 ./data/db/app.sqlite "SELECT COUNT(*) FROM repos;"
ls ./data/repos
```

to verify the `repos` table and local clones are populated.

> Note: The collector container image must include the `git` binary, because repo sync and commit extraction depend on `git clone`, `git fetch`, and `git log`. The provided `docker/collector.Dockerfile` installs git for you.

---

## Troubleshooting

- **API shows no data / empty chart**
  - Confirm the collector completed successfully.
  - Ensure both collector and API use the same `DATA_DIR` (e.g. `./data`).
  - Inspect the DB:
    - `sqlite3 ./data/db/app.sqlite "SELECT COUNT(*) FROM monthly_author_stats;"`

- **SQLite “database is locked”**
  - Usually indicates concurrent writes (e.g. multiple collectors) to the same DB file.
  - Stop any extra collector processes or containers and re-run the pipeline.
  - Avoid running schema migrations or manual writes while the collector is running.

- **Missing GitHub token / rate-limit issues**
  - If `GITHUB_TOKEN` is unset/empty, the collector logs `github.auth.missing_token_running_unauthenticated` and continues with public-only, low-rate-limit access.
  - Set a PAT with read access to the target org’s repos in `.env` and re-run the collector.

- **`git binary not found in container image; install git in Dockerfile`**
  - The `syncRepos` stage checks for `git --version` and fails fast if git is missing.
  - Ensure your Docker image (or host environment, for local runs) has `git` installed.

- **UI cannot reach API**
  - Make sure the API is listening on `http://localhost:3001`.
  - Ensure `npm run dev` is running in `packages/ui` so the Vite dev server can proxy `/api` to the API.

