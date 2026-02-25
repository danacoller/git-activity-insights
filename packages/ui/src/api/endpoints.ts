import { getJson } from "./client";
import type { AuthorsResponse, CommitsResponse } from "./types";

/**
 * Fetch the list of authors from the API.
 *
 * @returns A promise resolving to the `/api/authors` response payload.
 */
export function fetchAuthors(): Promise<AuthorsResponse> {
  return getJson<AuthorsResponse>("/api/authors");
}

/**
 * Fetch aggregated monthly commit statistics from the API.
 *
 * @param params - Query parameters including `from`, `to`, and optional `author`.
 * @returns A promise resolving to the `/api/commits` response payload.
 */
export function fetchCommits(params: {
  from: string;
  to: string;
  author?: string;
}): Promise<CommitsResponse> {
  const url = new URL("/api/commits", window.location.origin);
  url.searchParams.set("from", params.from);
  url.searchParams.set("to", params.to);
  if (params.author) url.searchParams.set("author", params.author);
  return getJson<CommitsResponse>(url.toString());
}

