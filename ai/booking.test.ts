import { describe, expect, it } from "vitest";
import { mergeReadings } from "../lib/details";

const now = Date.UTC(2026, 11, 13);
const none = { item: null, date: null, weekday: null, hours: null, guests: null, start: null, hold: null };

describe("combining the pattern and AI readings", () => {
  it("keeps what both see", () => {
    expect(mergeReadings({ item: "Main hall", weekday: 5, hours: 4 }, { ...none, item: "Main hall", weekday: 5, hours: 4 }, now)).toMatchObject({ item: "Main hall", weekday: 5, hours: 4 });
  });

  it("drops what they disagree on", () => {
    const out = mergeReadings({ item: "Main hall", weekday: 5, hours: 24 }, { ...none, item: "Main hall", weekday: 6, hours: 3 }, now);
    expect(out.weekday).toBeUndefined();
    expect(out.hours).toBeUndefined();
  });

  it("lets the AI fill a gap, and says so", () => {
    const out = mergeReadings({ weekday: 5 }, { ...none, item: "Main hall", weekday: 5, hours: 5 }, now);
    expect(out).toMatchObject({ item: "Main hall", hours: 5 });
    expect(out.checkNote).toContain("check");
  });

  it("never lets the AI settle what the patterns found unclear, or use a past date", () => {
    expect(mergeReadings({ date: undefined, weekday: undefined }, { ...none, date: "2027-06-11" }, now).date).toBeUndefined();
    expect(mergeReadings({}, { ...none, date: "2025-06-11" }, now).date).toBeUndefined();
  });

  it("passes on a reason to price by hand", () => {
    // Labelled as the AI's, so the owner can tell it from a pattern finding; the pattern's own reason wins.
    expect(mergeReadings({}, { ...none, hold: "asks for a discount." }, now).hold).toBe("AI noted: asks for a discount");
    expect(mergeReadings({ hold: "the message asks for a repeat booking" }, { ...none, hold: "x" }, now).hold).toBe("the message asks for a repeat booking");
  });
});

describe("what the AI reading may not do", () => {
  it("does not turn a start-time disagreement into an unchecked price", () => {
    const out = mergeReadings({ start: "21:00" }, { ...none, start: "19:00" }, now);
    expect(out.start).toBeUndefined();
    expect(out.startUnclear).toBe(true);
  });

  it("marks details only it saw as unconfirmed", () => {
    expect(mergeReadings({}, { ...none, item: "Main hall", weekday: 1, hours: 4 }, now).unconfirmed).toBe(true);
  });
});
