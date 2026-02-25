import type { RepoInfo } from "../../types";
import type { GithubRepoResponse, ListOrgReposOptions } from "./types";
import { DEFAULT_GITHUB_API_OPTS, githubFetchJson } from "./githubApi";

export type { ListOrgReposOptions } from "./types";

function toRepoInfo(r: GithubRepoResponse): RepoInfo {
  const owner = r.owner?.login ?? "";
  const fullName =
    r.full_name ?? (owner ? `${owner}/${r.name}` : r.name);

  return {
    owner,
    name: r.name,
    fullName,
    cloneUrl: r.clone_url,
    defaultBranch: r.default_branch,
    archived: r.archived,
  };
}

/**
 * List repositories for a GitHub organisation and normalise them into `RepoInfo` objects.
 *
 * @param opts - Options including `orgName`, optional `githubToken`, and optional `perPage` (1–100).
 * @returns All repositories returned by GitHub across all result pages.
 *
 * @throws If `perPage` is outside the allowed 1–100 range or if the underlying GitHub calls fail.
 *
 * @remarks
 * Side effects:
 * - Performs one or more HTTP GET calls to the GitHub REST API (`/orgs/:org/repos`).
 */
export async function listOrgRepos(opts: ListOrgReposOptions): Promise<RepoInfo[]> {
  const perPage = opts.perPage ?? 100;
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 100) {
    throw new Error(`perPage must be an integer in range 1..100, got ${perPage}`);
  }

  const repos: RepoInfo[] = [];
  const org = encodeURIComponent(opts.orgName);

  for (let page = 1; ; page += 1) {
    const url = `https://api.github.com/orgs/${org}/repos?per_page=${perPage}&page=${page}`;

    const pageItems = await githubFetchJson<GithubRepoResponse[]>(url, {
      ...DEFAULT_GITHUB_API_OPTS,
      token: opts.githubToken,
    });

    if (pageItems.length === 0) break;
    repos.push(...pageItems.map(toRepoInfo));
  }

  return repos;
}
