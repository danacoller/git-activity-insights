/** Commit extracted from git log and normalized for storage (before enrichment). */
export type GitCommit = {
  repository: string;
  sha: string;

  author_name: string;
  author_email: string;
  author_date: string; // ISO 8601 (git %aI)
  commit_message: string;

  ingested_at: string; // ISO 8601 now(), set during extraction
};

/** In-place enrichment patch for commits (bot detection results). */
export type CommitEnrichmentPatch = {
  repository: string;
  sha: string;

  bot_login: string | null;
  is_bot: 0 | 1;
  processing_version: string;
  processed_at: string; // ISO 8601
};
