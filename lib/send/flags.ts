import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { getEnquiry } from "../../db/queries";
import { enquiries, type Enquiry } from "../../db/schema";
import { caseView } from "../cases";
import { parseId, type ActionResult } from "../review-actions";

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

/**
 * Everything the app's checks hold against this enquiry: needs a person, spam, grounding and
 * injection reasons, the suggestion's own checks, and a quote left for the owner. Empty means clear.
 * `facts` is business.md; pass null when it cannot be read.
 */
export function flagsOn(db: Db, row: Enquiry, facts: string | null): string[] {
  const out = [...row.reasons, ...(row.proposalReasons ?? [])];
  if (row.category === "spam") out.push("The AI marked this as spam");
  if (row.category === "pricing" || row.category === "booking") {
    const view = facts === null ? null : caseView(db, row.caseId, facts);
    if (view && !view.quote.ok && view.quote.blocked) out.push(view.quote.blocked);
    if (view?.case.details.unconfirmed) out.push("Some booking details were seen only by the AI: confirm them");
    if (facts === null) out.push("The business facts could not be read, so the quote was not checked");
  }
  if (row.needsPerson && out.length === 0) out.push("Marked as needing a person");
  return [...new Set(out)];
}

/** Identifies one exact set of flags, so clearing them does not clear any that appear later. */
export const flagsKey = (flags: string[]): string => hash(flags);

export const flagsCleared = (row: Enquiry, flags: string[]): boolean => flags.length === 0 || row.flagsClearedFor === flagsKey(flags);

/** A signed-in person says they have dealt with the flags they were shown (`shown` is flagsKey of those). */
export function clearFlags(db: Db, rawId: unknown, shown: unknown, by: string | null, facts: string | null, now: number = Date.now()): ActionResult {
  if (!by) return { ok: false, error: "Sign in to clear the checks." };
  const id = parseId(rawId);
  const row = id === null ? undefined : getEnquiry(db, id);
  if (!row || row.status !== "waiting") return { ok: false, error: "This enquiry is no longer waiting." };
  const flags = flagsOn(db, row, facts);
  if (flags.length === 0) return { ok: true };
  if (shown !== flagsKey(flags)) return { ok: false, error: "The checks changed since you opened this page. Reload it and read them again." };
  db.update(enquiries)
    .set({ flagsClearedAt: now, flagsClearedBy: by, flagsClearedFor: flagsKey(flags) })
    .where(and(eq(enquiries.id, row.id), eq(enquiries.status, "waiting")))
    .run();
  return { ok: true };
}

/**
 * Ties a click to what was on the page: the recipient, the subject, the exact text, and whether it said
 * "test mode" (`mode`). If any of them changed after the page was opened (a new suggestion, say), the send is refused.
 * For an edit the text is in the form itself, so `text` is null.
 */
export function shownKey(row: Enquiry, text: string | null, mode: "mock" | "gmail"): string {
  return hash([row.id, row.sender, row.subject, text, mode]);
}
