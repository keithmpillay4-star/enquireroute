import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_ITEM_WORDS, profileFrom, splitBusinessFile, wordList } from "./profile";

describe("business profile", () => {
  it("reads name, tagline and sign_off from the front matter", () => {
    const p = profileFrom("---\nname: Acme Salon\ntagline: Hair, Cape Town\nsign_off: Warm wishes, the Acme crew\n---\n# Facts\nOpen 9 to 5.");
    expect(p).toMatchObject({ name: "Acme Salon", tagline: "Hair, Cape Town", signOff: "Warm wishes, the Acme crew" });
  });
  it("builds a sign-off from the name when none is given", () => {
    expect(profileFrom("---\nname: Acme Salon\n---\nFacts").signOff).toBe("Kind regards, Acme Salon team");
  });
  it("falls back to defaults with no front matter", () => {
    expect(profileFrom("# Just facts")).toMatchObject({ name: "Your Business", tagline: "", signOff: "Kind regards, Your Business team", itemWords: DEFAULT_ITEM_WORDS, unlistedPriceWords: [], extraFlagWords: [] });
  });
  it("removes the front matter from the facts, and keeps the facts whole", () => {
    const { facts } = splitBusinessFile("---\nname: Acme\n---\n# Facts\nOpen 9 to 5.");
    expect(facts).toBe("# Facts\nOpen 9 to 5.");
    expect(facts).not.toMatch(/name:/);
  });
  it("handles CRLF line endings and ignores unknown or malformed lines", () => {
    const p = profileFrom("---\r\nname: Acme\r\nnonsense line\r\ncolour: blue\r\n---\r\nFacts");
    expect(p.name).toBe("Acme");
  });
  it("treats a --- later in the file as ordinary text", () => {
    expect(splitBusinessFile("# Facts\n---\nname: x\n---\n").front).toEqual({});
  });
  it("cuts very long values", () => {
    expect(profileFrom(`---\nname: ${"A".repeat(500)}\n---\n`).name.length).toBe(120);
  });

  it("reads the sample venue and the second sample business", () => {
    const venue = readFileSync("business.md", "utf8");
    expect(profileFrom(venue).name).toBe("The Tamboti Room");
    const salon = readFileSync("examples/salon.business.md", "utf8");
    expect(profileFrom(salon)).toMatchObject({ name: "Karoo Hair Studio", tagline: "Hair salon, Graaff-Reinet" });
    expect(splitBusinessFile(salon).facts).toMatch(/^\s*# Karoo Hair Studio/);
  });

  it("reads word lists, cleans them and caps them", () => {
    expect(wordList(" Hall, courtyard ,, x, Blow-Dry!, a very long word that is way over the thirty character cap ")).toEqual(["hall", "courtyard", "blow-dry"]);
    expect(wordList(undefined)).toEqual([]);
    expect(wordList(Array.from({ length: 50 }, (_, i) => `word${i}`).join(",")).length).toBe(30);
    const p = profileFrom("---\nname: X\nitem_words: cut, colour\nunlisted_price_words: sunday\nalways_flag: allergy\n---\n");
    expect(p).toMatchObject({ itemWords: ["cut", "colour"], unlistedPriceWords: ["sunday"], extraFlagWords: ["allergy"] });
  });
});
