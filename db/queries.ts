import { createHash } from "node:crypto";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { AUTO_DECIDER, AUTO_SENDER } from "../lib/deciders";
import { MAX_REVIEW_SECONDS } from "../lib/limits";
import type { Db } from "./client";
import {
  aiCalls,
  enquiries,
  seenMail,
  shadow,
  STATUSES,
  type AiCall,
  type Enquiry,
  type NewAiCall,
  type NewEnquiry,
  type Status,
} from "./schema";

export type Counts = Record<Status, number>;

export function insertEnquiry(db: Db, input: NewEnquiry): Enquiry {
  return db.insert(enquiries).values(input).returning().get();
}

export function listEnquiries(db: Db, status?: Status): Enquiry[] {
  const q = db.select().from(enquiries);
  return (status ? q.where(eq(enquiries.status, status)) : q)
    .orderBy(desc(enquiries.receivedAt), desc(enquiries.id))
    .all();
}

const mailHash = (sourceId: string) => createHash("sha256").update(sourceId).digest("hex");

export function findBySourceId(db: Db, sourceId: string): Enquiry | undefined {
  return db.select().from(enquiries).where(eq(enquiries.sourceId, sourceId)).get();
}

export function wasSeen(db: Db, sourceId: string): boolean {
  return Boolean(db.select().from(seenMail).where(eq(seenMail.sourceHash, mailHash(sourceId))).get());
}

export function markSeen(db: Db, sourceId: string, now: number): void {
  db.insert(seenMail).values({ sourceHash: mailHash(sourceId), time: now }).onConflictDoNothing().run();
}

export function getEnquiry(db: Db, id: number): Enquiry | undefined {
  return db.select().from(enquiries).where(eq(enquiries.id, id)).get();
}

/** Counts per status; every status is present, zero if none. */
export function counts(db: Db): Counts {
  const result = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Counts;
  const rows = db
    .select({ status: enquiries.status, n: sql<number>`count(*)` })
    .from(enquiries)
    .groupBy(enquiries.status)
    .all();
  for (const r of rows) result[r.status] = r.n;
  return result;
}

export type Decision =
  | { action: "approve" }
  /** wordingOnly: the person says the draft was right and only its wording changed. */
  | { action: "edit"; finalReply: string; wordingOnly?: boolean }
  | { action: "reject"; reason: string };

/**
 * Record a human decision on a waiting enquiry.
 * approve: final_reply = draft, status approved (unchanged).
 * edit: final_reply = the edited text, status edited.
 * reject: needs a non-empty reason, status rejected.
 * reviewSeconds defaults to seconds since received_at (clamped to 0..24h, like the UI value);
 * pass it if the UI measured it.
 * The UPDATE only matches a row that is still waiting, so two decisions racing cannot both win.
 */
export function decide(
  db: Db,
  id: number,
  decision: Decision,
  opts: { now?: number; reviewSeconds?: number; by?: string | null } = {},
): Enquiry {
  const existing = getEnquiry(db, id);
  if (!existing) throw new Error(`Enquiry ${id} not found`);
  if (existing.status !== "waiting") {
    throw new Error(`Enquiry ${id} is already ${existing.status}`);
  }

  const now = opts.now ?? Date.now();
  const reviewSeconds =
    opts.reviewSeconds ??
    Math.min(MAX_REVIEW_SECONDS, Math.max(0, Math.round((now - existing.receivedAt) / 1000)));
  const base = { decidedAt: now, reviewSeconds, decidedBy: opts.by ?? null };

  let changes: Partial<NewEnquiry>;
  switch (decision.action) {
    case "approve":
      if (!existing.draft?.trim()) throw new Error("Cannot approve: there is no draft reply");
      changes = { ...base, status: "approved", finalReply: existing.draft };
      break;
    case "edit":
      if (!decision.finalReply.trim()) throw new Error("Edited reply must not be empty");
      changes = {
        ...base,
        status: "edited",
        finalReply: decision.finalReply,
        usedProposal: Boolean(existing.proposal) && decision.finalReply.trim() === existing.proposal!.trim(),
      };
      break;
    case "reject":
      if (!decision.reason.trim()) throw new Error("A reject reason is required");
      changes = { ...base, status: "rejected", rejectReason: decision.reason.trim() };
      break;
  }
  return db.transaction(() => {
    const updated = db
      .update(enquiries)
      .set(changes)
      .where(and(eq(enquiries.id, id), eq(enquiries.status, "waiting")))
      .returning()
      .get();
    if (!updated) throw new Error(`Enquiry ${id} was already decided by someone else`);
    recordShadow(db, updated, decision, now);
    return updated;
  });
}

/** Shadow mode: note what happened to a reply that would have been sent without a person. */
function recordShadow(db: Db, row: Enquiry, decision: Decision, now: number): void {
  if (row.autoHeld?.length !== 0 || !row.autoBasis || !row.category) return;
  // Only a named person's reading is evidence. The drafting rules read nothing.
  if (!row.decidedBy || row.decidedBy === AUTO_DECIDER) return;
  const same = row.finalReply?.trim() === row.draft?.trim();
  const outcome =
    row.decidedBy === AUTO_SENDER ? "automatic"
    : decision.action === "reject" ? "rejected"
    : decision.action === "approve" || same ? "unchanged"
    : decision.wordingOnly ? "wording"
    : "wrong";
  db.insert(shadow)
    .values({ enquiryId: row.id, time: now, category: row.category, basis: row.autoBasis, outcome, by: row.decidedBy })
    .run();
}

export function setDraftHandoff(db: Db, id: number, value: "ok" | "failed"): void {
  db.update(enquiries).set({ draftHandoff: value }).where(eq(enquiries.id, id)).run();
}

/** Fold the WAL into the main file and truncate it, so deleted text is not left in the -wal file. */
function scrub(db: Db) {
  // The send log keeps who, when and the result, but not the customer's address.
  db.run(sql`UPDATE sends SET recipient = NULL WHERE enquiry_id IS NULL AND recipient IS NOT NULL`);
  // A case holds the sender and booking details, so it goes with its last enquiry.
  db.run(sql`DELETE FROM cases WHERE id NOT IN (SELECT case_id FROM enquiries WHERE case_id IS NOT NULL)`);
  db.all(sql`PRAGMA wal_checkpoint(TRUNCATE)`);
}

/** Deletes the enquiry (and its text). ai_calls rows stay with enquiry_id set to NULL. */
export function deleteEnquiry(db: Db, id: number): boolean {
  const deleted = db.delete(enquiries).where(eq(enquiries.id, id)).run().changes > 0;
  scrub(db);
  return deleted;
}

export function deleteAllEnquiries(db: Db): number {
  const n = db.delete(enquiries).run().changes;
  scrub(db);
  return n;
}

/** Deletes every enquiry received before `cutoffMs` (whatever its status), then scrubs the WAL. Returns the count. */
export function deleteEnquiriesBefore(db: Db, cutoffMs: number): number {
  const n = db.delete(enquiries).where(lt(enquiries.receivedAt, cutoffMs)).run().changes;
  scrub(db);
  return n;
}

export function insertAiCall(db: Db, input: NewAiCall) {
  return db.insert(aiCalls).values(input).returning().get();
}

export type TriageFields = {
  status?: Status;
  category: string | null;
  urgency: string | null;
  summary: string | null;
  draft: string | null;
  needsPerson: boolean;
  reasons: string[];
  sources?: Enquiry["sources"];
  autoHeld?: string[] | null;
  autoBasis?: string | null;
};

/** Store the triage outcome on an existing enquiry. Returns the updated row, or undefined if the id is unknown. */
export function updateTriage(db: Db, id: number, fields: TriageFields): Enquiry | undefined {
  return db.update(enquiries).set(fields).where(eq(enquiries.id, id)).returning().get();
}

/** Newest AI calls first (ties broken by id). Metadata only. */
export function listAiCalls(db: Db, limit: number): AiCall[] {
  return db.select().from(aiCalls).orderBy(desc(aiCalls.time), desc(aiCalls.id)).limit(limit).all();
}

export type AiCallTotals = { calls: number; failed: number; inputTokens: number; outputTokens: number };

/** Totals over ALL ai_calls rows. */
export function aiCallTotals(db: Db): AiCallTotals {
  const r = db
    .select({
      calls: sql<number>`count(*)`,
      failed: sql<number>`coalesce(sum(case when ${aiCalls.ok} = 0 then 1 else 0 end), 0)`,
      inputTokens: sql<number>`coalesce(sum(${aiCalls.inputTokens}), 0)`,
      outputTokens: sql<number>`coalesce(sum(${aiCalls.outputTokens}), 0)`,
    })
    .from(aiCalls)
    .get();
  return r ?? { calls: 0, failed: 0, inputTokens: 0, outputTokens: 0 };
}
