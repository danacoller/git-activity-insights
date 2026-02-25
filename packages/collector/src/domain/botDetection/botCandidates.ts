import type { GitCommit } from "../../types";

/**
 * Conservative weak patterns, used only when the identity looks GitHub-noreply-derived.
 * (Avoids false positives like "robotics@company.com", "botanical@...", etc.)
 */
const WEAK_BOT_LOGIN_PATTERNS: RegExp[] = [/^bot[-_]/i, /[-_]bot$/i];

/** Known bots that might not always end with [bot] in historical data. */
const KNOWN_BOT_LOGINS = new Set<string>([
  "semantic-release-bot",
  "release-please",
  "release-please[bot]",
]);

function isGithubNoReplyEmail(email: string): boolean {
  const e = (email ?? "").toLowerCase();
  return e.endsWith("@users.noreply.github.com") || e.endsWith("@noreply.github.com");
}

/**
 * Normalize anything (email local-part / author name) into a GitHub-login-like token.
 *
 * Examples:
 * - "41898282+github-actions[bot]" -> "github-actions[bot]"
 * - "USERNAME@users.noreply.github.com" -> "username"
 */
export function normalizeGithubIdentityToLogin(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (!s) return "";

  // If it's an email, take the local-part
  const localPart = s.includes("@") ? s.split("@")[0]! : s;

  // Strip common wrappers if present
  const unwrapped = localPart.replace(/^<|>$/g, "").replace(/^"|"$/g, "").trim();

  // Handle numeric prefix in noreply local-parts: "<id>+<login>"
  const m = unwrapped.match(/^\d+\+(.+)$/);
  return (m?.[1] ?? unwrapped).trim();
}

/**
 * Extract a canonical bot login candidate from a commit.
 * Returns:
 * - string: best-effort bot login
 * - null: not a bot (or cannot confidently infer)
 *
 * NOTE: This is a pure heuristic function. It does NOT call GitHub.
 *       Authoritative verification is done later via getGithubUserType + caching.
 */
export function extractBotLoginFromCommit(commit: GitCommit): string | null {
  const email = commit.author_email ?? "";
  const emailLocal = email.split("@")[0] ?? "";
  const candidateFromEmail = normalizeGithubIdentityToLogin(emailLocal);
  const candidateFromName = normalizeGithubIdentityToLogin(commit.author_name ?? "");

  // Prefer email-derived candidate; fallback to name-derived
  const candidate = candidateFromEmail || candidateFromName;
  if (!candidate) return null;

  // 1) Strongest heuristic: explicit "[bot]" suffix
  if (/\[bot\]$/i.test(candidate)) return candidate;

  // 2) Known bot logins
  if (KNOWN_BOT_LOGINS.has(candidate)) return candidate;

  // 3) Conservative weak heuristics only when identity likely came from GitHub noreply
  if (isGithubNoReplyEmail(email)) {
    for (const re of WEAK_BOT_LOGIN_PATTERNS) {
      if (re.test(candidate)) return candidate;
    }
  }

  // Otherwise, not confidently a bot
  return null;
}
