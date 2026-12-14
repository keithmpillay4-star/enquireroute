import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../db/client";
import { getEnquiry, insertEnquiry, listEnquiries, updateTriage } from "../db/queries";
import { BULK_SPAM_REASON, looksLikeComplaint, pendingSpam, rejectAllSpam } from "./spam";

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-spam-"));
  const o = openDb(join(dir, "t.db"));
  db = o.db;
  close = () => o.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

function add(category: string, needsPerson: boolean) {
  const e = insertEnquiry(db, { receivedAt: 1000, sender: "a@example.com", subject: "s", body: "b" });
  updateTriage(db, e.id, { category, urgency: "normal", summary: "x", draft: null, needsPerson, reasons: [] });
  return e.id;
}

describe("looksLikeComplaint", () => {
  it("catches complaint wording and ignores ordinary spam", () => {
    expect(looksLikeComplaint("Refund now", "")).toBe(true);
    expect(looksLikeComplaint("hi", "This is unacceptable and I will report you")).toBe(true);
    expect(looksLikeComplaint("WIN A PRIZE", "Click here to claim your reward")).toBe(false);
  });
});

describe("bulk spam reject", () => {
  it("only picks waiting spam that nothing flagged", () => {
    const plain = add("spam", false);
    add("spam", true); // flagged: must be left for a person
    add("pricing", false);
    expect(pendingSpam(listEnquiries(db)).map((r) => r.id)).toEqual([plain]);
  });
  it("rejects those rows, records the reason, and leaves the rest alone", () => {
    const a = add("spam", false);
    const b = add("spam", false);
    const flagged = add("spam", true);
    const other = add("general", false);
    expect(rejectAllSpam(db, 5000)).toBe(2);
    for (const id of [a, b]) expect(getEnquiry(db, id)).toMatchObject({ status: "rejected", rejectReason: BULK_SPAM_REASON });
    expect(getEnquiry(db, flagged)?.status).toBe("waiting");
    expect(getEnquiry(db, other)?.status).toBe("waiting");
  });
  it("does nothing when there is no spam, and a second run does nothing", () => {
    expect(rejectAllSpam(db)).toBe(0);
    add("spam", false);
    expect(rejectAllSpam(db)).toBe(1);
    expect(rejectAllSpam(db)).toBe(0);
  });
});
