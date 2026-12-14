/**
 * Export enquiries from the command line.
 *
 *   npm run export -- --format csv                  metadata only, to the screen
 *   npm run export -- --format json --out all.json  metadata only, to a file
 *   npm run export -- --format csv --include-text --out all.csv
 *
 * Metadata means ids, dates, status, category, urgency and review time. --include-text adds the
 * sender, subject, body, draft, final reply and reject reason: that is a copy of customer data
 * outside the app, so treat the file like the database and delete it when done. Uses DB_PATH.
 * The AI call log is not exported.
 */
import { writeFileSync } from "node:fs";
import { openDb } from "../db/client";
import { listEnquiries } from "../db/queries";
import { toCsv, toJson } from "../lib/export";
import { loadEnvLocal } from "../lib/load-env";

loadEnvLocal();
const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const format = arg("--format");
const out = arg("--out");
const includeText = args.includes("--include-text");
if (format !== "csv" && format !== "json") {
  console.error("Usage: npm run export -- --format csv|json [--out file] [--include-text]");
  process.exit(1);
}
const { db, sqlite } = openDb(process.env.DB_PATH ?? "./enquireroute.db");
const rows = listEnquiries(db);
sqlite.close();
const text = format === "csv" ? toCsv(rows, includeText) : toJson(rows, includeText);
if (out) {
  writeFileSync(out, text, { mode: 0o600 });
  console.error(`Wrote ${rows.length} enquiries to ${out}${includeText ? " (includes customer text: handle with care)" : ""}.`);
} else {
  process.stdout.write(text);
}
