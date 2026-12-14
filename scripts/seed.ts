/**
 * Loads the TUNING fixture set into the database as waiting enquiries, each one run
 * through the real triage pipeline in MOCK mode (free, offline). The rows therefore have
 * a category, urgency, draft, "needs a person" flag and reasons, and every row adds one
 * mock row to the AI call log.
 *
 * Refuses to run with AI_MODE=real: seeding must never spend money.
 * Runs the migrations first, so it works on a fresh clone. Safe to re-run:
 * a case whose sender and subject already exist is skipped.
 * Expected labels are not stored in the database; only sender, subject and body
 * are used, and received_at is spaced one minute apart.
 *
 * Usage: npm run seed   (uses DB_PATH, default ./enquireroute.db; reads .env.local)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { getDb } from "../db/client";
import { fileSchema } from "../fixtures/schema";
import { loadEnvLocal } from "../lib/load-env";
import { seedCases, seedModeProblem } from "./seed-lib";

const root = join(__dirname, "..");

async function main(): Promise<number> {
  loadEnvLocal();
  const problem = seedModeProblem(process.env);
  if (problem) {
    console.error(problem);
    return 1;
  }

  const fixture = fileSchema.parse(
    JSON.parse(readFileSync(join(root, "fixtures", "enquiries.tuning.json"), "utf8")),
  );
  const businessMd = readFileSync(join(root, "business.md"), "utf8");

  const db = getDb();
  migrate(db, { migrationsFolder: join(root, "drizzle") });

  const { inserted, skipped } = await seedCases(db, fixture.cases, businessMd);
  console.log(`Seed (${fixture.set} set, mock triage): inserted ${inserted}, skipped ${skipped} already present.`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : "Seed failed");
    process.exit(1);
  },
);
