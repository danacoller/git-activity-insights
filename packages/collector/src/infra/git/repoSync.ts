import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

import { git, gitOutput } from "./gitRunner";
import type { RepoInfo } from "../../types";

export type RepoSyncConfig = {
  cloneDir: string;
  githubToken: string;
  shallow?: boolean; // default false
};

export type RepoSyncAction = "cloned" | "updated" | "up_to_date";

export type RepoSyncResult = {
  action: RepoSyncAction;
  before: string | null;
  after: string | null;
};

/**
 * Sync exactly one repo to match origin/<defaultBranch> deterministically.
 * - If repo does not exist locally: clone + checkout/reset
 * - If repo exists: fetch + checkout/reset
 *
 * NOTE: Caller MUST ensure repo.defaultBranch is non-null before calling.
 */
export async function syncRepo(
  repo: RepoInfo,
  repoPath: string,
  cfg: RepoSyncConfig
): Promise<RepoSyncResult> {
  const gitDir = path.join(repoPath, ".git");
  const isRepo = await pathExists(gitDir);

  if (!isRepo) {
    await cloneRepo(repo, repoPath, cfg);
    const after = await safeHead(repoPath);
    return { action: "cloned", before: null, after };
  }

  const before = await safeHead(repoPath);
  await fetchAndResetRepo(repo, repoPath, cfg);
  const after = await safeHead(repoPath);

  if (before && after && before !== after) {
    return { action: "updated", before, after };
  }

  return { action: "up_to_date", before, after };
}

/**
 * Stable repo directory naming (sanitize to filesystem-safe).
 * Caller should pass a unique repoKey (prefer owner/name or fullName).
 */
export function repoDir(baseDir: string, repoKey: string): string {
  const safe = repoKey.replace(/[^\w.-]+/g, "-");
  return path.join(baseDir, safe);
}

// ------------------
// Internals
// ------------------

async function cloneRepo(repo: RepoInfo, repoPath: string, cfg: RepoSyncConfig): Promise<void> {
  const shallowArgs = cfg.shallow ? ["--depth", "50"] : [];
  // Clone target must be relative to cwd (cloneDir) so git creates repo at cloneDir/<name>, not nested.
  const cloneTarget = path.relative(cfg.cloneDir, repoPath) || path.basename(repoPath);

  await git(
    [
      "clone",
      "--no-tags",
      "--no-single-branch",
      ...shallowArgs,
      "--origin",
      "origin",
      "--",
      repo.cloneUrl,
      cloneTarget,
    ],
    { cwd: cfg.cloneDir, auth: { githubToken: cfg.githubToken } }
  );

  await checkoutAndReset(repo, repoPath);
}

async function fetchAndResetRepo(repo: RepoInfo, repoPath: string, cfg: RepoSyncConfig): Promise<void> {
  const shallowArgs = cfg.shallow ? ["--depth", "50"] : [];

  await git(
    [
      "-C",
      repoPath,
      "fetch",
      "--prune",
      "--prune-tags",
      "--update-head-ok",
      ...shallowArgs,
      "origin",
      repo.defaultBranch!, // caller guarantees not null
    ],
    { auth: { githubToken: cfg.githubToken } }
  );

  await checkoutAndReset(repo, repoPath);
}

/**
 * Robust checkout:
 * - checkout -B <branch> origin/<branch> ensures local branch exists + points to remote
 * - reset --hard ensures worktree matches remote exactly
 */
async function checkoutAndReset(repo: RepoInfo, repoPath: string): Promise<void> {
  const branch = repo.defaultBranch!; // caller guarantees not null
  await git(["-C", repoPath, "checkout", "-B", branch, `origin/${branch}`]);
  await git(["-C", repoPath, "reset", "--hard", `origin/${branch}`]);
}

async function safeHead(repoPath: string): Promise<string | null> {
  try {
    const out = await gitOutput(["-C", repoPath, "rev-parse", "HEAD"]);
    const sha = out.trim();
    return sha || null;
  } catch {
    return null;
  }
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fsp.access(p, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}
