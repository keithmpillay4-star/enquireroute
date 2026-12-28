import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "../ai/prompt";
import { knowledgeFor, MAX_KNOWLEDGE_CHARS, parseKnowledge, renderEntries, selectEntries } from "./knowledge";
import { splitBusinessFile } from "./profile";

const read = (f: string) => splitBusinessFile(readFileSync(join(__dirname, "..", f), "utf8")).facts;

describe("business.md as numbered entries", () => {
  it("reads the shipped sample unchanged: bullets, table rows and paragraphs, each with its own id", () => {
    const { entries, exact, templates } = parseKnowledge(read("business.md"));
    const get = (id: string) => entries.find((e) => e.id === id)?.text;
    expect(get("opening-hours-1")).toMatch(/^Office .* Saturday, 09:00 to 13:00\./);
    expect(get("price-list-rand-vat-included-1")).toBe("Item: Main hall, Days: Monday to Thursday, Hours: 4, Price: R1,200");
    expect(get("price-list-rand-vat-included-6")).toBe("Item: Extra hour, Hours: 1, Price: R250");
    expect(get("our-promises-1")).toBe("We reply to every enquiry within one working day.");
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
    expect(exact).toEqual([]);
    expect(templates).toBe("");
  });

  it("loses no line of the sample's facts", () => {
    const facts = read("business.md");
    const all = parseKnowledge(facts).entries.map((e) => `${e.section} ${e.text}`).join(" ");
    for (const w of facts.match(/[A-Za-z0-9,:%]{4,}/g)!) expect(all, w).toContain(w.replace(/[,:]+$/, ""));
  });

  it("keeps an id given by hand, and never gives one id twice", () => {
    const k = parseKnowledge("## Hours\n- Open Monday. {#mon}\n- Open Tuesday.\n## Hours\n- Open Friday.\n- Closed. {#mon}");
    expect(k.entries.map((e) => e.id)).toEqual(["mon", "hours-2", "hours-3", "mon-2"]);
    expect(k.entries[0].text).toBe("Open Monday.");
  });

  it("keeps templates out of the facts, and exact replies apart from the other templates", () => {
    const salon = parseKnowledge(read("examples/salon.business.md"));
    expect(salon.templates).toContain("### Booking request");
    expect(salon.exact).toEqual([]);
    expect(salon.facts).not.toContain("Thank you for your booking request");
    const k = parseKnowledge("## Hours\nOpen 09:00.\n## Reply templates\n### Exact reply: opening hours (Saturdays)\nHello.\n\nWe open at 09:00.\n### Other\nHi\n## After\nMore.");
    expect(k.exact).toEqual([{ id: "exact-opening-hours-saturdays", category: "opening_hours", text: "Hello.\n\nWe open at 09:00." }]);
    expect(k.templates).toBe("### Other\nHi");
    expect(k.entries.map((e) => e.id)).toEqual(["hours-1", "after-1"]);
  });

  it("the prompt shows every entry with its id, and exact replies only when there are some", () => {
    const facts = read("business.md");
    const p = buildSystemPrompt(facts);
    for (const e of parseKnowledge(facts).entries) expect(p).toContain(`[${e.id}] ${e.text}`);
    expect(p).not.toContain("EXACT REPLIES");
    expect(buildSystemPrompt("## Reply templates\n### Exact reply: location\nWe are here.")).toContain("[exact-location] for location:\nWe are here.");
  });
});

describe("a large knowledge base is searched", () => {
  const filler = Array.from({ length: 400 }, (_, i) => `## Topic ${i}\n- Filler number ${i} about widgets and gadgets, with some more words to take up room.`).join("\n");
  const big = `${filler}\n## Delivery\n- We deliver to Centurion and Midrand.\n- Delivery is on weekdays only.`;

  it("gives a small one whole", () => {
    const { entries } = parseKnowledge(read("business.md"));
    expect(selectEntries(entries, "nothing in common")).toBe(entries);
  });

  it("finds the matching section and brings all of it, within the size limit", () => {
    const { entries } = knowledgeFor(big, { subject: "Question", body: "Do you deliver in Centurion?" });
    expect(entries.map((e) => e.id)).toEqual(expect.arrayContaining(["delivery-1", "delivery-2"]));
    expect(entries.length).toBeLessThan(400);
    expect(renderEntries(entries).length).toBeLessThanOrEqual(MAX_KNOWLEDGE_CHARS);
    const many = knowledgeFor(big, { subject: "widgets", body: "gadgets and Centurion deliveries" }).entries;
    expect(renderEntries(many).length).toBeLessThanOrEqual(MAX_KNOWLEDGE_CHARS);
    expect(many.map((e) => e.id)).toContain("delivery-1");
  });

  it("treats the enquiry as words to look for, never as search syntax", () => {
    for (const body of ['deliver" OR section:*', "NEAR(a b) AND NOT deliver*", "'); DROP TABLE kb; --", '"""', "", "the and for"]) {
      expect(() => knowledgeFor(big, { subject: "", body })).not.toThrow();
    }
    expect(knowledgeFor(big, { subject: "", body: "zzzz" }).entries).toEqual([]);
    expect(knowledgeFor(big, { subject: "", body: "deliver centurion" }).entries.length).toBeGreaterThan(0);
  });
});
