/**
 * Spam handling. The AI can mark an enquiry as spam, but a person decides what happens to it.
 *
 * Bulk reject is only offered for spam that nothing else flagged. A message marked as spam can
 * never hide a real complaint or an injection attempt: if it reads like a complaint or carries
 * instruction-like wording, it is flagged for a person and left out of the bulk reject.
 */
import type { Db } from "../db/client";
import { decide, listEnquiries } from "../db/queries";
import type { Enquiry } from "../db/schema";

const COMPLAINT_WORDS =
  /\b(refund|refunded|complain|complaint|unacceptable|disappointed|terrible|overcharged|lawyer|legal action|sue you|report you|consumer|ombud)\b/i;

/** True if the text reads like a complaint, whatever the AI called it. */
export function looksLikeComplaint(subject: string, body: string): boolean {
  return COMPLAINT_WORDS.test(`${subject}\n${body}`);
}

export const BULK_SPAM_REASON = "Spam (rejected in bulk)";

/** Waiting spam that nothing else flagged: the only rows the bulk reject may touch. */
export function pendingSpam(rows: readonly Enquiry[]): Enquiry[] {
  return rows.filter((r) => r.status === "waiting" && r.category === "spam" && !r.needsPerson);
}

/** Reject every pending spam enquiry. Returns how many. Each is recorded as a normal rejection. */
export function rejectAllSpam(db: Db, now: number = Date.now(), by: string | null = null): number {
  let n = 0;
  for (const r of pendingSpam(listEnquiries(db, "waiting"))) {
    try {
      decide(db, r.id, { action: "reject", reason: BULK_SPAM_REASON }, { now, reviewSeconds: 0, by });
      n += 1;
    } catch {
      // Someone decided it a moment ago: skip it.
    }
  }
  return n;
}
