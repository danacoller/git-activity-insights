import { afterEach, describe, expect, it, vi } from "vitest";

import type { CollectorConfig } from "../src/config";
import type { Db } from "../src/db";
import * as dbModule from "../src/db";
import { logger } from "../src/logger";
import { aggregate } from "../src/pipeline/aggregateCommits";

const mkCfg = (overrides: Partial<CollectorConfig> = {}): CollectorConfig =>
  ({
    dataDir: "/data",
    reposDataDir: "/data",
    orgName: "wix",
    nMonths: 6,
    ...overrides,
  }) as CollectorConfig;

function createFakeDb(rows: Array<{ month: string; canonical_author: string; commit_count: number; active_days: number; repo_count: number }>): Db {
  const prepare = vi.fn((_sql: string) => ({
    all: () => rows,
  }));
  return { prepare } as unknown as Db;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("aggregate (public API)", () => {
  it("returns [] and logs skip when SQL returns no rows", async () => {
    const infoMock = vi.spyOn(logger, "info");
    const fakeDb = createFakeDb([]);
    const snapshotSpy = vi.spyOn(dbModule, "replaceMonthlyStatsSnapshot").mockImplementation(() => {});

    const result = await aggregate(mkCfg(), fakeDb);

    expect(result).toEqual([]);
    expect(snapshotSpy).toHaveBeenCalledWith(fakeDb, []);
    expect(infoMock).toHaveBeenCalledWith("aggregate.skip.no_commits");
    expect(infoMock).toHaveBeenCalledWith("persist_stats.done", { rows: 0 });
  });

  it("maps SQL rows to MonthlyAuthorStats and persists snapshot", async () => {
    const infoMock = vi.spyOn(logger, "info");
    const snapshotSpy = vi.spyOn(dbModule, "replaceMonthlyStatsSnapshot").mockImplementation(() => {});
    const raw = [
      {
        month: "2024-01",
        canonical_author: "alice@example.com",
        commit_count: 3,
        active_days: 2,
        repo_count: 2,
      },
      {
        month: "2024-02",
        canonical_author: "bob@example.com",
        commit_count: 1,
        active_days: 1,
        repo_count: 1,
      },
    ];
    const fakeDb = createFakeDb(raw);

    const result = await aggregate(mkCfg(), fakeDb);

    expect(result).toEqual([
      { month: "2024-01", canonical_author: "alice@example.com", commit_count: 3, active_days: 2, repo_count: 2 },
      { month: "2024-02", canonical_author: "bob@example.com", commit_count: 1, active_days: 1, repo_count: 1 },
    ]);
    expect(snapshotSpy).toHaveBeenCalledTimes(1);
    expect(snapshotSpy).toHaveBeenCalledWith(fakeDb, result);
    const doneCall = infoMock.mock.calls.find(([msg]) => msg === "aggregate.done");
    expect(doneCall).toBeDefined();
    expect((doneCall as any)?.[1]).toMatchObject({ rows: 2 });
  });

  it("calls db.prepare with SQL containing is_bot filter and group by month/author", async () => {
    vi.spyOn(dbModule, "replaceMonthlyStatsSnapshot").mockImplementation(() => {});
    const fakeDb = createFakeDb([]);
    await aggregate(mkCfg(), fakeDb);
    expect(fakeDb.prepare).toHaveBeenCalledTimes(1);
    const sql = (fakeDb.prepare as any).mock.calls[0][0] as string;
    expect(sql).toContain("is_bot = 0");
    expect(sql).toContain("GROUP BY month, canonical_author");
  });
});
