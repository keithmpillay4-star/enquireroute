import { describe, expect, it } from "vitest";
import { autoStatus, ConfigError, DEFAULT_AUTO, getConfig, getSendConfig, sendStatus } from "./config";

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

describe("autoStatus", () => {
  const on = { AUTO_SEND: "on", SEND_MODE: "gmail", REQUIRE_LOGIN: "1", AI_MODE: "real", ANTHROPIC_API_KEY: "k", GMAIL_CLIENT_ID: "a", GMAIL_CLIENT_SECRET: "b", GMAIL_REFRESH_TOKEN: "c" };
  it("is off by default, and says nothing is wrong", () => {
    for (const env of [{}, { ...on, AUTO_SEND: undefined }, { ...on, AUTO_SEND: "" }, { ...on, AUTO_SEND: "off" }]) expect(autoStatus(env)).toEqual({ on: false, config: DEFAULT_AUTO, problem: null });
  });
  it("is on only with real Gmail sending and a real model", () => {
    expect(autoStatus(on)).toEqual({ on: true, config: { minSample: 100, maxPerDay: 10, maxPerCategoryPerDay: 5 }, problem: null });
    for (const over of [{ SEND_MODE: "mock" }, { SEND_MODE: "off" }, { AI_MODE: "mock" }, { ANTHROPIC_API_KEY: "" }, { REQUIRE_LOGIN: "" }, { GMAIL_REFRESH_TOKEN: "" }, { PUBLIC_DEMO_PASSCODE: "x" }, { AUTO_SEND: "true" }]) {
      const s = autoStatus({ ...on, ...over });
      expect(s.on, JSON.stringify(over)).toBe(false);
      expect(s.problem, JSON.stringify(over)).toBeTruthy();
    }
  });
  it("cannot be loosened past its limits", () => {
    for (const over of [{ AUTO_SEND_MIN_SAMPLE: "29" }, { AUTO_SEND_MIN_SAMPLE: "0" }, { AUTO_SEND_MIN_SAMPLE: "x" }, { AUTO_SEND_MAX_PER_DAY: "51" }, { AUTO_SEND_MAX_PER_CATEGORY_PER_DAY: "51" }]) expect(autoStatus({ ...on, ...over })).toMatchObject({ on: false, config: DEFAULT_AUTO });
    expect(autoStatus({ ...on, AUTO_SEND_MIN_SAMPLE: "300" })).toMatchObject({ on: true, config: { minSample: 300 } });
  });
});

describe("getSendConfig", () => {
  const live = { SEND_MODE: "gmail", REQUIRE_LOGIN: "1", AI_MODE: "real", ANTHROPIC_API_KEY: "k", GMAIL_CLIENT_ID: "id", GMAIL_CLIENT_SECRET: "sec", GMAIL_REFRESH_TOKEN: "tok" };

  it("is off by default, and off when blank", () => {
    expect(getSendConfig({})).toEqual({ mode: "off" });
    expect(getSendConfig({ SEND_MODE: " " })).toEqual({ mode: "off" });
    expect(sendStatus({})).toEqual({ on: false, config: null, problem: null });
  });

  it("reads the mock and gmail settings", () => {
    expect(getSendConfig({ SEND_MODE: "mock", REQUIRE_LOGIN: "1" })).toEqual({ mode: "mock", maxPerHour: 10 });
    expect(getSendConfig({ ...live, SEND_MAX_PER_HOUR: "3" })).toMatchObject({ mode: "gmail", maxPerHour: 3 });
  });

  it("stays off, with a reason and no credential in it, when anything is missing or unsafe", () => {
    for (const bad of [
      { SEND_MODE: "true" },
      { SEND_MODE: "mock" },
      { ...live, REQUIRE_LOGIN: "" },
      { ...live, AI_MODE: "mock" },
      { ...live, GMAIL_REFRESH_TOKEN: "" },
      { ...live, PUBLIC_DEMO_PASSCODE: "x" },
      { ...live, SEND_MAX_PER_HOUR: "0" },
      { ...live, SEND_MAX_PER_HOUR: "101" },
      { ...live, SEND_MAX_PER_HOUR: "lots" },
    ]) {
      const s = sendStatus(bad);
      expect(s.on).toBe(false);
      expect(s.problem).toBeTruthy();
      expect(s.problem).not.toMatch(/\btok\b|\bsec\b/);
    }
  });
});
