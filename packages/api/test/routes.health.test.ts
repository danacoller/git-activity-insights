import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

import { createServer } from "../src/server";

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "git-activity-insights-"));
}

function initSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS monthly_author_stats (
      month             TEXT NOT NULL,
      canonical_author  TEXT NOT NULL,
      commit_count      INTEGER NOT NULL,
      active_days       INTEGER,
      repo_count        INTEGER,
      PRIMARY KEY (month, canonical_author)
    );

    CREATE TABLE IF NOT EXISTS repos (
      name TEXT NOT NULL
    );
  `);
}

describe("API routes: /health", () => {
  const originalDataDir = process.env.DATA_DIR;

  afterEach(() => {
    if (originalDataDir !== undefined) {
      process.env.DATA_DIR = originalDataDir;
    } else {
      delete process.env.DATA_DIR;
    }
  });

  it("GET /health returns ok: true", async () => {
    const tmp = makeTempDir();
    const dataDir = tmp;
    fs.mkdirSync(path.join(dataDir, "db"), { recursive: true });
    const dbPath = path.join(dataDir, "db", "app.sqlite");
    const db = new Database(dbPath);
    initSchema(db);
    db.close();

    process.env.DATA_DIR = dataDir;

    const server = createServer();
    await server.ready();

    const res = await server.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload) as { ok: boolean };
    expect(body.ok).toBe(true);

    await server.close();
  });
});

