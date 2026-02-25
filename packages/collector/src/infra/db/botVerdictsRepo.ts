import type { Db } from "./connection";

type BotVerdictRow = {
  login: string;
  is_bot: number;
};

/**
 * Read cached bot verdicts for the given GitHub logins.
 *
 * @param db - Open SQLite connection.
 * @param logins - Logins to check; comparison is case-insensitive.
 * @returns A map of `login.toLowerCase()` to `true` (bot) or `false` (non-bot).
 */
export function getBotVerdicts(db: Db, logins: string[]): Map<string, boolean> {
  const verdicts = new Map<string, boolean>();
  if (logins.length === 0) return verdicts;

  const placeholders = logins.map(() => "?").join(",");
  const stmt = db.prepare<unknown[], BotVerdictRow>(
    `SELECT login, is_bot FROM bot_verdicts WHERE login IN (${placeholders})`
  );

  const rows = stmt.all(...logins);
  for (const row of rows) {
    verdicts.set(row.login.toLowerCase(), row.is_bot === 1);
  }

  return verdicts;
}

type UpsertVerdict = {
  login: string;
  isBot: boolean;
  checked_at: string;
};

/**
 * Upsert bot verdicts into the `bot_verdicts` table.
 *
 * @param db - Open SQLite connection.
 * @param verdicts - Verdicts to persist, including login, boolean flag, and timestamp.
 *
 * @remarks
 * Side effects:
 * - Inserts or updates rows keyed by `login`, normalised to lowercase.
 */
export function upsertBotVerdicts(db: Db, verdicts: UpsertVerdict[]): void {
  if (verdicts.length === 0) return;

  const stmt = db.prepare(`
    INSERT INTO bot_verdicts (login, is_bot, checked_at)
    VALUES (@login, @is_bot, @checked_at)
    ON CONFLICT(login) DO UPDATE SET
      is_bot = excluded.is_bot,
      checked_at = excluded.checked_at
  `);

  const tx = db.transaction((rows: UpsertVerdict[]) => {
    for (const v of rows) {
      stmt.run({
        login: v.login.toLowerCase(),
        is_bot: v.isBot ? 1 : 0,
        checked_at: v.checked_at,
      });
    }
  });

  tx(verdicts);
}
