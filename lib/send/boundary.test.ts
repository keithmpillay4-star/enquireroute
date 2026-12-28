import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..", "..");
/** service.ts: a person approved it. auto.ts: every automatic gate was open. dispatch.ts and gmail.ts do what those two say. */
const SENDERS = ["lib/send/service.ts", "lib/send/auto.ts", "lib/send/dispatch.ts", "lib/send/gmail.ts"];
/** The one route where automatic sending is connected. */
const INTAKE = "app/api/triage/route.ts";
const name = (f: string) => relative(root, f).replaceAll("\\", "/");

function imports(file: string): string[] {
  const out: string[] = [];
  for (const m of readFileSync(file, "utf8").matchAll(/(?:from\s+|import\s*\(\s*|import\s+|require\(\s*)["'](\.[^"']+)["']/g)) {
    const base = resolve(dirname(file), m[1]);
    const hit = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((p) => /\.tsx?$/.test(p) && existsSync(p));
    if (hit) out.push(hit);
  }
  return out;
}

/** Every project file reachable from `file` through imports. */
function reach(file: string): Set<string> {
  const seen = new Set<string>();
  const todo = [resolve(root, file)];
  while (todo.length) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    todo.push(...imports(f));
  }
  return new Set([...seen].map(name));
}
const files = (pattern: string) =>
  (globSync(pattern, { cwd: root }) as string[]).map((f) => f.replaceAll("\\", "/")).filter((f) => !f.includes(".test."));

const everything = () => [...files("app/**/*.{ts,tsx}"), ...files("lib/**/*.ts"), ...files("components/*.tsx"), ...files("db/*.ts"), ...files("ai/*.ts"), ...files("grounding/*.ts"), ...files("scripts/*.ts"), "config.ts", "instrumentation.ts", "proxy.ts"];
const importersOf = (target: string) => everything().filter((f) => imports(resolve(root, f)).some((i) => name(i) === target)).sort();

describe("there are two ways to send: a person's approval, and the gated automatic path", () => {
  it("no other API route, script, AI module, start-up hook or automatic path reaches any sending code, directly or not", () => {
    const starts = [
      ...files("app/api/**/*.ts").filter((f) => f !== INTAKE), ...files("scripts/*.ts"), ...files("ai/*.ts"),
      "instrumentation.ts", "proxy.ts", "app/actions.ts", "app/auto/actions.ts", "app/auto/page.tsx", "app/page.tsx",
      "lib/triage-service.ts", "lib/agent.ts", "lib/shopify.ts", "lib/auto-record.ts", "lib/auto-gates.ts",
      "lib/followups.ts", "lib/after-approval.ts", "lib/auto-draft.ts",
    ];
    expect(files("app/api/**/route.ts").length).toBeGreaterThan(5);
    expect(files("scripts/*.ts").length).toBeGreaterThan(5);
    for (const s of starts) for (const bad of SENDERS) expect([...reach(s)], s).not.toContain(bad);
  });

  it("the intake route reaches the gated path only, never a person's approval", () => {
    const got = reach(INTAKE);
    expect(got.has("lib/send/auto.ts")).toBe(true);
    expect(got.has("lib/send/service.ts")).toBe(false);
  });

  it("the review actions reach a person's approval only, never the gated path", () => {
    const got = reach("app/enquiry/[id]/actions.ts");
    expect(got.has("lib/send/service.ts")).toBe(true);
    expect(got.has("lib/send/auto.ts")).toBe(false);
  });

  it("each sending file has exactly the importers it should", () => {
    expect(importersOf("lib/send/service.ts")).toEqual(["app/enquiry/[id]/actions.ts"]);
    expect(importersOf("lib/send/auto.ts")).toEqual([INTAKE]);
    expect(importersOf("lib/send/dispatch.ts")).toEqual(["lib/send/auto.ts", "lib/send/service.ts"]);
    expect(importersOf("lib/send/gmail.ts")).toEqual(["lib/send/dispatch.ts"]);
  });

  it("no other file names Gmail's send address or an SMTP library", () => {
    const hits = files("{app,lib,components,db,ai,scripts}/**/*.{ts,tsx}").filter((f) => /messages\/send|nodemailer|smtp/i.test(readFileSync(resolve(root, f), "utf8")));
    expect(hits).toEqual(["lib/send/gmail.ts"]);
  });
});
