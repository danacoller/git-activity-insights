## Overview

Git Activity Insights is a small, pipeline-shaped system: a **collector** ingests commit activity from GitHub into SQLite, an **API** exposes aggregated views over that database, and a **UI** calls the API to render author/month charts. The codebase favours explicit, synchronous flows, SQLite for persistence, and small modules with clear boundaries between orchestration, pure logic, and infrastructure.

---

## High-level data flow

End-to-end flow (happy path):

![Collector → API → UI (happy path)](docs/collector-sequence.png)

Image file (for direct open if preview fails): `docs/collector-sequence.png`

```text
discoverRepos   ->   syncRepos    ->   extractCommits    ->   processCommits    ->   aggregateAndPersist
     |                 |                  |                      |                          |
     v                 v                  v                      v                          v
GitHub org        git clone/fetch      git log           GitHub Users API              SQLite tables
  /repos             (local)          (per repo)         + bot_verdicts cache    (commits, monthly_author_stats)
```

Key side-effects between stages:

```text
extractCommits / extractCommitsAndPersist
  => insert raw commits into SQLite `commits` table
     (with a run-wide `ingested_at` timestamp)

processCommits
  => update `commits.bot_login`, `commits.is_bot`,
     `commits.processing_version`, `commits.processed_at`

aggregateAndPersist (aggregate)
  => read from `commits` with `WHERE is_bot = 0`
     and replace the `monthly_author_stats` snapshot

Fastify API (/api/commits, /api/authors, /api/repos)
  => read from `monthly_author_stats` (and sometimes `repos`)
     and return JSON responses consumed by the React UI
```

More concretely:

1. **discoverRepos** (`packages/collector/src/pipeline/discoverRepos.ts`)
  - **Inputs**: `CollectorConfig` (`orgName`, optional `githubToken`), open `Db`, optional clock (for `last_fetched_at`).
  - **Calls**: `listOrgRepos` (`packages/collector/src/github/listOrgRepos.ts`), which:
    - Calls GitHub’s `/orgs/:org/repos` REST endpoint.
    - Uses `per_page=100`.
    - Increments `page` from `1` upwards until GitHub returns an **empty page**, ensuring all repos are fetched.
  - **Writes**: Upserts into the `repos` table via `upsertRepos`:
    - `name`, `clone_url`, `default_branch`, `archived`, `last_fetched_at` (same timestamp for this discovery run).
  - **Returns**: In-memory `RepoInfo[]` (all discovered repos for the org).
  - **Used by**: `syncRepos`, which expects repo metadata (clone URL, default branch, archived flag) and/or reads the same rows back from `repos`.
2. **syncRepos** (`packages/collector/src/pipeline/syncRepos.ts`)
  - **Inputs**: `CollectorConfig` (`reposDataDir`, `githubToken`), `RepoInfo[]` from `discoverRepos` (or previously persisted in `repos`).
  - **Calls**:
    - Asserts `git` is available via `git --version`.
    - For each cloneable repo (has `cloneUrl` and `defaultBranch`), runs `syncRepo`, which performs `git clone` or `git fetch`.
  - **Writes**: Git working copies under `getReposDir(cfg.reposDataDir)` (by default `<repo-root>/collector-data/repos`), including `.git` metadata and checked-out branches.
  - **Returns**: `Promise<void>`; a `SyncReposSummary` with counts (cloned/updated/up-to-date/failed) is computed and logged but not returned to callers.
  - **Used by**: `extractCommits` / `extractCommitsAndPersist`, which assume repositories are present on disk under the configured clone directory.
3. **Extract and persist commits** (`packages/collector/src/pipeline/extractCommits.ts`)
  - **Inputs**:
    - `CollectorConfig` (`nMonths`, optional internal `extractConcurrency`).
    - `RepoInfo[]` whose working copies already exist under `getReposDir(cfg.reposDataDir)`.
    - Open `Db` (for the `extractCommitsAndPersist` variant).
    - Optional clock (for `since` and `ingested_at`).
  - **Calls**:
    - For each cloneable repo, runs `git log` with a generated `--pretty` format to stream commits since a given ISO timestamp.
    - Uses `runWithConcurrencyResults` to bound parallelism across repos.
  - **Writes**:
    - `extractCommits`: no DB writes; returns parsed commits in memory.
    - `extractCommitsAndPersist`: maps parsed commits to `GitCommit` rows, stamps a single run-wide `ingested_at`, and **persists raw commits** into the `commits` table via `upsertRawCommits` (one transaction per repo). The **aggregated** monthly snapshot is only written later by `aggregateAndPersist`.
  - **Returns**:
    - `extractCommits`: `GitCommit[]` (in-memory, including `ingested_at`).
    - `extractCommitsAndPersist`: a summary object with repository/commit counts (total/cloneable/missing-on-disk, extracted vs persisted, ok vs failed); **commits are not kept in memory**.
  - **Used by**: `processCommits`, which may receive the in-memory `GitCommit[]` or, when invoked with an empty array, load commits back from `commits` in SQLite.
4. **processCommits** (`packages/collector/src/pipeline/processCommits.ts`)
  - **Inputs**:
    - `CollectorConfig` (`githubToken`, optional `botVerifyConcurrency`).
    - Open `Db`.
    - `GitCommit[]` (typically the just-extracted commits; when this array is empty, the function loads all commits from SQLite via `listAllCommits`).
  - **Calls**:
    - `extractBotLoginFromCommit` to derive candidate bot logins.
    - `getBotVerdicts` / `upsertBotVerdicts` to read/write login-level `bot_verdicts`.
    - `getGithubUserType` to call GitHub’s `/users/:login` API (when `githubToken` is present).
    - `updateCommitBotFlags` to persist per-commit bot flags in the `commits` table.
  - **Writes**:
    - For every processed commit, updates `commits.bot_login`, `commits.is_bot`, `commits.processing_version`, and `commits.processed_at`.
    - When verification is enabled, inserts/updates rows in the `bot_verdicts` table with `{ login, is_bot, checked_at }`.
    - When `githubToken` is missing, still writes `bot_login` but forces `is_bot = 0` for all commits (no commits are excluded).
  - **Returns**: A `ProcessCommitsResult`:
    - `commits`: the **non-bot** commits when verification runs; the full input commits when verification is skipped.
    - `removed_bot_commits`, `verified_bots`, `verification_skipped` counters for observability.
    - This return value is useful for logging/inspection, but **aggregation does not depend on it**.
  - **Used by**: `aggregate` (the next stage) relies on the **persisted** flags in the `commits` table (`is_bot`, `bot_login`, etc.), not on the in-memory `commits` array returned here.
5. **aggregateAndPersist** (`packages/collector/src/pipeline/aggregateCommits.ts`)
  - **Inputs**:
    - `CollectorConfig` (currently unused by the aggregation logic, kept for pipeline shape).
    - Open `Db` whose `commits` table has been populated and enriched by previous stages.
  - **Calls**:
    - Executes a single SQL query over `commits`:
      - `WHERE is_bot = 0` to exclude verified bots.
      - Additional guards to drop rows with empty repository, SHA, author email, or too-short dates.
    - Maps results into `MonthlyAuthorStats` rows.
    - Calls `replaceMonthlyStatsSnapshot` to replace the entire `monthly_author_stats` table contents.
  - **Writes**: A full snapshot in the `monthly_author_stats` table, one row per `(month, canonical_author)` with `commit_count`, `active_days`, and `repo_count`.
  - **Returns**: The `MonthlyAuthorStats[]` rows that were just written.
  - **Used by**: API routes in `packages/api` (`/api/commits`, `/api/authors`) which query `monthly_author_stats` to serve responses to the UI.
  - **Naming note**: In the diagram this stage is labelled `aggregateAndPersist`; in code it is implemented by the `aggregate` function in `aggregateCommits.ts`, which both **computes** the aggregation and **persists** it via `replaceMonthlyStatsSnapshot`.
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
    - Drops bot commits from the **returned** in-memory list (for reporting), but **all commits remain in the `commits` table** with their flags set.
  - When **no GitHub token** is configured:
    - `processCommits` logs `processCommits.botFilter.skip.no_token`.
    - It still writes `bot_login` (heuristic only) but sets `is_bot = 0` for all commits.
    - Aggregation then runs over the full commit set (no bot exclusion), and `verification_skipped` is reported in the result.

These commit-level flags are later consumed by the aggregation stage:

- The `aggregate` function in `packages/collector/src/pipeline/aggregateCommits.ts` reads directly from `commits` using `WHERE is_bot = 0` and additional data-quality filters.
- A helper `listNonBotCommits` (`packages/collector/src/infra/db/commitsQueries.ts`) exposes the same `WHERE is_bot = 0` filter for code paths that need to read non-bot commits in Node, but the main monthly snapshot is computed purely in SQL.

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
    - `meta`: 
      ```ts
      {
        from: string;
        to: string;
        rows: number;
        author?: string;
      }
      ```
    - `data`: array of `{ month, canonical_author, commit_count }`.
  - There is **no cursor/offset pagination** because the dataset is already aggregated by month/author and expected to stay small enough for a single response.
- **Repos**
  - `GET /api/repos` (`repos.routes.ts`) returns the distinct repo names from the `repos` table.
  - If the `repos` table is missing (e.g. in an early or partially initialised DB), the route returns **501** with a simple `{ error: { code, message } }` body instead of crashing.

An example `/api/commits` response looks like:

```json
{
  "meta": {
    "from": "2025-01",
    "to": "2025-06",
    "rows": 12
  },
  "data": [
    { "month": "2025-01", "canonical_author": "alice@example.com", "commit_count": 5 }
  ]
}
```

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

---

## Scaling considerations (~5,000 repositories)

At approximately 5,000 repositories, the system remains logically correct, but operational constraints begin to dominate. The primary pressure points are:

* Disk and network I/O from cloning and fetching many repositories
* Repeated `git log` scans across mostly unchanged history
* SQLite write coordination under higher concurrency
* GitHub API rate limits during bot verification

The goal at this scale is to ensure that runtime grows with **new activity**, not with the total number of repositories.

---

### What becomes problematic

* **Full-history reprocessing**
  Re-scanning the last `N` months for every repository on every run causes runtime to scale with repository count rather than with new commits.

* **SQLite write contention**
  SQLite allows many readers but is effectively a single-writer database.
  In this pipeline:

  * Raw commits are inserted.
  * Bot flags are updated.
  * The monthly snapshot is replaced.

  As concurrency increases, writes queue behind each other and lock contention may become noticeable.

* **Large first-run API bursts**
  Bot verification may trigger many `/users/:login` lookups during large initial backfills, increasing the likelihood of rate limits without caching and backoff.

---

### What changes are required to support this scale

#### 1. Incremental per-repository ingestion (highest impact)

Instead of scanning the last `N` months every run:

* Persist a per-repository progress marker (e.g., last processed SHA or timestamp).
* On each run, extract only new commits:

  ```
  git log <last_seen_sha>..HEAD
  ```
* Advance the marker only after a successful database write.

This converts the system from full-history scanning to change-based ingestion.
After the initial backfill, runtime becomes proportional to **new commits**, not total repository size.

---

#### 2. Skip unnecessary work

* Skip archived repositories (optional).
* Support allowlists or denylists for targeted runs.
* Skip `git log` entirely when HEAD has not changed since the previous run.

These optimizations significantly reduce disk and CPU overhead.

---

#### 3. Keep SQLite stable under load

SQLite remains viable at this scale if treated as a controlled single-writer system:

* Keep one transaction per repository.
* Bound concurrency during extraction and verification.
* Do not run multiple collector instances against the same SQLite file.
* If parallel extraction is required, introduce a **single-writer pattern**:

  * Many workers perform git extraction.
  * One dedicated writer persists to SQLite sequentially.

This preserves SQLite stability while still allowing parallel I/O work.

---

#### 4. Harden bot verification

* Continue using the `bot_verdicts` cache.
* Implement retry/backoff for rate limits.
* Allow verification to be disabled during large backfills.

Verification should remain bounded and optional, not a scaling blocker.

---

### Single-machine scaling

On a single machine:

* No queue is required.
* SQLite remains appropriate when following a one-writer discipline.
* The most impactful improvements are incremental ingestion and bounded concurrency.

At ~5,000 repositories, these changes are typically sufficient.

---

### Multi-machine scaling

If the collector is distributed across multiple machines:

* Introduce a job queue (e.g., SQS-style) to distribute repository processing tasks and support retries.
* Avoid having multiple distributed workers write directly to the same SQLite file.

Two common patterns:

* **Queue + SQLite + single-writer service**
  Workers extract commits and send results to one dedicated writer process.

* **Queue + PostgreSQL (or another server database)**
  Multiple workers write concurrently with significantly fewer contention issues than SQLite.

Kafka is generally unnecessary for this workload unless the system evolves into a broader event-streaming platform.

---

### WAL (Write-Ahead Logging)

SQLite WAL mode writes changes to a separate log file before merging them into the main database file.

Benefits:

* Readers can continue operating while a writer is active.
* Reduces reader/writer blocking between the collector and API.

Limitations:

* Does not provide true multi-writer scalability.
* A single-writer discipline should still be maintained.