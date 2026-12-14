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
