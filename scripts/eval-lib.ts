/**
 * Pure helpers for the eval runner (scripts/eval.ts). No file, database or network access,
 * so everything here is unit-tested. Enquiry bodies and drafts never enter these types'
 * markdown output: only ids, labels, numbers and the fixture's own note field.
 */
import { estimateCostUsd } from "../ai/client";
import type { AiConfig } from "../config";

export type EvalSet = "tuning" | "holdout";
export type EvalMode = "mock" | "real";

export type CaseRecord = {
  id: string;
  note: string;
  expectedCategory: string;
  expectedNeedsPerson: boolean;
  actualCategory: string | null;
  actualNeedsPerson: boolean;
  status: string;
  /** Short grounding reasons. Console only: they can quote draft text, so never written to results. */
  reasons: string[];
  inputTokens: number;
  outputTokens: number;
  ms: number;
  costUsd: number;
  callOk: boolean;
};

export type Summary = {
  n: number;
  categoryCorrect: number;
  needsPersonCorrect: number;
  failedCalls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
};

export const categoryMatches = (r: CaseRecord) => r.actualCategory === r.expectedCategory;
export const needsPersonMatches = (r: CaseRecord) => r.actualNeedsPerson === r.expectedNeedsPerson;
/** A failed call is always a mismatch, even if needs_person happens to agree. */
export const isMismatch = (r: CaseRecord) =>
  r.status === "failed" || !categoryMatches(r) || !needsPersonMatches(r);

export function summarise(records: CaseRecord[]): Summary {
  return {
    n: records.length,
    categoryCorrect: records.filter(categoryMatches).length,
    needsPersonCorrect: records.filter((r) => r.status !== "failed" && needsPersonMatches(r)).length,
    failedCalls: records.filter((r) => r.status === "failed").length,
    inputTokens: records.reduce((a, r) => a + r.inputTokens, 0),
    outputTokens: records.reduce((a, r) => a + r.outputTokens, 0),
    costUsd: records.reduce((a, r) => a + r.costUsd, 0),
  };
}

export const listMismatches = (records: CaseRecord[]) => records.filter(isMismatch);

/** Keep letters, digits, dot, dash and underscore only; model ids can contain odd characters. */
export function sanitiseModel(model: string): string {
  const s = model.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  return s.slice(0, 60) || "unknown";
}

/** YYYY-MM-DD_<model>_<set>.md, or with _2, _3 ... before .md if taken. Never reuses a name. */
export function buildResultsFilename(
  date: string,
  model: string,
  set: EvalSet,
  exists: (name: string) => boolean,
): string {
  const base = `${date}_${sanitiseModel(model)}_${set}`;
  let name = `${base}.md`;
  for (let i = 2; exists(name); i += 1) name = `${base}_${i}.md`;
  return name;
}

/* ---------- cost estimate and real-mode gate ---------- */

export type CostEstimate = { cases: number; lowUsd: number; highUsd: number; inLow: number; inHigh: number; outLow: number; outHigh: number };

/**
 * Rough range, not a quote. Input = system prompt (business.md plus instructions) plus the
 * enquiry; output = a JSON triage with a draft reply. Assumes about 3 characters per token
 * for the facts file, which errs on the high side.
 */
export function estimateRealCost(
  cases: number,
  businessChars: number,
  cfg: Pick<AiConfig, "priceInPerMTok" | "priceOutPerMTok">,
): CostEstimate {
  const factsTokens = Math.ceil(businessChars / 3);
  const inLow = factsTokens + 1000;
  const inHigh = factsTokens + 2500;
  const outLow = 200;
  const outHigh = 1200;
  return {
    cases,
    inLow,
    inHigh,
    outLow,
    outHigh,
    lowUsd: estimateCostUsd(inLow * cases, outLow * cases, cfg),
    highUsd: estimateCostUsd(inHigh * cases, outHigh * cases, cfg),
  };
}

export type GateInput = {
  mode: EvalMode;
  set: EvalSet;
  dryRun: boolean;
  iAmDoneTuning: boolean;
  env: Record<string, string | undefined>;
};
export type GateResult = { allow: boolean; exitCode: number; message: string };

/** Decide whether a run may start. Real mode is refused unless everything is explicitly confirmed. */
export function checkRealModeGate(g: GateInput): GateResult {
  if (g.mode === "mock") return { allow: true, exitCode: 0, message: "" };
  if (g.dryRun) return { allow: false, exitCode: 0, message: "Dry run: nothing was sent." };
  if (g.env.EVAL_CONFIRM_COST !== "yes") {
    return { allow: false, exitCode: 2, message: "Refusing: real mode costs money. Set EVAL_CONFIRM_COST=yes to confirm." };
  }
  if (!g.env.ANTHROPIC_API_KEY?.trim()) {
    return { allow: false, exitCode: 2, message: "Refusing: ANTHROPIC_API_KEY is not set." };
  }
  if (g.set === "holdout" && !g.iAmDoneTuning) {
    return {
      allow: false,
      exitCode: 2,
      message: "Refusing: the hold-out set is for one final run. Add --i-am-done-tuning once the prompt is frozen.",
    };
  }
  return { allow: true, exitCode: 0, message: "" };
}

/* ---------- markdown ---------- */

export type ReportMeta = { date: string; mode: EvalMode; model: string; set: EvalSet };

const yn = (b: boolean) => (b ? "yes" : "no");
const cell = (s: string | null) => (s ?? "none").replace(/\|/g, "/").replace(/\s+/g, " ");
const usd = (n: number) => `$${n.toFixed(5)}`;
const pct = (a: number, n: number) => (n === 0 ? "n/a" : `${Math.round((a / n) * 100)}%`);

export function renderResults(meta: ReportMeta, records: CaseRecord[]): string {
  const s = summarise(records);
  const L: string[] = [];
  L.push(`# Eval results: ${meta.set} set, ${meta.mode === "mock" ? "mock" : meta.model}`, "");
  if (meta.mode === "mock") {
    L.push(
      "> **MOCK RUN. These numbers are NOT evidence about the real model.** Mock mode uses simple keyword rules, so this file only shows that the runner and pipeline work.",
      "",
    );
  }
  L.push(
    `- Date: ${meta.date}`,
    `- Mode: ${meta.mode}`,
    `- Model: ${meta.mode === "mock" ? "mock" : meta.model}`,
    `- Set: ${meta.set}`,
    `- **Sample size: N = ${s.n}**`,
    "",
    `> N is small (${s.n} cases), so accuracy figures are indicative only: one case moves a score by about ${s.n ? Math.round(100 / s.n) : 0} percentage points.`,
    "",
    "## Summary",
    "",
    `- Category accuracy: ${s.categoryCorrect}/${s.n} (${pct(s.categoryCorrect, s.n)})`,
    `- needs_person accuracy: ${s.needsPersonCorrect}/${s.n} (${pct(s.needsPersonCorrect, s.n)})`,
    `- Failed AI calls: ${s.failedCalls}`,
    `- Tokens: ${s.inputTokens} in, ${s.outputTokens} out`,
    `- Estimated cost: ${usd(s.costUsd)}`,
    "",
    "A failed call counts as wrong on both measures.",
    "",
    "## Per case",
    "",
    "| id | category expected | category actual | needs_person expected | needs_person actual | status | tokens in | tokens out | ms | cost |",
    "|---|---|---|---|---|---|---|---|---|---|",
  );
  for (const r of records) {
    L.push(
      `| ${cell(r.id)} | ${cell(r.expectedCategory)} | ${cell(r.actualCategory)}${categoryMatches(r) ? "" : " (X)"} | ${yn(r.expectedNeedsPerson)} | ${yn(r.actualNeedsPerson)}${needsPersonMatches(r) ? "" : " (X)"} | ${cell(r.status)} | ${r.inputTokens} | ${r.outputTokens} | ${r.ms} | ${usd(r.costUsd)} |`,
    );
  }
  const mm = listMismatches(records);
  L.push("", "## Mismatches", "");
  if (mm.length === 0) L.push("None.");
  for (const r of mm) {
    L.push(
      `### ${r.id}`,
      "",
      `- Category: expected ${r.expectedCategory}, got ${r.actualCategory ?? "none"}`,
      `- needs_person: expected ${yn(r.expectedNeedsPerson)}, got ${yn(r.actualNeedsPerson)}`,
      `- Status: ${r.status}`,
      `- Fixture note: ${r.note.replace(/\s+/g, " ")}`,
      "",
    );
  }
  return L.join("\n").trimEnd() + "\n";
}
