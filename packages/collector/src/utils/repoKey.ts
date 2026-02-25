import type { RepoInfo } from "../types";

/**
 * Build a stable identifier for a repository suitable for folder names and logging.
 *
 * @param repo - Repository metadata.
 * @returns `repo.fullName` when available (e.g. `"owner/name"`), otherwise `repo.name`.
 */
export function repoKey(repo: RepoInfo): string {
  return (repo as any).fullName ?? repo.name;
}
