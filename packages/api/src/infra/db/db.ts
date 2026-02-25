import Database from "better-sqlite3";
import path from "node:path";

export type Db = Database.Database;

/**
 * Open the Git Activity Insights SQLite database from a data directory.
 *
 * @param dataDir - Base directory that contains the `db/app.sqlite` file.
 * @returns A `better-sqlite3` database instance.
 */
export function openDb(dataDir: string): Db {
  const dbPath = path.join(dataDir, "db", "app.sqlite");
  return new Database(dbPath);
}

