import { logger } from "../logger";

export function loadGithubToken(): string | undefined {
  const raw = process.env.GITHUB_TOKEN?.trim();

  if (!raw || raw.length === 0) {
    logger.warn("github.auth.missing_token_running_unauthenticated");
    return undefined;
  }

  logger.info("github.auth.token_present", {
    tokenSource: "env",
    tokenLength: raw.length,
  });

  return raw;
}
