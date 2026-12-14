import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema>;

/** Open a database at `path` with WAL and foreign keys on. Used by tests too. */
export function openDb(path: string): { db: Db; sqlite: Database.Database } {
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  // Overwrite deleted content with zeros so deleted enquiry text does not linger in the file.
  sqlite.pragma("secure_delete = ON");
  return { db: drizzle(sqlite, { schema }), sqlite };
}

let cached: { db: Db; sqlite: Database.Database } | undefined;

/** Lazy singleton for the app. Path comes from DB_PATH, default ./enquireroute.db. */
export function getDb(): Db {
  cached ??= openDb(process.env.DB_PATH ?? "./enquireroute.db");
  return cached.db;
}

/** Close the singleton connection (if open) so the next getDb() reopens. Tests use it so Windows can delete temp dirs. */
export function closeDb(): void {
  cached?.sqlite.close();
  cached = undefined;
}
