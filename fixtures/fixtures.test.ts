import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fileSchema, type FixtureFile } from "./schema";

function load(name: string): unknown {
  return JSON.parse(readFileSync(join(__dirname, name), "utf8"));
}

const tuning: FixtureFile = fileSchema.parse(load("enquiries.tuning.json"));
const holdout: FixtureFile = fileSchema.parse(load("enquiries.holdout.json"));

describe("fixture files", () => {
  it("tuning file is valid and has 12 cases", () => {
    expect(tuning.set).toBe("tuning");
    expect(tuning.cases).toHaveLength(12);
  });

  it("holdout file is valid and has 5 cases", () => {
    expect(holdout.set).toBe("holdout");
    expect(holdout.cases).toHaveLength(5);
  });

  it("ids are unique across both files", () => {
    const ids = [...tuning.cases, ...holdout.cases].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
