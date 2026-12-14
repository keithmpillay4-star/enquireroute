/**
 * Checks quotes on the invented emails in fixtures/quote-wording.json: patterns alone (free) and,
 * with AI_MODE=real, the whole pipeline (costs money). Creates no Gmail drafts. The scratch database
 * is left in the system temp folder.
 *   npx tsx scripts/quote-eval.ts
 *   AI_MODE=real npx tsx --env-file=.env.local scripts/quote-eval.ts
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { estimateCostUsd } from "../ai/client";
import { getConfig } from "../config";
import { openDb } from "../db/client";
import { getEnquiry } from "../db/queries";
import { aiCalls } from "../db/schema";
import { caseView } from "../lib/cases";
import { extractDetails } from "../lib/details";
import { loadProfile, splitBusinessFile } from "../lib/profile";
import { parsePriceList, quoteFor } from "../lib/quote";
import { enquiryBodySchema, processEnquiry } from "../lib/triage-service";

const MAX_USD = 0.5;
type Case = { total: number | null; body: string; subject?: string };

async function main() {
  // "fresh" as an argument checks the second set.
  const set = process.argv[2] === "fresh" ? "fresh" : "cases";
  const cases = (JSON.parse(readFileSync("fixtures/quote-wording.json", "utf8")) as Record<string, Case[]>)[set];
  const facts = splitBusinessFile(readFileSync("business.md", "utf8")).facts;
  const profile = loadProfile();
  const list = parsePriceList(facts);
  const config = getConfig();
  const { db, sqlite } = openDb(join(mkdtempSync(join(tmpdir(), "quote-eval-")), "eval.db"));
  migrate(db, { migrationsFolder: "drizzle" });
  const spent = () => db.select().from(aiCalls).all().reduce((s, c) => s + estimateCostUsd(c.inputTokens ?? 0, c.outputTokens ?? 0, config), 0);

  const tally = { patterns: { right: 0, asked: 0, wrong: 0 }, full: { right: 0, asked: 0, wrong: 0 } };
  const grade = (t: keyof typeof tally, want: number | null, got: number | null) => {
    // "asked" is the safe miss: a price was possible but the app asked or left it to the owner.
    const g = got === want ? "right" : got === null ? "asked" : "wrong";
    tally[t][g]++;
    return g;
  };
  for (const [i, c] of cases.entries()) {
    const subject = c.subject ?? "Enquiry";
    const q = quoteFor(list, extractDetails(subject, c.body, list.items, Date.now(), profile.quote.holdWords), profile.quote);
    const p = grade("patterns", c.total, q.ok ? q.cents / 100 : null);
    let line = `${String(i + 1).padStart(2)} want ${c.total ?? "-"} | patterns ${q.ok ? q.cents / 100 : "-"} ${p}`;
    if (config.mode === "real") {
      if (spent() > MAX_USD) throw new Error("spend limit reached");
      const out = await processEnquiry(
        { db, businessMd: facts, profile, config, notify: async () => ({ ok: true }), research: async () => false },
        enquiryBodySchema.parse({ sender: `c${i}@example.com`, subject, body: c.body }),
      );
      const row = getEnquiry(db, out.id)!;
      const view = caseView(db, row.caseId, facts, profile);
      // Only a price offered to the owner as the suggested reply counts.
      const got = row.proposalKind === "reply" && view?.quote.ok ? view.quote.cents / 100 : null;
      line += ` | with AI ${got ?? "-"} ${grade("full", c.total, got)} (${row.category})`;
      const hold = view?.case.details.hold;
      if (hold) line += ` hold: ${hold.slice(0, 60)}`;
    }
    console.log(line);
  }
  console.log("patterns only:", JSON.stringify(tally.patterns));
  if (config.mode === "real") {
    const calls = db.select().from(aiCalls).all();
    console.log("with AI:", JSON.stringify(tally.full));
    console.log(`model=${config.model} calls=${calls.length} failed=${calls.filter((x) => !x.ok).length} cost=$${spent().toFixed(4)}`);
  }
  sqlite.close();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : "failed");
  process.exit(1);
});
