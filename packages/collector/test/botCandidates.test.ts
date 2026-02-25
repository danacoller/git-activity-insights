import { describe, expect, it } from "vitest";

import { normalizeGithubIdentityToLogin, extractBotLoginFromCommit } from "../src/utils/botCandidates";
import type { GitCommit } from "../src/types";

const mkCommit = (overrides: Partial<GitCommit> = {}): GitCommit =>
  ({
    repository: "repo-a",
    sha: "sha",
    author_name: "Some Bot",
    author_email: "bot@example.com",
    author_date: "2024-01-01T10:00:00Z",
    commit_message: "msg",
    ingested_at: "2024-01-01T10:01:00Z",
    ...overrides,
  }) as GitCommit;

describe("normalizeGithubIdentityToLogin", () => {
  it("strips numeric prefix from noreply local-part", () => {
    expect(normalizeGithubIdentityToLogin("41898282+github-actions[bot]")).toBe("github-actions[bot]");
  });

  it("takes local-part from email and lowercases", () => {
    expect(normalizeGithubIdentityToLogin("UserName@users.noreply.github.com")).toBe("username");
  });

  it("strips angle brackets and quotes", () => {
    expect(normalizeGithubIdentityToLogin("<\"41898282+GitHub-Actions[bot]\">"))
      .toBe("github-actions[bot]");
  });

  it("returns empty string for blank input", () => {
    expect(normalizeGithubIdentityToLogin("   ")).toBe("");
  });
});

describe("extractBotLoginFromCommit", () => {
  it("returns login when author email has numeric+login[bot] noreply", () => {
    const c = mkCommit({ author_email: "41898282+github-actions[bot]@users.noreply.github.com" });
    expect(extractBotLoginFromCommit(c)).toBe("github-actions[bot]");
  });

  it("returns login when author email has login[bot] noreply without numeric prefix", () => {
    const c = mkCommit({ author_email: "github-actions[bot]@users.noreply.github.com" });
    expect(extractBotLoginFromCommit(c)).toBe("github-actions[bot]");
  });

  it("returns known bot login even without [bot] suffix", () => {
    const c = mkCommit({ author_email: "semantic-release-bot@users.noreply.github.com" });
    expect(extractBotLoginFromCommit(c)).toBe("semantic-release-bot");
  });

  it("uses weak pattern only for noreply emails", () => {
    const c1 = mkCommit({ author_email: "bot-foo@users.noreply.github.com" });
    const c2 = mkCommit({ author_email: "foo-bot@users.noreply.github.com" });
    const c3 = mkCommit({ author_email: "robotics@company.com" });

    expect(extractBotLoginFromCommit(c1)).toBe("bot-foo");
    expect(extractBotLoginFromCommit(c2)).toBe("foo-bot");
    expect(extractBotLoginFromCommit(c3)).toBeNull();
  });

  it("falls back to author_name when email local-part is empty", () => {
    const c = mkCommit({ author_email: "@users.noreply.github.com", author_name: "MyBot[bot]" });
    expect(extractBotLoginFromCommit(c)).toBe("mybot[bot]");
  });

  it("returns null when no bot-like identity is present", () => {
    const c = mkCommit({
      author_email: "alice@example.com",
      author_name: "Alice",
      commit_message: "Regular commit",
    });
    expect(extractBotLoginFromCommit(c)).toBeNull();
  });
});
