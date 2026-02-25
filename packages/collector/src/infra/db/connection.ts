import Database from "better-sqlite3";
import { getDbPath } from "../../paths";
import type { CollectorConfig } from "../../config";

export type Db = Database.Database;

/**
 * Open a SQLite database connection for the collector.
 *
 * @param arg - Either an absolute path to the DB file or a `CollectorConfig` whose `dataDir` is used.
 * @returns A `better-sqlite3` database instance.
 */
export function openDb(arg: string | CollectorConfig): Db {
  const dbPath = typeof arg === "string" ? arg : getDbPath(arg.dataDir);
  return new Database(dbPath);
}

/**
 * Close an open SQLite database connection.
 *
 * @param db - Database instance returned by `openDb`.
 */
export function closeDb(db: Db): void {
  db.close();
}
