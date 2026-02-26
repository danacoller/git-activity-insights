import type { CollectorConfig } from "../config";
import type { MonthlyAuthorStats } from "../types";
import type { Db } from "../db";
import { replaceMonthlyStatsSnapshot } from "../db";
import { logger } from "../logger";

type StatsRow = {
  month: string;
  canonical_author: string;
  commit_count: number;
  active_days: number;
  repo_count: number;
};

const AGG_SQL = `
  SELECT
    substr(author_date, 1, 7) AS month,
    lower(trim(author_email)) AS canonical_author,
    COUNT(*) AS commit_count,
    COUNT(DISTINCT substr(author_date, 1, 10)) AS active_days,
    COUNT(DISTINCT repository) AS repo_count
  FROM commits
  WHERE is_bot = 0
    AND trim(ifnull(repository, '')) != ''
    AND trim(ifnull(sha, '')) != ''
    AND trim(ifnull(author_email, '')) != ''
    AND length(ifnull(author_date, '')) >= 10
  GROUP BY month, canonical_author
  ORDER BY month ASC, canonical_author ASC
`;

/**
 * Aggregate non-bot commits into a monthly_author_stats snapshot using SQLite (no full commit load in Node).
 *
 * - Reads directly from `commits` (filtered by `is_bot = 0`)
 * - Computes grouped stats via SQL
 * - Replaces the `monthly_author_stats` snapshot inside this function
 * - Returns the rows that were persisted
 */
export async function aggregate(_cfg: CollectorConfig, db: Db): Promise<MonthlyAuthorStats[]> {
  const startedAt = Date.now();

  // better-sqlite3 is sync; keep async signature for pipeline consistency
  const raw = db.prepare(AGG_SQL).all() as StatsRow[];

  const rows: MonthlyAuthorStats[] = raw.map((r) => ({
    month: String(r.month),
    canonical_author: String(r.canonical_author),
    commit_count: Number(r.commit_count) || 0,
    active_days: Number(r.active_days) || 0,
    repo_count: Number(r.repo_count) || 0,
  }));

  if (rows.length === 0) {
    logger.info("aggregate.skip.no_commits");
    replaceMonthlyStatsSnapshot(db, []);
    logger.info("persist_stats.done", { rows: 0 });
    return [];
  }

  logger.info("aggregate.done", {
    rows: rows.length,
    duration_ms: Date.now() - startedAt,
  });

  replaceMonthlyStatsSnapshot(db, rows);
  logger.info("persist_stats.done", { rows: rows.length });

  return rows;
}
