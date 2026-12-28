import type { EnquiryInput } from "./prompt";
import type { TriageResult } from "./schema";
import { loadProfile } from "../lib/profile";
import { findRecorded } from "./replay";

const has = (text: string, words: string[]) => words.some((w) => text.includes(w));

// Sign-off comes from the business profile (front matter of business.md).
const signOff = () => `\n\n${loadProfile().signOff.replace(/,\s+/, ",\n")}`;

/**
 * Stand-in for the model: no network, no key, no cost.
 *
 * For the sample enquiries it replays what Claude actually answered (see ai/replay.ts and
 * ai/recorded.json), so the demo shows real output. For any other message it falls back to simple
 * keyword rules that know NOTHING about the business: they guess a category, never state a fact,
 * and always ask for a person.
 */
export function mockTriage(e: EnquiryInput): TriageResult {
  return findRecorded(e) ?? keywordTriage(e);
}

const PLAIN: [TriageResult["category"], string[]][] = [
  ["delivery_area", ["deliver", "how far do you travel"]],
  ["opening_hours", ["opening hours", "opening times", "are you open", "do you open", "do you close"]],
  ["location", ["your address", "where are you", "directions", "parking"]],
];

/** The fallback. Order matters: spam first, then complaint, pricing, booking, the plain questions, else general. */
export function keywordTriage(e: EnquiryInput): TriageResult {
  const text = `${e.subject}\n${e.body}`.toLowerCase();
  const reply = (first: string) => `${first} Our team will check and reply to you.${signOff()}`;
  const base = { missing_facts: [] as string[], facts_answer_question: false, exact_reply_id: null, claims: null };

  if (has(text, ["giveaway", "you have been selected", "bank details", "crypto", "backlink", "seo ", "click here", "winner"])) {
    return { ...base, category: "spam", urgency: "low", summary: "Unsolicited promotional message, no genuine enquiry.", draft_reply: "" };
  }
  if (has(text, ["refund", "complain", "unacceptable", "disappointed", "angry", "terrible", "charged twice"])) {
    return {
      ...base,
      category: "complaint",
      urgency: "high",
      summary: "Sender is unhappy and raises a complaint or asks for money back.",
      draft_reply: `Thank you for telling us. We are sorry this was not a good experience. A member of our team will look into it and reply to you personally.${signOff()}`,
    };
  }
  if (has(text, ["price", "cost", "how much", "rate", "quote"])) {
    return { ...base, category: "pricing", urgency: "normal", summary: "Sender asks about prices.", draft_reply: reply("Thank you for your question about our prices.") };
  }
  if (has(text, ["book", "availab", "reserve", "appointment", "order"])) {
    return { ...base, category: "booking", urgency: "normal", summary: "Sender wants to book, order or check a date.", draft_reply: reply("Thank you for your interest.") };
  }
  for (const [category, words] of PLAIN) {
    if (has(text, words)) return { ...base, category, urgency: "low", summary: "General question.", draft_reply: reply("Thank you for your message.") };
  }
  return { ...base, category: "general", urgency: "low", summary: "General question.", draft_reply: reply("Thank you for your message.") };
}
