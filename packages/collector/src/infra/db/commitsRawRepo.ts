import type { Db } from "./connection";
import type { GitCommit, CommitEnrichmentPatch } from "../../types";
import { logger } from "../../logger";

type GitCommitRow = {
  repository: string;
  sha: string;
  author_name: string;
  author_email: string;
  author_date: string;
  commit_message: string;
  ingested_at: string;
};

/**
 * Insert or update raw commits in the `commits` table.
 *
 * @param db - Open SQLite connection.
 * @param commits - Commits to upsert, including `ingested_at`.
 *
 * @remarks
 * Side effects:
 * - Runs a single transaction that inserts/updates all provided rows based on `(repository, sha)` uniqueness.
 */
export function upsertRawCommits(db: Db, commits: GitCommit[]): void {
  if (commits.length === 0) return;

  const stmt = db.prepare(`
    INSERT INTO commits (
      repository, sha, author_name, author_email, author_date, commit_message, ingested_at
    ) VALUES (
      @repository, @sha, @author_name, @author_email, @author_date, @commit_message, @ingested_at
    )
    ON CONFLICT(repository, sha) DO UPDATE SET
      author_name = excluded.author_name,
      author_email = excluded.author_email,
      author_date = excluded.author_date,
      commit_message = excluded.commit_message,
      ingested_at = excluded.ingested_at
  `);

  const tx = db.transaction((rows: GitCommitRow[]) => {
    for (const r of rows) stmt.run(r);
  });

  const rows: GitCommitRow[] = commits.map((c) => ({
    repository: c.repository,
    sha: c.sha,
    author_name: c.author_name,
    author_email: c.author_email,
    author_date: c.author_date,
    commit_message: c.commit_message,
    ingested_at: c.ingested_at,
  }));

  tx(rows);

  logger.info("db.commits.upsert.done", { commits: commits.length });
}

/**
 * Update bot-related flags for existing commits in the `commits` table.
 *
 * @param db - Open SQLite connection.
 * @param updates - Patches containing `repository`, `sha`, and enrichment fields.
 *
 * @remarks
 * Side effects:
 * - Executes a transaction that updates `bot_login`, `is_bot`, `processing_version`, and `processed_at`
 *   for each `(repository, sha)` pair.
 */
export function updateCommitBotFlags(db: Db, updates: CommitEnrichmentPatch[]): void {
  if (updates.length === 0) return;

  const stmt = db.prepare(`
    UPDATE commits
    SET
      bot_login = @bot_login,
      is_bot = @is_bot,
      processing_version = @processing_version,
      processed_at = @processed_at
    WHERE repository = @repository AND sha = @sha
  `);

  const tx = db.transaction((rows: CommitEnrichmentPatch[]) => {
    for (const r of rows) stmt.run(r);
  });

  tx(updates);

  logger.info("db.commits.bot_flags.update.done", { commits: updates.length });
}
