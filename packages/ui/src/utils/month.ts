/**
 * Check whether a string is in `YYYY-MM` month format.
 *
 * @param v - String to validate.
 * @returns `true` if the value matches the `YYYY-MM` pattern, otherwise `false`.
 */
export function isYYYYMM(v: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

/**
 * Compute an inclusive `from`/`to` month range for the last `n` months.
 *
 * @param n - Number of months in the range.
 * @returns An object with `from` and `to` month strings in `YYYY-MM` format.
 */
export function lastNMonthsRange(n: number): { from: string; to: string } {
  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (n - 1), 1));

  const fmt = (d: Date) => {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  };

  return { from: fmt(start), to: fmt(end) };
}

/**
 * Compare two `YYYY-MM` month strings.
 *
 * @param a - First month.
 * @param b - Second month.
 * @returns A negative number if `a < b`, zero if equal, positive if `a > b`.
 */
export function compareYYYYMM(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return ay * 100 + am - (by * 100 + bm);
}

/**
 * Build a list of the last `n` months ending at the current month.
 *
 * @param n - Number of months to include.
 * @returns An array of month strings in ascending order.
 */
export function lastNMonthsList(n: number): string[] {
  const now = new Date();
  const current = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const months: string[] = [];

  const fmt = (d: Date) => {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  };

  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - i, 1));
    months.push(fmt(d));
  }

  return months;
}

/**
 * Generate a list of all months from a given start year up to the current month.
 *
 * @param startYear - First year (inclusive) to include in the sequence.
 * @returns An array of month strings in `YYYY-MM` format, sorted ascending.
 */
export function allMonthsUpToToday(startYear: number): string[] {
  const months: string[] = [];
  const now = new Date();
  const endYear = now.getUTCFullYear();
  const endMonth = now.getUTCMonth(); // 0-based

  const fmt = (year: number, monthIndex: number) => {
    const m = String(monthIndex + 1).padStart(2, "0");
    return `${year}-${m}`;
  };

  for (let y = startYear; y <= endYear; y += 1) {
    const startM = y === startYear ? 0 : 0;
    const lastM = y === endYear ? endMonth : 11;
    for (let m = startM; m <= lastM; m += 1) {
      months.push(fmt(y, m));
    }
  }

  return months;
}

