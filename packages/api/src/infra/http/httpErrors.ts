import type { ApiError } from "../../types";

export type { ApiError } from "../../types";

/**
 * Build a standardised `ApiError` payload for 4xx responses.
 *
 * @param code - Machine-readable error code (e.g. `"INVALID_QUERY"`).
 * @param message - Human-readable error description.
 * @param details - Optional structured details (e.g. zod error flattening).
 * @returns An `ApiError` instance with an `error` envelope.
 */
export function badRequest(code: string, message: string, details?: unknown): ApiError {
  return { error: { code, message, ...(details ? { details } : {}) } };
}

