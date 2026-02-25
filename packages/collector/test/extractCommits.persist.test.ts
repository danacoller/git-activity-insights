import { describe, it, expect, vi, beforeEach } from "vitest";

import type { RepoInfo } from "../src/types";
import type { Db } from "../src/db";

const existsSyncMock = vi.hoisted(() => vi.fn());
const upsertRawCommitsMock = vi.hoisted(() => vi.fn());

vi.mock("node:fs", async (importOriginal) => {
  const mod = await importOriginal<typeof import("node:fs")>();
  const patched = { ...mod, existsSync: existsSyncMock };
  return { ...mod, default: patched, existsSync: existsSyncMock };
});

vi.mock("../src/utils/git/gitRunner", () => ({ gitOutput: vi.fn() }));

vi.mock("../src/paths", () => ({ getReposDir: vi.fn(() => "/tmp/repos") }));

vi.mock("../src/db", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/db")>();
  return { ...mod, upsertRawCommits: upsertRawCommitsMock };
});

vi.mock("../src/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { gitOutput } from "../src/utils/git/gitRunner";
import { getReposDir } from "../src/paths";
import { upsertRawCommits } from "../src/db";

import { extractCommitsAndPersist } from "../src/pipeline/extractCommits";

const FIELD_SEP = "\u0001";
const REC_SEP = "\u0000";

function rec(fields: string[]): string {
  return `${fields.join(FIELD_SEP)}${REC_SEP}`;
}

function gitOut(records: string[]): string {
  return records.join("");
}

function repo(name: string): RepoInfo {
  return {
    name,
    fullName: name,
    cloneUrl: "https://example.com/repo.git",
    defaultBranch: "main",
  } as RepoInfo;
}

describe("extractCommitsAndPersist", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    existsSyncMock.mockReturnValue(true);
    vi.mocked(getReposDir).mockReturnValue("/tmp/repos");
  });

  it("returns zeros and does not upsert when repos is empty", async () => {
    const cfg = { reposDataDir: "/x", nMonths: 6 } as any;
    const db = {} as Db;

    const res = await extractCommitsAndPersist(cfg, db, []);
    expect(res).toEqual({
      repos_total: 0,
      repos_cloneable: 0,
      repos_missing_on_disk: 0,
      commits_extracted: 0,
      commits_persisted: 0,
      ok: 0,
      failed: 0,
      total: 0,
    });

    expect(upsertRawCommits).not.toHaveBeenCalled();
  });

  it("returns zeros when no repos are clonable (missing cloneUrl/defaultBranch)", async () => {
    const cfg = { reposDataDir: "/x", nMonths: 6 } as any;
    const db = {} as Db;

    const repos: RepoInfo[] = [
      { name: "a", fullName: "a", cloneUrl: "", defaultBranch: "main" } as RepoInfo,
      { name: "b", fullName: "b", cloneUrl: "https://x", defaultBranch: "" } as RepoInfo,
    ];

    const res = await extractCommitsAndPersist(cfg, db, repos);

    expect(res).toEqual({
      repos_total: 2,
      repos_cloneable: 0,
      repos_missing_on_disk: 0,
      commits_extracted: 0,
      commits_persisted: 0,
      ok: 0,
      failed: 0,
      total: 0,
    });

    expect(upsertRawCommits).not.toHaveBeenCalled();
  });

  it("counts repo missing on disk and does not upsert", async () => {
    const cfg = { reposDataDir: "/x", nMonths: 6 } as any;
    const db = {} as Db;

    existsSyncMock.mockReturnValue(false);

    const res = await extractCommitsAndPersist(cfg, db, [repo("org/r1")]);

    expect(res.repos_total).toBe(1);
    expect(res.repos_cloneable).toBe(1);
    expect(res.repos_missing_on_disk).toBe(1);
    expect(res.commits_extracted).toBe(0);
    expect(res.commits_persisted).toBe(0);

    expect(upsertRawCommits).not.toHaveBeenCalled();
  });

  it("upserts once per repo and applies one ingested_at across repos", async () => {
    const cfg = { reposDataDir: "/x", nMonths: 6, extractConcurrency: 2 } as any;
    const db = {} as Db;

    existsSyncMock.mockReturnValue(true);

    (gitOutput as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(
        gitOut([
          rec(["sha1", "A", "a@x.com", "2026-02-01T00:00:00Z", "m1"]),
          rec(["sha2", "A", "a@x.com", "2026-02-02T00:00:00Z", "m2"]),
        ])
      )
      .mockResolvedValueOnce(gitOut([rec(["sha3", "B", "b@x.com", "2026-02-03T00:00:00Z", "m3"])]));

    const fixedClock = () => new Date("2026-02-25T10:00:00.000Z");

    const res = await extractCommitsAndPersist(cfg, db, [repo("org/r1"), repo("org/r2")], fixedClock);

    expect(res.repos_total).toBe(2);
    expect(res.repos_cloneable).toBe(2);
    expect(res.repos_missing_on_disk).toBe(0);
    expect(res.commits_extracted).toBe(3);
    expect(res.commits_persisted).toBe(3);

    expect(upsertRawCommits).toHaveBeenCalledTimes(2);

    const call1Rows = (upsertRawCommits as ReturnType<typeof vi.fn>).mock.calls[0][1] as any[];
    const call2Rows = (upsertRawCommits as ReturnType<typeof vi.fn>).mock.calls[1][1] as any[];

    const ingested1 = call1Rows[0].ingested_at;
    const ingested2 = call2Rows[0].ingested_at;

    expect(ingested1).toBe("2026-02-25T10:00:00.000Z");
    expect(ingested2).toBe("2026-02-25T10:00:00.000Z");

    for (const r of [...call1Rows, ...call2Rows]) {
      expect(r.ingested_at).toBe("2026-02-25T10:00:00.000Z");
    }
  });

  it("does not upsert when gitOutput is empty", async () => {
    const cfg = { reposDataDir: "/x", nMonths: 6 } as any;
    const db = {} as Db;

    existsSyncMock.mockReturnValue(true);
    (gitOutput as ReturnType<typeof vi.fn>).mockResolvedValueOnce("");

    const res = await extractCommitsAndPersist(cfg, db, [repo("org/r1")]);

    expect(res.commits_extracted).toBe(0);
    expect(res.commits_persisted).toBe(0);
    expect(upsertRawCommits).not.toHaveBeenCalled();
  });
});
