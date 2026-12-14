import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../db/client";
import { aiCallTotals, counts, listEnquiries } from "../db/queries";
import { fileSchema } from "../fixtures/schema";
import { seedCases, seedModeProblem } from "./seed-lib";

const root = join(__dirname, "..");
const cases = fileSchema.parse(JSON.parse(readFileSync(join(root, "fixtures", "enquiries.tuning.json"), "utf8"))).cases;
const businessMd = readFileSync(join(root, "business.md"), "utf8");

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-seed-"));
  const opened = openDb(join(dir, "t.db"));
  db = opened.db;
  close = () => opened.sqlite.close();
  migrate(db, { migrationsFolder: join(root, "drizzle") });
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

describe("seedCases", () => {
  it("triages every new row, and a second run inserts nothing", async () => {
    const first = await seedCases(db, cases, businessMd, 10_000_000);
    expect(first).toEqual({ inserted: cases.length, skipped: 0 });

    const rows = listEnquiries(db);
    expect(rows).toHaveLength(cases.length);
    for (const r of rows) {
      expect(r.status).toBe("waiting");
      expect(r.category).toBeTruthy();
      expect(r.urgency).toBeTruthy();
      expect(r.summary).toBeTruthy();
      expect(r.reasons).not.toContain("Triage did not finish");
      if (r.category === "spam") expect(r.draft).toBeNull();
      else expect(r.draft).toBeTruthy();
    }
    // Some rows are flagged for a person, and the flag comes with reasons.
    const flagged = rows.filter((r) => r.needsPerson);
    expect(flagged.length).toBeGreaterThan(0);
    for (const r of flagged) expect(r.reasons.length).toBeGreaterThan(0);
    // One mock ai_calls row each.
    expect(aiCallTotals(db)).toMatchObject({ calls: cases.length, failed: 0 });
    // Oldest first, one minute apart.
    const times = rows.map((r) => r.receivedAt).sort((a, b) => a - b);
    expect(times[1] - times[0]).toBe(60_000);

    const second = await seedCases(db, cases, businessMd, 20_000_000);
    expect(second).toEqual({ inserted: 0, skipped: cases.length });
    expect(listEnquiries(db)).toHaveLength(cases.length);
    expect(aiCallTotals(db).calls).toBe(cases.length);
    expect(counts(db).waiting).toBe(cases.length);
  });
});

describe("seedModeProblem", () => {
  it("allows mock and unset, refuses real and anything else", () => {
    expect(seedModeProblem({})).toBeNull();
    expect(seedModeProblem({ AI_MODE: "mock" })).toBeNull();
    expect(seedModeProblem({ AI_MODE: " MOCK " })).toBeNull();
    expect(seedModeProblem({ AI_MODE: "real" })).toMatch(/spend money/);
    expect(seedModeProblem({ AI_MODE: "Real", ANTHROPIC_API_KEY: "k" })).toMatch(/refused/);
    expect(seedModeProblem({ AI_MODE: "banana" })).toMatch(/refused/);
  });
});
