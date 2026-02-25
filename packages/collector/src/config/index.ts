export type CollectorConfig = {
  /**
   * Shared data directory used for the SQLite DB.
   * This must be mounted for BOTH api and collector so they see the same db file.
   *
   * Example (inside containers): /data
   */
  dataDir: string;

  /**
   * Collector-only data directory used for cloning Git repos.
   * This SHOULD NOT be shared with the api container.
   *
   * Example (inside collector container): /collector-data
   */
  reposDataDir: string;

  orgName: string;
  nMonths?: number;
  githubToken?: string;
  aggregateConcurrency?: number; // optional knob for aggregation concurrency
  aggregateChunkSize?: number; // optional knob for aggregation chunk size
  botVerifyConcurrency?: number; // optional knob for GitHub bot verification
};

export type RedactedCollectorConfigLog = {
  dataDir: string;
  reposDataDir: string;
  orgName: string;
  nMonths: number;
  githubTokenProvided: boolean;
};

function parsePositiveInt(value: string | undefined, fallback: number, name: string): number {
  if (!value || value.trim() === "") return fallback;

  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`${name} must be a positive integer, got: "${value}"`);
  }
  return n;
}

import { loadGithubToken } from "./secrets";

export function loadConfig(): CollectorConfig {
  const dataDir = process.env.DATA_DIR?.trim() || "/data";
  const reposDataDir = process.env.COLLECTOR_DATA_DIR?.trim() || dataDir;
  const orgName = process.env.ORG_NAME?.trim() || "wix";
  const nMonths = parsePositiveInt(process.env.N_MONTHS, 6, "N_MONTHS");
  const botVerifyConcurrency = parsePositiveInt(
    process.env.BOT_VERIFY_CONCURRENCY,
    8,
    "BOT_VERIFY_CONCURRENCY"
  );

  const githubToken = loadGithubToken();

  return { dataDir, reposDataDir, orgName, nMonths, githubToken, botVerifyConcurrency };
}

export function redactConfigForLogs(cfg: CollectorConfig): RedactedCollectorConfigLog {
  return {
    dataDir: cfg.dataDir,
    reposDataDir: cfg.reposDataDir,
    orgName: cfg.orgName,
    nMonths: cfg.nMonths ?? 6,
    githubTokenProvided: Boolean(cfg.githubToken),
  };
}
