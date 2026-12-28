/**
 * The owner's rule for routine replies: may this draft go to Gmail Drafts without in-app approval?
 * Plain code, never the model. Nothing is sent either way: a person still presses Send in Gmail.
 *
 * All of these must hold:
 *  - the category is listed in business.md (`auto_draft: general, pricing`), and is never complaint or spam
 *  - the model says the business facts answer the question, with nothing missing
 *  - the injection check did not fire, and there is a draft
 *  - the grounding check found nothing, except booking words ("held", "available") inside a clause
 *    that is copied word for word from the business facts
 */
export { AUTO_DECIDER } from "./deciders";
import { ALWAYS_FLAG } from "../grounding/check";

export const NEVER_AUTO = ["complaint", "spam"];
const BOOKING_REASON = "Availability or booking claim:";
const MIN_RECITAL_WORDS = 5;

const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Every clause of the draft that makes a booking claim is a long enough, exact copy of the facts. */
export function bookingClaimsAreRecited(draft: string, facts: string): boolean {
  const booking = ALWAYS_FLAG.find((g) => g.label === "booking")!.re;
  const haystack = ` ${normalise(facts)} `;
  const claims = draft.split(/[.!?;,\n]+/).filter((c) => new RegExp(booking.source, "i").test(c));
  return claims.length > 0 && claims.every((c) => {
    const n = normalise(c).replace(/^and /, "");
    return n.split(" ").length >= MIN_RECITAL_WORDS && haystack.includes(` ${n} `);
  });
}

export function mayAutoDraft(input: {
  category: string;
  draft: string | null;
  allowed: readonly string[];
  factsAnswer: boolean;
  missingFacts: number;
  injectionFlagged: boolean;
  /** Reasons from the grounding and source checks only. */
  groundingReasons: readonly string[];
  facts: string;
}): boolean {
  if (!input.allowed.includes(input.category) || NEVER_AUTO.includes(input.category)) return false;
  if (!input.draft?.trim() || !input.factsAnswer || input.missingFacts > 0 || input.injectionFlagged) return false;
  if (input.groundingReasons.length === 0) return true;
  return input.groundingReasons.every((r) => r.startsWith(BOOKING_REASON)) && bookingClaimsAreRecited(input.draft, input.facts);
}
