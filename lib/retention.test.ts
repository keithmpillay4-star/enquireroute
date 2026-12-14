import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../db/client";
import { insertAiCall, insertEnquiry, listAiCalls, listEnquiries } from "../db/queries";
import { DEFAULT_RETENTION_DAYS, retentionDays, runRetention } from "./retention";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;
let dir: string;
let db: Db;
let close: () => void;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-ret-"));
  const o = openDb(join(dir, "t.db"));
  db = o.db;
  close = () => o.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

const add = (ageDays: number, status: "waiting" | "approved" = "waiting") =>
  insertEnquiry(db, { receivedAt: NOW - ageDays * DAY, sender: "a@example.com", subject: `age ${ageDays}`, body: "text", status });

describe("retentionDays", () => {
  it("defaults to 90", () => {
    expect(retentionDays({})).toBe(DEFAULT_RETENTION_DAYS);
    expect(retentionDays({ RETENTION_DAYS: "" })).toBe(90);
  });
  it("reads a whole number of days, and 0 or off to keep everything", () => {
    expect(retentionDays({ RETENTION_DAYS: "30" })).toBe(30);
    expect(retentionDays({ RETENTION_DAYS: " 365 " })).toBe(365);
    expect(retentionDays({ RETENTION_DAYS: "0" })).toBe(0);
    expect(retentionDays({ RETENTION_DAYS: "OFF" })).toBe(0);
  });
  it("falls back to the default for typos, never to 'delete everything'", () => {
    for (const bad of ["-5", "1.5", "ten", "30 days", "99999", "1e3", "NaN"]) {
      expect(retentionDays({ RETENTION_DAYS: bad }), bad).toBe(90);
    }
  });
});

describe("runRetention", () => {
  it("deletes only enquiries older than the cutoff, whatever their status", () => {
    add(100);
    add(91, "approved");
    const keep = add(89);
    add(1);
    expect(runRetention(db, 90, NOW)).toBe(2);
    const left = listEnquiries(db).map((e) => e.id).sort();
    expect(left).toHaveLength(2);
    expect(left).toContain(keep.id);
  });
  it("keeps the AI call log (it holds no enquiry text)", () => {
    const e = add(200);
    insertAiCall(db, { enquiryId: e.id, time: NOW - 200 * DAY, model: "mock", ok: true });
    runRetention(db, 90, NOW);
    expect(listEnquiries(db)).toHaveLength(0);
    expect(listAiCalls(db, 10)).toHaveLength(1);
  });
  it("does nothing for 0 days or a bad number", () => {
    add(1000);
    expect(runRetention(db, 0, NOW)).toBe(0);
    expect(runRetention(db, Number.NaN, NOW)).toBe(0);
    expect(runRetention(db, -3, NOW)).toBe(0);
    expect(listEnquiries(db)).toHaveLength(1);
  });
});
