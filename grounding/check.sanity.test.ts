import { readFileSync } from "node:fs";
import { splitBusinessFile } from "../lib/profile";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkGrounding } from "./check";

// The facts only, as the app passes them: the settings block at the top is not part of them.
const biz = splitBusinessFile(readFileSync(join(__dirname, "..", "business.md"), "utf8")).facts;

describe("checkGrounding sanity", () => {
  it("passes a clean draft using business.md values", () => {
    const r = checkGrounding(
      "Thanks for your enquiry. The main hall costs R1,200 for 4 hours Monday to Thursday, and the office opens 08:00. Please email bookings@example.com.",
      biz,
    );
    expect(r).toEqual({ ok: true, reasons: [] });
  });

  it("flags an invented price", () => {
    const r = checkGrounding("The main hall is R1,500 for the evening.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain("Price R1,500 is not in the business facts");
  });

  it("flags an invented date", () => {
    const r = checkGrounding("We can hold 12 June for you.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons.join()).toMatch(/Date 12 June/);
  });

  it("flags an invented refund even when business.md mentions refunds", () => {
    const r = checkGrounding("We will refund you in full if you change your mind.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons.join()).toMatch(/refund/);
  });

  it("does not let a coincidental substring pass", () => {
    expect(checkGrounding("We have 25 chairs.", biz).ok).toBe(false);
  });

  it("flags when facts do not answer the question", () => {
    expect(checkGrounding("Hello.", biz, { factsAnswerQuestion: false }).ok).toBe(false);
  });
});
