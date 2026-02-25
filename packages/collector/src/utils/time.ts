/**
 * Get the current time as an ISO 8601 string.
 *
 * @returns Current timestamp in `Date.prototype.toISOString()` format.
 */
export function nowIso(): string {
  return new Date().toISOString();
}
