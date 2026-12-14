import { describe, expect, it } from "vitest";
import { shortTime, snippetOf } from "./inbox";

describe("snippetOf", () => {
  it("drops a short greeting line and collapses whitespace", () => {
    expect(snippetOf("Hi there,\n\nWhat does the main hall cost?\nAnd   how do I book?")).toBe("What does the main hall cost? And how do I book?");
  });

  it("keeps a body that is only a greeting-like line", () => {
    expect(snippetOf("Hello,")).toBe("Hello,");
  });

  it("keeps a first line that merely starts with a greeting word but is long", () => {
    const long = "Hi, " + "x".repeat(60);
    expect(snippetOf(`${long}\nSecond line`)).toBe(`${long} Second line`);
  });

  it("cuts long text at 160 characters", () => {
    const out = snippetOf("a ".repeat(200));
    expect(out.length).toBeLessThanOrEqual(161);
    expect(out.endsWith("…")).toBe(true);
  });

  it("returns plain text without interpreting markup", () => {
    expect(snippetOf("<b>bold</b> & more")).toBe("<b>bold</b> & more");
  });
});

describe("shortTime", () => {
  // 2026-12-12 12:00 UTC = 14:00 in Johannesburg (UTC+2)
  const now = Date.UTC(2026, 11, 12, 12, 0);
  it("shows the clock for today and the day for other days", () => {
    expect(shortTime(Date.UTC(2026, 11, 12, 17, 47), now)).toBe("19:47");
    expect(shortTime(Date.UTC(2026, 11, 11, 10, 0), now)).toBe("11 Dec");
  });
  it("uses Johannesburg midnight, not UTC", () => {
    // 22:30 UTC on 11 Dec is 00:30 on 12 Dec in Johannesburg: still "today"
    expect(shortTime(Date.UTC(2026, 11, 11, 22, 30), now)).toBe("00:30");
  });
});
