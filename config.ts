import { authEnabled } from "./lib/session-config";

/**
 * All runtime configuration. The model id and prices live here and nowhere else.
 * Read lazily (a function, not a module constant) so tests can pass their own env.
 */

export type AiMode = "mock" | "real";

export type AiConfig = {
  mode: AiMode;
  /** Never log or echo this. Only present when mode is "real". */
  apiKey: string | undefined;
  model: string;
  /**
   * Price in US dollars per million tokens.
   * Haiku 5.5 (checked 2026-12-11, Anthropic's pricing page): $0.10 in / $0.50 out for
   * prompts up to 100k tokens. Above 100k tokens it is $0.50 / $2.50. Enquiries are
   * far below 100k, so only the cheap tier is configured.
   */
  priceInPerMTok: number;
  priceOutPerMTok: number;
  maxTokens: number;
  timeoutMs: number;
  maxRetries: number;
};

/** "no_key": AI_MODE=real without a key. "bad_config": any other bad setting. */
export type ConfigErrorCode = "no_key" | "bad_config";

export class ConfigError extends Error {
  constructor(
    message: string,
    readonly code: ConfigErrorCode = "bad_config",
  ) {
    super(message);
    this.name = "ConfigError";
  }
}

type NumKind = "positive-int" | "non-negative-int" | "non-negative";

/** Parse a numeric setting. Blank or unset gives the fallback; NaN, negatives and (for integer kinds) fractions throw. */
function num(env: Record<string, string | undefined>, name: string, fallback: number, kind: NumKind): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  const ok =
    Number.isFinite(n) &&
    (kind === "positive-int" ? Number.isInteger(n) && n > 0 : kind === "non-negative-int" ? Number.isInteger(n) && n >= 0 : n >= 0);
  if (!ok) {
    const what = kind === "positive-int" ? "a positive whole number" : kind === "non-negative-int" ? "a whole number, 0 or more" : "a number, 0 or more";
    throw new ConfigError(`${name} must be ${what}`);
  }
  return n;
}

/**
 * Throws ConfigError for a bad AI_MODE, or for AI_MODE=real with no key.
 * The error text never contains the key.
 */
export function getConfig(env: Record<string, string | undefined> = process.env): AiConfig {
  const rawMode = (env.AI_MODE ?? "mock").trim().toLowerCase();
  if (rawMode !== "mock" && rawMode !== "real") {
    throw new ConfigError('AI_MODE must be "mock" or "real"');
  }
  const apiKey = env.ANTHROPIC_API_KEY?.trim() || undefined;
  if (rawMode === "real" && !apiKey) {
    throw new ConfigError("AI_MODE=real needs ANTHROPIC_API_KEY (set it in .env.local)", "no_key");
  }
  return {
    mode: rawMode,
    apiKey: rawMode === "real" ? apiKey : undefined,
    model: env.AI_MODEL?.trim() || "claude-haiku-5-5",
    priceInPerMTok: num(env, "AI_PRICE_IN_PER_MTOK", 0.1, "non-negative"),
    priceOutPerMTok: num(env, "AI_PRICE_OUT_PER_MTOK", 0.5, "non-negative"),
    maxTokens: num(env, "AI_MAX_TOKENS", 2048, "positive-int"),
    timeoutMs: num(env, "AI_TIMEOUT_MS", 30_000, "positive-int"),
    maxRetries: num(env, "AI_MAX_RETRIES", 1, "non-negative-int"),
  };
}

export type SendMode = "off" | "mock" | "gmail";

export type GmailCredentials = { clientId: string; clientSecret: string; refreshToken: string };

export type SendConfig =
  | { mode: "off" }
  | { mode: "mock"; maxPerHour: number }
  /** Never log or echo `gmail`. */
  | { mode: "gmail"; maxPerHour: number; gmail: GmailCredentials };

export const DEFAULT_SEND_MAX_PER_HOUR = 10;
/** The cap is a guard against mistakes, so it cannot be raised to a number that switches it off. */
export const SEND_MAX_PER_HOUR_LIMIT = 100;

/**
 * Sending approved replies. Off unless SEND_MODE says otherwise. Throws ConfigError when it is asked
 * for but not safe to use, and callers then treat it as off. The error text never contains a credential.
 */
export function getSendConfig(env: Record<string, string | undefined> = process.env): SendConfig {
  const mode = (env.SEND_MODE ?? "").trim().toLowerCase() || "off";
  if (mode === "off") return { mode };
  if (mode !== "mock" && mode !== "gmail") throw new ConfigError('SEND_MODE must be "off", "mock" or "gmail"');
  if (!authEnabled(env)) throw new ConfigError("SEND_MODE needs sign-in: add an account with npm run user -- add <name> and set REQUIRE_LOGIN=1");
  const maxPerHour = num(env, "SEND_MAX_PER_HOUR", DEFAULT_SEND_MAX_PER_HOUR, "positive-int");
  if (maxPerHour > SEND_MAX_PER_HOUR_LIMIT) throw new ConfigError(`SEND_MAX_PER_HOUR must be ${SEND_MAX_PER_HOUR_LIMIT} or less`);
  if (mode === "mock") return { mode, maxPerHour };
  // Demo mode never sends real mail: its drafts come from keyword rules or old recordings.
  if (getConfig(env).mode !== "real") throw new ConfigError("SEND_MODE=gmail needs AI_MODE=real. In demo mode use SEND_MODE=mock");
  if (env.PUBLIC_DEMO_PASSCODE?.trim()) throw new ConfigError("SEND_MODE=gmail cannot be used with PUBLIC_DEMO_PASSCODE");
  const clientId = env.GMAIL_CLIENT_ID?.trim();
  const clientSecret = env.GMAIL_CLIENT_SECRET?.trim();
  const refreshToken = env.GMAIL_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) {
    throw new ConfigError("SEND_MODE=gmail needs GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN");
  }
  return { mode, maxPerHour, gmail: { clientId, clientSecret, refreshToken } };
}

export type AutoConfig = {
  /** Replies a person must have checked, with none wrong, before a category can be switched on. */
  minSample: number;
  maxPerDay: number;
  maxPerCategoryPerDay: number;
};
export const DEFAULT_AUTO: AutoConfig = { minSample: 100, maxPerDay: 10, maxPerCategoryPerDay: 5 };
/** Below this a clean record says very little, and above these caps a mistake reaches too many people. */
export const AUTO_MIN_SAMPLE_FLOOR = 30;
export const AUTO_PER_DAY_LIMIT = 50;

export type AutoStatus = { on: boolean; config: AutoConfig; problem: string | null };

/**
 * Sending with no person. Off unless AUTO_SEND=on, and then only with real Gmail sending and a real model.
 * This is the outer switch: each category still has its own, in the app, which stays locked until its
 * record is good enough. Never throws: a bad setting means off, and says why.
 */
export function autoStatus(env: Record<string, string | undefined> = process.env): AutoStatus {
  const off = (problem: string | null, config = DEFAULT_AUTO): AutoStatus => ({ on: false, config, problem });
  try {
    const config = {
      minSample: num(env, "AUTO_SEND_MIN_SAMPLE", DEFAULT_AUTO.minSample, "positive-int"),
      maxPerDay: num(env, "AUTO_SEND_MAX_PER_DAY", DEFAULT_AUTO.maxPerDay, "positive-int"),
      maxPerCategoryPerDay: num(env, "AUTO_SEND_MAX_PER_CATEGORY_PER_DAY", DEFAULT_AUTO.maxPerCategoryPerDay, "positive-int"),
    };
    if (config.minSample < AUTO_MIN_SAMPLE_FLOOR) return off(`AUTO_SEND_MIN_SAMPLE must be ${AUTO_MIN_SAMPLE_FLOOR} or more`);
    if (config.maxPerDay > AUTO_PER_DAY_LIMIT || config.maxPerCategoryPerDay > AUTO_PER_DAY_LIMIT) return off(`The automatic sending caps must be ${AUTO_PER_DAY_LIMIT} a day or less`);
    const mode = (env.AUTO_SEND ?? "").trim().toLowerCase() || "off";
    if (mode === "off") return off(null, config);
    if (mode !== "on") return off('AUTO_SEND must be "on" or "off"', config);
    const sending = getSendConfig(env);
    // getSendConfig already refuses gmail in demo mode. Checked again here because no person would notice.
    if (sending.mode !== "gmail" || getConfig(env).mode !== "real") return off("AUTO_SEND needs SEND_MODE=gmail and AI_MODE=real", config);
    return { on: true, config, problem: null };
  } catch (e) {
    return off(e instanceof ConfigError ? e.message : "The automatic sending settings could not be read");
  }
}

export type SendStatus =
  | { on: true; config: Exclude<SendConfig, { mode: "off" }>; problem: null }
  /** `problem` says why sending was asked for but is not available. */
  | { on: false; config: null; problem: string | null };

/** The same, without throwing: a bad setting means sending is off, and says why. */
export function sendStatus(env: Record<string, string | undefined> = process.env): SendStatus {
  try {
    const config = getSendConfig(env);
    return config.mode === "off" ? { on: false, config: null, problem: null } : { on: true, config, problem: null };
  } catch (e) {
    return { on: false, config: null, problem: e instanceof ConfigError ? e.message : "The send settings could not be read" };
  }
}
