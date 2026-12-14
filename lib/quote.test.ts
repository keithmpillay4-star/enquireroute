import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractDetails } from "./details";
import { loadProfile, splitBusinessFile } from "./profile";
import { isHoliday, money, parseDays, parsePriceList, quoteFor } from "./quote";

const facts = splitBusinessFile(readFileSync(join(__dirname, "..", "business.md"), "utf8")).facts;
const list = parsePriceList(facts);
const rules = loadProfile().quote;
const now = Date.UTC(2026, 11, 13);
const total = (d: Parameters<typeof quoteFor>[1]) => {
  const q = quoteFor(list, d, rules);
  return q.ok ? money(q.cents, list.currency) : null;
};

describe("price list", () => {
  it("reads the sample table", () => {
    expect(list.items).toEqual(["Main hall", "Garden courtyard"]);
    expect(list.extraHourCents).toBe(25_000);
    expect(parseDays("Monday to Thursday")).toEqual([1, 2, 3, 4]);
    expect(parseDays("Friday or Saturday")).toEqual([5, 6]);
  });

  it("adds up in code", () => {
    expect(total({ item: "Main hall", weekday: 4, hours: 4 })).toBe("R1,200");
    expect(total({ item: "Main hall", date: "2027-06-12", hours: 4 })).toBe("R2,400");
    expect(total({ item: "Main hall", weekday: 2, hours: 6 })).toBe("R1,700");
    expect(total({ item: "Main hall", weekday: 6, hours: 8 })).toBe("R4,800");
    expect(total({ item: "Garden courtyard", weekday: 5, hours: 2 })).toBe("R1,600");
  });

  it("says why when it cannot price", () => {
    expect(quoteFor(list, { item: "Main hall", weekday: 0, hours: 4 }, rules)).toMatchObject({ ok: false, blocked: expect.stringContaining("Sunday") });
    expect(quoteFor(list, { item: "Main hall", weekday: 5, hours: 6, start: "20:00" }, rules)).toMatchObject({ ok: false, blocked: expect.stringContaining("23:00") });
    expect(quoteFor(list, {}, rules)).toMatchObject({ ok: false, missing: ["item"] });
    expect(quoteFor(list, { item: "Main hall" }, rules)).toMatchObject({ ok: false, missing: ["day", "hours"] });
  });

  it("works for a fixed-price business, and never quotes a 'from' price", () => {
    const salon = parsePriceList("## Price list\n| Item | Price |\n|---|---|\n| Cut and blow-dry | R280 |\n| Full colour | from R650 |\n");
    expect(salon.items).toEqual(["Cut and blow-dry"]);
    expect(quoteFor(salon, {})).toMatchObject({ ok: true, cents: 28_000 });
  });
});

describe("extractDetails", () => {
  it("finds the date, hours, guests and space", () => {
    expect(extractDetails("Booking", "We would like the main hall for Saturday 12 June for a 60-person birthday, 4 hours.", list.items, now)).toEqual({ item: "Main hall", date: "2027-06-12", hours: 4, guests: 60 });
    expect(extractDetails("Price", "What does the main hall cost for four hours on a Thursday afternoon?", list.items, now)).toEqual({ item: "Main hall", weekday: 4, hours: 4 });
  });
});

describe("the salon example", () => {
  it("prices its fixed services and leaves the 'from' price to a person", () => {
    const salon = parsePriceList(splitBusinessFile(readFileSync(join(__dirname, "..", "examples", "salon.business.md"), "utf8")).facts);
    expect(salon.items).toEqual(["Cut and blow-dry", "Treatment"]);
    expect(quoteFor(salon, { item: "Treatment" })).toMatchObject({ ok: true, cents: 18_000 });
  });
});

describe("wording that must not produce a wrong price", () => {
  const priced = (body: string, subject = "Price") => total(extractDetails(subject, body, list.items, now));

  it.each([
    "Main hall on a Saturday for 9 hours",
    "Main hall on a Saturday for 12 hours",
    "Main hall for 4 hours, but not on a Friday",
    "Main hall Friday from 6pm, 7 hours",
    "Main hall Friday, 20:00 to 02:00",
    "Main hall on Friday 12 June 2027 for 4 hours",
    "Main hall on 12 June 2025 for 4 hours",
    "Main hall or garden courtyard, Friday, 4 hours",
    "Main hall, Friday or Saturday, 4 hours",
    "Main hall Friday, 4 hours, or maybe 6 hours",
  ])("leaves to the owner: %s", (body) => {
    expect(priced(body)).toBeNull();
  });

  it.each([
    ["Main hall Friday. We can give 24 hours notice. The event is 3 hours.", "R2,400"],
    ["Main hall Friday for 3 hours.\nOffice hours Mon-Fri 8 hours a day", "R2,400"],
    ["The garden courtyard instead of the main hall, Friday, 4 hours", "R1,600"],
    ["Main hall Friday 6pm to 11pm", "R2,650"],
    ["Main hall on Saturday 12 June 2027 for 4 hours", "R2,400"],
    ["Garden courtyard Friday 4 hours\n\nOn Mon, 1 Dec 2026, Venue <v@example.com> wrote:\n> Main hall, Thursday, 8 hours", "R1,600"],
  ])("prices: %s", (body, want) => {
    expect(priced(body)).toBe(want);
  });

  it("ignores the old subject of a reply", () => {
    expect(priced("Actually the garden courtyard, Friday, 4 hours", "Re: Price for the main hall")).toBe("R1,600");
  });

  it("asks again, without the old value, when a reply is unclear", () => {
    const old = { item: "Main hall", weekday: 5, hours: 4 };
    const next = { ...old, ...extractDetails("Re: Price", "Sorry, not Friday after all.", list.items, now) };
    expect(quoteFor(list, next, rules)).toMatchObject({ ok: false, missing: ["day"] });
  });
});

describe("public holidays", () => {
  it("are left to the owner, including the Monday after a Sunday one", () => {
    expect(isHoliday("2027-04-27", rules.holidays!)).toBe(true);
    expect(isHoliday("2027-03-22", rules.holidays!)).toBe(true); // 21 March 2027 is a Sunday
    expect(isHoliday("2027-06-12", rules.holidays!)).toBe(false);
    expect(total({ item: "Main hall", date: "2027-04-27", hours: 4 })).toBeNull();
  });
});

describe("more wording that must not price", () => {
  const read_ = (body: string) => extractDetails("Price", body, list.items, now);

  it.each([
    "Main hall on Saturday for 4 hours, starting 9pm or maybe 7pm",
    "Courtyard on Monday for 3.5 hours",
    "Courtyard on Monday for 4 hours 30 minutes",
    "Courtyard on Monday for four and a half hours",
    "Courtyard on Monday from 18:00 to 22:30",
  ])("does not price: %s", (body) => {
    expect(total(read_(body))).toBeNull();
  });

  it("does not switch space on 'no courtyard'", () => {
    expect(read_("No courtyard needed, just confirming the main hall").item).toBe("Main hall");
    expect(read_("No courtyard needed, just confirming").item).toBeUndefined();
  });

  it("ignores wrapped and header-style quoted mail", () => {
    const outlook = "Courtyard Friday 4 hours\n\nFrom: Tamboti Room\nSent: Monday 10:00\nSubject: price\nMain hall 8 hours";
    const wrapped = "Courtyard Friday 4 hours\n\nOn Mon, 7 Dec 2026 at 10:00, The Tamboti\nRoom Team\n<hello@example.com> wrote:\nMain hall 8 hours";
    for (const body of [outlook, wrapped]) {
      expect(read_(body)).toEqual({ item: "Garden courtyard", weekday: 5, hours: 4 });
    }
  });
});

describe("added time, several bookings, start limits", () => {
  const read_ = (body: string) => extractDetails("Price", body, list.items, now);

  it.each([
    "Courtyard on Tuesday for 4 hrs plus 1 extra hour for cleanup",
    "Courtyard on Tuesday, 4 hours of party and an hour to clean up",
    "Courtyard on Tuesday, 4 hours, plus setup the hour before",
    "Courtyard Tuesday 4 hours, and another 2 hours for setup",
    "Main hall Thursday 4 hours. How much is an extra hour?",
  ])("asks for the total length: %s", (body) => {
    const d = read_(body);
    expect(d.hours).toBeUndefined();
    expect(quoteFor(list, d, rules)).toMatchObject({ ok: false, missing: ["hours"] });
  });

  it.each([
    ["Main hall on Monday 4 hours, twice", "repeat booking"],
    ["Main hall Mondays 4 hours for the next 3 weeks", "repeat booking"],
    ["Main hall on Monday and Tuesday, 4 hours each", "repeat booking"],
    ["Main hall Thursday for 4 hours, 2 x", "repeat booking"],
    ["Main hall Thursday 4 hours, 3 sessions", "repeat booking"],
    ["Main hall, Saturday 4 hours, 2-day conference", "repeat booking"],
    ["Main hall Thursday 4 hours, then Friday 4 hours", "more than one day"],
    ["Main hall on 12 and 19 June for 4 hours", "more than one day"],
    ["Main hall on the 5th, 12th and 19th of March for 4 hours", "more than one day"],
    ["Could we hire both the main hall and the courtyard on Friday for 4 hours?", "more than one space"],
    ["Main hall for 4 hours on Friday. We'd also like the courtyard for drinks after.", "more than one space"],
    ["Main hall Friday 4 hours, is there a discount for charities?", "discount"],
  ])("leaves it to the owner: %s", (body, why) => {
    const q = quoteFor(list, read_(body), rules);
    expect(q).toMatchObject({ ok: false, blocked: expect.stringContaining(why) });
  });

  it("still asks which one when the customer offers a choice", () => {
    expect(quoteFor(list, read_("Main hall or garden courtyard, Friday, 4 hours"), rules)).toMatchObject({ ok: false, missing: ["item"] });
    expect(quoteFor(list, read_("Main hall Thursday 4 hours (Friday as a backup)"), rules)).toMatchObject({ ok: false, missing: ["day"] });
  });

  it("does not treat a day name next to its own date as two days", () => {
    expect(total(read_("Main hall on Saturday 12 June 2027 for 4 hours"))).toBe("R2,400");
  });

  it("leaves it to the owner when the message asks about an extra not on the price list", () => {
    const words = loadProfile().quote.holdWords;
    expect(words).toContain("catering");
    const d = extractDetails("Price", "Price for the main hall on a Friday, 4 hours, and can you also include catering for 50?", list.items, now, words);
    expect(quoteFor(list, d, rules)).toMatchObject({ ok: false, blocked: expect.stringContaining("catering") });
    expect(total(extractDetails("Price", "Main hall Friday 4 hours", list.items, now, words))).toBe("R2,400");
  });

  it("will not price a start before the earliest start", () => {
    expect(rules.earliestStart).toBe("08:00");
    expect(quoteFor(list, read_("Main hall Thursday from 6am for 4 hours"), rules)).toMatchObject({ ok: false, blocked: expect.stringContaining("08:00") });
    expect(total(read_("Main hall Thursday 9am-1pm"))).toBe("R1,200");
  });
});
