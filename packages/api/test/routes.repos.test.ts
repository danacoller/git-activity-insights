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

describe("API routes: /api/repos", () => {
  const originalDataDir = process.env.DATA_DIR;

  afterEach(() => {
    if (originalDataDir !== undefined) {
      process.env.DATA_DIR = originalDataDir;
    } else {
      delete process.env.DATA_DIR;
    }
  });

  it("GET /api/repos returns distinct repo names when repos table exists", async () => {
    const tmp = makeTempDir();
    const dataDir = tmp;
    fs.mkdirSync(path.join(dataDir, "db"), { recursive: true });

    const dbPath = path.join(dataDir, "db", "app.sqlite");
    const db = new Database(dbPath);
    initSchema(db);

    db.prepare(`INSERT INTO repos (name) VALUES (?)`).run("repo-a");
    db.prepare(`INSERT INTO repos (name) VALUES (?)`).run("repo-b");
    db.prepare(`INSERT INTO repos (name) VALUES (?)`).run("repo-a");

    db.close();

    process.env.DATA_DIR = dataDir;

    const server = createServer();
    await server.ready();

    const res = await server.inject({ method: "GET", url: "/api/repos" });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload) as {
      meta: { total: number };
      data: { repos: string[] };
    };

    expect(body.meta.total).toBe(2);
    expect(body.data.repos).toEqual(["repo-a", "repo-b"]);

    await server.close();
  });

  it("GET /api/repos returns 501 when repos table is missing", async () => {
    const tmp = makeTempDir();
    const dataDir = tmp;
    fs.mkdirSync(path.join(dataDir, "db"), { recursive: true });

    const dbPath = path.join(dataDir, "db", "app.sqlite");
    const db = new Database(dbPath);
    db.exec(`
      CREATE TABLE IF NOT EXISTS monthly_author_stats (
        month             TEXT NOT NULL,
        canonical_author  TEXT NOT NULL,
        commit_count      INTEGER NOT NULL,
        active_days       INTEGER,
        repo_count        INTEGER,
        PRIMARY KEY (month, canonical_author)
      );
    `);
    db.close();

    process.env.DATA_DIR = dataDir;

    const server = createServer();
    await server.ready();

    const res = await server.inject({ method: "GET", url: "/api/repos" });

    expect(res.statusCode).toBe(501);
    const body = JSON.parse(res.payload) as {
      error: { code: string; message: string };
    };

    expect(body.error.code).toBe("NOT_IMPLEMENTED");

    await server.close();
  });
});

