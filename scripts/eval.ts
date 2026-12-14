/**
 * Eval runner. Runs each fixture case through processEnquiry (the same function the
 * /api/triage endpoint uses) on a fresh temporary database, scores it, and writes a
 * results file under results/.
 *
 * Usage: npm run eval -- --set tuning|holdout --mode mock|real [--dry-run] [--i-am-done-tuning]
 * Defaults: tuning, mock. Real mode costs money and needs EVAL_CONFIRM_COST=yes and
 * ANTHROPIC_API_KEY in the environment. The repo database is never touched.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { estimateCostUsd } from "../ai/client";
import { loadEnvLocal } from "../lib/load-env";
import { getConfig } from "../config";
import { openDb } from "../db/client";
import { aiCalls, enquiries } from "../db/schema";
import { fileSchema } from "../fixtures/schema";
import { processEnquiry } from "../lib/triage-service";
import {
  buildResultsFilename,
  checkRealModeGate,
  estimateRealCost,
  renderResults,
  summarise,
  type CaseRecord,
  type EvalMode,
  type EvalSet,
} from "./eval-lib";

const root = join(__dirname, "..");

function parseArgs(argv: string[]) {
  let set: EvalSet = "tuning";
  let mode: EvalMode = "mock";
  let dryRun = false;
  let iAmDoneTuning = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--set") {
      const v = argv[++i];
      if (v !== "tuning" && v !== "holdout") throw new Error("--set must be tuning or holdout");
      set = v;
    } else if (a === "--mode") {
      const v = argv[++i];
      if (v !== "mock" && v !== "real") throw new Error("--mode must be mock or real");
      mode = v;
    } else if (a === "--dry-run") dryRun = true;
    else if (a === "--i-am-done-tuning") iAmDoneTuning = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return { set, mode, dryRun, iAmDoneTuning };
}

async function main() {
  loadEnvLocal();
  const args = parseArgs(process.argv.slice(2));
  // A mock score must measure the keyword fallback, never replayed real-model answers.
  if (args.mode === "mock") process.env.MOCK_REPLAY = "0";
  const fixture = fileSchema.parse(
    JSON.parse(readFileSync(join(root, "fixtures", `enquiries.${args.set}.json`), "utf8")),
  );
  const businessMd = readFileSync(join(root, "business.md"), "utf8");
  // A placeholder key lets a dry run print prices without a real key; the gate below checks the real env.
  const config = getConfig({
    ...process.env,
    AI_MODE: args.mode,
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || (args.mode === "real" ? "unset" : undefined),
  });

  if (args.mode === "real") {
    const est = estimateRealCost(fixture.cases.length, businessMd.length, config);
    console.log(`Real mode: ${est.cases} cases with ${config.model}`);
    console.log(
      `Rough estimate: ${est.inLow}-${est.inHigh} input and ${est.outLow}-${est.outHigh} output tokens per case, ` +
        `about $${est.lowUsd.toFixed(4)} to $${est.highUsd.toFixed(4)} in total ` +
        `(prices $${config.priceInPerMTok}/$${config.priceOutPerMTok} per million tokens in/out).`,
    );
    const gate = checkRealModeGate({ ...args, env: process.env });
    if (!gate.allow) {
      console.log(gate.message);
      process.exit(gate.exitCode);
    }
    if (args.set === "holdout") {
      console.warn("WARNING: the hold-out set should be run ONCE, after tuning is finished. Record the result as it is.");
    }
  }

  const dir = mkdtempSync(join(tmpdir(), "enquireroute-eval-"));
  const { db, sqlite } = openDb(join(dir, "eval.db"));
  const records: CaseRecord[] = [];
  try {
    migrate(db, { migrationsFolder: join(root, "drizzle") });
    for (const c of fixture.cases) {
      const res = await runCase(c);
      records.push(res);
    }
  } finally {
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  }

  async function runCase(c: (typeof fixture.cases)[number]): Promise<CaseRecord> {
    const out = await processEnquiry(
      { db, businessMd, config, notify: async () => ({ ok: true, skipped: true }), research: async () => false },
      { sender: c.sender, subject: c.subject, body: c.body },
    );
    const row = db.select().from(enquiries).where(eq(enquiries.id, out.id)).get();
    const call = db.select().from(aiCalls).where(eq(aiCalls.enquiryId, out.id)).get();
    const inTok = call?.inputTokens ?? 0;
    const outTok = call?.outputTokens ?? 0;
    return {
      id: c.id,
      note: c.note,
      expectedCategory: c.expected_category,
      expectedNeedsPerson: c.expected_needs_person,
      actualCategory: out.category,
      actualNeedsPerson: out.needs_person,
      status: row?.status ?? out.status,
      reasons: (row?.reasons ?? []).map((r) => r.slice(0, 100)),
      inputTokens: inTok,
      outputTokens: outTok,
      ms: call?.ms ?? 0,
      costUsd: estimateCostUsd(inTok, outTok, config),
      callOk: call?.ok ?? false,
    };
  }

  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const model = args.mode === "mock" ? "mock" : config.model;
  const resultsDir = join(root, "results");
  const name = buildResultsFilename(date, model, args.set, (n) => existsSync(join(resultsDir, n)));
  // flag "wx" refuses to overwrite even if two runs race.
  writeFileSync(join(resultsDir, name), renderResults({ date, mode: args.mode, model, set: args.set }, records), { flag: "wx" });

  const s = summarise(records);
  console.log(`\nEval (${args.set}, ${args.mode}): N = ${s.n} (small, indicative only)`);
  console.log(`Category: ${s.categoryCorrect}/${s.n}   needs_person: ${s.needsPersonCorrect}/${s.n}   failed calls: ${s.failedCalls}`);
  console.log(`Tokens: ${s.inputTokens} in / ${s.outputTokens} out   cost: $${s.costUsd.toFixed(5)}`);
  for (const r of records) {
    if (r.reasons.length) console.log(`  ${r.id}: ${r.reasons.join(" | ")}`);
  }
  console.log(`Wrote results/${name}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "eval failed");
  process.exit(1);
});
