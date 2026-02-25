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

describe("API routes: /api/commits", () => {
  const originalDataDir = process.env.DATA_DIR;

  afterEach(() => {
    if (originalDataDir !== undefined) {
      process.env.DATA_DIR = originalDataDir;
    } else {
      delete process.env.DATA_DIR;
    }
  });

  it("GET /api/commits returns aggregated rows within range and optional author filter", async () => {
    const tmp = makeTempDir();
    const dataDir = tmp;
    fs.mkdirSync(path.join(dataDir, "db"), { recursive: true });

    const dbPath = path.join(dataDir, "db", "app.sqlite");
    const db = new Database(dbPath);
    initSchema(db);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-01", "alice@example.com", 2);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-02", "alice@example.com", 3);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-01", "bob@example.com", 5);

    db.close();

    process.env.DATA_DIR = dataDir;

    const server = createServer();
    await server.ready();

    const res = await server.inject({
      method: "GET",
      url: "/api/commits",
      query: { from: "2026-01", to: "2026-12", author: "alice@example.com" },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload) as {
      meta: { from: string; to: string; author?: string; rows: number };
      data: { month: string; canonical_author: string; commit_count: number }[];
    };

    expect(body.meta).toMatchObject({
      from: "2026-01",
      to: "2026-12",
      author: "alice@example.com",
    });
    expect(body.data).toHaveLength(2);
    expect(body.data.map((r) => r.canonical_author)).toEqual([
      "alice@example.com",
      "alice@example.com",
    ]);

    await server.close();
  });

  it("GET /api/commits validates query params and returns 400 on invalid range", async () => {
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

    const badFormat = await server.inject({
      method: "GET",
      url: "/api/commits",
      query: { from: "2026-13", to: "2026-01" },
    });
    expect(badFormat.statusCode).toBe(400);

    const badRange = await server.inject({
      method: "GET",
      url: "/api/commits",
      query: { from: "2026-02", to: "2026-01" },
    });
    expect(badRange.statusCode).toBe(400);

    await server.close();
  });
});

