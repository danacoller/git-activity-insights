import { afterEach, describe, expect, it, vi } from "vitest";

import type { CollectorConfig } from "../src/config";
import type { GitCommit } from "../src/types";
import type { Db } from "../src/db";
import * as dbModule from "../src/db";
import { logger } from "../src/logger";
import { aggregate, normalizeEmail, isoMonth, isoDay, __test__ } from "../src/pipeline/aggregateCommits";

const mkCfg = (overrides: Partial<CollectorConfig> = {}): CollectorConfig =>
  ({
    dataDir: "/data",
    reposDataDir: "/data",
    orgName: "wix",
    nMonths: 6,
    ...overrides,
  }) as CollectorConfig;

const mkCommit = (overrides: Partial<GitCommit> = {}): GitCommit =>
  ({
    repository: "repo-a",
    sha: "sha",
    author_name: "Alice",
    author_email: "alice@example.com",
    author_date: "2024-01-01T10:00:00Z",
    commit_message: "msg",
    ingested_at: "2024-01-01T10:01:00Z",
    ...overrides,
  }) as GitCommit;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("aggregate (public API)", () => {
  it("returns [] and logs skip when commits is empty (no DB)", async () => {
    const infoMock = vi.spyOn(logger, "info");
    const rows = await aggregate(mkCfg(), []);
    expect(rows).toEqual([]);

    expect(infoMock).toHaveBeenCalledWith("aggregate.skip.no_commits");
  });

  it("returns [] and persists empty snapshot when commits is empty and db is provided", async () => {
    const infoMock = vi.spyOn(logger, "info");
    const snapshotSpy = vi.spyOn(dbModule, "replaceMonthlyStatsSnapshot").mockImplementation(() => {});
    const fakeDb = {} as Db;

    const rows = await aggregate(mkCfg(), [], fakeDb);

    expect(rows).toEqual([]);
    expect(snapshotSpy).toHaveBeenCalledTimes(1);
    const [dbArg, statsArg] = snapshotSpy.mock.calls[0]!;
    expect(dbArg).toBe(fakeDb);
    expect(statsArg).toEqual([]);

    const messages = infoMock.mock.calls.map(([msg]) => msg);
    expect(messages).toContain("aggregate.skip.no_commits");
    expect(messages).toContain("persist_stats.done");
  });

  it("aggregates by month+canonical_author and produces correct counts with deterministic sort", async () => {
    const infoMock = vi.spyOn(logger, "info");
    const cfg = mkCfg();

    const commits: GitCommit[] = [
      mkCommit({
        sha: "a1",
        repository: "repo-a",
        author_email: "Alice@Example.com ",
        author_date: "2024-01-01T10:00:00Z",
      }),
      mkCommit({
        sha: "a2",
        repository: "repo-b",
        author_email: "alice@example.com",
        author_date: "2024-01-02T10:00:00Z",
      }),
      mkCommit({
        sha: "a3",
        repository: "repo-a",
        author_email: "alice@example.com",
        author_date: "2024-01-01T15:00:00Z",
      }),
      mkCommit({
        sha: "b1",
        repository: "repo-c",
        author_name: "Bob",
        author_email: "bob@example.com",
        author_date: "2024-02-10T12:00:00Z",
      }),
    ];

    const rows = await aggregate(cfg, commits);

    expect(rows).toEqual([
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
    ]);

    const doneCall = infoMock.mock.calls.find(([msg]) => msg === "aggregate.done");
    expect(doneCall).toBeDefined();
    const meta = doneCall?.[1] as any;
    expect(meta.commits).toBe(commits.length);
    expect(meta.buckets).toBe(2);
    expect(meta.rows).toBe(2);
  });

  it("skips commits with missing/blank email, invalid dates, or missing repo/sha and reports skipped count", async () => {
    const infoMock = vi.spyOn(logger, "info");
    const cfg = mkCfg();

    const commits: GitCommit[] = [
      mkCommit({ sha: "good" }),
      mkCommit({ sha: "no-email", author_email: "" }),
      mkCommit({ sha: "ws-email", author_email: "   " }),
      mkCommit({ sha: "no-date", author_date: "" }),
      mkCommit({ sha: "partial-date", author_date: "2024-01-15" }),
      mkCommit({ sha: "", repository: "repo-a" }),
      mkCommit({ sha: "has-sha", repository: "" }),
    ];

    const rows = await aggregate(cfg, commits);

    expect(rows).toEqual([
      {
        month: "2024-01",
        canonical_author: "alice@example.com",
        commit_count: 2,
        active_days: 2,
        repo_count: 1,
      },
    ]);

    const doneCall = infoMock.mock.calls.find(([msg]) => msg === "aggregate.done");
    expect(doneCall).toBeDefined();
    const meta = doneCall?.[1] as any;
    expect(meta.skipped).toBe(5);
  });

  it("persists non-empty snapshot when db is provided", async () => {
    const snapshotSpy = vi.spyOn(dbModule, "replaceMonthlyStatsSnapshot").mockImplementation(() => {});
    const cfg = mkCfg();

    const commits: GitCommit[] = [
      mkCommit({
        repository: "repo-a",
        sha: "sha-1",
        author_email: "someone@example.com",
        author_date: "2024-01-10T00:00:00Z",
      }),
    ];

    const fakeDb = {} as Db;
    const rows = await aggregate(cfg, commits, fakeDb);

    expect(rows).toHaveLength(1);
    expect(snapshotSpy).toHaveBeenCalledTimes(1);
    const [, persistedRows] = snapshotSpy.mock.calls[0]!;
    expect(persistedRows).toEqual(rows);
  });
});

describe("public helper exports", () => {
  it("normalizeEmail trims + lowercases + handles falsy", () => {
    expect(normalizeEmail("  Foo@Bar.COM ")).toBe("foo@bar.com");
    expect(normalizeEmail("")).toBe("");
    expect(normalizeEmail("   ")).toBe("");
    expect(normalizeEmail(undefined as any)).toBe("");
  });

  it("isoMonth returns YYYY-MM prefix when valid and rejects invalid strings", () => {
    expect(isoMonth("2024-03-10T12:34:56Z")).toBe("2024-03");
    expect(isoMonth("2024-03")).toBe("2024-03");
    expect(isoMonth("")).toBe("");
    expect(isoMonth("2024-3-10T00:00:00Z")).toBe("");
    expect(isoMonth("abcd-ef")).toBe("");
  });

  it("isoDay returns YYYY-MM-DD prefix when valid and rejects partial/invalid strings", () => {
    expect(isoDay("2024-03-10T12:34:56Z")).toBe("2024-03-10");
    expect(isoDay("2024-03-10")).toBe("2024-03-10");
    expect(isoDay("")).toBe("");
    expect(isoDay("2024-03")).toBe("");
    expect(isoDay("2024-3-1")).toBe("");
  });
});

describe("__test__ internals (to reach 100% branches)", () => {
  it("parseKey: returns empty parts when separator missing", () => {
    expect(__test__.parseKey("invalid-key")).toEqual({ month: "", canonical_author: "" });
  });

  it("parseKey: preserves month but clears canonical_author when decodeURIComponent fails", () => {
    expect(__test__.parseKey("2024-01::%E0%A4%A")).toEqual({ month: "2024-01", canonical_author: "" });
  });

  it("toMonthlyStats: skips invalid key entries (month/author empty branch)", () => {
    const buckets = new Map<string, any>();
    buckets.set("badkey", {
      commitCount: 10,
      activeDays: new Set(["2024-01-01"]),
      repositories: new Set(["repo-a"]),
    });

    const rows = __test__.toMonthlyStats(buckets as any);
    expect(rows).toEqual([]);
  });

  it("makeKey encodes canonical_author to avoid KEY_SEP collisions and parseKey round-trips", () => {
    const emailWithSep = "x::y@example.com";
    const key = __test__.makeKey("2024-01", emailWithSep);

    expect(key.startsWith("2024-01::")).toBe(true);
    expect(key.includes(emailWithSep)).toBe(false);

    expect(__test__.parseKey(key)).toEqual({ month: "2024-01", canonical_author: emailWithSep });
  });
});

