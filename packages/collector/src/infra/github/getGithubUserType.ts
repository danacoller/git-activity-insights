import { logger } from "../../logger";
import { DEFAULT_GITHUB_API_OPTS, githubFetchJsonOrNull } from "./githubApi";
import type { GithubUserResponse, GithubUserType } from "./types";

export type { GithubUserType } from "./types";

/**
 * Look up a GitHub user by login and return a coarse-grained type classification.
 *
 * @param token - GitHub token used for the request.
 * @param login - User or bot login to query (e.g. `"dependabot[bot]"`).
 * @returns One of `"Bot"`, `"User"`, `"Organization"`, or `"Unknown"` when the API does not return a recognised type.
 *
 * @remarks
 * Side effects:
 * - Performs an HTTP GET to the GitHub Users API (`/users/:login`).
 * - Logs a warning when GitHub returns an unexpected `type` value.
 */
export async function getGithubUserType(token: string, login: string): Promise<GithubUserType> {
  const url = `https://api.github.com/users/${encodeURIComponent(login)}`;

  const data = await githubFetchJsonOrNull<GithubUserResponse>(url, {
    ...DEFAULT_GITHUB_API_OPTS,
    token,
  });

  if (!data) return "Unknown";

  const t = (data.type ?? "Unknown") as GithubUserType;
  if (t === "Bot" || t === "User" || t === "Organization") return t;

  // If GitHub ever adds new values, we keep it safe.
  logger.warn("githubUsers.type.unknown_value", { login, type: data.type ?? null });
  return "Unknown";
}
