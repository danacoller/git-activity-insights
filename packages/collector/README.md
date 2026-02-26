## Collector (`@git-activity-insights/collector`)

**Purpose:** run a GitHub → SQLite collection pipeline that:

- discovers repositories for a GitHub organisation
- clones/syncs them locally
- extracts commits via `git log`
- filters bot commits
- aggregates monthly author stats into the `monthly_author_stats` table.

### Key entrypoints

- `src/run.ts` – top-level orchestration:
  - loads environment via `loadConfig`
  - ensures data directories exist
  - opens the SQLite database
  - runs the pipeline steps in order:
    - `discoverRepos`
    - `syncRepos`
    - `extractCommitsAndPersist` (populate `commits`)
    - `processCommits` (set bot flags on `commits`)
    - `aggregateAndPersist` (write `monthly_author_stats`)
  - logs a structured summary at the end.
- Pipeline stages:
  - `src/pipeline/discoverRepos.ts` – talks to GitHub to list org repos and upserts `repos`.
  - `src/pipeline/syncRepos.ts` – clones/fetches each repo under `COLLECTOR_DATA_DIR/repos`.
  - `src/pipeline/extractCommits.ts` – parses git log output into `GitCommit` rows and stamps a run-wide `ingested_at`; the `extractCommitsAndPersist` variant upserts those rows into the SQLite `commits` table (one transaction per repo), while `extractCommits` returns them in memory.
  - `src/pipeline/processCommits.ts` – bot detection and verification, writing per-commit flags back to `commits`.
  - `src/pipeline/aggregateCommits.ts` – reads from `commits` and replaces the `monthly_author_stats` snapshot.
- GitHub integration:
  - `src/github/githubApi.ts` – low-level HTTP client with timeouts and error reporting.
  - `src/github/listOrgRepos.ts` – paginated `/orgs/:org/repos` listing.
  - `src/github/getGithubUserType.ts` – `/users/:login` bot/user/organization classification.
- SQLite adapters:
  - `src/db/index.ts` – opens/closes the DB and re-exports table-specific helpers.
  - `src/db/commitsRawRepo.ts` – `upsertRawCommits`, `updateCommitBotFlags`.
  - `src/db/commitsQueries.ts` – `listNonBotCommits` view for aggregation.
  - `src/db/reposRepo.ts` – `upsertRepos`.
  - `src/db/monthlyAuthorStatsRepo.ts` – `replaceMonthlyStatsSnapshot`.
  - `src/db/botVerdictsRepo.ts` – `getBotVerdicts`, `upsertBotVerdicts`.

### How to run

From the repo root:

```bash
cd packages/collector

# Optional but recommended for local dev:
export DATA_DIR=./data            # shared with the API
export COLLECTOR_DATA_DIR=./collector-data

npm run build
npm start
```

The `main()` function in `src/run.ts` reads configuration from:

- `DATA_DIR` – base directory for `db/app.sqlite` (defaults to `/data`).
- `COLLECTOR_DATA_DIR` – directory for cloned repos under `repos/` (defaults to `DATA_DIR`).
- `ORG_NAME` – GitHub organisation name (defaults to `wix`).
- `N_MONTHS` – months of history to pull (defaults to `6`).
- `BOT_VERIFY_CONCURRENCY` – GitHub user-type lookup concurrency (defaults to `8`).
- `GITHUB_TOKEN` – GitHub PAT, loaded via `loadGithubToken` (see repo root `README.md`).

### Data and shared paths

- **Database**: `getDbPath(dataDir)` → `<DATA_DIR>/db/app.sqlite`.
- **Repos**: `getReposDir(reposDataDir)` → `<COLLECTOR_DATA_DIR>/repos`.
- The API must be configured with the **same `DATA_DIR`** to read what the collector writes.

