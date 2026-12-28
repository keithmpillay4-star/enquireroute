import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../db/client";
import { decide, deleteAllEnquiries, deleteEnquiry, insertEnquiry } from "../db/queries";
import type { NewEnquiry } from "../db/schema";
import { autoSummary, isPaused, isUnlocked, markWrong, restartCount, setCategory, setPaused, trackRecord, upperBound } from "./auto-record";
import { AUTO_DECIDER } from "./deciders";

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-record-"));
  const o = openDb(join(dir, "t.db"));
  db = o.db;
  close = () => o.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

const add = (over: Partial<NewEnquiry> = {}) =>
  insertEnquiry(db, { receivedAt: 1, sender: "a@example.com", subject: "s", body: "b", draft: "Draft", category: "opening_hours", autoHeld: [], autoBasis: "B", ...over });
const rec = () => trackRecord(db, "opening_hours", "B");

describe("shadow mode counts what a person did", () => {
  it("unchanged, wording only, wrong and rejected are told apart, and an edit is wrong unless the person says otherwise", () => {
    decide(db, add().id, { action: "approve" }, { by: "alex", now: 10 });
    decide(db, add().id, { action: "edit", finalReply: " Draft " }, { by: "alex", now: 10 });
    decide(db, add().id, { action: "edit", finalReply: "Draft!", wordingOnly: true }, { by: "alex", now: 10 });
    decide(db, add().id, { action: "edit", finalReply: "Other" }, { by: "alex", now: 10 });
    decide(db, add().id, { action: "reject", reason: "no" }, { by: "alex", now: 10 });
    expect(rec()).toEqual({ unchanged: 2, wording: 1, wrong: 1, rejected: 1, automatic: 0, right: 3, checked: 5 });
  });

  it("counts nothing that was held, never assessed, or not decided by a named person", () => {
    decide(db, add({ autoHeld: ["x"] }).id, { action: "approve" }, { by: "alex" });
    decide(db, add({ autoHeld: null }).id, { action: "approve" }, { by: "alex" });
    decide(db, add().id, { action: "approve" }, { by: null });
    decide(db, add().id, { action: "approve" }, { by: AUTO_DECIDER });
    expect(rec().checked).toBe(0);
  });

  it("deleting an enquiry neither hides a wrong reply nor loses a right one", () => {
    const bad = add();
    decide(db, bad.id, { action: "reject", reason: "no" }, { by: "alex", now: 10 });
    deleteEnquiry(db, bad.id);
    decide(db, add().id, { action: "approve" }, { by: "alex", now: 10 });
    deleteAllEnquiries(db);
    expect(rec()).toMatchObject({ rejected: 1, unchanged: 1 });
  });

  it("a reply marked wrong later counts as wrong, even after the count was started again", () => {
    const e = add();
    expect(markWrong(db, e.id, { by: "alex" }).ok).toBe(false); // nothing went out yet
    decide(db, e.id, { action: "approve" }, { by: "alex", now: 10 });
    expect(rec()).toMatchObject({ right: 1, wrong: 0 });
    restartCount(db, "opening_hours", { by: "alex", now: 20 });
    expect(rec().checked).toBe(0);
    markWrong(db, e.id, { by: "alex", now: 30 });
    expect(rec()).toMatchObject({ right: 0, wrong: 1 });
    expect(markWrong(db, 999, { by: "alex" }).ok).toBe(false);
  });
});

describe("what the sample supports", () => {
  it("the bound is the exact 95% one, near 3 in N", () => {
    expect(upperBound(0)).toBe(1);
    expect(upperBound(100)).toBeCloseTo(0.0295, 4);
    expect(upperBound(300)).toBeCloseTo(0.00994, 4);
  });

  it("unlocks at the sample size with none wrong, and at nothing less", () => {
    const r = (right: number, wrong = 0, rejected = 0) => isUnlocked({ unchanged: right, wording: 0, wrong, rejected, automatic: 500, right, checked: right + wrong + rejected }, { minSample: 100 });
    expect([r(100), r(99), r(500, 1), r(500, 0, 1)]).toEqual([true, false, false, false]);
  });
});

describe("the switches", () => {
  it("need a signed-in person, and are off until someone uses them", () => {
    expect(isPaused(db)).toBe(false);
    for (const r of [setPaused(db, true, { by: null }), setCategory(db, "opening_hours", false, { by: null, basis: "B" }), restartCount(db, "opening_hours", { by: null })]) expect(r.ok).toBe(false);
    expect(autoSummary(db)).toBeNull();
    expect(setPaused(db, true, { by: "alex" }).ok).toBe(true);
    expect(isPaused(db)).toBe(true);
  });

  it("switching on is refused with AUTO_SEND off, a locked record or a category that is not allowed; switching off always works", () => {
    expect(setCategory(db, "opening_hours", true, { by: "alex", basis: "B", env: {} })).toMatchObject({ ok: false });
    for (const c of ["pricing", "pause", "__proto__", null]) expect(setCategory(db, c, true, { by: "alex", basis: "B", env: {} }).ok).toBe(false);
    expect(restartCount(db, "pause", { by: "alex" }).ok).toBe(false);
    expect(setCategory(db, "opening_hours", false, { by: "alex", basis: "B", env: {} }).ok).toBe(true);
  });
});
