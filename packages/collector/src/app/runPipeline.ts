import fs from "node:fs";

import { logger } from "../logger";
import { loadConfig } from "../config";
import type { CollectorConfig } from "../config";
import { ensureDataDirs, getReposDir } from "../paths";

import { discoverRepos } from "../pipeline/discoverRepos";
import { syncRepos } from "../pipeline/syncRepos";
import { extractCommitsAndPersist } from "../pipeline/extractCommits";
import { processCommits } from "../pipeline/processCommits";
import { aggregate } from "../pipeline/aggregateCommits";

import { openDb, closeDb, listNonBotCommits } from "../db";
import { initSchema } from "../db/schema";
import type { RepoInfo } from "../types";
import { repoDir } from "../utils/git/repoSync";
import { repoKey } from "../utils/repoKey";

function repoPathFor(cfg: CollectorConfig, repo: RepoInfo): string {
  const baseDir = getReposDir(cfg.reposDataDir);
  return repoDir(baseDir, repoKey(repo));
}

function repoExistsOnDisk(repoPath: string): boolean {
  try {
    fs.accessSync(repoPath, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

type StepName =
  | "ensure_dirs"
  | "open_db"
  | "init_schema"
  | "discover_repos"
  | "sync_repos"
  | "extract_commits"
  | "process_commits"
  | "read_commits_for_agg"
  | "aggregate"
  | "close_db";

/**
 * Run the full collector pipeline end-to-end for the configured organisation.
 *
 * The pipeline will:
 * - ensure data directories exist
 * - open the SQLite database and initialise the schema
 * - discover GitHub repositories and upsert them into the `repos` table
 * - clone/sync repositories to the local filesystem
 * - extract commits via `git log` and upsert them into the `commits` table
 * - enrich commits with bot flags and persist them
 * - aggregate non-bot commits into the `monthly_author_stats` snapshot.
 *
 * @returns A promise that resolves when all steps – including DB cleanup – have completed.
 *
 * @throws Rethrows any error from an individual step after logging a `step.error.*` entry.
 *
 * @remarks
 * Side effects:
 * - Creates directories under `cfg.dataDir` and `cfg.reposDataDir`.
 * - Opens and writes to the SQLite database at `getDbPath(cfg.dataDir)`.
 * - Runs `git` commands via lower-level helpers during sync and extraction.
 */
export async function main(): Promise<void> {
  const cfg = loadConfig();

  logger.info("collector.config", {
    dataDir: cfg.dataDir,
    reposDataDir: cfg.reposDataDir,
    orgName: cfg.orgName,
    nMonths: cfg.nMonths ?? 6,
    githubTokenProvided: Boolean(cfg.githubToken),
  });

  let db: ReturnType<typeof openDb> | null = null;

  try {
    await step("ensure_dirs", () => ensureDataDirs(cfg.dataDir, cfg.reposDataDir));

    db = await step("open_db", () => openDb(cfg));
    await step("init_schema", () => initSchema(assertDb(db)));

    const repos = await step("discover_repos", () => discoverRepos(cfg, assertDb(db)));

    await step("sync_repos", () => syncRepos(cfg, repos));

    // Filter repos that actually exist locally
    const reposOnDisk = repos.filter((repo) => {
      const repoPath = repoPathFor(cfg, repo);
      return repoExistsOnDisk(repoPath);
    });

    logger.info("extractCommits.input", {
      reposTotal: repos.length,
      reposOnDisk: reposOnDisk.length,
      missingOnDisk: repos.length - reposOnDisk.length,
    });

    const extracted = await step("extract_commits", () =>
      extractCommitsAndPersist(cfg, assertDb(db), reposOnDisk)
    );

    logger.info("step.extract_commits.result", extracted);

    const processed = await step("process_commits", () =>
      processCommits(cfg, assertDb(db), [])
    );

    const commitsForAgg = await step("read_commits_for_agg", () =>
      listNonBotCommits(assertDb(db))
    );
    logger.info("aggregate.input.db", { commits: commitsForAgg.length });

    const stats = await step("aggregate", () => aggregate(cfg, commitsForAgg, assertDb(db)));
    logger.info("step.aggregate.result", { rows: stats.length });

    logger.info("collector.summary", {
      repos: repos.length,
      commits_extracted: extracted.commits_extracted,
      commits_after_filter: processed.commits.length,
      removed_bot_commits: processed.removed_bot_commits,
      commits_for_agg: commitsForAgg.length,
      stats_rows: stats.length,
    });
  } finally {
    await step("close_db", () => {
      if (db) closeDb(db);
      db = null;
    });
  }
}

/** Fail fast with a clear message if DB wasn't opened */
function assertDb(db: ReturnType<typeof openDb> | null): ReturnType<typeof openDb> {
  if (!db) throw new Error("DB not opened");
  return db;
}

/** Consistent step wrapper: start/end/error + duration */
async function step<T>(name: StepName, fn: () => Promise<T> | T): Promise<T> {
  const startedAt = Date.now();
  logger.info(`step.start.${name}`);

  try {
    const result = await fn();
    logger.info(`step.end.${name}`, { duration_ms: Date.now() - startedAt });
    return result;
  } catch (err) {
    logger.error(`step.error.${name}`, {
      duration_ms: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}
