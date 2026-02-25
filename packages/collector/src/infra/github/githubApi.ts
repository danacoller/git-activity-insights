import { logger } from "../../logger";
import type { GithubApiError, GithubApiOptions } from "./types";

export type { GithubApiError, GithubApiOptions } from "./types";

const DEFAULTS: Required<Pick<GithubApiOptions, "userAgent" | "apiVersion" | "timeoutMs">> = {
  userAgent: "git-activity-insights-collector",
  apiVersion: "2022-11-28",
  timeoutMs: 15_000,
};

/** Default headers and API version used when talking to the GitHub REST API. */
export const DEFAULT_GITHUB_API_OPTS: GithubApiOptions = {
  userAgent: "git-activity-insights-collector",
  apiVersion: "2022-11-28",
};

function buildHeaders(opts: GithubApiOptions): Record<string, string> {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": opts.userAgent ?? DEFAULTS.userAgent,
    "X-GitHub-Api-Version": opts.apiVersion ?? DEFAULTS.apiVersion,
  };
  if (opts.token) h.Authorization = `Bearer ${opts.token}`;
  return h;
}

function toError(params: {
  url: string;
  status?: number;
  bodySnippet?: string;
  message: string;
}): GithubApiError {
  const err = new Error(params.message) as GithubApiError;
  err.name = "GithubApiError";
  err.status = params.status;
  err.url = params.url;
  err.bodySnippet = params.bodySnippet;
  return err;
}

/**
 * Fetch JSON from GitHub with a timeout and strict error handling.
 *
 * @typeParam T - Expected JSON response shape.
 * @param url - Absolute GitHub API URL to fetch.
 * @param opts - GitHub API options, including token, user agent, and timeout overrides.
 * @returns The parsed JSON body as type `T` when the response is a 2xx status.
 *
 * @throws `GithubApiError` when:
 * - the HTTP status is non-2xx
 * - the request times out
 * - a network or other unexpected error occurs.
 *
 * @remarks
 * Side effects:
 * - Emits warning logs for failed HTTP responses.
 * - Uses `AbortController` to enforce a client-side timeout.
 *
 * Use `githubFetchJsonOrNull` if you prefer a soft-fail behaviour.
 */
export async function githubFetchJson<T>(url: string, opts: GithubApiOptions = {}): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? DEFAULTS.timeoutMs;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: buildHeaders(opts),
      signal: ac.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const snippet = text.slice(0, 300);

      // Helpful, but not noisy.
      logger.warn("githubApi.request.failed", {
        url,
        status: res.status,
        statusText: res.statusText,
      });

      throw toError({
        url,
        status: res.status,
        bodySnippet: snippet,
        message: `GitHub API request failed: ${res.status} ${res.statusText} url=${url} body=${snippet}`,
      });
    }

    return (await res.json()) as T;
  } catch (err) {
    // AbortError or network failure
    if (err instanceof Error && err.name === "AbortError") {
      throw toError({
        url,
        message: `GitHub API request timed out after ${timeoutMs}ms url=${url}`,
      });
    }
    if (err instanceof Error && (err as GithubApiError).name === "GithubApiError") {
      throw err as GithubApiError;
    }
    throw toError({
      url,
      message: `GitHub API request error url=${url}: ${err instanceof Error ? err.message : String(err)}`,
    });
  } finally {
    clearTimeout(t);
  }
}

/**
 * Fetch JSON from GitHub but return `null` instead of throwing on failures.
 *
 * @typeParam T - Expected JSON response shape.
 * @param url - Absolute GitHub API URL to fetch.
 * @param opts - GitHub API options, including token, user agent, and timeout overrides.
 * @returns Parsed JSON as type `T`, or `null` on any error or 404.
 *
 * @remarks
 * Side effects:
 * - Logs a soft-fail warning with status and error message when a request fails.
 *
 * This is intended for best-effort enrichment where failures should not abort the pipeline.
 */
export async function githubFetchJsonOrNull<T>(
  url: string,
  opts: GithubApiOptions = {}
): Promise<T | null> {
  try {
    return await githubFetchJson<T>(url, opts);
  } catch (err) {
    const status = err && typeof err === "object" ? (err as GithubApiError).status : undefined;
    if (status === 404) return null;

    logger.warn("githubApi.request.soft_fail", {
      url,
      status,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
