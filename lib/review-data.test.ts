import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getConfig } from "../config";
import { openDb, type Db } from "../db/client";
import { insertEnquiry } from "../db/queries";
import { formatReceived, loadReviewData } from "./review-data";
import { processEnquiry } from "./triage-service";

const root = join(__dirname, "..");
const businessMd = readFileSync(join(root, "business.md"), "utf8");
const fixtures = JSON.parse(readFileSync(join(root, "fixtures", "enquiries.tuning.json"), "utf8")) as {
  cases: { sender: string; subject: string; body: string }[];
};

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-review-"));
  const opened = openDb(join(dir, "t.db"));
  db = opened.db;
  close = () => opened.sqlite.close();
  migrate(db, { migrationsFolder: join(root, "drizzle") });
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

describe("loadReviewData", () => {
  it("is empty on a fresh db", () => {
    const d = loadReviewData(db);
    expect(d.rows).toEqual([]);
    expect(d.counts).toEqual({ waiting: 0, approved: 0, edited: 0, rejected: 0, failed: 0 });
  });

  it("counts match the rows after seeding and a mock triage run, newest first", async () => {
    const deps = { db, businessMd, config: getConfig({ AI_MODE: "mock" }) };
    const first = fixtures.cases.slice(0, 5);
    for (const c of first) await processEnquiry(deps, c);
    // Seeded but not triaged: stays waiting with no category.
    const seeded = fixtures.cases.slice(5, 8);
    seeded.forEach((c, i) => insertEnquiry(db, { sender: c.sender, subject: c.subject, body: c.body, receivedAt: 1_000 + i }));

    const { counts, rows } = loadReviewData(db);
    expect(rows).toHaveLength(8);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    expect(total).toBe(rows.length);
    for (const status of Object.keys(counts) as (keyof typeof counts)[]) {
      expect(counts[status]).toBe(rows.filter((r) => r.status === status).length);
    }
    const times = rows.map((r) => r.receivedAt);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });
});

describe("formatReceived", () => {
  it("uses Africa/Johannesburg (UTC+2) regardless of host timezone", () => {
    expect(formatReceived(Date.UTC(2026, 0, 15, 22, 30))).toBe("16 Jan 2026, 00:30");
  });
});

describe("no raw HTML rendering", () => {
  it("never uses dangerouslySetInnerHTML in app/ or components/", () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(tsx?|jsx?|mdx?)$/.test(name) && !name.endsWith(".test.ts") && readFileSync(p, "utf8").includes("dangerouslySetInnerHTML")) hits.push(p);
      }
    };
    walk(join(root, "app"));
    walk(join(root, "components"));
    expect(hits).toEqual([]);
  });
});
