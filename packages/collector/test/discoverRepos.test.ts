import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CollectorConfig } from "../src/config";
import type { Db } from "../src/db";
import { discoverRepos, __test__ } from "../src/pipeline/discoverRepos";
import * as githubModule from "../src/github/listOrgRepos";
import * as reposRepoModule from "../src/db/reposRepo";
import { logger } from "../src/logger";

vi.mock("../src/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

const infoMock = vi.mocked(logger.info);

const mkCfg = (overrides: Partial<CollectorConfig> = {}): CollectorConfig =>
  ({
    dataDir: "/data",
    orgName: "wix",
    nMonths: 6,
    githubToken: undefined,
    ...overrides,
  }) as CollectorConfig;

const fixedClock = () => new Date("2024-01-01T00:00:00.000Z");

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("discoverRepos", () => {
  it("calls listOrgRepos with perPage=100 and passes githubToken (undefined when not provided)", async () => {
    const listSpy = vi.spyOn(githubModule, "listOrgRepos").mockResolvedValue([]);
    const upsertSpy = vi.spyOn(reposRepoModule, "upsertRepos").mockImplementation(() => {});

    await discoverRepos(mkCfg({ githubToken: undefined }), {} as Db, fixedClock);

    expect(listSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        orgName: "wix",
        perPage: __test__.GITHUB_REPOS_PER_PAGE,
        githubToken: undefined,
      })
    );
    expect(upsertSpy).toHaveBeenCalledWith({} as Db, [], "2024-01-01T00:00:00.000Z");

    expect(infoMock).toHaveBeenCalledWith(
      "discoverRepos.fetch.start",
      expect.objectContaining({ orgName: "wix", hasToken: false })
    );
  });

  it("calls listOrgRepos with githubToken when provided", async () => {
    const listSpy = vi.spyOn(githubModule, "listOrgRepos").mockResolvedValue([]);
    vi.spyOn(reposRepoModule, "upsertRepos").mockImplementation(() => {});

    await discoverRepos(mkCfg({ githubToken: "token123" }), {} as Db, fixedClock);

    expect(listSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        githubToken: "token123",
      })
    );
  });

  it("returns repos and persists them with fetchedAt", async () => {
    vi.spyOn(githubModule, "listOrgRepos").mockResolvedValue([{ name: "repo-a" } as any]);
    const upsertSpy = vi.spyOn(reposRepoModule, "upsertRepos").mockImplementation(() => {});

    const repos = await discoverRepos(mkCfg(), {} as Db, fixedClock);

    expect(repos).toHaveLength(1);
    expect(upsertSpy).toHaveBeenCalledWith({} as Db, [{ name: "repo-a" } as any], "2024-01-01T00:00:00.000Z");
  });

  it("rejects when orgName is missing/blank (invalid config)", async () => {
    await expect(discoverRepos(mkCfg({ orgName: "" as any }), {} as Db, fixedClock)).rejects.toThrow(
      "discoverRepos.invalid_config.orgName"
    );
  });

  it("rethrows errors when listOrgRepos fails", async () => {
    vi.spyOn(githubModule, "listOrgRepos").mockRejectedValue(new Error("github down"));
    vi.spyOn(reposRepoModule, "upsertRepos").mockImplementation(() => {});

    await expect(discoverRepos(mkCfg(), {} as Db, fixedClock)).rejects.toThrow("github down");
  });

  it("coerces non-array response to [] and still upserts", async () => {
    vi.spyOn(githubModule, "listOrgRepos").mockResolvedValue("oops" as any);
    const upsertSpy = vi.spyOn(reposRepoModule, "upsertRepos").mockImplementation(() => {});

    const repos = await discoverRepos(mkCfg(), {} as Db, fixedClock);

    expect(repos).toEqual([]);
    expect(upsertSpy).toHaveBeenCalledWith({} as Db, [], "2024-01-01T00:00:00.000Z");
  });

  it("rethrows errors when upsertRepos fails", async () => {
    vi.spyOn(githubModule, "listOrgRepos").mockResolvedValue([{ name: "repo-a" } as any]);
    vi.spyOn(reposRepoModule, "upsertRepos").mockImplementation(() => {
      throw new Error("db write failed");
    });

    await expect(discoverRepos(mkCfg(), {} as Db, fixedClock)).rejects.toThrow("db write failed");
  });
});

describe("__test__ internal helpers", () => {
  it("assertNonEmptyString throws on blank/non-string", () => {
    expect(() => __test__.assertNonEmptyString("wix", "orgName")).not.toThrow();
    expect(() => __test__.assertNonEmptyString("   ", "orgName")).toThrow("discoverRepos.invalid_config.orgName");
    expect(() => __test__.assertNonEmptyString(undefined as any, "orgName")).toThrow(
      "discoverRepos.invalid_config.orgName"
    );
  });

  it("GITHUB_REPOS_PER_PAGE is set to GitHub REST max (100)", () => {
    expect(__test__.GITHUB_REPOS_PER_PAGE).toBe(100);
  });
});


