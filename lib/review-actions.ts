import { z } from "zod";
import type { Db } from "../db/client";
import { MAX_REASON_CHARS, MAX_REPLY_CHARS, MAX_REVIEW_SECONDS } from "./limits";
import { decide, deleteAllEnquiries, deleteEnquiry, getEnquiry } from "../db/queries";

export type FormState = {
  error: string | null;
  message?: string;
  /** The typed reply, handed back when an approve-and-send was refused. */
  finalReply?: string;
};

export type ActionResult = { ok: true } | { ok: false; error: string };

export { MAX_REASON_CHARS, MAX_REPLY_CHARS, MAX_REVIEW_SECONDS };

const idSchema = z.string().regex(/^[1-9]\d{0,14}$/);

/** Parse an id from a URL segment or form field. Positive integer only, else null. */
export function parseId(raw: unknown): number | null {
  const r = idSchema.safeParse(typeof raw === "number" ? String(raw) : raw);
  return r.success ? Number(r.data) : null;
}

/**
 * The page sends the time it was opened (epoch ms) in a hidden field. The browser can
 * send anything, so this value is used ONLY for the review_seconds metric, never for
 * a decision. Garbage returns undefined, and decide() then falls back to its own
 * default (seconds since the enquiry was received). Valid values are clamped to 0..24h.
 */
export function reviewSecondsFrom(openedAt: unknown, now: number = Date.now()): number | undefined {
  if (typeof openedAt !== "string" || !/^\d{1,15}$/.test(openedAt)) return undefined;
  const seconds = Math.round((now - Number(openedAt)) / 1000);
  return Math.min(MAX_REVIEW_SECONDS, Math.max(0, seconds));
}

/** `by` is the signed-in username (from the session, never from the form). */
export type DecisionInput = { openedAt?: unknown; now?: number; by?: string | null };

function guardWaiting(db: Db, rawId: unknown): { id: number } | { error: string } {
  const id = parseId(rawId);
  if (id === null) return { error: "That enquiry id is not valid." };
  const row = getEnquiry(db, id);
  if (!row) return { error: "That enquiry no longer exists." };
  if (row.status !== "waiting") {
    return { error: `This enquiry was already ${row.status}, so it cannot be decided again.` };
  }
  return { id };
}

function run(db: Db, rawId: unknown, input: DecisionInput, d: Parameters<typeof decide>[2]): ActionResult {
  const g = guardWaiting(db, rawId);
  if ("error" in g) return { ok: false, error: g.error };
  try {
    decide(db, g.id, d, {
      now: input.now,
      reviewSeconds: reviewSecondsFrom(input.openedAt, input.now),
      by: input.by,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not save the decision." };
  }
}

export function approveEnquiry(db: Db, rawId: unknown, input: DecisionInput = {}): ActionResult {
  return run(db, rawId, input, { action: "approve" });
}

const editSchema = z.string().refine((s) => s.trim().length > 0, "The final reply must not be empty.")
  .refine((s) => s.length <= MAX_REPLY_CHARS, `The final reply is too long (max ${MAX_REPLY_CHARS} characters).`);

export function editThenApprove(db: Db, rawId: unknown, rawReply: unknown, input: DecisionInput & { wordingOnly?: boolean } = {}): ActionResult {
  const r = editSchema.safeParse(rawReply);
  if (!r.success) return { ok: false, error: r.error.issues[0]?.message ?? "The final reply is not valid." };
  return run(db, rawId, input, { action: "edit", finalReply: r.data, wordingOnly: input.wordingOnly === true });
}

const reasonSchema = z.string()
  .refine((s) => s.trim().length > 0, "Please give a reason for rejecting this enquiry.")
  .refine((s) => s.trim().length <= MAX_REASON_CHARS, `The reason is too long (max ${MAX_REASON_CHARS} characters).`);

export function rejectEnquiry(db: Db, rawId: unknown, rawReason: unknown, input: DecisionInput = {}): ActionResult {
  const r = reasonSchema.safeParse(rawReason);
  if (!r.success) return { ok: false, error: r.error.issues[0]?.message ?? "The reason is not valid." };
  return run(db, rawId, input, { action: "reject", reason: r.data });
}

/** POPIA: removes the enquiry text. Allowed in any status; needs the "I understand" tick. */
export function deleteOne(db: Db, rawId: unknown, confirmed: unknown): ActionResult {
  if (confirmed !== "yes") return { ok: false, error: "Tick the box to confirm you want to delete this enquiry." };
  const id = parseId(rawId);
  if (id === null) return { ok: false, error: "That enquiry id is not valid." };
  return deleteEnquiry(db, id) ? { ok: true } : { ok: false, error: "That enquiry no longer exists." };
}

/** Deleting everything needs the explicit "I understand" tick. */
export function deleteAll(db: Db, confirmed: unknown): ActionResult & { deleted?: number } {
  if (confirmed !== "yes") return { ok: false, error: "Tick the box to confirm you want to delete everything." };
  return { ok: true, deleted: deleteAllEnquiries(db) };
}

/** Epoch ms for the "page opened" hidden field. Kept here so render code stays free of Date.now(). */
export function openedStamp(): number {
  return Date.now();
}
