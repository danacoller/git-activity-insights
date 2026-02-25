import type { CollectorConfig } from "../config";
import type { Db } from "../db";
import type { RepoInfo } from "../types";
import type { Clock } from "./types";
import { listOrgRepos } from "../github/listOrgRepos";
import { upsertRepos } from "../db/reposRepo";
import { logger } from "../logger";

const GITHUB_REPOS_PER_PAGE = 100;

function assertNonEmptyString(value: unknown, fieldName: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`discoverRepos.invalid_config.${fieldName}`);
  }
}

const defaultClock: Clock = () => new Date();

/**
 * Discover repositories for the configured GitHub organisation and upsert them into the `repos` table.
 *
 * @param cfg - Collector configuration, including `orgName` and optional GitHub token.
 * @param db - Open SQLite connection used to persist discovered repositories.
 * @param clock - Optional clock function for deterministic testing; defaults to the current time.
 * @returns A list of `RepoInfo` objects representing the discovered repositories.
 *
 * @throws If `cfg.orgName` is missing/empty, or if the underlying GitHub request or DB upsert fails.
 *
 * @remarks
 * Side effects:
 * - Performs network calls to the GitHub REST API.
 * - Writes or updates rows in the `repos` table.
 * - Emits structured logs for fetch and DB upsert stages.
 */
export async function discoverRepos(
  cfg: CollectorConfig,
  db: Db,
  clock: Clock = defaultClock
): Promise<RepoInfo[]> {
  assertNonEmptyString(cfg.orgName, "orgName");

  const fetchedAt = clock().toISOString();

  logger.info("discoverRepos.fetch.start", { orgName: cfg.orgName, hasToken: Boolean(cfg.githubToken) });

  let reposRaw: unknown;
  try {
    reposRaw = await listOrgRepos({
      orgName: cfg.orgName,
      githubToken: cfg.githubToken, 
      perPage: GITHUB_REPOS_PER_PAGE,
    });
  } catch (err) {
    logger.error("discoverRepos.fetch.error", { orgName: cfg.orgName, err });
    throw err;
  }

  const repos: RepoInfo[] = Array.isArray(reposRaw) ? (reposRaw as RepoInfo[]) : [];

  logger.info("discoverRepos.fetch.done", {
    orgName: cfg.orgName,
    repos: repos.length,
    coerced_to_empty: !Array.isArray(reposRaw),
  });

  try {
    upsertRepos(db, repos, fetchedAt);
  } catch (err) {
    logger.error("discoverRepos.db.upsert.error", { repos: repos.length, err });
    throw err;
  }

  logger.info("discoverRepos.db.upsert.done", { repos: repos.length });

  return repos;
}

export const __test__ = {
  assertNonEmptyString,
  GITHUB_REPOS_PER_PAGE,
};