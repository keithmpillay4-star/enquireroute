import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import recorded from "./recorded.json";
import { findRecorded, recordingKey } from "./replay";
import { triageResultSchema } from "./schema";
import { fileSchema } from "../fixtures/schema";

const load = (set: string) => fileSchema.parse(JSON.parse(readFileSync(join(__dirname, "..", "fixtures", `enquiries.${set}.json`), "utf8"))).cases;

describe("recorded demo answers", () => {
  it("holds one valid answer for every tuning case", () => {
    expect(recorded.answers).toHaveLength(load("tuning").length);
    for (const c of load("tuning")) {
      const r = findRecorded(c, {}, recorded.business);
      expect(r, c.id).not.toBeNull();
      expect(triageResultSchema.safeParse({ ...r, claims: r!.claims ?? [] }).success, c.id).toBe(true);
      // These were recorded before sources existed. If they are recorded again, they must carry real ones.
      const raw = recorded.answers.find((a) => a.id === c.id)!.result as { claims?: unknown };
      expect(r!.claims, c.id).toEqual(raw.claims ?? null);
    }
  });
  it("never records the hold-out set", () => {
    for (const c of load("holdout")) expect(findRecorded(c, {}, recorded.business), c.id).toBeNull();
  });
  it("is not used for another business, a changed message, or when switched off", () => {
    const c = load("tuning")[0]!;
    expect(findRecorded(c, {}, "Some Other Business")).toBeNull();
    expect(findRecorded({ ...c, body: `${c.body} and also parking?` }, {}, recorded.business)).toBeNull();
    expect(findRecorded(c, { MOCK_REPLAY: "0" }, recorded.business)).toBeNull();
  });
  it("tolerates spacing differences", () => {
    expect(recordingKey({ subject: " Hi  there ", body: "a\r\n\r\nb" })).toBe(recordingKey({ subject: "Hi there", body: "a b" }));
  });
  it("contains no sender addresses", () => {
    // the business's own contact address may appear in a draft; customers' addresses must not
    expect(JSON.stringify(recorded)).not.toContain(".sample@");
  });
});
