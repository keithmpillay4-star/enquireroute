import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadEnvLocal } from "./load-env";

const KEYS = ["ED_TEST_NEW", "ED_TEST_KEEP"];
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-env-"));
  for (const k of KEYS) delete process.env[k];
});
afterEach(() => {
  for (const k of KEYS) delete process.env[k];
  rmSync(dir, { recursive: true, force: true });
});

describe("loadEnvLocal", () => {
  it("ignores a missing file", () => {
    expect(loadEnvLocal(join(dir, "nope.env"))).toBe(false);
  });

  it("loads new variables and never overrides one that is already set", () => {
    const file = join(dir, ".env.local");
    writeFileSync(file, "ED_TEST_NEW=from-file\nED_TEST_KEEP=from-file\n");
    process.env.ED_TEST_KEEP = "from-shell";
    expect(loadEnvLocal(file)).toBe(true);
    expect(process.env.ED_TEST_NEW).toBe("from-file");
    expect(process.env.ED_TEST_KEEP).toBe("from-shell");
  });
});
