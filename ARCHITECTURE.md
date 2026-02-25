## Overview

Git Activity Insights is a small, pipeline-shaped system: a **collector** ingests commit activity from GitHub into SQLite, an **API** exposes aggregated views over that database, and a **UI** calls the API to render author/month charts. The codebase favours explicit, synchronous flows, SQLite for persistence, and small modules with clear boundaries between orchestration, pure logic, and infrastructure.

---

## High-level data flow

End-to-end flow (happy path):

```text
discoverRepos  ->  syncRepos  ->  extractCommits  ->  processCommits  ->  aggregateAndPersist
      |               |               |                    |                     |
      v               v               v                    v                     v
  GitHub org     git clone/fetch   git log           GitHub Users API        SQLite tables
    /repos           (local)      (per repo)        + bot_verdicts cache   (commits, monthly_author_stats)
                                                                                     |
                                                                                     v
                                                                            Fastify API (authors, commits, repos)
                                                                                     |
                                                                                     v
                                                                              React UI (CommitsChart)
```

More concretely:

1. **discoverRepos** (`packages/collector/src/pipeline/discoverRepos.ts`)
   - Calls GitHub’s org repos API via `listOrgRepos`.
   - Upserts rows into the `repos` table (name, clone URL, default branch, archived, last_fetched_at).
2. **syncRepos** (`packages/collector/src/pipeline/syncRepos.ts`)
   - Ensures `git` is available, then clones or fetches each repo into `COLLECTOR_DATA_DIR/repos`.
3. **Extract and persist commits** (`packages/collector/src/pipeline/extractCommits.ts`)
   - The pipeline calls `extractCommitsAndPersist`: it runs `git log` in each cloned repo concurrently (I/O-bound), parses output into `GitCommit` rows, and stamps a single run-wide `ingested_at` timestamp.
   - Each repository is processed by a worker that returns a small result (e.g. extracted/persisted counts, missing-on-disk flag). Counts are computed deterministically by reducing these per-repo results after all workers finish (no shared mutable state inside workers).
   - Each repository’s commits are written to the `commits` table in one transaction via `upsertRawCommits`. The function returns summary counts only (no in-memory commit list).
4. **processCommits** (`packages/collector/src/pipeline/processCommits.ts`)
   - Applies bot detection heuristics + GitHub verification.
   - Updates per-commit `bot_login`, `is_bot`, `processing_version`, and `processed_at` via `updateCommitBotFlags`.
   - Returns only non-bot commits for aggregation.
5. **aggregateAndPersist** (`packages/collector/src/pipeline/aggregateCommits.ts`)
   - Groups non-bot commits into `(month, canonical_author)` buckets, counting commits, active days, and repository count.
   - Writes a full snapshot into `monthly_author_stats` via `replaceMonthlyStatsSnapshot`.
6. **API + UI**
   - The API (`packages/api`) reads from `monthly_author_stats` and `repos` using better-sqlite3 and serves Fastify routes.
   - The UI (`packages/ui`) calls `/api/authors` and `/api/commits` and plots the results.

---

## Module boundaries: app vs domain vs infra vs shared

The codebase follows an informal layering rather than rigid folders, but the roles are consistent:

- **App (orchestration)**
  - Collector: `src/run.ts` wires configuration, filesystem paths, DB connections, and the pipeline stages into a single `main()` entrypoint.
  - API: `src/server.ts` and `src/app/createServer.ts` create the Fastify instance, open the DB, and register routes.
  - UI: `src/main.tsx` / `src/App.tsx` initialise React and glue together controls, API calls, and the chart.

- **Domain (pure, testable logic)**
  - Bot heuristics: `packages/collector/src/utils/botCandidates.ts` (`extractBotLoginFromCommit`, `normalizeGithubIdentityToLogin`).
  - Aggregation: `packages/collector/src/pipeline/aggregateCommits.ts` (`aggregate`, `normalizeEmail`, `isoMonth`, `isoDay`).
  - Time / range helpers: `packages/collector/src/utils/time.ts`, `packages/ui/src/utils/month.ts`, and `packages/api/src/infra/http/validators.ts`.
  - Chart transformation: `packages/ui/src/chart/transform.ts` (`buildSeries`).

- **Infra (I/O and external systems)**
  - GitHub HTTP:
    - `packages/collector/src/github/githubApi.ts` – low-level GitHub fetch with error handling and timeouts.
    - `packages/collector/src/github/listOrgRepos.ts` – calls GitHub’s `/orgs/:org/repos` API and maps responses to `RepoInfo`.
    - `packages/collector/src/github/getGithubUserType.ts` – calls GitHub’s `/users/:login` API to classify bots vs users/orgs.
  - Git CLI:
    - `packages/collector/src/utils/git/gitRunner.ts`, `repoSync.ts`, `sanitizeGitError.ts` – run `git log`, `git clone`, `git fetch` and normalise errors.
  - SQLite access:
    - Collector: `packages/collector/src/db` (`openDb`, `upsertRawCommits`, `updateCommitBotFlags`, `replaceMonthlyStatsSnapshot`, `listNonBotCommits`, and per-table repos).
    - API: `packages/api/src/infra/db/db.ts` (`openDb`) and `packages/api/src/db.ts` (re-exports for the rest of the API).
  - HTTP API:
    - Routes in `packages/api/src/routes/*.routes.ts` expose DB data via Fastify.
    - Request/response validation and error shaping live under `packages/api/src/infra/http`.

- **Shared**
  - Today, each package keeps its own types; there is no compiled `packages/shared` package yet.
  - The `packages/shared` directory is reserved for future cross-service types or pure utilities (no Node.js I/O).

---

## Bot exclusion design

Bot filtering is a **two-stage process**: heuristic candidate extraction plus GitHub-backed verification with caching.

1. **Candidate extraction (heuristic, no network)**
   - Implemented in `packages/collector/src/utils/botCandidates.ts`:
     - Derives a candidate login from `author_email` and/or `author_name`.
     - Recognises explicit `[...]bot]` suffixes, a small set of known bot logins, and conservative patterns for GitHub noreply emails.
   - `processCommits` calls `extractBotLoginFromCommit` for each `GitCommit`, storing the candidate login (or `null`) in memory.

2. **Verification (GitHub Users API + cache)**
   - Implemented in `packages/collector/src/pipeline/processCommits.ts` and `packages/collector/src/github/getGithubUserType.ts`:
     - Collects the unique candidate logins for a batch.
     - Reads any cached verdicts from the `bot_verdicts` table via `getBotVerdicts`.
     - For **uncached** logins, calls GitHub’s `/users/:login` using `getGithubUserType` with concurrency (`botVerifyConcurrency`).
       - `getGithubUserType` inspects the `type` field: `"Bot"`, `"User"`, `"Organization"`, or anything else (treated as `"Unknown"`).
       - On any error or timeout, **verification falls back to “non-bot”** for that login in this run to preserve behaviour.
     - Writes/updates rows in `bot_verdicts` via `upsertBotVerdicts` (`login`, `is_bot`, `checked_at`).

3. **Commit-level flags and filtering**
   - For each commit projection, `processCommits`:
     - Decides `is_bot` by checking whether the candidate login is in the verified-bot set.
     - Writes `bot_login`, `is_bot`, `processing_version`, and `processed_at` via `updateCommitBotFlags`.
     - Drops bot commits from the output list used for aggregation.
   - When **no GitHub token** is configured:
     - `processCommits` logs `processCommits.botFilter.skip.no_token`.
     - It still writes `bot_login` (heuristic only) but sets `is_bot = 0` for all commits.
     - Aggregation then runs over the full commit set (no bot exclusion), and `verification_skipped` is reported in the result.

These commit-level flags are later consumed by `listNonBotCommits`, which selects `WHERE is_bot = 0` before aggregation.

---

## API range selection and pagination

The API is intentionally **time-range driven** rather than offset/limit paginated:

- **Authors**
  - `GET /api/authors` (`authors.routes.ts`) selects the distinct `canonical_author` values from `monthly_author_stats`.
  - It returns all authors, sorted alphabetically; there is no pagination on this endpoint.

- **Commits (monthly stats)**
  - `GET /api/commits` (`commits.routes.ts`) accepts:
    - `from` – required, string `YYYY-MM` (validated by `MonthYYYYMM` zod schema).
    - `to` – required, string `YYYY-MM`.
    - `author` – optional `canonical_author` string.
  - Validation and range semantics:
    - `MonthYYYYMM` enforces the `YYYY-MM` format.
    - `assertFromTo(from, to)` ensures `from <= to` when interpreted as a numeric `yyyymm` value.
    - On invalid inputs the route returns a **400** JSON error shaped by `badRequest` in `infra/http/httpErrors.ts`.
  - SQL query (`commits.routes.ts`):
    - Reads from `monthly_author_stats`:
      - `WHERE month >= ? AND month <= ?`
      - `AND canonical_author IS NOT NULL AND canonical_author <> ''`
      - Optional `AND canonical_author = ?` when `author` is provided.
    - Orders by `month ASC, canonical_author ASC`.
  - Response:
    - `meta`: `{ from, to, author?, rows }`.
    - `data`: array of `{ month, canonical_author, commit_count }`.
  - There is **no cursor/offset pagination** because the dataset is already aggregated by month/author and expected to stay small enough for a single response.

- **Repos**
  - `GET /api/repos` (`repos.routes.ts`) returns the distinct repo names from the `repos` table.
  - If the `repos` table is missing (e.g. in an early or partially initialised DB), the route returns **501** with a simple `{ error: { code, message } }` body instead of crashing.

---

## Packages and layers (summary)

- **packages/collector**
  - **App**: `src/run.ts` (`main()`) orchestrates configuration, DB lifecycle, and the pipeline.
  - **Domain**: commit parsing, aggregation, and bot heuristics (e.g. `aggregate`, `extractBotLoginFromCommit`).
  - **Infra**: GitHub, Git, and SQLite adapters under `src/github`, `src/utils/git`, and `src/db`.

- **packages/api**
  - **App**: `src/server.ts`, `src/app/createServer.ts`.
  - **Domain**: input validation and date-range logic (`infra/http/validators.ts`).
  - **Infra**: Fastify routing, Swagger docs (`infra/docs/docs.ts`), and DB connection (`infra/db`).

- **packages/ui**
  - **App**: `src/main.tsx`, `src/App.tsx`.
  - **Domain**: chart transformation and month utilities (`chart/transform.ts`, `utils/month.ts`).
  - **Infra**: browser fetch wrapper (`api/client.ts`) and Vite dev-server proxy configuration (`vite.config.ts`).

