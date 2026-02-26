import { afterEach, describe, expect, it, vi } from "vitest";

import { logger } from "../src/logger";
import { loadGithubToken } from "../src/config/secrets";

vi.mock("../src/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

const infoMock = vi.mocked(logger.info);
const warnMock = vi.mocked(logger.warn);

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.GITHUB_TOKEN;
});

describe("loadGithubToken", () => {
  it("returns undefined and logs a warning when token is missing", () => {
    delete process.env.GITHUB_TOKEN;

    const token = loadGithubToken();

    expect(token).toBeUndefined();
    expect(warnMock).toHaveBeenCalledWith("github.auth.missing_token_running_unauthenticated");
  });

  it("trims token, logs info, and returns it when present", () => {
    process.env.GITHUB_TOKEN = "  secret-token  ";

    const token = loadGithubToken();

    expect(token).toBe("secret-token");
    expect(infoMock).toHaveBeenCalledWith("github.auth.token_present", {
      tokenSource: "env",
      tokenLength: "secret-token".length,
    });
  });
});

