import { describe, expect, it } from "vitest";
import { summariseWaiting } from "./overview";

const row = (status: string, category: string | null, needsPerson = false) =>
  ({ status, category, needsPerson }) as Parameters<typeof summariseWaiting>[0][number];

describe("summariseWaiting", () => {
  it("is empty when nothing is waiting", () => {
    expect(summariseWaiting([])).toEqual({ waiting: 0, needsPerson: 0, byCategory: [] });
    expect(summariseWaiting([row("approved", "pricing")]).waiting).toBe(0);
  });

  it("counts only waiting enquiries and ranks categories", () => {
    const o = summariseWaiting([
      row("waiting", "pricing"),
      row("waiting", "pricing", true),
      row("waiting", "booking"),
      row("approved", "booking"),
      row("failed", null, true),
    ]);
    expect(o.waiting).toBe(3);
    expect(o.needsPerson).toBe(1);
    expect(o.byCategory).toEqual([
      { label: "Pricing", count: 2 },
      { label: "Booking", count: 1 },
    ]);
  });

  it("puts unsorted last even when it is the biggest group", () => {
    const o = summariseWaiting([row("waiting", null), row("waiting", null), row("waiting", "pricing")]);
    expect(o.byCategory).toEqual([
      { label: "Pricing", count: 1 },
      { label: "Not sorted yet", count: 2 },
    ]);
  });

  it("names a missing category and breaks ties alphabetically", () => {
    const o = summariseWaiting([row("waiting", null), row("waiting", "general"), row("waiting", "booking")]);
    expect(o.byCategory.map((c) => c.label)).toEqual(["Booking", "General", "Not sorted yet"]);
  });
});
