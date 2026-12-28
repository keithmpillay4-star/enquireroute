import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..", "..");
const SENDERS = ["lib/send/service.ts", "lib/send/gmail.ts"];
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

describe("only the review page's actions can reach the code that sends", () => {
  it("no API route, script, AI module, start-up hook or automatic path imports it, directly or not", () => {
    const starts = [
      ...files("app/api/**/*.ts"), ...files("scripts/*.ts"), ...files("ai/*.ts"),
      "instrumentation.ts", "proxy.ts", "app/actions.ts", "lib/triage-service.ts", "lib/agent.ts",
      "lib/followups.ts", "lib/after-approval.ts", "lib/auto-draft.ts",
    ];
    expect(files("app/api/**/route.ts").length).toBeGreaterThan(5);
    expect(files("scripts/*.ts").length).toBeGreaterThan(5);
    for (const s of starts) for (const bad of SENDERS) expect([...reach(s)], s).not.toContain(bad);
  });

  it("the walk itself works: the review actions do reach it, and nothing else imports it", () => {
    expect([...reach("app/enquiry/[id]/actions.ts")]).toEqual(expect.arrayContaining(SENDERS));
    const direct = [...files("app/**/*.{ts,tsx}"), ...files("lib/**/*.ts"), ...files("components/*.tsx"), ...files("db/*.ts"), "config.ts"]
      .filter((f) => imports(resolve(root, f)).some((i) => SENDERS.includes(name(i))));
    expect(direct.sort()).toEqual(["app/enquiry/[id]/actions.ts", "lib/send/service.ts"]);
  });

  it("no other file names Gmail's send address or an SMTP library", () => {
    const hits = files("{app,lib,components,db,ai,scripts}/**/*.{ts,tsx}").filter((f) => /messages\/send|nodemailer|smtp/i.test(readFileSync(resolve(root, f), "utf8")));
    expect(hits).toEqual(["lib/send/gmail.ts"]);
  });
});
