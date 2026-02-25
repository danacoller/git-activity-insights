import type { Db } from "./connection";
import type { CommitRow } from "./types";

/**
 * Read all commits from the `commits` table (for bot processing when extraction already persisted).
 *
 * @param db - Open SQLite connection.
 * @returns All commit rows.
 */
export function listAllCommits(db: Db): CommitRow[] {
  const stmt = db.prepare(`
    SELECT
      repository,
      sha,
      author_name,
      author_email,
      author_date,
      commit_message,
      ingested_at,
      bot_login,
      is_bot,
      processing_version,
      processed_at
    FROM commits
  `);

  return stmt.all() as CommitRow[];
}

/**
 * Read all non-bot commits from the `commits` table.
 *
 * @param db - Open SQLite connection.
 * @returns Rows shaped for aggregation, filtered where `is_bot = 0`.
 */
export function listNonBotCommits(db: Db): CommitRow[] {
  const stmt = db.prepare(`
    SELECT
      repository,
      sha,
      author_name,
      author_email,
      author_date,
      commit_message,
      ingested_at,
      bot_login,
      is_bot,
      processing_version,
      processed_at
    FROM commits
    WHERE is_bot = 0
  `);

  return stmt.all() as CommitRow[];
}
