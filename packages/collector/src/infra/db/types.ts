import type { GitCommit } from "../../types/commit";

/** Full commits row as stored in SQLite. */
export type CommitRow = GitCommit & {
  bot_login: string | null;
  is_bot: 0 | 1; // NOT NULL DEFAULT 0
  processing_version: string | null;
  processed_at: string | null;
};
