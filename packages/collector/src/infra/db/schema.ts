import type { Db } from "./connection";

/**
 * Single source-of-truth schema SQL for both runtime and tests.
 * Keep this file authoritative to avoid schema drift.
 */
export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

-- --------------------
-- Repos discovered from GitHub
-- --------------------
CREATE TABLE IF NOT EXISTS repos (
  name TEXT PRIMARY KEY,
  clone_url TEXT NOT NULL,
  default_branch TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  last_fetched_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_repos_archived ON repos(archived);

-- --------------------
-- Commits (facts + enrichment in-place)
-- --------------------
CREATE TABLE IF NOT EXISTS commits (
  repository TEXT NOT NULL,
  sha TEXT NOT NULL,

  -- extracted fields (facts)
  author_name TEXT NOT NULL,
  author_email TEXT NOT NULL,
  author_date TEXT NOT NULL,     -- ISO-8601 (git %aI)
  commit_message TEXT NOT NULL,
  ingested_at TEXT NOT NULL,     -- ISO-8601 now()

  -- derived/enriched fields (filled by processing)
  bot_login TEXT,
  is_bot INTEGER NOT NULL DEFAULT 0, -- 0/1 after processing, never NULL
  processing_version TEXT,
  processed_at TEXT,

  PRIMARY KEY(repository, sha)
);

CREATE INDEX IF NOT EXISTS idx_commits_repo ON commits(repository);
CREATE INDEX IF NOT EXISTS idx_commits_date ON commits(author_date);
CREATE INDEX IF NOT EXISTS idx_commits_author_email ON commits(author_email);
CREATE INDEX IF NOT EXISTS idx_commits_is_bot ON commits(is_bot);

-- --------------------
-- Aggregation output
-- --------------------
CREATE TABLE IF NOT EXISTS monthly_author_stats (
  month TEXT NOT NULL,
  canonical_author TEXT NOT NULL,
  commit_count INTEGER NOT NULL,
  active_days INTEGER,
  repo_count INTEGER,
  PRIMARY KEY(month, canonical_author)
);
CREATE INDEX IF NOT EXISTS idx_stats_author ON monthly_author_stats(canonical_author);
CREATE INDEX IF NOT EXISTS idx_stats_month ON monthly_author_stats(month);

-- --------------------
-- Bot verdict cache (GitHub-verified)
-- --------------------
CREATE TABLE IF NOT EXISTS bot_verdicts (
  login TEXT PRIMARY KEY,
  is_bot INTEGER NOT NULL,
  checked_at TEXT NOT NULL
);
`;

export function initSchema(db: Db): void {
  db.exec(SCHEMA_SQL);
}
