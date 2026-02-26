import fs from "node:fs";

import type { CollectorConfig } from "../config";
import type { GitCommit, RepoInfo } from "../types";
import type { Db } from "../db";
import { upsertRawCommits } from "../db";
import type { Clock } from "./types";

import { logger } from "../logger";
import { gitOutput } from "../utils/git/gitRunner";
import { getReposDir } from "../paths";
import { runWithConcurrencyResults } from "../utils/concurrency";
import { repoDir } from "../utils/git/repoSync";
import { repoKey } from "../utils/repoKey";

// --------------------
// Robust git log parsing delimiters
// --------------------
const FIELD_SEP = "\u0001";
const REC_SEP = "\u0000";

const GIT_FIELD_SEP_HEX = "%x01";
const GIT_REC_SEP_HEX = "%x00";

const DEFAULT_MONTHS = 6;
const MIN_MONTHS = 1;
const MAX_MONTHS = 120;

const DEFAULT_CONCURRENCY = 3;
const MIN_CONCURRENCY = 1;
const MAX_CONCURRENCY = 16;

export const GIT_LOG_FIELDS = ["%H", "%an", "%ae", "%aI", "%B"] as const;

// <sha><FS><author_name><FS><author_email><FS><author_date><FS><message><RS>
export const GIT_LOG_FORMAT = `${GIT_LOG_FIELDS.join(GIT_FIELD_SEP_HEX)}${GIT_REC_SEP_HEX}`;

type ParsedCommit = Omit<GitCommit, "ingested_at">;

const defaultClock: Clock = () => new Date();

export function getMonths(cfg: CollectorConfig): number {
  return clampInt(cfg.nMonths, DEFAULT_MONTHS, MIN_MONTHS, MAX_MONTHS);
}

export function getConcurrency(cfg: CollectorConfig): number {
  return clampInt(
    (cfg as any).extractConcurrency,
    DEFAULT_CONCURRENCY,
    MIN_CONCURRENCY,
    MAX_CONCURRENCY
  );
}

/**
 * Extract commits from cloned Git repositories using `git log` and normalise them into `GitCommit` rows.
 *
 * @param cfg - Collector configuration; `nMonths` controls the lookback window, and
 *   optional `extractConcurrency` (internal) influences parallelism.
 * @param repos - Repositories to extract from; must already be cloned under `getReposDir(cfg.reposDataDir)`.
 * @param clock - Optional clock for deterministic testing; defaults to the real time.
 * @returns All non-persisted commits stamped with a single run-wide `ingested_at` value.
 *
 * @remarks
 * Side effects:
 * - Reads commit history from `git log` in the checked-out repositories (no DB writes).
 * - Emits structured logs for start, per-repo status, and aggregate summary.
 *
 * Behaviour:
 * - Repos missing clone metadata (URL/branch) are skipped and logged.
 * - Repos missing on disk are logged but do not fail the entire extraction.
 */
export async function extractCommits(
  cfg: CollectorConfig,
  repos: RepoInfo[],
  clock: Clock = defaultClock
): Promise<GitCommit[]> {
  if (repos.length === 0) {
    logger.info("extractCommits.skip.no_repos");
    return [];
  }

  const { cloneable, cloneDir, missingMetaCount } = getCloneableRepos(cfg, repos);

  if (cloneable.length === 0) {
    logger.info("extractCommits.skip.no_clonable_repos", { repos: repos.length });
    return [];
  }

  if (missingMetaCount > 0) {
    logger.warn("extractCommits.skip.repos_missing_branch_or_url", {
      skipped: missingMetaCount,
      total: repos.length,
    });
  }

  const months = getMonths(cfg);
  const sinceIso = monthsAgoIso(months, clock);
  const concurrency = getConcurrency(cfg);

  logger.info("extractCommits.start", {
    repos: cloneable.length,
    months,
    since: sinceIso,
    concurrency,
  });

  type RepoExtractResult = {
    repoKey: string;
    ok: boolean;
    missingOnDisk: boolean;
    commits: ParsedCommit[];
  };

  const resultsPerRepo = await runWithConcurrencyResults(cloneable, concurrency, async (repo) => {
    const key = repoKey(repo);
    const repoPath = repoDir(cloneDir, key);

    try {
      if (!fs.existsSync(repoPath)) {
        logger.warn("extractCommits.repo_missing_on_disk", { repo: key, repoPath });
        return {
          repoKey: key,
          ok: true,
          missingOnDisk: true,
          commits: [],
        } satisfies RepoExtractResult;
      }

      const commits = await extractRepoCommits(key, repoPath, sinceIso);
      logger.info("extractCommits.repo.done", { repo: key, commits: commits.length });

      return {
        repoKey: key,
        ok: true,
        missingOnDisk: false,
        commits,
      } satisfies RepoExtractResult;
    } catch (err) {
      logger.warn("extractCommits.repo.failed", {
        repo: key,
        error: err instanceof Error ? err.message : String(err),
      });

      return {
        repoKey: key,
        ok: false,
        missingOnDisk: false,
        commits: [],
      } satisfies RepoExtractResult;
    }
  });

  const all = resultsPerRepo.flatMap((r) => r.commits);

  const ingestedAt = clock().toISOString();
  const withIngestedAt: GitCommit[] = all.map((c) => ({ ...c, ingested_at: ingestedAt }));

  const summary = {
    total: resultsPerRepo.length,
    ok: resultsPerRepo.reduce((acc, r) => acc + (r.ok ? 1 : 0), 0),
    failed: resultsPerRepo.reduce((acc, r) => acc + (r.ok ? 0 : 1), 0),
    repos_missing_on_disk: resultsPerRepo.reduce((acc, r) => acc + (r.missingOnDisk ? 1 : 0), 0),
  };

  logger.info("extractCommits.done", {
    ...summary,
    commits: withIngestedAt.length,
  });

  return withIngestedAt;
}

/**
 * Extract commits from cloned repositories and persist them to the database.
 *
 * @param cfg - Collector configuration; `nMonths` controls the lookback window.
 * @param db - Open SQLite connection where raw commits are upserted.
 * @param repos - Repositories to extract from; must already be cloned under `getReposDir(cfg.reposDataDir)`.
 * @param clock - Optional clock for deterministic testing; defaults to the real time.
 * @returns A summary object describing repository counts, extracted/persisted commits, and success/failure tallies.
 *
 * @remarks
 * Side effects:
 * - Reads commit history via `git log` in local clones.
 * - Writes rows into the `commits` table through `upsertRawCommits`.
 * - Emits structured logs for start, per-repo status, and aggregate summary.
 *
 * Behaviour:
 * - Per-repo failures are logged and counted, but do not abort other repositories.
 * - Repos missing URL/branch or missing on disk are treated as soft failures and included in the summary.
 */
export async function extractCommitsAndPersist(
  cfg: CollectorConfig,
  db: Db,
  repos: RepoInfo[],
  clock: Clock = defaultClock
): Promise<{
  repos_total: number;
  repos_cloneable: number;
  repos_missing_on_disk: number;
  commits_extracted: number;
  commits_persisted: number;
  ok: number;
  failed: number;
  total: number;
}> {
  if (repos.length === 0) {
    logger.info("extractCommits.skip.no_repos");
    return {
      repos_total: 0,
      repos_cloneable: 0,
      repos_missing_on_disk: 0,
      commits_extracted: 0,
      commits_persisted: 0,
      ok: 0,
      failed: 0,
      total: 0,
    };
  }

  const { cloneable, cloneDir, missingMetaCount } = getCloneableRepos(cfg, repos);

  if (cloneable.length === 0) {
    logger.info("extractCommits.skip.no_clonable_repos", { repos: repos.length });
    return {
      repos_total: repos.length,
      repos_cloneable: 0,
      repos_missing_on_disk: 0,
      commits_extracted: 0,
      commits_persisted: 0,
      ok: 0,
      failed: 0,
      total: 0,
    };
  }

  if (missingMetaCount > 0) {
    logger.warn("extractCommits.skip.repos_missing_branch_or_url", {
      skipped: missingMetaCount,
      total: repos.length,
    });
  }

  const months = getMonths(cfg);
  const sinceIso = monthsAgoIso(months, clock);
  const concurrency = getConcurrency(cfg);

  logger.info("extractCommits.persist.start", {
    repos: cloneable.length,
    months,
    since: sinceIso,
    concurrency,
  });

  const ingestedAt = clock().toISOString();

  type RepoPersistResult = {
    repoKey: string;
    ok: boolean;
    missingOnDisk: boolean;
    extracted: number;
    persisted: number;
  };

  const resultsPerRepo = await runWithConcurrencyResults(cloneable, concurrency, async (repo) => {
    const key = repoKey(repo);
    const repoPath = repoDir(cloneDir, key);

    try {
      if (!fs.existsSync(repoPath)) {
        logger.warn("extractCommits.repo_missing_on_disk", { repo: key, repoPath });
        return {
          repoKey: key,
          ok: true,
          missingOnDisk: true,
          extracted: 0,
          persisted: 0,
        } satisfies RepoPersistResult;
      }

      const parsed = await extractRepoCommits(key, repoPath, sinceIso);
      const extracted = parsed.length;

      if (extracted > 0) {
        const rows: GitCommit[] = parsed.map((c) => ({ ...c, ingested_at: ingestedAt }));
        upsertRawCommits(db, rows);
      }

      logger.info("extractCommits.repo.done", { repo: key, commits: extracted });

      return {
        repoKey: key,
        ok: true,
        missingOnDisk: false,
        extracted,
        persisted: extracted,
      } satisfies RepoPersistResult;
    } catch (err) {
      logger.warn("extractCommits.repo.failed", {
        repo: key,
        error: err instanceof Error ? err.message : String(err),
      });

      return {
        repoKey: key,
        ok: false,
        missingOnDisk: false,
        extracted: 0,
        persisted: 0,
      } satisfies RepoPersistResult;
    }
  });

  const reposMissingOnDisk = resultsPerRepo.reduce((acc, r) => acc + (r.missingOnDisk ? 1 : 0), 0);
  const commitsExtracted = resultsPerRepo.reduce((acc, r) => acc + r.extracted, 0);
  const commitsPersisted = resultsPerRepo.reduce((acc, r) => acc + r.persisted, 0);

  const summary = {
    total: resultsPerRepo.length,
    ok: resultsPerRepo.reduce((acc, r) => acc + (r.ok ? 1 : 0), 0),
    failed: resultsPerRepo.reduce((acc, r) => acc + (r.ok ? 0 : 1), 0),
  };

  logger.info("extractCommits.persist.done", {
    repos_total: repos.length,
    repos_cloneable: cloneable.length,
    repos_missing_on_disk: reposMissingOnDisk,
    commits_extracted: commitsExtracted,
    commits_persisted: commitsPersisted,
    ...summary,
  });

  return {
    repos_total: repos.length,
    repos_cloneable: cloneable.length,
    repos_missing_on_disk: reposMissingOnDisk,
    commits_extracted: commitsExtracted,
    commits_persisted: commitsPersisted,
    ...summary,
  };
}

// --------------------
// Internals
// --------------------

function getCloneableRepos(
  cfg: CollectorConfig,
  repos: RepoInfo[]
): { cloneable: RepoInfo[]; cloneDir: string; missingMetaCount: number } {
  const cloneDir = getReposDir(cfg.reposDataDir);
  const cloneable = repos.filter((r) => Boolean(r.cloneUrl) && Boolean(r.defaultBranch));
  return { cloneable, cloneDir, missingMetaCount: repos.length - cloneable.length };
}

async function extractRepoCommits(
  repoName: string,
  repoPath: string,
  sinceIso: string
): Promise<ParsedCommit[]> {
  const out = await gitOutput(
    ["log", `--since=${sinceIso}`, `--pretty=format:${GIT_LOG_FORMAT}`],
    { cwd: repoPath }
  );

  return parseGitLogOutput(repoName, out);
}

export function parseGitLogOutput(repoName: string, out: string): ParsedCommit[] {
  const commits: ParsedCommit[] = [];
  if (!out) return commits;

  const records = out.split(REC_SEP);

  for (const rec of records) {
    if (!rec) continue;

    const parts = rec.split(FIELD_SEP);

    if (parts.length < 5) {
      const preview = rec.slice(0, 120).replaceAll("\n", "\\n");
      logger.warn("extractCommits.parse.short_record", {
        repo: repoName,
        fields: parts.length,
        preview,
      });
      continue;
    }

    const sha = (parts[0] ?? "").trim();
    if (!sha) continue;

    const author_name = (parts[1] ?? "").trim();
    const author_email = (parts[2] ?? "").trim();
    const author_date = (parts[3] ?? "").trim();
    const commit_message = parts.slice(4).join(FIELD_SEP).trim();

    commits.push({
      repository: repoName,
      sha,
      author_name,
      author_email,
      author_date,
      commit_message,
    });
  }

  return commits;
}

export function monthsAgoIso(months: number, clock: Clock = defaultClock): string {
  const d = new Date(clock().getTime());
  d.setMonth(d.getMonth() - months);
  return d.toISOString();
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  const i = Math.trunc(n);
  return Math.min(max, Math.max(min, i));
}

/** Test-only exports */
export const __test__ = {
  FIELD_SEP,
  REC_SEP,
  clampInt,
};
