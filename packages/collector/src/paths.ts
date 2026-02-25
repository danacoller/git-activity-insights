import fs from "node:fs";
import path from "node:path";

export function getDbDir(dataDir: string): string {
  return path.join(dataDir, "db");
}

export function getDbPath(dataDir: string): string {
  return path.join(getDbDir(dataDir), "app.sqlite");
}

export function getReposDir(dataDir: string): string {
  return path.join(dataDir, "repos");
}

export function ensureDataDirs(dbDataDir: string, reposDataDir: string): void {
  fs.mkdirSync(getDbDir(dbDataDir), { recursive: true });
  fs.mkdirSync(getReposDir(reposDataDir), { recursive: true });
}

