import { describe, expect, it } from "vitest";
import { whyHeld, type GateInput } from "./auto-gates";

const ok: GateInput = {
  realModel: true, result: { category: "location", urgency: "low", facts_answer_question: true }, draft: "We are here.", needsPerson: false,
  reasons: [], subject: "Address", body: "Where are you?", mail: [], hasExact: false, usedExact: false, sourced: true,
};

describe("shadow mode's verdict", () => {
  it("would send only when nothing at all is in the way", () => {
    expect(whyHeld(ok)).toEqual([]);
    expect(whyHeld({ ...ok, hasExact: true, usedExact: true })).toEqual([]);
  });

  const each: [string, Partial<GateInput>][] = [
    ["This kind of enquiry always needs a person", { result: { ...ok.result, category: "general" } }],
    ["Demo answers never count", { realModel: false }],
    ["There is no draft", { draft: " " }],
    ["A check flagged this reply", { needsPerson: true }],
    ["A check flagged this reply", { reasons: ["x"] }],
    ["The business facts do not fully answer it", { result: { ...ok.result, facts_answer_question: false } }],
    ["The draft has no sources", { sourced: false }],
    ["Marked as urgent", { result: { ...ok.result, urgency: "high" } }],
    ["Reads like a complaint", { body: "I want a refund. Where are you?" }],
    ["The message is long, so it may ask for more", { body: "x".repeat(1001) }],
    ["None of your exact replies fitted", { hasExact: true }],
    ["From the mail checks", { mail: ["From the mail checks"] }],
  ];
  it.each(each)("each reason holds it alone: %s", (reason, over) => {
    expect(whyHeld({ ...ok, ...over })).toEqual([reason]);
  });
});
