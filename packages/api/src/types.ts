/** Standard API error response shape returned by all endpoints on failure. */
export type ApiError = {
  error: {
    /** Machine-readable error code (e.g. `"INVALID_QUERY"`). */
    code: string;
    /** Human-readable error description. */
    message: string;
    /** Optional structured details (e.g. validation error payloads). */
    details?: unknown;
  };
};

/** One row in the `/api/commits` response, derived from `monthly_author_stats`. */
export type CommitRow = {
  /** Month bucket in `YYYY-MM` format. */
  month: string;
  /** Canonicalised author identifier (typically an email-normalised string). */
  canonical_author: string;
  /** Number of commits attributed to this author in the month. */
  commit_count: number;
};
