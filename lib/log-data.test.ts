import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getConfig } from "../config";
import { openDb, type Db } from "../db/client";
import { deleteAllEnquiries, insertAiCall } from "../db/queries";
import { loadLogData } from "./log-data";
import { processEnquiry } from "./triage-service";

const root = join(__dirname, "..");
const businessMd = readFileSync(join(root, "business.md"), "utf8");
const cfg = getConfig({ AI_MODE: "mock" });

let dir: string;
let db: Db;
let sqlite: ReturnType<typeof openDb>["sqlite"];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-log-"));
  const opened = openDb(join(dir, "t.db"));
  db = opened.db;
  sqlite = opened.sqlite;
  migrate(db, { migrationsFolder: join(root, "drizzle") });
});
afterEach(() => {
  sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (n: number, extra: Partial<Parameters<typeof insertAiCall>[1]> = {}) =>
  insertAiCall(db, { time: n, model: "m", inputTokens: 100, outputTokens: 10, ms: 5, ok: true, ...extra });

describe("loadLogData", () => {
  it("is empty on a fresh db", () => {
    const d = loadLogData(db, cfg);
    expect(d.rows).toEqual([]);
    expect(d.summary).toEqual({ calls: 0, failed: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 });
  });

  it("shows the newest 20 but summarises all rows, with cost from config prices", () => {
    for (let i = 1; i <= 25; i++) call(i, i === 3 ? { ok: false, errorCode: "timeout", inputTokens: null, outputTokens: null } : {});
    const d = loadLogData(db, { priceInPerMTok: 1, priceOutPerMTok: 2 });
    expect(d.rows).toHaveLength(20);
    expect(d.rows.map((r) => r.time)).toEqual(Array.from({ length: 20 }, (_, i) => 25 - i));
    expect(d.summary.calls).toBe(25);
    expect(d.summary.failed).toBe(1);
    expect(d.summary.inputTokens).toBe(2400);
    expect(d.summary.outputTokens).toBe(240);
    expect(d.summary.estimatedCostUsd).toBeCloseTo((2400 * 1 + 240 * 2) / 1e6, 10);
  });

  it("mock rows cost zero and a deleted enquiry leaves a null link", async () => {
    await processEnquiry({ db, businessMd, config: cfg }, { sender: "a@b.co", subject: "s", body: "hello" });
    expect(loadLogData(db, cfg).rows[0].enquiryId).not.toBeNull();
    expect(loadLogData(db, cfg).summary.estimatedCostUsd).toBe(0);
    deleteAllEnquiries(db);
    const d = loadLogData(db, cfg);
    expect(d.rows[0].enquiryId).toBeNull();
    expect(d.summary.calls).toBe(1);
  });

  it("never contains enquiry text", async () => {
    const secret = "ZEBRA-QUOKKA-7731-distinctive-body";
    await processEnquiry({ db, businessMd, config: cfg }, { sender: "a@b.co", subject: "Subject line", body: `Please help. ${secret}` });
    expect(sqlite.prepare("SELECT * FROM enquiries").all().length).toBe(1);
    expect(JSON.stringify(loadLogData(db, cfg))).not.toContain(secret);
    expect(JSON.stringify(sqlite.prepare("SELECT * FROM ai_calls").all())).not.toContain(secret);
    expect(sqlite.prepare("SELECT * FROM ai_calls").all().length).toBe(1);
  });
});
