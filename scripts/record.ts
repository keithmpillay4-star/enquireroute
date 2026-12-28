/**
 * Record the real model's answers for the tuning fixtures into ai/recorded.json, for demo mode.
 *
 *   EVAL_CONFIRM_COST=yes npm run record
 *
 * Costs money (roughly $0.01 for 12 enquiries at the default prices, an estimate). Needs ANTHROPIC_API_KEY.
 * Only invented fixture text is sent. The hold-out set is never recorded, so it stays unseen.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { triage } from "../ai/client";
import { recordingKey } from "../ai/replay";
import { getConfig } from "../config";
import { openDb } from "../db/client";
import { fileSchema } from "../fixtures/schema";
import { loadEnvLocal } from "../lib/load-env";
import { loadProfile } from "../lib/profile";

const root = join(__dirname, "..");

async function main() {
  loadEnvLocal();
  if (process.env.EVAL_CONFIRM_COST !== "yes") throw new Error("Refusing: this costs money. Set EVAL_CONFIRM_COST=yes to confirm.");
  const config = getConfig({ ...process.env, AI_MODE: "real" });
  const fixtures = fileSchema.parse(JSON.parse(readFileSync(join(root, "fixtures", "enquiries.tuning.json"), "utf8")));
  const dir = mkdtempSync(join(tmpdir(), "enquireroute-record-"));
  const { db, sqlite } = openDb(join(dir, "record.db"));
  migrate(db, { migrationsFolder: join(root, "drizzle") });

  const answers: { id: string; key: string; result: unknown }[] = [];
  let cost = 0;
  let model = config.model;
  try {
    for (const c of fixtures.cases) {
      const out = await triage({ sender: c.sender, subject: c.subject, body: c.body }, { db, config });
      if (!out.ok) throw new Error(`${c.id} failed (${out.error_code}); nothing was written.`);
      cost += out.usage.costUsd;
      model = out.model;
      answers.push({ id: c.id, key: recordingKey(c), result: out.result });
      console.log(`${c.id} recorded`);
    }
  } finally {
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  }
  const file = { business: loadProfile().name, model, recordedAt: new Date().toISOString().slice(0, 10), answers };
  writeFileSync(join(root, "ai", "recorded.json"), JSON.stringify(file, null, 2) + "\n");
  console.log(`Wrote ${answers.length} answers to ai/recorded.json (model ${model}, about $${cost.toFixed(5)}).`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "Recording failed.");
  process.exit(1);
});
