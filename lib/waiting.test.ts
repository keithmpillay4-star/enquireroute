import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../db/client";
import { insertEnquiry, updateTriage } from "../db/queries";
import { buildWaitingReport, handleWaitingRequest, targetHours } from "./waiting";

const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;
const SECRET = "s".repeat(40);
let dir: string;
let db: Db;
let close: () => void;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-wait-"));
  const o = openDb(join(dir, "t.db"));
  db = o.db;
  close = () => o.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

function add(hoursAgo: number, category: string | null, needsPerson: boolean, status: "waiting" | "approved" = "waiting") {
  const e = insertEnquiry(db, {
    receivedAt: NOW - hoursAgo * HOUR,
    sender: "private.person@example.com",
    subject: "SECRET SUBJECT",
    body: "SECRET BODY TEXT",
    status,
  });
  updateTriage(db, e.id, { category, urgency: "normal", summary: "SECRET SUMMARY", draft: "SECRET DRAFT", needsPerson, reasons: ["SECRET REASON"] });
  return e.id;
}

const call = (headers: Record<string, string> = {}, query = "") =>
  handleWaitingRequest(new Request(`http://127.0.0.1:3000/api/waiting${query}`, { headers }), () => db, NOW, { DESK_SECRET: SECRET });

describe("waiting report", () => {
  it("counts only waiting enquiries, with overdue, needs-person and categories", async () => {
    add(30, "pricing", true);
    add(2, "general", false);
    add(50, null, true);
    add(100, "booking", false, "approved");
    const res = call({ "x-desk-secret": SECRET });
    expect(res.status).toBe(200);
    const r = await res.json();
    expect(r).toMatchObject({ waiting: 3, needs_person: 2, overdue: 2, target_hours: 24, oldest_age_minutes: 50 * 60 });
    expect(r.by_category).toEqual({ pricing: 1, general: 1, unsorted: 1 });
    expect(r.items.map((i: { age_minutes: number }) => i.age_minutes)).toEqual([3000, 1800, 120]);
  });
  it("overdue=1 returns only overdue items but keeps the totals", async () => {
    add(30, "pricing", true);
    add(2, "general", false);
    const r = await call({ "x-desk-secret": SECRET }, "?overdue=1").json();
    expect(r.items).toHaveLength(1);
    expect(r.waiting).toBe(2);
  });
  it("carries metadata only: no sender, subject, body, summary, draft or reasons", async () => {
    add(30, "pricing", true);
    const text = await call({ "x-desk-secret": SECRET }).text();
    for (const leak of ["private.person", "SECRET", "example.com"]) expect(text).not.toContain(leak);
  });
  it("needs the shared secret, and a wrong or missing one gets 401", async () => {
    expect(call().status).toBe(401);
    expect(call({ "x-desk-secret": "wrong" }).status).toBe(401);
    const bad = handleWaitingRequest(new Request("http://x/api/waiting", { headers: { "x-desk-secret": "change-me" } }), () => db, NOW, { DESK_SECRET: "change-me" });
    expect(bad.status).toBe(401);
  });
  it("handles an empty list", async () => {
    const r = await call({ "x-desk-secret": SECRET }).json();
    expect(r).toMatchObject({ waiting: 0, overdue: 0, oldest_age_minutes: null, items: [] });
  });
  it("reads REPLY_TARGET_HOURS, ignoring junk", () => {
    expect(targetHours({ REPLY_TARGET_HOURS: "48" })).toBe(48);
    for (const bad of ["", "0", "-1", "abc", "1000", "2.5"]) expect(targetHours({ REPLY_TARGET_HOURS: bad }), bad).toBe(24);
    expect(buildWaitingReport([], NOW, 24).items).toEqual([]);
  });
});
