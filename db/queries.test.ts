import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { getTableColumns } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "./client";
import {
  counts,
  decide,
  deleteAllEnquiries,
  deleteEnquiry,
  getEnquiry,
  insertAiCall,
  insertEnquiry,
  listAiCalls,
  listEnquiries,
  updateTriage,
} from "./queries";
import { aiCalls, enquiries } from "./schema";

let dir: string;
let db: Db;
let close: () => void;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-test-"));
  const opened = openDb(join(dir, "test.db"));
  db = opened.db;
  close = () => opened.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
});

afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

function add(n = 1, extra: Partial<Parameters<typeof insertEnquiry>[1]> = {}) {
  return insertEnquiry(db, {
    receivedAt: 1_000_000 + n * 1000,
    sender: `a${n}@example.com`,
    subject: `Subject ${n}`,
    body: `Body ${n}`,
    draft: `Draft ${n}`,
    reasons: ["r1"],
    ...extra,
  });
}

describe("queries", () => {
  it("inserts and lists newest first, with defaults", () => {
    const a = add(1);
    const b = add(2, { needsPerson: true });
    expect(a.status).toBe("waiting");
    expect(a.needsPerson).toBe(false);
    expect(b.reasons).toEqual(["r1"]);
    expect(listEnquiries(db).map((e) => e.id)).toEqual([b.id, a.id]);
    expect(getEnquiry(db, a.id)?.subject).toBe("Subject 1");
    expect(getEnquiry(db, 999)).toBeUndefined();
  });

  it("counts every status, zero when empty", () => {
    expect(counts(db)).toEqual({ waiting: 0, approved: 0, edited: 0, rejected: 0, failed: 0 });
    const a = add(1);
    const b = add(2);
    const c = add(3);
    add(4);
    add(5, { status: "failed" });
    decide(db, a.id, { action: "approve" });
    decide(db, b.id, { action: "edit", finalReply: "Better" });
    decide(db, c.id, { action: "reject", reason: "Wrong tone" });
    expect(counts(db)).toEqual({ waiting: 1, approved: 1, edited: 1, rejected: 1, failed: 1 });
    expect(listEnquiries(db, "edited")).toHaveLength(1);
  });

  it("approve keeps the draft as final reply and records timing", () => {
    const a = add(1);
    const d = decide(db, a.id, { action: "approve" }, { now: 1_061_000 });
    expect(d.status).toBe("approved");
    expect(d.finalReply).toBe("Draft 1");
    expect(d.decidedAt).toBe(1_061_000);
    expect(d.reviewSeconds).toBe(60);
  });

  it("edit-approve stores the edited text; explicit reviewSeconds wins", () => {
    const a = add(1);
    const d = decide(db, a.id, { action: "edit", finalReply: "Edited" }, { reviewSeconds: 12 });
    expect(d.status).toBe("edited");
    expect(d.finalReply).toBe("Edited");
    expect(d.draft).toBe("Draft 1");
    expect(d.reviewSeconds).toBe(12);
    expect(() => decide(db, add(2).id, { action: "edit", finalReply: "  " })).toThrow();
  });

  it("the default review time is clamped to 24 hours", () => {
    const a = add(1); // received_at 1_000_000
    const d = decide(db, a.id, { action: "approve" }, { now: 1_000_000 + 3 * 24 * 60 * 60 * 1000 });
    expect(d.reviewSeconds).toBe(24 * 60 * 60);
    const b = add(2);
    expect(decide(db, b.id, { action: "approve" }, { now: 1 }).reviewSeconds).toBe(0);
  });

  it("the UPDATE only matches a waiting row: a lost race throws and changes nothing", () => {
    const a = add(1);
    const stale = getEnquiry(db, a.id);
    // Someone else decides between our read and our write.
    decide(db, a.id, { action: "reject", reason: "First reviewer" });
    vi.spyOn(db, "select").mockReturnValue({ from: () => ({ where: () => ({ get: () => stale }) }) } as never);
    expect(() => decide(db, a.id, { action: "approve" })).toThrow(/already decided/);
    vi.restoreAllMocks();
    const row = getEnquiry(db, a.id);
    expect(row?.status).toBe("rejected");
    expect(row?.rejectReason).toBe("First reviewer");
    expect(row?.finalReply).toBeNull();
  });

  it("reject needs a non-empty reason", () => {
    const a = add(1);
    expect(() => decide(db, a.id, { action: "reject", reason: "" })).toThrow(/reason/);
    expect(() => decide(db, a.id, { action: "reject", reason: "   " })).toThrow(/reason/);
    expect(getEnquiry(db, a.id)?.status).toBe("waiting");
    const d = decide(db, a.id, { action: "reject", reason: " Not ours " });
    expect(d.status).toBe("rejected");
    expect(d.rejectReason).toBe("Not ours");
    expect(d.decidedAt).not.toBeNull();
  });

  it("refuses to decide twice or on a missing enquiry", () => {
    const a = add(1);
    decide(db, a.id, { action: "approve" });
    expect(() => decide(db, a.id, { action: "approve" })).toThrow(/already/);
    expect(() => decide(db, 999, { action: "approve" })).toThrow(/not found/);
  });

  it("deleting an enquiry also removes its reasons, draft and text (same row)", () => {
    const a = add(1, { reasons: ["REASON-SECRET-1"] });
    expect(getEnquiry(db, a.id)!.reasons).toEqual(["REASON-SECRET-1"]);
    deleteEnquiry(db, a.id);
    expect(getEnquiry(db, a.id)).toBeUndefined();
    expect(JSON.stringify(db.select().from(enquiries).all())).not.toContain("REASON-SECRET-1");
  });

  it("deletes one and all", () => {
    const a = add(1);
    add(2);
    expect(deleteEnquiry(db, a.id)).toBe(true);
    expect(deleteEnquiry(db, a.id)).toBe(false);
    expect(listEnquiries(db)).toHaveLength(1);
    add(3);
    expect(deleteAllEnquiries(db)).toBe(2);
    expect(listEnquiries(db)).toHaveLength(0);
  });
});

describe("ai_calls", () => {
  it("has no enquiry text columns", () => {
    const cols = Object.keys(getTableColumns(aiCalls)).sort();
    expect(cols).toEqual(
      ["enquiryId", "errorCode", "id", "inputTokens", "ms", "model", "ok", "outputTokens", "time"].sort(),
    );
  });

  it("survives enquiry deletion with enquiry_id set to null", () => {
    const a = add(1);
    const call = insertAiCall(db, {
      enquiryId: a.id,
      time: 1,
      model: "claude-haiku-5-5",
      inputTokens: 10,
      outputTokens: 5,
      ms: 200,
      ok: true,
    });
    expect(call.enquiryId).toBe(a.id);
    deleteEnquiry(db, a.id);
    const rows = db.select().from(aiCalls).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].enquiryId).toBeNull();
    expect(JSON.stringify(rows[0])).not.toContain("Body 1");
  });

  it("rejects an ai_call pointing at a missing enquiry (foreign keys on)", () => {
    expect(() =>
      insertAiCall(db, { enquiryId: 999, time: 1, model: "m", ok: false, errorCode: "x" }),
    ).toThrow();
  });
});

describe("updateTriage", () => {
  it("stores the triage fields on the row and leaves the input text alone", () => {
    const e = add(1);
    const out = updateTriage(db, e.id, {
      status: "failed",
      category: "pricing",
      urgency: "high",
      summary: "s",
      draft: "d",
      needsPerson: true,
      reasons: ["r1", "r2"],
    });
    expect(out).toMatchObject({ id: e.id, status: "failed", category: "pricing", urgency: "high", summary: "s", draft: "d", needsPerson: true, reasons: ["r1", "r2"] });
    expect(out?.body).toBe(e.body);
    expect(getEnquiry(db, e.id)?.reasons).toEqual(["r1", "r2"]);
  });

  it("keeps the status when none is given, and returns undefined for an unknown id", () => {
    const e = add(1);
    const out = updateTriage(db, e.id, { category: null, urgency: null, summary: null, draft: null, needsPerson: false, reasons: [] });
    expect(out?.status).toBe("waiting");
    expect(updateTriage(db, 9999, { category: null, urgency: null, summary: null, draft: null, needsPerson: false, reasons: [] })).toBeUndefined();
  });
});

describe("listAiCalls", () => {
  it("returns newest first, respects the limit, and is empty on a fresh db", () => {
    expect(listAiCalls(db, 20)).toEqual([]);
    for (let i = 1; i <= 5; i++) insertAiCall(db, { time: i, model: "m", ok: true });
    expect(listAiCalls(db, 3).map((r) => r.time)).toEqual([5, 4, 3]);
  });
});

describe("deleted text on disk", () => {
  it("is gone from the .db and -wal bytes after deleteEnquiry and deleteAllEnquiries", () => {
    const dir = mkdtempSync(join(tmpdir(), "enquireroute-scrub-"));
    const path = join(dir, "scrub.db");
    const { db, sqlite } = openDb(path);
    try {
      migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
      const one = "DISTINCTIVE-BODY-ONE-q7x9k2m4";
      const two = "DISTINCTIVE-BODY-TWO-p3z8w1v5";
      const a = insertEnquiry(db, { receivedAt: 1, sender: "a@example.com", subject: "s", body: one, draft: one }).id;
      insertEnquiry(db, { receivedAt: 2, sender: "b@example.com", subject: "s", body: two, draft: two });
      const bytes = () => {
        const parts = [path, `${path}-wal`].filter((p) => existsSync(p)).map((p) => readFileSync(p));
        return Buffer.concat(parts).toString("latin1");
      };
      expect(bytes()).toContain(one);
      expect(deleteEnquiry(db, a)).toBe(true);
      expect(bytes()).not.toContain(one);
      expect(bytes()).toContain(two);
      expect(deleteAllEnquiries(db)).toBe(1);
      expect(bytes()).not.toContain(two);
    } finally {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
