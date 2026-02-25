/** Options for GitHub API requests (token, user-agent, version, timeout). */
export type GithubApiOptions = {
  token?: string;
  userAgent?: string; // default: "git-activity-insights-collector"
  apiVersion?: string; // default: "2022-11-28"
  timeoutMs?: number; // default: 15_000
};

/** Error thrown by githubFetchJson; includes status, url, and optional body snippet. */
export type GithubApiError = Error & {
  name: "GithubApiError";
  status?: number;
  url: string;
  bodySnippet?: string;
};

/** User type returned by GitHub /users and by getGithubUserType. */
export type GithubUserType = "Bot" | "User" | "Organization" | "Unknown";

/** Shape of GitHub API response for GET /users/:login. */
export type GithubUserResponse = {
  type?: string | null; // GitHub returns "User" | "Organization" | "Bot"
};

/** Shape of a repo in GitHub API GET /orgs/:org/repos. */
export type GithubRepoResponse = {
  full_name?: string;
  owner?: { login: string };
  name: string;
  clone_url: string;
  default_branch: string | null;
  archived: boolean;
};

/** Options for listOrgRepos. */
export type ListOrgReposOptions = {
  orgName: string;
  githubToken?: string;
  perPage?: number; // default 100
};
