export type ConcurrencySummary = { ok: number; failed: number; total: number };

/**
 * Run an async worker function over a list of items with a maximum concurrency limit.
 *
 * @typeParam T - Item type to process.
 * @param items - Items to process.
 * @param concurrency - Desired concurrency; values < 1 are clamped to 1.
 * @param fn - Async worker that processes a single item.
 * @returns A summary of how many items succeeded vs failed.
 *
 * @remarks
 * Errors thrown by `fn` are caught and counted as failures, but do not abort other workers.
 */
export async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<void>
): Promise<ConcurrencySummary> {
  const total = items.length;
  if (total === 0) return { ok: 0, failed: 0, total: 0 };

  let ok = 0;
  let failed = 0;
  let nextIndex = 0;

  const workerCount = Math.max(1, Math.floor(concurrency) || 1);

  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= total) return;

      try {
        await fn(items[index]!);
        ok += 1;
      } catch {
        failed += 1;
      }
    }
  });

  await Promise.all(workers);
  return { ok, failed, total };
}

/**
 * Run an async worker function over a list of items with a concurrency limit and collect results.
 *
 * @typeParam TIn - Input item type.
 * @typeParam TOut - Result type produced per item.
 * @param items - Items to process.
 * @param concurrency - Desired concurrency; values < 1 are clamped to 1.
 * @param fn - Async worker that processes a single item and returns a value.
 * @returns An array of results aligned by index with the input array.
 */
export async function runWithConcurrencyResults<TIn, TOut>(
  items: readonly TIn[],
  concurrency: number,
  fn: (item: TIn) => Promise<TOut>
): Promise<TOut[]> {
  const total = items.length;
  if (total === 0) return [];

  const out: TOut[] = new Array(total);
  let nextIndex = 0;

  const workerCount = Math.max(1, Math.floor(concurrency) || 1);

  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= total) return;
      out[index] = await fn(items[index]!);
    }
  });

  await Promise.all(workers);
  return out;
}
