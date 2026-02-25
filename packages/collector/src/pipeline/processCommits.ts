import type { CollectorConfig } from "../config";
import type { Db } from "../db";
import type { CommitEnrichmentPatch, GitCommit } from "../types";
import { logger } from "../logger";
import { runWithConcurrencyResults } from "../utils/concurrency";
import { extractBotLoginFromCommit } from "../utils/botCandidates";
import { getBotVerdicts, upsertBotVerdicts } from "../db/botVerdictsRepo";
import { listAllCommits } from "../db/commitsQueries";
import { getGithubUserType } from "../github/getGithubUserType";
import { updateCommitBotFlags } from "../db";
import { nowIso } from "../utils/time";

export type ProcessCommitsResult = {
  commits: GitCommit[];
  removed_bot_commits: number;
  verified_bots: number;
  verification_skipped: boolean;
};

const DEFAULT_VERIFY_CONCURRENCY = 8;
const PROCESSING_VERSION = "bot-v1";

type CommitProjection = {
  commit: GitCommit;
  candidate: string | null; // extracted bot login like "dependabot[bot]" (lowercased), or null
};

function sampleArray<T>(arr: readonly T[], max: number): { sample: T[]; truncated: boolean } {
  if (arr.length <= max) return { sample: [...arr], truncated: false };
  return { sample: arr.slice(0, max), truncated: true };
}

/**
 * Enrich commits with bot metadata and filter out commits that belong to verified bots.
 *
 * @param cfg - Collector configuration, including GitHub token and optional `botVerifyConcurrency`.
 * @param db - Open SQLite connection used for reading/writing bot verdicts and commit flags.
 * @param commits - Raw commits (typically just inserted into `commits`) to be evaluated.
 * @returns A summary of the processed commits, including the filtered list and counters.
 *
 * @remarks
 * Side effects:
 * - Reads from and writes to the `bot_verdicts` table for login-level decisions.
 * - Updates `commits` rows via `updateCommitBotFlags` with `bot_login`, `is_bot`, `processing_version`, `processed_at`.
 * - Makes outbound HTTP calls to the GitHub Users API when verification is enabled.
 *
 * Behaviour:
 * - When `cfg.githubToken` is missing, no external verification is performed and **no commits are removed**.
 * - When verification is enabled, only commits whose candidate login resolves to a `"Bot"` user type are dropped.
 */
export async function processCommits(
  cfg: CollectorConfig,
  db: Db,
  commits: GitCommit[]
): Promise<ProcessCommitsResult> {
  // When extraction already persisted, caller may pass []; load from DB.
  if (commits.length === 0) {
    const rows = listAllCommits(db);
    commits = rows.map((r) => ({
      repository: r.repository,
      sha: r.sha,
      author_name: r.author_name,
      author_email: r.author_email,
      author_date: r.author_date,
      commit_message: r.commit_message,
      ingested_at: r.ingested_at ?? nowIso(),
    }));
  }
  if (commits.length === 0) {
    return {
      commits: [],
      removed_bot_commits: 0,
      verified_bots: 0,
      verification_skipped: false,
    };
  }

  if (!cfg.githubToken) {
    logger.warn("processCommits.botFilter.skip.no_token", { commits: commits.length });

    const processedAt = nowIso();
    const updates: CommitEnrichmentPatch[] = commits.map((c) => ({
      repository: c.repository,
      sha: c.sha,
      bot_login: extractBotLoginFromCommit(c),
      is_bot: 0,
      processing_version: PROCESSING_VERSION,
      processed_at: processedAt,
    }));

    updateCommitBotFlags(db, updates);

    return {
      commits,
      removed_bot_commits: 0,
      verified_bots: 0,
      verification_skipped: true,
    };
  }

  // One pass: extract once per commit
  const projections: CommitProjection[] = new Array(commits.length);
  const candidates = new Set<string>();

  for (let i = 0; i < commits.length; i++) {
    const commit = commits[i]!;
    const candidate = extractBotLoginFromCommit(commit); // already normalized in util
    projections[i] = { commit, candidate };
    if (candidate) candidates.add(candidate);
  }

  if (candidates.size === 0) {
    logger.info("processCommits.botFilter.skip.no_candidates", { commits: commits.length });

    const processedAt = nowIso();
    const updates: CommitEnrichmentPatch[] = commits.map((c) => ({
      repository: c.repository,
      sha: c.sha,
      bot_login: null,
      is_bot: 0,
      processing_version: PROCESSING_VERSION,
      processed_at: processedAt,
    }));

    updateCommitBotFlags(db, updates);

    return {
      commits,
      removed_bot_commits: 0,
      verified_bots: 0,
      verification_skipped: false,
    };
  }

  const candidateList = [...candidates].sort();

  // Cache lookup
  const cached = getBotVerdicts(db, candidateList); // Map<login, boolean>
  const toVerify = candidateList.filter((login) => !cached.has(login));

  const { sample, truncated } = sampleArray(candidateList, 20);

  logger.info("processCommits.botFilter.candidates", {
    commits: commits.length,
    candidates: candidateList.length,
    cached: cached.size,
    toVerify: toVerify.length,
    candidates_sample: sample,
    candidates_sample_truncated: truncated,
  });

  // Verify unknown candidates (MAP stage, deterministic)
  const concurrency = Math.max(1, cfg.botVerifyConcurrency ?? DEFAULT_VERIFY_CONCURRENCY);

  type VerificationResult = { login: string; isBot: boolean };

  const checkedAt = nowIso();

  const verificationResults: VerificationResult[] = await runWithConcurrencyResults(
    toVerify,
    concurrency,
    async (login) => {
      try {
        const type = await getGithubUserType(cfg.githubToken!, login);
        return { login, isBot: type === "Bot" };
      } catch {
        // On error, treat as non-bot for this run to preserve behavior.
        return { login, isBot: false };
      }
    }
  );

  const newlyVerified = verificationResults.map((r) => ({
    login: r.login,
    isBot: r.isBot,
    checked_at: checkedAt,
  }));

  if (newlyVerified.length > 0) {
    upsertBotVerdicts(db, newlyVerified);
  }

  // Build final verified-bot set from cached + newly verified
  const verifiedBots = new Set<string>();
  for (const [login, isBot] of cached.entries()) {
    if (isBot) verifiedBots.add(login.toLowerCase());
  }
  for (const v of newlyVerified) {
    if (v.isBot) verifiedBots.add(v.login.toLowerCase());
  }

  // 5) Persist per-commit bot flags to DB + filter commits for the next stage
  const processedAt = nowIso();
  const updates: CommitEnrichmentPatch[] = [];
  const out: GitCommit[] = [];
  let removed = 0;

  for (const p of projections) {
    const candidate = p.candidate;
    const isBot = candidate ? verifiedBots.has(candidate) : false;

    updates.push({
      repository: p.commit.repository,
      sha: p.commit.sha,
      bot_login: candidate,
      is_bot: isBot ? 1 : 0,
      processing_version: PROCESSING_VERSION,
      processed_at: processedAt,
    });

    if (isBot) {
      removed += 1;
      continue;
    }

    out.push(p.commit);
  }

  updateCommitBotFlags(db, updates);

  logger.info("processCommits.botFilter.done", {
    commits_in: commits.length,
    commits_out: out.length,
    removed_bot_commits: removed,
    verified_bots: verifiedBots.size,
    updated_rows: updates.length,
  });

  return {
    commits: out,
    removed_bot_commits: removed,
    verified_bots: verifiedBots.size,
    verification_skipped: false,
  };
}
