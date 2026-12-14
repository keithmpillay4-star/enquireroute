import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../db/client";
import { counts, getEnquiry, insertEnquiry } from "../db/queries";
import {
  approveEnquiry,
  deleteAll,
  deleteOne,
  editThenApprove,
  MAX_REVIEW_SECONDS,
  parseId,
  rejectEnquiry,
  reviewSecondsFrom,
} from "./review-actions";

let dir: string;
let db: Db;
let close: () => void;

function add(draft: string | null = "Hello, we open at 9.") {
  return insertEnquiry(db, {
    receivedAt: 1_000,
    sender: "a@example.com",
    subject: "Hours",
    body: "When do you open?",
    draft,
  }).id;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "desk-actions-"));
  const o = openDb(join(dir, "t.db"));
  db = o.db;
  close = () => o.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

describe("parseId", () => {
  it("accepts positive integers only", () => {
    expect(parseId("12")).toBe(12);
    for (const bad of ["0", "-1", "1.5", "abc", "", "1e3", "01", " 1", "99999999999999999999", null, undefined, {}]) {
      expect(parseId(bad)).toBeNull();
    }
  });
});

describe("reviewSecondsFrom", () => {
  it("computes and clamps; garbage gives undefined", () => {
    expect(reviewSecondsFrom("10000", 25_000)).toBe(15);
    expect(reviewSecondsFrom("30000", 25_000)).toBe(0);
    expect(reviewSecondsFrom("1", 1e12)).toBe(MAX_REVIEW_SECONDS);
    for (const bad of ["abc", "-5", "", null, undefined, "1.5"]) expect(reviewSecondsFrom(bad, 1000)).toBeUndefined();
  });
});

describe("decisions", () => {
  it("approve sets approved, final_reply = draft, measured review_seconds", () => {
    const id = add();
    expect(approveEnquiry(db, String(id), { openedAt: "5000", now: 12_000 })).toEqual({ ok: true });
    const r = getEnquiry(db, id)!;
    expect(r).toMatchObject({ status: "approved", finalReply: "Hello, we open at 9.", reviewSeconds: 7 });
  });

  it("approve refuses when there is no draft", () => {
    const id = add(null);
    const r = approveEnquiry(db, String(id));
    expect(r.ok).toBe(false);
    expect(getEnquiry(db, id)!.status).toBe("waiting");
  });

  it("edit sets edited with the edited text", () => {
    const id = add();
    expect(editThenApprove(db, String(id), "We open at 8.")).toEqual({ ok: true });
    expect(getEnquiry(db, id)).toMatchObject({ status: "edited", finalReply: "We open at 8." });
  });

  it("edit with empty or blank text is refused and nothing changes", () => {
    const id = add();
    for (const t of ["", "   \n", null]) {
      expect(editThenApprove(db, String(id), t).ok).toBe(false);
    }
    expect(getEnquiry(db, id)).toMatchObject({ status: "waiting", finalReply: null });
  });

  it("reject with empty or whitespace reason is refused, status unchanged", () => {
    const id = add();
    for (const t of ["", "  \t ", undefined]) {
      const r = rejectEnquiry(db, String(id), t);
      expect(r.ok).toBe(false);
    }
    expect(getEnquiry(db, id)).toMatchObject({ status: "waiting", rejectReason: null, decidedAt: null });
    expect(counts(db).rejected).toBe(0);
  });

  it("reject with a reason works and trims it", () => {
    const id = add();
    expect(rejectEnquiry(db, String(id), "  wrong price  ")).toEqual({ ok: true });
    expect(getEnquiry(db, id)).toMatchObject({ status: "rejected", rejectReason: "wrong price" });
  });

  it("reject refuses an over-long reason", () => {
    const id = add();
    expect(rejectEnquiry(db, String(id), "x".repeat(1001)).ok).toBe(false);
  });

  it("a second decision on a decided row is refused with a friendly message", () => {
    const id = add();
    approveEnquiry(db, String(id));
    const r = rejectEnquiry(db, String(id), "changed my mind");
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toMatch(/already approved/);
    expect(getEnquiry(db, id)!.status).toBe("approved");
  });

  it("failed rows cannot be decided", () => {
    const id = insertEnquiry(db, { receivedAt: 1, sender: "a@b.c", subject: "s", body: "b", status: "failed" }).id;
    expect(approveEnquiry(db, String(id)).ok).toBe(false);
  });

  it("invalid or unknown ids are refused", () => {
    expect(approveEnquiry(db, "abc").ok).toBe(false);
    expect(approveEnquiry(db, "999").ok).toBe(false);
  });

  it("garbage openedAt falls back to the default review time", () => {
    const id = add();
    approveEnquiry(db, String(id), { openedAt: "nonsense", now: 4_000 });
    expect(getEnquiry(db, id)!.reviewSeconds).toBe(3);
  });
});

describe("delete", () => {
  it("deleteOne removes the row, in any status; unknown id is an error", () => {
    const id = add();
    approveEnquiry(db, String(id));
    expect(deleteOne(db, String(id), "yes")).toEqual({ ok: true });
    expect(getEnquiry(db, id)).toBeUndefined();
    expect(deleteOne(db, String(id), "yes").ok).toBe(false);
    expect(deleteOne(db, "x", "yes").ok).toBe(false);
  });

  it("deleteOne needs the confirmation, checked on the server", () => {
    const id = add();
    for (const bad of [null, undefined, "", "no", "on", true]) {
      expect(deleteOne(db, String(id), bad).ok).toBe(false);
    }
    expect(getEnquiry(db, id)).toBeDefined();
  });

  it("deleteAll needs the confirmation", () => {
    add();
    add();
    expect(deleteAll(db, null).ok).toBe(false);
    expect(counts(db).waiting).toBe(2);
    expect(deleteAll(db, "yes")).toEqual({ ok: true, deleted: 2 });
    expect(counts(db).waiting).toBe(0);
  });
});
