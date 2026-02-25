// src/pipeline/syncRepos.ts
import { spawnSync } from "node:child_process";

import type { CollectorConfig } from "../config";
import type { RepoInfo } from "../types";
import { getReposDir } from "../paths";
import { logger } from "../logger";
import { runWithConcurrency } from "../utils/concurrency";
import { sanitizeGitError } from "../utils/git/sanitizeGitError";
import { repoDir, syncRepo, type RepoSyncResult } from "../utils/git/repoSync";
import { repoKey } from "../utils/repoKey";

export type SyncReposSummary = {
  totalInput: number;
  totalCloneable: number;
  skippedMissingUrlOrBranch: number;
  succeeded: number;
  failed: number;
  failures: Array<{ repo: string; error: unknown }>;
  concurrency: number;
  cloneDir: string;
  continueOnError: boolean;
  shallow: boolean;
  cloned: number;
  updated: number;
  up_to_date: number;
};

/**
 * Clone or update Git repositories for the given organisation under the configured clone directory.
 *
 * @param cfg - Collector configuration; `githubToken` must be present or the sync step is skipped.
 * @param repos - Repository metadata discovered from GitHub (`RepoInfo`).
 * @returns A promise that resolves once all eligible repositories have been processed.
 *
 * @throws If `git` is not available on the PATH, or (in non-`continueOnError` scenarios) when any repo fails.
 *
 * @remarks
 * Side effects:
 * - Performs `git clone` / `git fetch` operations into `getReposDir(cfg.reposDataDir)`.
 * - Logs detailed per-repo status and an aggregate summary.
 * - May leave partially cloned repositories on disk if failures occur; subsequent runs are idempotent per repo.
 */
export async function syncRepos(cfg: CollectorConfig, repos: RepoInfo[]): Promise<void> {
  if (!cfg.githubToken) {
    logger.warn("syncRepos.skip.no_github_token", { repos: repos.length });
    return;
  }

  if (repos.length === 0) {
    logger.info("syncRepos.skip.no_repos");
    return;
  }

  assertGitAvailable();

  const cloneDir = getReposDir(cfg.reposDataDir);

  // Keep EXACT existing defaults (no behavior change)
  const concurrency = 3;
  const shallow = false;
  const continueOnError = true;

  const totalInput = repos.length;

  // Cloneable = must have cloneUrl + defaultBranch
  const cloneable = repos.filter((r) => !!r.cloneUrl && !!r.defaultBranch);
  const totalCloneable = cloneable.length;
  const skippedMissingUrlOrBranch = totalInput - totalCloneable;

  logger.info("clone.stage.start", {
    repos: totalInput,
    cloneable: totalCloneable,
    concurrency,
    cloneDir,
  });

  if (skippedMissingUrlOrBranch > 0) {
    logger.warn("clone.skip.repos_missing_branch_or_url", {
      skipped: skippedMissingUrlOrBranch,
      total: totalInput,
    });
  }

  const failures: Array<{ repo: string; error: unknown }> = [];
  let abort = false;
  let succeeded = 0;
  let failed = 0;
  let cloned = 0;
  let updated = 0;
  let up_to_date = 0;

  await runWithConcurrency(cloneable, concurrency, async (repo) => {
    if (!continueOnError && abort) return;

    const repoKeyStr = repoKey(repo);
    const repoPath = repoDir(cloneDir, repoKeyStr);

    try {
      const startedAt = Date.now();
      const result: RepoSyncResult = await syncRepo(repo, repoPath, {
        cloneDir,
        githubToken: cfg.githubToken!,
        shallow,
      });
      const duration_ms = Date.now() - startedAt;

      if (result.action === "cloned") {
        cloned += 1;
        logger.info("sync.repo.cloned", { repo: repoKeyStr, head: result.after, duration_ms });
      } else if (result.action === "updated") {
        updated += 1;
        logger.info("sync.repo.updated", {
          repo: repoKeyStr,
          before: result.before,
          after: result.after,
          duration_ms,
        });
      } else {
        up_to_date += 1;
        logger.info("sync.repo.up_to_date", { repo: repoKeyStr, head: result.after, duration_ms });
      }

      succeeded += 1;
    } catch (err) {
      const sanitized = sanitizeGitError(err);
      logger.error("sync.repo.failed", { repo: repoKeyStr, err: sanitized });

      failures.push({ repo: repoKeyStr, error: sanitized });
      failed += 1;

      if (!continueOnError) abort = true;
    }
  });

  const summary: SyncReposSummary = {
    totalInput,
    totalCloneable,
    skippedMissingUrlOrBranch,
    succeeded,
    failed,
    failures,
    concurrency,
    cloneDir,
    continueOnError,
    shallow,
    cloned,
    updated,
    up_to_date,
  };

  logger.info("sync.stage.done", {
    ...summary,
    // keep logs small
    failures: failures.map((f) => ({ repo: f.repo })),
  });

  logger.info("syncRepos.summary", {
    totalInput: summary.totalInput,
    totalCloneable: summary.totalCloneable,
    succeeded: summary.succeeded,
    failed: summary.failed,
    skippedMissingUrlOrBranch: summary.skippedMissingUrlOrBranch,
    cloned: summary.cloned,
    updated: summary.updated,
    up_to_date: summary.up_to_date,
  });

  if (!continueOnError && failed > 0) {
    throw new Error(`syncRepos failed for ${failed} repo(s)`);
  }
}

function assertGitAvailable(): void {
  const gitCheck = spawnSync("git", ["--version"], { stdio: "ignore" });
  if (gitCheck.error || gitCheck.status !== 0) {
    logger.error("git.missing", {
      message: gitCheck.error ? gitCheck.error.message : "git --version failed",
      status: gitCheck.status,
    });
    throw new Error("git binary not found in container image; install git in Dockerfile");
  }
}

