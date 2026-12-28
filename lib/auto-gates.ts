/**
 * Could this reply have gone out with no person? Plain code over what the checks found. The answer is
 * stored next to every reply (shadow mode). It is never a permission: lib/send/auto.ts asks many more
 * questions before anything is sent, and by default nothing ever is.
 */
import type { TriageResult } from "../ai/schema";
import { looksLikeComplaint } from "./spam";

/** The only categories that can ever be sent automatically. Prices, bookings, complaints and mixed questions cannot. */
export const AUTO_CATEGORIES = ["opening_hours", "location", "delivery_area"] as const;
export type AutoCategory = (typeof AUTO_CATEGORIES)[number];
export const isAutoCategory = (c: unknown): c is AutoCategory => (AUTO_CATEGORIES as readonly unknown[]).includes(c);

/** Change this whenever a prompt or a check changes: every category then has to earn its record again. */
export const RULES_VERSION = "1";
export const autoBasis = (model: string) => `${model} / rules ${RULES_VERSION}`;

/** A plain question is short. A longer message probably asks for more. */
export const MAX_PLAIN_CHARS = 1_000;

export type GateInput = {
  realModel: boolean;
  result: Pick<TriageResult, "category" | "urgency" | "facts_answer_question">;
  draft: string | null;
  needsPerson: boolean;
  /** Everything any check found. */
  reasons: readonly string[];
  subject: string;
  body: string;
  /** At least one sentence was matched to a knowledge entry, or the draft is an exact reply. */
  sourced: boolean;
  /** From lib/mail-check.ts. */
  mail: readonly string[];
  /** The owner wrote exact replies for this category, and whether this draft is one of them. */
  hasExact: boolean;
  usedExact: boolean;
};

export function whyHeld(i: GateInput): string[] {
  const out: string[] = [];
  if (!isAutoCategory(i.result.category)) out.push("This kind of enquiry always needs a person");
  if (!i.realModel) out.push("Demo answers never count");
  if (!i.draft?.trim()) out.push("There is no draft");
  if (i.needsPerson || i.reasons.length > 0) out.push("A check flagged this reply");
  if (!i.result.facts_answer_question) out.push("The business facts do not fully answer it");
  if (!i.sourced) out.push("The draft has no sources");
  if (i.result.urgency === "high") out.push("Marked as urgent");
  if (looksLikeComplaint(i.subject, i.body)) out.push("Reads like a complaint");
  if (i.body.length > MAX_PLAIN_CHARS) out.push("The message is long, so it may ask for more");
  if (i.hasExact && !i.usedExact) out.push("None of your exact replies fitted");
  return [...out, ...i.mail];
}
