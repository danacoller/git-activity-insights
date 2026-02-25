import type { Db } from "./connection";
import type { MonthlyAuthorStats } from "../../types";
import { logger } from "../../logger";

type MonthlyAuthorStatsRow = {
  month: string;
  canonical_author: string;
  commit_count: number;
  active_days: number | null;
  repo_count: number | null;
};

const MONTH_RE = /^\d{4}-\d{2}$/;

/**
 * Replace contents of `monthly_author_stats` with the provided snapshot.
 *
 * We recompute stats from raw commits each run, so the simplest and most robust
 * approach is delete+insert rather than incremental diffs.
 *
 * @param db - Open SQLite connection.
 * @param stats - Precomputed monthly stats to persist.
 *
 * @throws If any `stats.month` value does not match the `YYYY-MM` format.
 *
 * @remarks
 * Side effects:
 * - Executes a transaction that truncates `monthly_author_stats` and inserts the new snapshot.
 */
export function replaceMonthlyStatsSnapshot(db: Db, stats: MonthlyAuthorStats[]): void {
  for (const { month } of stats) {
    if (!MONTH_RE.test(month)) {
      throw new Error(`Invalid month format (expected YYYY-MM): ${month}`);
    }
  }

  const deleteAll = db.prepare(`DELETE FROM monthly_author_stats`);

  const insert = db.prepare(`
    INSERT INTO monthly_author_stats (
      month,
      canonical_author,
      commit_count,
      active_days,
      repo_count
    ) VALUES (
      @month,
      @canonical_author,
      @commit_count,
      @active_days,
      @repo_count
    )
  `);

  const tx = db.transaction((rows: MonthlyAuthorStatsRow[]) => {
    deleteAll.run();
    for (const r of rows) insert.run(r);
  });

  const rows: MonthlyAuthorStatsRow[] = stats.map((s) => ({
    month: s.month,
    canonical_author: s.canonical_author,
    commit_count: s.commit_count,
    active_days: s.active_days ?? null,
    repo_count: s.repo_count ?? null,
  }));

  tx(rows);

  logger.info("db.monthly_author_stats.snapshot.write.done", { rows: stats.length });
}
