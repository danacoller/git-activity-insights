import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ensureDataDirs, getDbDir, getDbPath, getReposDir } from "../src/paths";

let tmpRoot: string | null = null;

afterEach(() => {
  if (tmpRoot && fs.existsSync(tmpRoot)) {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
  tmpRoot = null;
});

describe("paths helpers", () => {
  it("builds db dir and path under data dir", () => {
    const base = "/tmp/data";
    expect(getDbDir(base)).toBe(path.join(base, "db"));
    expect(getDbPath(base)).toBe(path.join(base, "db", "app.sqlite"));
  });

  it("builds repos dir under data dir", () => {
    const base = "/tmp/collector";
    expect(getReposDir(base)).toBe(path.join(base, "repos"));
  });

  it("ensureDataDirs creates both db and repos directories", () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "collector-paths-"));
    const dbDataDir = path.join(tmpRoot, "db-root");
    const reposDataDir = path.join(tmpRoot, "repos-root");

    ensureDataDirs(dbDataDir, reposDataDir);

    expect(fs.existsSync(getDbDir(dbDataDir))).toBe(true);
    expect(fs.existsSync(getReposDir(reposDataDir))).toBe(true);
  });
});

