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
  botVerifyConcurrency?: number; // optional knob for GitHub bot verification
};

export type RedactedCollectorConfigLog = {
  dataDir: string;
  reposDataDir: string;
  orgName: string;
  nMonths: number;
  githubTokenProvided: boolean;
};

import fs from "node:fs";
import path from "node:path";

import { loadGithubToken } from "./secrets";

function parsePositiveInt(value: string | undefined, fallback: number, name: string): number {
  if (!value || value.trim() === "") return fallback;

  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`${name} must be a positive integer, got: "${value}"`);
  }
  return n;
}

/**
 * Finds the monorepo root by walking up from the collector package until we find
 * a directory with package.json that has "workspaces". Used so that relative
 * DATA_DIR / COLLECTOR_DATA_DIR resolve to the repo root, not cwd.
 */
function getRepoRoot(): string {
  let dir = __dirname;
  for (;;) {
    const pkgPath = path.join(dir, "package.json");
    try {
      const raw = fs.readFileSync(pkgPath, "utf8");
      const pkg = JSON.parse(raw) as { workspaces?: string[] };
      if (Array.isArray(pkg.workspaces) && pkg.workspaces.length > 0) {
        return dir;
      }
    } catch {
      // no package.json or not valid
    }
    const parent = path.dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

/** Resolve data dir: if absolute use as-is; otherwise resolve relative to repo root. */
function resolveDataDir(value: string, repoRoot: string): string {
  const trimmed = value.trim();
  if (path.isAbsolute(trimmed)) return trimmed;
  return path.join(repoRoot, trimmed);
}

export function loadConfig(): CollectorConfig {
  const repoRoot = getRepoRoot();

  const dataDirRaw = process.env.DATA_DIR?.trim() || "data";
  const dataDir = resolveDataDir(dataDirRaw, repoRoot);

  const reposDataDirRaw = process.env.COLLECTOR_DATA_DIR?.trim() || "collector-data";
  const reposDataDir = resolveDataDir(reposDataDirRaw, repoRoot);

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
