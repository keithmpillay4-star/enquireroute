import { describe, expect, it } from "vitest";
import { estimateCostUsd } from "../ai/client";
import {
  buildResultsFilename,
  checkRealModeGate,
  estimateRealCost,
  listMismatches,
  renderResults,
  sanitiseModel,
  summarise,
  type CaseRecord,
} from "./eval-lib";

const rec = (o: Partial<CaseRecord>): CaseRecord => ({
  id: "T01", note: "a note", expectedCategory: "booking", expectedNeedsPerson: false,
  actualCategory: "booking", actualNeedsPerson: false, status: "waiting", reasons: [],
  inputTokens: 100, outputTokens: 50, ms: 10, costUsd: 0.001, callOk: true, ...o,
});
const cfg = { priceInPerMTok: 0.1, priceOutPerMTok: 0.5 };

describe("scoring", () => {
  const rs = [
    rec({ id: "T01" }),
    rec({ id: "T02", actualCategory: "pricing" }),
    rec({ id: "T03", actualNeedsPerson: true }),
    rec({ id: "T04", status: "failed", actualCategory: null, actualNeedsPerson: true, expectedNeedsPerson: true }),
  ];
  it("counts matches, failures and totals", () => {
    const s = summarise(rs);
    expect(s).toMatchObject({ n: 4, categoryCorrect: 2, needsPersonCorrect: 2, failedCalls: 1, inputTokens: 400, outputTokens: 200 });
    expect(s.costUsd).toBeCloseTo(0.004);
  });
  it("lists mismatches including failed calls", () => {
    expect(listMismatches(rs).map((r) => r.id)).toEqual(["T02", "T03", "T04"]);
  });
  it("handles empty input", () => {
    expect(summarise([]).n).toBe(0);
  });
});

describe("filenames", () => {
  it("sanitises model ids", () => {
    expect(sanitiseModel("a/b c:d")).toBe("a-b-c-d");
    expect(sanitiseModel("../..")).toBe("unknown");
  });
  it("never overwrites", () => {
    const taken = new Set(["2026-12-12_mock_tuning.md", "2026-12-12_mock_tuning_2.md"]);
    expect(buildResultsFilename("2026-12-12", "mock", "tuning", () => false)).toBe("2026-12-12_mock_tuning.md");
    expect(buildResultsFilename("2026-12-12", "mock", "tuning", (n) => taken.has(n))).toBe("2026-12-12_mock_tuning_3.md");
  });
});

describe("markdown", () => {
  it("has table, N, mismatch notes, and no bodies or reasons", () => {
    const md = renderResults(
      { date: "2026-12-12", mode: "real", model: "claude-x", set: "tuning" },
      [rec({ id: "T01" }), rec({ id: "T02", actualCategory: "spam", note: "Fixture note here", reasons: ["SECRET DRAFT TEXT"] })],
    );
    expect(md).toContain("N = 2");
    expect(md).toContain("| T02 | booking | spam (X) |");
    expect(md).toContain("Fixture note here");
    expect(md).toContain("indicative only");
    expect(md).not.toContain("SECRET DRAFT TEXT");
    expect(md).not.toContain("NOT evidence");
  });
  it("labels mock runs", () => {
    const md = renderResults({ date: "d", mode: "mock", model: "mock", set: "holdout" }, [rec({})]);
    expect(md).toContain("NOT evidence about the real model");
    expect(md).toContain("None.");
  });
});

describe("cost", () => {
  it("uses config prices", () => {
    expect(estimateCostUsd(1_000_000, 1_000_000, cfg)).toBeCloseTo(0.6);
  });
  it("estimates a range", () => {
    const e = estimateRealCost(12, 6000, cfg);
    expect(e.lowUsd).toBeGreaterThan(0);
    expect(e.highUsd).toBeGreaterThan(e.lowUsd);
    expect(e.highUsd).toBeLessThan(1);
  });
});

describe("real-mode gate", () => {
  const base = { mode: "real", set: "tuning", dryRun: false, iAmDoneTuning: false, env: {} } as const;
  it("always allows mock", () => {
    expect(checkRealModeGate({ ...base, mode: "mock" }).allow).toBe(true);
  });
  it("refuses without confirmation, exit 2", () => {
    const g = checkRealModeGate({ ...base, env: { ANTHROPIC_API_KEY: "k" } });
    expect(g).toMatchObject({ allow: false, exitCode: 2 });
  });
  it("refuses without key", () => {
    expect(checkRealModeGate({ ...base, env: { EVAL_CONFIRM_COST: "yes" } })).toMatchObject({ allow: false, exitCode: 2 });
  });
  it("allows with both", () => {
    expect(checkRealModeGate({ ...base, env: { EVAL_CONFIRM_COST: "yes", ANTHROPIC_API_KEY: "k" } }).allow).toBe(true);
  });
  it("dry run exits 0 and never runs", () => {
    expect(checkRealModeGate({ ...base, dryRun: true, env: {} })).toMatchObject({ allow: false, exitCode: 0 });
  });
  it("holdout needs the extra flag", () => {
    const env = { EVAL_CONFIRM_COST: "yes", ANTHROPIC_API_KEY: "k" };
    expect(checkRealModeGate({ ...base, set: "holdout", env })).toMatchObject({ allow: false, exitCode: 2 });
    expect(checkRealModeGate({ ...base, set: "holdout", iAmDoneTuning: true, env }).allow).toBe(true);
  });
});
