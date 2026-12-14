import { describe, expect, it } from "vitest";
import { ConfigError, getConfig } from "./config";

const err = (env: Record<string, string>) => {
  try {
    getConfig({ AI_MODE: "mock", ...env });
  } catch (e) {
    return e;
  }
  throw new Error("expected getConfig to throw");
};

describe("getConfig numeric settings", () => {
  it("uses defaults when unset or blank", () => {
    const c = getConfig({ AI_MODE: "mock", AI_TIMEOUT_MS: "  " });
    expect(c).toMatchObject({ maxTokens: 2048, timeoutMs: 30_000, maxRetries: 1, priceInPerMTok: 0.1 });
  });

  it("accepts valid values, including 0 retries and decimal prices", () => {
    const c = getConfig({ AI_MODE: "mock", AI_MAX_RETRIES: "0", AI_PRICE_IN_PER_MTOK: "0.25", AI_MAX_TOKENS: "2000" });
    expect(c).toMatchObject({ maxRetries: 0, priceInPerMTok: 0.25, maxTokens: 2000 });
  });

  it.each([
    ["AI_MAX_TOKENS", "-5"],
    ["AI_MAX_TOKENS", "abc"],
    ["AI_MAX_TOKENS", "0"],
    ["AI_MAX_TOKENS", "1.5"],
    ["AI_TIMEOUT_MS", "NaN"],
    ["AI_TIMEOUT_MS", "0"],
    ["AI_TIMEOUT_MS", "-1"],
    ["AI_TIMEOUT_MS", "2500.5"],
    ["AI_MAX_RETRIES", "-1"],
    ["AI_MAX_RETRIES", "1.5"],
    ["AI_PRICE_OUT_PER_MTOK", "-0.5"],
    ["AI_PRICE_OUT_PER_MTOK", "Infinity"],
  ])("rejects %s=%s as bad_config, not as a missing key", (name, value) => {
    const e = err({ [name]: value });
    expect(e).toBeInstanceOf(ConfigError);
    expect((e as ConfigError).code).toBe("bad_config");
    expect((e as ConfigError).message).toContain(name);
    expect((e as ConfigError).message).not.toMatch(/API_KEY/);
  });

  it("reports a missing key as no_key, and a bad mode as bad_config", () => {
    try {
      getConfig({ AI_MODE: "real" });
      throw new Error("expected throw");
    } catch (e) {
      expect((e as ConfigError).code).toBe("no_key");
    }
    try {
      getConfig({ AI_MODE: "fake" });
      throw new Error("expected throw");
    } catch (e) {
      expect((e as ConfigError).code).toBe("bad_config");
    }
  });
});
