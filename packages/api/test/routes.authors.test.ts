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
      canonical_author   TEXT NOT NULL,
      commit_count       INTEGER NOT NULL,
      active_days        INTEGER,
      repo_count         INTEGER,
      PRIMARY KEY (month, canonical_author)
    );
  `);
}

describe("API routes: /api/authors", () => {
  const originalDataDir = process.env.DATA_DIR;

  afterEach(() => {
    if (originalDataDir !== undefined) {
      process.env.DATA_DIR = originalDataDir;
    } else {
      delete process.env.DATA_DIR;
    }
  });

  it("GET /api/authors returns { authors: string[] } with canonical emails", async () => {
    const tmp = makeTempDir();
    const dataDir = tmp;
    fs.mkdirSync(path.join(dataDir, "db"), { recursive: true });

    const dbPath = path.join(dataDir, "db", "app.sqlite");
    const db = new Database(dbPath);
    initSchema(db);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-01", "jane@example.com", 3);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-02", "john@example.com", 1);

    db.close();

    process.env.DATA_DIR = dataDir;

    const server = createServer();
    await server.ready();

    const res = await server.inject({
      method: "GET",
      url: "/api/authors",
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload) as {
      data: { authors: string[] };
      meta: { total: number };
    };
    expect(Array.isArray(body.data.authors)).toBe(true);
    expect(body.data.authors).toContain("jane@example.com");
    expect(body.data.authors).toContain("john@example.com");

    await server.close();
  });

  it("GET /api/authors deduplicates authors across months", async () => {
    const tmp = makeTempDir();
    const dataDir = tmp;
    fs.mkdirSync(path.join(dataDir, "db"), { recursive: true });

    const dbPath = path.join(dataDir, "db", "app.sqlite");
    const db = new Database(dbPath);
    initSchema(db);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-01", "alice@example.com", 5);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-02", "alice@example.com", 3);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-01", "bob@example.com", 2);

    db.close();

    process.env.DATA_DIR = dataDir;

    const server = createServer();
    await server.ready();

    const res = await server.inject({
      method: "GET",
      url: "/api/authors",
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload) as {
      data: { authors: string[] };
      meta: { total: number };
    };
    expect(body.data.authors).toHaveLength(2);
    expect(body.data.authors).toContain("alice@example.com");
    expect(body.data.authors).toContain("bob@example.com");

    await server.close();
  });

  it("GET /api/authors returns sorted output (ASC)", async () => {
    const tmp = makeTempDir();
    const dataDir = tmp;
    fs.mkdirSync(path.join(dataDir, "db"), { recursive: true });

    const dbPath = path.join(dataDir, "db", "app.sqlite");
    const db = new Database(dbPath);
    initSchema(db);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-01", "zoe@example.com", 1);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-01", "alice@example.com", 1);

    db.prepare(
      `INSERT INTO monthly_author_stats (month, canonical_author, commit_count) VALUES (?, ?, ?)`
    ).run("2026-01", "bob@example.com", 1);

    db.close();

    process.env.DATA_DIR = dataDir;

    const server = createServer();
    await server.ready();

    const res = await server.inject({
      method: "GET",
      url: "/api/authors",
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload) as {
      data: { authors: string[] };
      meta: { total: number };
    };
    expect(body.data.authors).toEqual([
      "alice@example.com",
      "bob@example.com",
      "zoe@example.com",
    ]);

    await server.close();
  });

  it("GET /api/authors returns [] when table is empty", async () => {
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

    const res = await server.inject({
      method: "GET",
      url: "/api/authors",
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload) as {
      data: { authors: string[] };
      meta: { total: number };
    };
    expect(body.data.authors).toEqual([]);

    await server.close();
  });
});

