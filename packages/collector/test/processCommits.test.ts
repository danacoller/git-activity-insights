import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Hoisted mocks so vi.mock factories can reference them.
 */
const getBotVerdictsMock = vi.hoisted(() => vi.fn(() => new Map<string, boolean>()));
const upsertBotVerdictsMock = vi.hoisted(() => vi.fn());
const updateCommitBotFlagsMock = vi.hoisted(() => vi.fn());
const listAllCommitsMock = vi.hoisted(() => vi.fn(() => []));
const extractBotLoginFromCommitMock = vi.hoisted(() => vi.fn(() => null as string | null));
const getGithubUserTypeMock = vi.hoisted(() => vi.fn(async () => "User" as const));
const runWithConcurrencyResultsMock = vi.hoisted(() =>
  vi.fn(async (items: readonly string[], _concurrency: number, fn: (item: string) => Promise<any>) => {
    const out: any[] = [];
    for (const item of items) {
      out.push(await fn(item));
    }
    return out;
  })
);
const nowIsoMock = vi.hoisted(() => vi.fn(() => "2024-01-01T00:00:00.000Z"));

vi.mock("../src/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("../src/utils/time", () => ({
  nowIso: nowIsoMock,
}));

vi.mock("../src/utils/concurrency", () => ({
  runWithConcurrencyResults: runWithConcurrencyResultsMock,
}));

vi.mock("../src/db/botVerdictsRepo", () => ({
  getBotVerdicts: getBotVerdictsMock,
  upsertBotVerdicts: upsertBotVerdictsMock,
}));

vi.mock("../src/github/getGithubUserType", () => ({
  getGithubUserType: getGithubUserTypeMock,
}));

vi.mock("../src/utils/botCandidates", () => ({
  extractBotLoginFromCommit: extractBotLoginFromCommitMock,
}));

vi.mock("../src/db", () => ({
  updateCommitBotFlags: updateCommitBotFlagsMock,
}));

vi.mock("../src/db/commitsQueries", () => ({
  listAllCommits: listAllCommitsMock,
  listNonBotCommits: vi.fn(() => []),
}));

// Import after mocks
import { logger } from "../src/logger";
import { processCommits } from "../src/pipeline/processCommits";
import type { CollectorConfig } from "../src/config";
import type { Db } from "../src/db";
import type { GitCommit } from "../src/types";

const infoMock = vi.mocked(logger.info);
const warnMock = vi.mocked(logger.warn);

const mkCfg = (overrides: Partial<CollectorConfig> = {}): CollectorConfig =>
  ({
    dataDir: "/data",
    reposDataDir: "/data",
    orgName: "wix",
    nMonths: 6,
    githubToken: "token",
    botVerifyConcurrency: 4,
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

beforeEach(() => {
  vi.clearAllMocks();
});

describe("processCommits", () => {
  it("returns empty result when no commits", async () => {
    const res = await processCommits(mkCfg(), {} as Db, []);
    expect(res).toEqual({
      commits: [],
      removed_bot_commits: 0,
      verified_bots: 0,
      verification_skipped: false,
    });
    expect(updateCommitBotFlagsMock).not.toHaveBeenCalled();
  });

  it("skips verification when githubToken is missing and writes flags with bot_login from extractor", async () => {
    const cfg = mkCfg({ githubToken: undefined });
    const commits = [mkCommit({ sha: "1" }), mkCommit({ sha: "2" })];
    extractBotLoginFromCommitMock.mockReturnValueOnce("github-actions[bot]").mockReturnValueOnce(null);

    const res = await processCommits(cfg, {} as Db, commits);

    expect(warnMock).toHaveBeenCalledWith("processCommits.botFilter.skip.no_token", {
      commits: commits.length,
    });

    expect(updateCommitBotFlagsMock).toHaveBeenCalledTimes(1);
    const [dbArg, updates] = updateCommitBotFlagsMock.mock.calls[0] as any;
    expect(dbArg).toBeDefined();
    expect(updates).toEqual([
      expect.objectContaining({
        repository: "repo-a",
        sha: "1",
        bot_login: "github-actions[bot]",
        is_bot: 0,
        processing_version: expect.any(String),
        processed_at: "2024-01-01T00:00:00.000Z",
      }),
      expect.objectContaining({
        repository: "repo-a",
        sha: "2",
        bot_login: null,
        is_bot: 0,
      }),
    ]);

    expect(res.verification_skipped).toBe(true);
    expect(res.removed_bot_commits).toBe(0);
  });

  it("skips verification when no candidates and writes null bot_login", async () => {
    const cfg = mkCfg();
    const commits = [mkCommit({ sha: "1" })];
    extractBotLoginFromCommitMock.mockReturnValue(null);

    const res = await processCommits(cfg, {} as Db, commits);

    expect(infoMock).toHaveBeenCalledWith("processCommits.botFilter.skip.no_candidates", {
      commits: commits.length,
    });

    expect(updateCommitBotFlagsMock).toHaveBeenCalledTimes(1);
    const [, updates] = updateCommitBotFlagsMock.mock.calls[0] as any;
    expect(updates).toEqual([
      expect.objectContaining({
        repository: "repo-a",
        sha: "1",
        bot_login: null,
        is_bot: 0,
        processed_at: "2024-01-01T00:00:00.000Z",
      }),
    ]);

    expect(res.commits).toEqual(commits);
    expect(res.removed_bot_commits).toBe(0);
    expect(res.verified_bots).toBe(0);
    expect(res.verification_skipped).toBe(false);
  });

  it("verifies unknown candidates and filters out verified bots", async () => {
    const cfg = mkCfg();
    const commits = [
      mkCommit({ sha: "1", author_email: "bot1@users.noreply.github.com" }),
      mkCommit({ sha: "2", author_email: "bot2@users.noreply.github.com" }),
      mkCommit({ sha: "3", author_email: "human@example.com" }),
    ];

    extractBotLoginFromCommitMock
      .mockReturnValueOnce("bot1[bot]")
      .mockReturnValueOnce("bot2[bot]")
      .mockReturnValueOnce(null);

    // Cached has bot1=true, bot2 missing
    getBotVerdictsMock.mockReturnValueOnce(new Map<string, boolean>([["bot1[bot]", true]]));

    // For toVerify = ["bot2[bot]"] pattern, our runWithConcurrencyResults mock will call getGithubUserType
    getGithubUserTypeMock.mockResolvedValueOnce("Bot");

    const res = await processCommits(cfg, {} as Db, commits);

    // upsertBotVerdicts should be called for newly verified bot2
    expect(upsertBotVerdictsMock).toHaveBeenCalledTimes(1);
    const [, newly] = upsertBotVerdictsMock.mock.calls[0] as any;
    expect(newly).toEqual([
      expect.objectContaining({ login: "bot2[bot]", isBot: true, checked_at: "2024-01-01T00:00:00.000Z" }),
    ]);

    // updateCommitBotFlags should be called with bot flags and filtered commits
    expect(updateCommitBotFlagsMock).toHaveBeenCalledTimes(1);
    const [, updates] = updateCommitBotFlagsMock.mock.calls[0] as any;

    const flagsBySha = Object.fromEntries(updates.map((u: any) => [u.sha, u.is_bot]));
    expect(flagsBySha).toEqual({
      "1": 1,
      "2": 1,
      "3": 0,
    });

    expect(res.removed_bot_commits).toBe(2);
    expect(res.verified_bots).toBe(2);
    expect(res.commits.map((c) => c.sha)).toEqual(["3"]);
  });
});
