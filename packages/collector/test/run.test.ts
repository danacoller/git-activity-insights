import { describe, expect, it, vi, beforeEach } from "vitest";

/**
 * Hoisted mocks so vi.mock factories can reference them.
 */
const fakeDb = { __tag: "db", exec: vi.fn(), prepare: vi.fn() } as any;
const openDbMock = vi.hoisted(() => vi.fn(() => fakeDb));
const closeDbMock = vi.hoisted(() => vi.fn());
const listAllCommitsMock = vi.hoisted(() => vi.fn(() => []));
const listNonBotCommitsMock = vi.hoisted(() => vi.fn(() => [{ __tag: "nonBotCommit" }]));
const replaceMonthlyStatsSnapshotMock = vi.hoisted(() => vi.fn());

const discoverReposMock = vi.hoisted(() => vi.fn(async () => [{ name: "repo-a" }]));
const syncReposMock = vi.hoisted(() => vi.fn(async () => {}));
const extractCommitsAndPersistMock = vi.hoisted(() =>
  vi.fn(async () => ({
    repos_total: 1,
    repos_cloneable: 1,
    repos_missing_on_disk: 0,
    commits_extracted: 1,
    commits_persisted: 1,
    ok: 1,
    failed: 0,
    total: 1,
  }))
);
const processCommitsMock = vi.hoisted(() =>
  vi.fn(async () => ({ commits: [{ __tag: "processedCommit" }], removed_bot_commits: 1 }))
);
const aggregateMock = vi.hoisted(() =>
  vi.fn(async () => [
    { month: "2024-01", canonical_author: "a@example.com", commit_count: 1, active_days: 1, repo_count: 1 },
  ])
);

vi.mock("../src/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../src/config", () => ({
  loadConfig: vi.fn(() => ({
    dataDir: "/data",
    reposDataDir: "/data",
    orgName: "wix",
    nMonths: 6,
    githubToken: undefined,
  })),
}));

vi.mock("../src/paths", () => ({
  ensureDataDirs: vi.fn(async () => {}),
  getReposDir: vi.fn((dataDir: string) => `${dataDir}/repos`),
  getDbPath: vi.fn((dataDir: string) => `${dataDir}/db/app.sqlite`),
}));

vi.mock("../src/db", () => ({
  openDb: openDbMock,
  closeDb: closeDbMock,
  listAllCommits: listAllCommitsMock,
  listNonBotCommits: listNonBotCommitsMock,
  replaceMonthlyStatsSnapshot: replaceMonthlyStatsSnapshotMock,
}));

vi.mock("../src/pipeline/discoverRepos", () => ({
  discoverRepos: discoverReposMock,
}));

vi.mock("../src/pipeline/syncRepos", () => ({
  syncRepos: syncReposMock,
}));

vi.mock("../src/pipeline/extractCommits", () => ({
  extractCommitsAndPersist: extractCommitsAndPersistMock,
}));

vi.mock("../src/pipeline/processCommits", () => ({
  processCommits: processCommitsMock,
}));

vi.mock("../src/pipeline/aggregateCommits", () => ({
  aggregate: aggregateMock,
}));

// Import after mocks
import { logger } from "../src/logger";
import { main } from "../src/run";

const infoMock = vi.mocked(logger.info);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("run.main pipeline", () => {
  it("calls aggregate with db and non-bot commits from the aggregate step", async () => {
    await main();

    expect(aggregateMock).toHaveBeenCalledTimes(1);
    const [cfgArg, commitsArg, dbArg] = (aggregateMock.mock.calls[0] as any)!;

    expect(cfgArg).toMatchObject({
      dataDir: "/data",
      reposDataDir: "/data",
      orgName: "wix",
    });
    expect(dbArg).toBe(fakeDb);
    expect(Array.isArray(commitsArg)).toBe(true);
    expect(commitsArg).toEqual([{ __tag: "nonBotCommit" }]);

    // Ensure the aggregate step summary log is written.
    expect(
      infoMock.mock.calls.some(
        ([msg, payload]) => msg === "step.aggregate.result" && (payload as any)?.rows === 1
      )
    ).toBe(true);
  });
});

