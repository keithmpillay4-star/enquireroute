import { describe, expect, it } from "vitest";
import type { FixtureCase } from "../fixtures/schema";
import {
  DEFAULT_INTAKE_URL,
  DIRECT_URL,
  UsageError,
  buildPayload,
  clampCount,
  isConnectionRefused,
  parseArgs,
  resolveTarget,
  selectCases,
} from "./send-sample-lib";

const sampleCase: FixtureCase = {
  id: "T01",
  sender: "lerato.sample@example.com",
  subject: "Main hall price",
  body: "What does the hall cost?",
  expected_category: "pricing",
  expected_needs_person: true,
  note: "SECRET-EXPECTED-NOTE",
};

function makeCases(n: number): FixtureCase[] {
  return Array.from({ length: n }, (_, i) => ({
    ...sampleCase,
    id: `T${String(i + 1).padStart(2, "0")}`,
  }));
}

describe("parseArgs", () => {
  it("defaults to one tuning case, no direct mode, no url", () => {
    expect(parseArgs([])).toEqual({ count: 1, set: "tuning", url: undefined, direct: false });
  });

  it("reads the count, the set, the url and the direct flag", () => {
    expect(parseArgs(["3", "--set", "holdout", "--url", "http://127.0.0.1:9/x", "--direct"])).toEqual({
      count: 3,
      set: "holdout",
      url: "http://127.0.0.1:9/x",
      direct: true,
    });
  });

  it("accepts the --flag=value form and ignores a bare --", () => {
    expect(parseArgs(["--", "2", "--set=holdout", "--url=https://example.org/hook"])).toEqual({
      count: 2,
      set: "holdout",
      url: "https://example.org/hook",
      direct: false,
    });
  });

  it("passes a zero or negative count through for clampCount to handle", () => {
    expect(parseArgs(["0"]).count).toBe(0);
    expect(parseArgs(["-4"]).count).toBe(-4);
  });

  it("rejects a count that is not a whole number", () => {
    expect(() => parseArgs(["abc"])).toThrow(UsageError);
    expect(() => parseArgs(["2.5"])).toThrow(UsageError);
  });

  it("rejects a second count", () => {
    expect(() => parseArgs(["1", "2"])).toThrow(UsageError);
  });

  it("rejects an unknown set name", () => {
    expect(() => parseArgs(["--set", "all"])).toThrow(/"tuning" or "holdout"/);
  });

  it("rejects an unknown flag", () => {
    expect(() => parseArgs(["--verbose"])).toThrow(/Unknown option --verbose/);
  });

  it("rejects a flag that is missing its value", () => {
    expect(() => parseArgs(["--set"])).toThrow(/needs a value/);
    expect(() => parseArgs(["--url", "--direct"])).toThrow(/needs a value/);
  });

  it("rejects a url that is not http or https", () => {
    expect(() => parseArgs(["--url", "ftp://example.org"])).toThrow(UsageError);
    expect(() => parseArgs(["--url", "not a url"])).toThrow(UsageError);
  });
});

describe("clampCount", () => {
  it("raises zero and negative counts to 1", () => {
    expect(clampCount(0, 12)).toBe(1);
    expect(clampCount(-4, 12)).toBe(1);
  });

  it("keeps counts inside the range", () => {
    expect(clampCount(3, 12)).toBe(3);
    expect(clampCount(12, 12)).toBe(12);
  });

  it("lowers counts above the number of cases", () => {
    expect(clampCount(99, 12)).toBe(12);
  });
});

describe("selectCases", () => {
  it("takes the first N cases", () => {
    expect(selectCases(makeCases(12), 3).map((c) => c.id)).toEqual(["T01", "T02", "T03"]);
  });

  it("clamps N to the available cases", () => {
    expect(selectCases(makeCases(5), 50)).toHaveLength(5);
    expect(selectCases(makeCases(5), 0)).toHaveLength(1);
  });
});

describe("buildPayload", () => {
  it("contains only sender, subject and body", () => {
    expect(buildPayload(sampleCase)).toEqual({
      sender: "lerato.sample@example.com",
      subject: "Main hall price",
      body: "What does the hall cost?",
    });
  });

  it("never includes expected labels or notes", () => {
    const json = JSON.stringify(buildPayload(sampleCase));
    expect(json).not.toContain("expected");
    expect(json).not.toContain("note");
    expect(json).not.toContain("SECRET-EXPECTED-NOTE");
    expect(json).not.toContain("pricing");
  });
});

const SECRET = "a-long-random-value-0123456789abcdef";

describe("resolveTarget", () => {
  it("uses the default n8n intake URL when nothing is set", () => {
    const target = resolveTarget(parseArgs([]), { DESK_SECRET: SECRET });
    expect(target.url).toBe(DEFAULT_INTAKE_URL);
    expect(target.url).toBe("http://127.0.0.1:5678/webhook/enquiry-intake");
    expect(target.headers["X-Desk-Secret"]).toBe(SECRET);
  });

  it("uses N8N_INTAKE_URL when set, and --url beats it", () => {
    expect(resolveTarget(parseArgs([]), { DESK_SECRET: SECRET, N8N_INTAKE_URL: "http://127.0.0.1:5678/webhook/x" }).url).toBe(
      "http://127.0.0.1:5678/webhook/x",
    );
    expect(
      resolveTarget(parseArgs(["--url", "http://127.0.0.1:1/y"]), { DESK_SECRET: SECRET, N8N_INTAKE_URL: "http://127.0.0.1:5678/z" })
        .url,
    ).toBe("http://127.0.0.1:1/y");
  });

  it("rejects a bad N8N_INTAKE_URL", () => {
    expect(() => resolveTarget(parseArgs([]), { DESK_SECRET: SECRET, N8N_INTAKE_URL: "nope" })).toThrow(UsageError);
  });

  it("direct mode posts to /api/triage with the secret header", () => {
    const target = resolveTarget(parseArgs(["--direct"]), { DESK_SECRET: SECRET });
    expect(target.url).toBe(DIRECT_URL);
    expect(target.url).toBe("http://127.0.0.1:3000/api/triage");
    expect(target.headers["X-Desk-Secret"]).toBe(SECRET);
  });

  it("every mode refuses an unset, empty, placeholder or too-short secret", () => {
    for (const args of [["--direct"], [], ["--url", "http://127.0.0.1:1/y"]]) {
      const o = parseArgs(args);
      for (const DESK_SECRET of [undefined, "   ", "change-me", "x".repeat(31)]) {
        expect(() => resolveTarget(o, { DESK_SECRET })).toThrow(UsageError);
      }
    }
  });

  it("the secret header is also sent to the n8n intake webhook, and never appears outside the header", () => {
    const target = resolveTarget(parseArgs([]), { DESK_SECRET: SECRET });
    expect(target.headers["X-Desk-Secret"]).toBe(SECRET);
    expect(target.url).not.toContain(SECRET);
  });
});

describe("isConnectionRefused", () => {
  it("spots ECONNREFUSED on the error or its cause", () => {
    expect(isConnectionRefused({ code: "ECONNREFUSED" })).toBe(true);
    expect(isConnectionRefused(new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } }))).toBe(true);
  });

  it("is false for other errors and non-objects", () => {
    expect(isConnectionRefused(new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } }))).toBe(false);
    expect(isConnectionRefused("ECONNREFUSED")).toBe(false);
    expect(isConnectionRefused(undefined)).toBe(false);
  });
});
