import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseKnowledge } from "../lib/knowledge";
import { splitBusinessFile } from "../lib/profile";
import { checkSources, draftSentences } from "./sources";

const { entries } = parseKnowledge(splitBusinessFile(readFileSync(join(__dirname, "..", "business.md"), "utf8")).facts);
const SIGN = "Kind regards, The Tamboti Room team";
/** One factual sentence and the ids given for it. */
const one = (sentence: string, ...ids: string[]) => checkSources(sentence, [{ sentence, entry_ids: ids }], entries, SIGN).reasons;
const HOURS = "opening-hours-1";

describe("source check", () => {
  it("passes sentences that say what their source says", () => {
    expect(one("Our office is open on Saturdays from 09:00 to 13:00.", HOURS)).toEqual([]);
    expect(one("Our office is open Monday to Friday, 08:00 to 17:00, and Saturday, 09:00 to 13:00.", HOURS)).toEqual([]);
    expect(one("The office is open from 9am to 1pm on Saturday.", HOURS)).toEqual([]);
    expect(one("The office is open on Wednesday from 08:00 to 17:00.", HOURS)).toEqual([]);
    expect(one("We are closed on Sunday and public holidays.", HOURS)).toEqual([]);
    expect(one("The main hall costs R1,200 for 4 hours, Monday to Thursday.", "price-list-rand-vat-included-1")).toEqual([]);
    expect(one("Cash and card are not accepted.", "deposit-and-payment-3")).toEqual([]);
  });

  it("needs a source for every sentence that is not plain courtesy", () => {
    const draft = "Hello Lerato,\n\nThank you for your enquiry about our opening hours. We have free parking. Please let us know if you have any questions.\n\nKind regards,\nThe Tamboti Room team";
    expect(checkSources(draft, [], entries, SIGN).reasons).toEqual(['No source given for: "We have free parking."']);
    expect(checkSources("Thank you, our team will check and reply.", [], entries, SIGN).reasons).toEqual([]);
  });

  it("courtesy cannot carry a claim", () => {
    for (const s of ["Hello, we accept cards.", "Thank you for your message, parking is free.", "Thank you for your enquiry about our free parking.", "Kind regards, we also deliver.", "Please let us know if you have any questions, we are open now.", "Our team will check and reply to you with a discount.", "Kind regards 24"]) {
      expect(checkSources(s, [], entries, SIGN).reasons, s).not.toEqual([]);
    }
  });

  it("the entry must exist and be one the model was given", () => {
    expect(one("Our office is open on Saturdays from 09:00 to 13:00.", "opening-hours-99").join()).toContain("does not exist");
    expect(one("Our office is open on Saturdays from 09:00 to 13:00.", HOURS, "made-up").join()).toContain("does not exist");
    const sentence = "Our office is open on Saturdays from 09:00 to 13:00.";
    expect(checkSources(sentence, [{ sentence, entry_ids: [HOURS] }], entries.filter((e) => e.id !== HOURS)).reasons.join()).toContain("does not exist");
  });

  it("numbers, prices, dates and times must be in the entry named, not just somewhere in the file", () => {
    expect(one("The main hall costs R2,400 for 4 hours.", "price-list-rand-vat-included-1")).toContain("R2,400 is not in the source given for it");
    expect(one("Our office is open on Saturdays from 09:00 to 15:00.", HOURS)).toContain("15:00 is not in the source given for it");
    expect(one("Our office is open on 12 June from 09:00 to 13:00.", HOURS)).toContain("12 June is not in the source given for it");
    expect(one("A deposit of 40% of the hire fee is due when the booking is made.", "deposit-and-payment-1")).toContain("40% is not in the source given for it");
  });

  it("days keep their own times", () => {
    for (const s of [
      "Our office is open on Saturday from 08:00 to 17:00.",
      "Our office is open Monday to Saturday from 09:00 to 13:00.",
      "Our office is open every day from 08:00 to 17:00.",
      "Our office is open Monday to Friday, 09:00 to 13:00, and Saturday, 08:00 to 17:00.",
    ]) expect(one(s, HOURS).join(), s).toContain("days and times do not match");
  });

  it("catches a dropped or added condition, a relative day, and a source about something else", () => {
    expect(one("We are open on Sunday.", HOURS).join()).toContain("condition");
    expect(one("We accept card and cash.", "deposit-and-payment-3").join()).toContain("condition");
    expect(one("Our office is not open on Saturday from 09:00 to 13:00.", HOURS).join()).toContain("condition");
    expect(one("Our office is open tomorrow from 09:00 to 13:00.", HOURS).join()).toContain("tomorrow");
    expect(one("Parking is plentiful and secure.", HOURS).join()).toContain("does not clearly say this");
  });

  it("a source for words that are not in the draft is noticed", () => {
    expect(checkSources("Thank you.", [{ sentence: "We open at 09:00.", entry_ids: [HOURS] }], entries).reasons).toHaveLength(1);
  });

  it("splits a draft on full stops and lines, but not inside a number", () => {
    expect(draftSentences("Hi,\n\nIt has a 3.5 mm input. It is R1,200.50.\n- \n")).toEqual(["Hi,", "It has a 3.5 mm input.", "It is R1,200.50."]);
  });
});
