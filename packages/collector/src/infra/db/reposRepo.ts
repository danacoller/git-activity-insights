import type { Db } from "./connection";
import type { RepoInfo } from "../../types";

/**
 * Upsert repositories into the `repos` table based on their name.
 *
 * @param db - Open SQLite connection.
 * @param repos - Repository metadata to persist.
 * @param fetchedAtIso - ISO timestamp recorded as `last_fetched_at` for all rows.
 */
export function upsertRepos(db: Db, repos: RepoInfo[], fetchedAtIso: string): void {
  const stmt = db.prepare(`
    INSERT INTO repos (name, clone_url, default_branch, archived, last_fetched_at)
    VALUES (@name, @clone_url, @default_branch, @archived, @last_fetched_at)
    ON CONFLICT(name) DO UPDATE SET
      clone_url = excluded.clone_url,
      default_branch = excluded.default_branch,
      archived = excluded.archived,
      last_fetched_at = excluded.last_fetched_at
  `);

  const tx = db.transaction((rows: RepoInfo[]) => {
    for (const r of rows) {
      stmt.run({
        name: r.name,
        clone_url: r.cloneUrl,
        default_branch: r.defaultBranch ?? null,
        archived: r.archived ? 1 : 0,
        last_fetched_at: fetchedAtIso,
      });
    }
  });

  tx(repos);
}
