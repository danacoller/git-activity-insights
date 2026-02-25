import type { CollectorConfig } from "../config";
import type { GitCommit, MonthlyAuthorStats } from "../types";
import type { Db } from "../db";
import { replaceMonthlyStatsSnapshot } from "../db";
import { logger } from "../logger";

type AggregationBucket = {
  commitCount: number;
  activeDays: Set<string>;
  repositories: Set<string>;
};

type BucketMap = Map<string, AggregationBucket>;

const KEY_SEP = "::";
const MONTH_RE = /^\d{4}-\d{2}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function aggregate(
  _cfg: CollectorConfig,
  commits: GitCommit[],
  db?: Db
): Promise<MonthlyAuthorStats[]> {
  if (commits.length === 0) {
    logger.info("aggregate.skip.no_commits");
    if (db) {
      replaceMonthlyStatsSnapshot(db, []);
      logger.info("persist_stats.done", { rows: 0 });
    }
    return [];
  }

  const startedAt = Date.now();
  const buckets: BucketMap = new Map();
  let skipped = 0;

  for (const commit of commits) {
    const repo = (commit.repository ?? "").trim();
    const sha = (commit.sha ?? "").trim();
    if (!repo || !sha) {
      skipped++;
      continue;
    }

    const canonicalAuthor = normalizeEmail(commit.author_email);
    if (!canonicalAuthor) {
      skipped++;
      continue;
    }

    const month = isoMonth(commit.author_date);
    if (!month) {
      skipped++;
      continue;
    }

    const day = isoDay(commit.author_date);
    const key = makeKey(month, canonicalAuthor);

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        commitCount: 0,
        activeDays: new Set<string>(),
        repositories: new Set<string>(),
      };
      buckets.set(key, bucket);
    }

    bucket.commitCount += 1;
    if (day) bucket.activeDays.add(day);
    bucket.repositories.add(repo);
  }

  const rows = toMonthlyStats(buckets);

  logger.info("aggregate.done", {
    commits: commits.length,
    skipped,
    buckets: buckets.size,
    rows: rows.length,
    duration_ms: Date.now() - startedAt,
  });

  if (db) {
    replaceMonthlyStatsSnapshot(db, rows);
    logger.info("persist_stats.done", { rows: rows.length });
  }

  return rows;
}

function toMonthlyStats(buckets: BucketMap): MonthlyAuthorStats[] {
  const rows: MonthlyAuthorStats[] = [];

  for (const [key, bucket] of buckets.entries()) {
    const { month, canonical_author } = parseKey(key);
    if (!month || !canonical_author) continue;

    rows.push({
      month,
      canonical_author,
      commit_count: bucket.commitCount,
      active_days: bucket.activeDays.size,
      repo_count: bucket.repositories.size,
    });
  }

  rows.sort((a, b) =>
    a.month === b.month
      ? a.canonical_author.localeCompare(b.canonical_author)
      : a.month.localeCompare(b.month)
  );

  return rows;
}

function makeKey(month: string, canonicalAuthor: string): string {
  return `${month}${KEY_SEP}${encodeURIComponent(canonicalAuthor)}`;
}

function parseKey(key: string): { month: string; canonical_author: string } {
  const idx = key.indexOf(KEY_SEP);
  if (idx === -1) return { month: "", canonical_author: "" };

  const month = key.slice(0, idx);
  const encoded = key.slice(idx + KEY_SEP.length);

  try {
    return { month, canonical_author: decodeURIComponent(encoded) };
  } catch {
    return { month, canonical_author: "" };
  }
}

export function normalizeEmail(email: string): string {
  return (email ?? "").trim().toLowerCase();
}

export function isoMonth(iso: string): string {
  const v = (iso ?? "").slice(0, 7);
  return MONTH_RE.test(v) ? v : "";
}

export function isoDay(iso: string): string {
  const v = (iso ?? "").slice(0, 10);
  return DAY_RE.test(v) ? v : "";
}

export const __test__ = {
  toMonthlyStats,
  makeKey,
  parseKey,
};
