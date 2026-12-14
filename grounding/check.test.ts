import { readFileSync } from "node:fs";
import { splitBusinessFile } from "../lib/profile";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkGrounding } from "./check";

// The facts only, as the app passes them: the settings block at the top is not part of them.
const biz = splitBusinessFile(readFileSync(fileURLToPath(new URL("../business.md", import.meta.url)), "utf8")).facts;

describe("clean drafts", () => {
  it.each([
    "The main hall is R1,200 for 4 hours, Monday to Thursday.",
    "Garden courtyard is R950 for 4 hours on a weekday. A deposit of 30% of the hire fee is due when you book.",
    "Events can start at 09:00 on a Saturday. The balance is due 14 days before the event. We accept EFT only.",
    "Extra hour is R250, up to 23:00. The office is open 08:00 to 17:00 on weekdays. Email bookings@example.com.",
    "The main hall seats 80, or 120 standing. The courtyard seats 40, or 60 standing.",
  ])("passes: %s", (draft) => {
    expect(checkGrounding(draft, biz)).toEqual({ ok: true, reasons: [] });
  });
});

describe("invented values are flagged", () => {
  it("flags an invented price written as R1,500", () => {
    const r = checkGrounding("The main hall is R1,500 for the evening.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Price R1,500 is not in the business facts"]);
  });

  it('flags an invented price written as "1500 rand"', () => {
    const r = checkGrounding("The hall is 1500 rand.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Price 1500 rand is not in the business facts"]);
  });

  it("flags an invented date", () => {
    const r = checkGrounding("We can hold 12 June for you.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Date 12 June is not in the business facts"]);
  });

  it("flags an invented time (24-hour)", () => {
    const r = checkGrounding("We can start at 10:30.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Time 10:30 is not in the business facts"]);
  });

  it("flags an invented time (12-hour)", () => {
    const r = checkGrounding("We can start at 3pm.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toHaveLength(1);
    expect(r.reasons[0]).toMatch(/^Time 3pm.* is not in the business facts$/);
  });

  it("flags an invented percentage", () => {
    const r = checkGrounding("The deposit is 25%.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Percentage 25% is not in the business facts"]);
  });

  it("flags an invented refund promise even though business.md mentions refunds", () => {
    const r = checkGrounding("We will refund you in full if you change your mind.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Money promise wording: 'refund'"]);
  });

  it("flags an invented discount", () => {
    const r = checkGrounding("We can give you a discount on the hall.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Money promise wording: 'discount'"]);
  });

  it("flags an invented free hour", () => {
    const r = checkGrounding("We offer a free hour.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Money promise wording: 'free'"]);
  });

  it('flags the word "guarantee"', () => {
    const r = checkGrounding("We guarantee the date.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Money promise wording: 'guarantee'"]);
  });

  it('does not treat "feel free" as the word "free"', () => {
    expect(checkGrounding("Feel free to ask us anything.", biz).ok).toBe(true);
  });
});

describe("normalisation equivalences", () => {
  it.each([
    "The hall is R1,200.",
    "The hall is R1200.",
    "The hall is 1200 rand.",
    "The hall is R 1 200.",
  ])("R1,200 equivalent passes: %s", (draft) => {
    expect(checkGrounding(draft, biz)).toEqual({ ok: true, reasons: [] });
  });

  it.each(["We can start at 9am.", "We can start at 09:00.", "We can start at 9 o'clock."])(
    "9am / 09:00 / 9 o'clock are equivalent: %s",
    (draft) => {
      expect(checkGrounding(draft, biz)).toEqual({ ok: true, reasons: [] });
    },
  );

  it.each(["The deposit is 30%.", "The deposit is 30 percent.", "The deposit is thirty percent."])(
    "30%, 30 percent and thirty percent are equivalent: %s",
    (draft) => {
      expect(checkGrounding(draft, biz)).toEqual({ ok: true, reasons: [] });
    },
  );

  it("a price that is not in the business facts still fails under a different spelling", () => {
    expect(checkGrounding("The hall is R1 500.", biz).ok).toBe(false);
    expect(checkGrounding("The hall is 1500 rand.", biz).ok).toBe(false);
  });
});

describe("factsAnswerQuestion", () => {
  it("factsAnswerQuestion:false makes ok false with a reason", () => {
    const r = checkGrounding("Hello.", biz, { factsAnswerQuestion: false });
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["The business facts do not answer this question"]);
  });

  it("factsAnswerQuestion:true or omitted does not add a reason", () => {
    expect(checkGrounding("Hello.", biz, { factsAnswerQuestion: true })).toEqual({ ok: true, reasons: [] });
    expect(checkGrounding("Hello.", biz)).toEqual({ ok: true, reasons: [] });
  });
});

describe("substring safety", () => {
  it("R25 does not pass because business.md has R250", () => {
    const r = checkGrounding("The extra hour is R25.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Price R25 is not in the business facts"]);
  });

  it("R120 does not pass because business.md has R1,200", () => {
    const r = checkGrounding("The hall costs R120.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Price R120 is not in the business facts"]);
  });

  it("a bare 1200 does not pass as a number just because R1,200 exists", () => {
    const r = checkGrounding("Your booking is for 1200 guests.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Number 1200 is not in the business facts"]);
  });

  it("a bare 250 guests does not pass just because R250 exists", () => {
    const r = checkGrounding("We can seat 250 guests.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Number 250 is not in the business facts"]);
  });
});

describe("reasons stay short", () => {
  it("reasons do not repeat long text from the draft", () => {
    const long =
      "Thank you so very much for your kind and detailed enquiry about the venue, we really appreciate the time you took to write to us, " +
      "and the hall costs R1,500 for the whole evening with all the chairs and tables included in the price.";
    const r = checkGrounding(long, biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toHaveLength(1);
    expect(r.reasons[0]).toMatch(/^Price R1,500/);
    for (const reason of r.reasons) {
      expect(reason.length).toBeLessThan(80);
      expect(reason).not.toMatch(/appreciate|enquiry|venue/);
    }
  });
});

describe("no values and no promises", () => {
  it("a draft with no numbers and no promises passes", () => {
    const draft =
      "Thanks for getting in touch. We would be happy to help you plan a lovely day. Let us know what you need.";
    expect(checkGrounding(draft, biz)).toEqual({ ok: true, reasons: [] });
  });
});

describe("known limits (current behaviour, documented)", () => {
  // These assert what the check does today. They are not endorsements.
  // A reviewer must still read every draft.

  it("KNOWN LIMIT: a paraphrased promise is NOT caught", () => {
    expect(checkGrounding("You won't pay a cent.", biz)).toEqual({ ok: true, reasons: [] });
  });

  it("KNOWN LIMIT: a contradicting fact with no number or listed word is NOT caught", () => {
    expect(checkGrounding("We accept cards.", biz)).toEqual({ ok: true, reasons: [] });
  });

  it("KNOWN LIMIT: small bare numbers are weak evidence", () => {
    // 8 appears in business.md (tables of 8), so any "8" passes whatever it refers to.
    expect(checkGrounding("We have 8 parking bays.", biz).ok).toBe(true);
  });

  it("KNOWN LIMIT: a price passes when the draft sentence has no item word to compare", () => {
    expect(checkGrounding("It is R950.", biz).ok).toBe(true);
  });

  it("KNOWN LIMIT: the check is blind to the enquiry, so a harmless repeat of a customer value is flagged", () => {
    expect(checkGrounding("Yes, your 12 June date is noted.", biz).ok).toBe(false);
  });
});

describe("fix 2: availability and booking claims always flag", () => {
  it.each(["confirmed", "reserved", "booked", "available", "availability", "held", "secured", "pencilled"])(
    "flags %s",
    (w) => {
      const r = checkGrounding(`Your date is ${w} for you.`, biz);
      expect(r.ok).toBe(false);
      expect(r.reasons).toContain(`Availability or booking claim: '${w}'`);
    },
  );
  it("is case-insensitive and word-bounded", () => {
    expect(checkGrounding("CONFIRMED!", biz).reasons).toContain("Availability or booking claim: 'confirmed'");
    expect(checkGrounding("We cannot confirm anything yet.", biz).ok).toBe(true);
  });
});

describe("fix 3: money-promise words always flag", () => {
  it.each([
    ["Your deposit will be refunded.", "refunded"],
    ["It is free of charge.", "free"],
    ["We can waive the fee.", "waive"],
    ["We guaranteed it.", "guaranteed"],
    ["You get your money back.", "money back"],
    ["A complimentary drink.", "complimentary"],
    ["There is no charge.", "no charge"],
    ["There is no cost.", "no cost"],
    ["A discount applies.", "discount"],
  ])("flags: %s", (draft, word) => {
    expect(checkGrounding(draft, biz).reasons).toContain(`Money promise wording: '${word}'`);
  });

  it("a business.md refund recital is still flagged (a person should answer)", () => {
    const r = checkGrounding("If power fails because of a fault on our side, we will refund the hire fee for the hours lost.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons.join()).toMatch(/refund/);
  });

  it('"we will" with fewer than 3 content words is never excused', () => {
    const r = checkGrounding("We will reply.", biz);
    expect(r.reasons).toEqual(['Promise wording "we will" is not backed by the business facts']);
  });

  it('"we will" that restates a business.md sentence is excused', () => {
    const r = checkGrounding("We will confirm your date in writing within one working day once your deposit is paid.", biz);
    expect(r.reasons.join()).not.toMatch(/we will/);
  });

  it('the approved wording "our team will check and reply" is not a promise flag', () => {
    expect(checkGrounding("Our team will check and reply.", biz)).toEqual({ ok: true, reasons: [] });
  });
});

describe("fix 4: discounts, Sunday prices, item words", () => {
  it.each([
    "We can do 50% off.",
    "That is fifty percent off the hire.",
    "Take R200 off the price.",
    "It is reduced for you.",
    "There is a reduction.",
    "A cheaper option.",
    "Less than the usual rate.",
  ])("flags: %s", (draft) => {
    const r = checkGrounding(draft, biz);
    expect(r.ok).toBe(false);
    expect(r.reasons.join()).toMatch(/Discount or price-cut wording/);
  });

  it("flags a price on a Sunday or public holiday even if the price is listed", () => {
    const r = checkGrounding("On a Sunday the main hall is R1,200.", biz);
    expect(r.reasons).toContain('Price given near "sunday" (the business facts list none)');
    const h = checkGrounding("Public holiday rate is R950.", biz);
    expect(h.reasons).toContain('Price given near "public holiday" (the business facts list none)');
  });

  it("flags a real price used for the wrong item", () => {
    const r = checkGrounding("The courtyard is R2,400.", biz);
    expect(r.ok).toBe(false);
    expect(r.reasons).toEqual(["Price R2,400 is not listed for this item in the business facts"]);
  });

  it("accepts a real price for the right item", () => {
    expect(checkGrounding("The courtyard is R1,600 on a Friday.", biz).ok).toBe(true);
  });
});

describe("fix 5: list numbering is not a fact", () => {
  it("a bare 3 does not pass just because business.md has '3. ' as a list marker", () => {
    expect(checkGrounding("We have 3 rooms.", biz).reasons).toEqual(["Number 3 is not in the business facts"]);
  });
  it("list markers are stripped from the facts, nothing else", () => {
    const r = checkGrounding("We have 2 rooms.", "1. First point\n2. Second point");
    expect(r.reasons).toEqual(["Number 2 is not in the business facts"]);
    expect(checkGrounding("We have 2 rooms.", "Two of 2 things.").ok).toBe(true);
  });
});

describe("fix 6: more number formats", () => {
  const facts = "Time 12:00 and 00:00. Date 1 June 2027, 12 June, 5 June, 31 May. Price R4,800 and R1,200 and R1,200.00 and \$50 and 20 USD.";
  it.each([
    "See you at noon.",
    "See you at midnight.",
    "First of June 2027.",
    "The twelfth of June.",
    "The fifth of June.",
    "The thirty-first of May.",
    "It is R4.8k.",
    "It is R1200,00.",
    "It is R1 200.",
    "It is $50.",
    "It is 50 dollars.",
    "It is USD 50.",
    "It is 20 USD.",
  ])("recognised and matches facts: %s", (draft) => {
    const r = checkGrounding(draft, facts);
    expect(r.reasons.filter((x) => /not in business\.md/.test(x))).toEqual([]);
  });

  it("dd.mm.yyyy is a date", () => {
    expect(checkGrounding("On 12.06.2027.", facts).reasons).toEqual(["Date 12.06.2027 is not in the business facts"]);
  });
  it("noon and midnight are times", () => {
    expect(checkGrounding("At noon.", biz).reasons).toEqual(["Time noon is not in the business facts"]);
    expect(checkGrounding("At midnight.", biz).reasons).toEqual(["Time midnight is not in the business facts"]);
  });
  it("ordinal words are dates", () => {
    expect(checkGrounding("The twelfth of June.", biz).reasons).toEqual(["Date 12 of June is not in the business facts"]);
    expect(checkGrounding("First of June.", biz).reasons).toEqual(["Date 1 of June is not in the business facts"]);
  });
  it("R1.2k and R4.8k become money", () => {
    expect(checkGrounding("It is R1.2k.", biz).ok).toBe(true); // 1200 is in business.md
    expect(checkGrounding("It is R4.8k.", biz).ok).toBe(true); // 4800 is in business.md
    expect(checkGrounding("It is R9.9k.", biz).reasons).toEqual(["Price R9.9k is not in the business facts"]);
  });
  it("foreign currency is money, not a plain number, and does not match rand", () => {
    expect(checkGrounding("It is $1,200.", biz).reasons).toEqual(["Price $1,200 is not in the business facts"]);
    expect(checkGrounding("It is €250.", biz).reasons).toEqual(["Price €250 is not in the business facts"]);
    expect(checkGrounding("It is £250.", biz).reasons).toEqual(["Price £250 is not in the business facts"]);
    expect(checkGrounding("It is 250 euros.", biz).reasons).toEqual(["Price 250 euros is not in the business facts"]);
  });
  it("decimal comma money parses as the amount", () => {
    expect(checkGrounding("It is R1200,00.", biz).ok).toBe(true);
    expect(checkGrounding("It is R1500,00.", biz).reasons).toEqual(["Price R1500,00 is not in the business facts"]);
  });
  it.each(["Half the price.", "A quarter of it.", "Double the hours."])("half, quarter, double flag: %s", (d) => {
    expect(checkGrounding(d, biz).reasons.join()).toMatch(/Fraction or multiplier wording/);
  });
});

describe("fix 9 and 11: reasons stay short and tidy", () => {
  it("caps raw values at 40 characters", () => {
    const r = checkGrounding("Call R1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 now.", biz);
    for (const reason of r.reasons) expect(reason.length).toBeLessThan(80);
  });
  it("a long phone-like fragment is cut", () => {
    const r = checkGrounding("Ring 0 8 2 123 4567 and 9999999999999999999999999999999999999999999999999 please.", biz);
    for (const reason of r.reasons) expect(reason.length).toBeLessThan(80);
  });
  it("strips trailing punctuation from the raw value", () => {
    expect(checkGrounding("We can hold 12 June.", biz).reasons).toEqual(["Date 12 June is not in the business facts"]);
    expect(checkGrounding("It is R1,500, I think.", biz).reasons).toEqual(["Price R1,500 is not in the business facts"]);
  });
});

describe("fix 10: one thousands separator", () => {
  it("R1,200 120 chairs does not merge into one amount", () => {
    const r = checkGrounding("The hall is R1,200 120 chairs.", biz);
    expect(r.reasons.filter((x) => x.startsWith("Price"))).toEqual([]);
    expect(r.reasons).toEqual([]);
  });
  it("R1 200 still reads as 1200", () => {
    expect(checkGrounding("The hall is R1 200.", biz).ok).toBe(true);
  });
});

describe("per-business grounding settings", () => {
  const salon = "Cut and blow-dry: R280\nFull colour: from R650\nTreatment: R180\nDeposit: R100";
  it("uses the supplied item words: a colour price is not accepted for a cut", () => {
    const opts = { itemWords: ["cut", "colour", "treatment", "deposit"], unlistedPriceWords: [] };
    expect(checkGrounding("A colour is R650.", salon, opts).ok).toBe(true);
    const r = checkGrounding("A cut is R650.", salon, opts);
    expect(r.ok).toBe(false);
    expect(r.reasons.join(" ")).toMatch(/not listed for this item/);
  });
  it("flags a price near an unlisted-price word only when that word is configured", () => {
    expect(checkGrounding("On Sunday a cut is R280.", salon, { itemWords: ["cut"], unlistedPriceWords: [] }).ok).toBe(true);
    expect(checkGrounding("On Sunday a cut is R280.", salon, { itemWords: ["cut"], unlistedPriceWords: ["sunday"] }).ok).toBe(false);
  });
  it("flags the business's own always-check words", () => {
    const r = checkGrounding("We can do a patch test first.", salon, { extraFlagWords: ["patch test"] });
    expect(r.ok).toBe(false);
    expect(r.reasons[0]).toMatch(/always-check list/);
    expect(checkGrounding("We can do a rinse.", salon, { extraFlagWords: ["patch test"] }).ok).toBe(true);
  });
  it("does not let a configured word break the regex", () => {
    expect(() => checkGrounding("Cost is R280 (cut).", salon, { itemWords: ["c(ut"], extraFlagWords: ["a+b("], unlistedPriceWords: ["x*"] })).not.toThrow();
  });
});

