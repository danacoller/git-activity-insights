import { z } from "zod";

/**
 * Zod schema for validating month strings in the `YYYY-MM` format.
 *
 * Used by the `/api/commits` route to validate `from`/`to` query parameters.
 */
export const MonthYYYYMM = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Expected YYYY-MM");

/**
 * Convert a `YYYY-MM` month string to an integer suitable for comparison and sorting.
 *
 * @param v - Month string in `YYYY-MM` format.
 * @returns A numeric representation `year * 100 + month`.
 */
export function yyyymmToInt(v: string): number {
  const [y, m] = v.split("-");
  return Number(y) * 100 + Number(m);
}

/**
 * Assert that a `from` month is not later than a `to` month.
 *
 * @param from - Lower bound in `YYYY-MM` format.
 * @param to - Upper bound in `YYYY-MM` format.
 *
 * @throws When `from` represents a later month than `to`.
 */
export function assertFromTo(from: string, to: string): void {
  if (yyyymmToInt(from) > yyyymmToInt(to)) {
    throw new Error("from must be <= to");
  }
}

