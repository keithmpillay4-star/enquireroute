/**
 * Delete enquiries older than N days, once, from the command line (for cron or a one-off clean-up).
 *
 *   npm run purge -- --days 30
 *
 * Uses DB_PATH like the app. Prints only a count. The app also does this by itself every few hours
 * using RETENTION_DAYS (default 90); this is for when you want it sooner.
 */
import { openDb } from "../db/client";
import { loadEnvLocal } from "../lib/load-env";
import { runRetention } from "../lib/retention";

loadEnvLocal();
const i = process.argv.indexOf("--days");
const days = i >= 0 ? Number(process.argv[i + 1]) : Number.NaN;
if (!Number.isInteger(days) || days < 1 || days > 3650) {
  console.error("Usage: npm run purge -- --days <1 to 3650>");
  process.exit(1);
}
const { db, sqlite } = openDb(process.env.DB_PATH ?? "./enquireroute.db");
const n = runRetention(db, days, Date.now());
sqlite.close();
console.log(`Deleted ${n} enquiries older than ${days} days.`);
