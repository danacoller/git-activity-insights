import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/paths", () => ({
  getReposDir: vi.fn(),
}));

vi.mock("../src/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("node:child_process", () => ({
  spawnSync: vi.fn(() => ({ status: 0 })),
}));

vi.mock("../src/utils/git/repoSync", () => ({
  repoDir: vi.fn((base: string, key: string) => `${base}/${key.replace(/[^\\w.-]+/g, "-")}`),
  syncRepo: vi.fn(async () => ({ action: "updated", before: null, after: "head" })),
}));

import { syncRepos } from "../src/pipeline/syncRepos";
import { getReposDir } from "../src/paths";
import { logger } from "../src/logger";
import { repoDir, syncRepo } from "../src/utils/git/repoSync";

import type { CollectorConfig } from "../src/config";
import type { RepoInfo } from "../src/types";

const mkCfg = (overrides: Partial<CollectorConfig> = {}): CollectorConfig =>
  ({
    dataDir: "/data",
    reposDataDir: "/data",
    orgName: "wix",
    nMonths: 6,
    ...overrides,
  }) as CollectorConfig;

const mkRepo = (overrides: Partial<RepoInfo> = {}): RepoInfo => {
  const owner = overrides.owner ?? "wix";
  const name = overrides.name ?? "repo";
  return {
    owner,
    name,
    fullName: overrides.fullName ?? `${owner}/${name}`,
    cloneUrl: "",
    defaultBranch: null,
    archived: false,
    ...overrides,
  } as RepoInfo;
};

describe("syncRepos", () => {
  const getReposDirMock = vi.mocked(getReposDir);
  const infoMock = vi.mocked(logger.info);
  const warnMock = vi.mocked(logger.warn);
  const syncRepoMock = vi.mocked(syncRepo);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("skips when githubToken is missing", async () => {
    const cfg = mkCfg({ githubToken: undefined });
    const repos = [mkRepo({ name: "a", cloneUrl: "https://example.com/a.git", defaultBranch: "main" })];

    await syncRepos(cfg, repos);

    expect(warnMock).toHaveBeenCalledTimes(1);
    expect(warnMock).toHaveBeenCalledWith("syncRepos.skip.no_github_token", { repos: 1 });

    expect(infoMock).not.toHaveBeenCalled();
    expect(getReposDirMock).not.toHaveBeenCalled();
    expect(syncRepoMock).not.toHaveBeenCalled();
  });

  it("skips when repos list is empty", async () => {
    const cfg = mkCfg({ githubToken: "ghp_token" });

    await syncRepos(cfg, []);

    expect(infoMock).toHaveBeenCalledTimes(1);
    expect(infoMock).toHaveBeenCalledWith("syncRepos.skip.no_repos");

    expect(warnMock).not.toHaveBeenCalled();
    expect(getReposDirMock).not.toHaveBeenCalled();
    expect(syncRepoMock).not.toHaveBeenCalled();
  });

  it("calls syncRepo for each clonable repo with expected config", async () => {
    const cfg = mkCfg({ githubToken: "ghp_real_token" });
    getReposDirMock.mockReturnValue("/data/repos");

    const clonable1 = mkRepo({
      name: "repo1",
      cloneUrl: "https://github.com/wix/repo1.git",
      defaultBranch: "main",
    });

    const notClonableA = mkRepo({
      name: "no-url",
      defaultBranch: "main",
    });

    const clonable2 = mkRepo({
      name: "repo2",
      cloneUrl: "https://github.com/wix/repo2.git",
      defaultBranch: "master",
    });

    const notClonableB = mkRepo({
      name: "no-branch",
      cloneUrl: "https://github.com/wix/no-branch.git",
    });

    const repos = [clonable1, notClonableA, clonable2, notClonableB];

    await syncRepos(cfg, repos);

    expect(getReposDirMock).toHaveBeenCalledTimes(1);
    expect(getReposDirMock).toHaveBeenCalledWith("/data");

    // Only cloneable repos should be passed to syncRepo
    expect(syncRepoMock).toHaveBeenCalledTimes(2);
    const calledRepos = syncRepoMock.mock.calls.map((call) => call[0] as RepoInfo);
    expect(calledRepos).toEqual([clonable1, clonable2]);

    expect(warnMock).not.toHaveBeenCalledWith("syncRepos.skip.no_github_token", expect.anything());
    expect(infoMock).not.toHaveBeenCalledWith("syncRepos.skip.no_repos");
  });

  it("logs failures but does not throw when continueOnError is true", async () => {
    const cfg = mkCfg({ githubToken: "ghp_real_token" });
    getReposDirMock.mockReturnValue("/data/repos");

    const repos = [
      mkRepo({ name: "ok", cloneUrl: "https://github.com/wix/ok.git", defaultBranch: "main" }),
      mkRepo({ name: "fail", cloneUrl: "https://github.com/wix/fail.git", defaultBranch: "main" }),
    ];

    syncRepoMock
      .mockResolvedValueOnce({ action: "updated", before: null, after: "ok" } as any)
      .mockRejectedValueOnce(new Error("clone failed"));

    await expect(syncRepos(cfg, repos)).resolves.toBeUndefined();

    const summaryCall = infoMock.mock.calls.find(([msg]) => msg === "syncRepos.summary");
    expect(summaryCall?.[1]).toMatchObject({ failed: 1 });
  });
});
