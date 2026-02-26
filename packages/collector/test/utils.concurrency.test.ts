import { describe, expect, it } from "vitest";

import { runWithConcurrency, runWithConcurrencyResults } from "../src/utils/concurrency";

describe("runWithConcurrency", () => {
  it("returns zeros when items is empty", async () => {
    const summary = await runWithConcurrency([], 5, async () => {});
    expect(summary).toEqual({ ok: 0, failed: 0, total: 0 });
  });

  it("processes all items with clamped concurrency and counts failures", async () => {
    const items = [1, 2, 3, 4, 5];
    const seen: number[] = [];

    const summary = await runWithConcurrency(items, 10, async (n) => {
      if (n % 2 === 0) throw new Error("boom");
      seen.push(n);
    });

    expect(summary).toEqual({ ok: 3, failed: 2, total: 5 });
    expect(seen.sort((a, b) => a - b)).toEqual([1, 3, 5]);
  });

  it("treats non-positive concurrency as 1", async () => {
    const items = [1, 2, 3];
    const order: number[] = [];

    const summary = await runWithConcurrency(items, 0, async (n) => {
      order.push(n);
    });

    expect(summary).toEqual({ ok: 3, failed: 0, total: 3 });
    expect(order).toEqual([1, 2, 3]);
  });
});

describe("runWithConcurrencyResults", () => {
  it("returns empty array when items is empty", async () => {
    const out = await runWithConcurrencyResults([], 3, async () => 42);
    expect(out).toEqual([]);
  });

  it("preserves order of results even with higher concurrency", async () => {
    const items = [1, 2, 3, 4];

    const out = await runWithConcurrencyResults(items, 10, async (n) => {
      return n * 2;
    });

    expect(out).toEqual([2, 4, 6, 8]);
  });
});

