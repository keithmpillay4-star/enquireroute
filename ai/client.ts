import Anthropic, { APIConnectionTimeoutError, APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import type { Message, MessageCreateParamsNonStreaming } from "@anthropic-ai/sdk/resources/messages";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ConfigError, getConfig, type AiConfig } from "../config";
import type { Db } from "../db/client";
import { insertAiCall } from "../db/queries";
import { loadBusinessMd } from "../lib/business-facts";
import { knowledgeFor } from "../lib/knowledge";
import { mockTriage } from "./mock";
import { buildSystemPrompt, buildUserMessage, type EnquiryInput } from "./prompt";
import { triageResultSchema, type TriageResult } from "./schema";

/** Failure reasons. Callers switch on these; messages never contain enquiry text. */
export type ErrorCode =
  | "no_key" // AI_MODE=real without ANTHROPIC_API_KEY
  | "bad_config" // any other invalid setting (bad AI_MODE, a non-numeric or negative number)
  | "invalid_output" // not JSON, or JSON that fails the schema
  | "truncated" // stop_reason max_tokens
  | "refused" // stop_reason refusal
  | "timeout"
  | "api_error" // network down, 4xx/5xx, rate limit
  | "unexpected"; // anything else (bug); still never thrown

export type Usage = { inputTokens: number; outputTokens: number; ms: number; costUsd: number };

export type TriageOutcome =
  | { ok: true; result: TriageResult; usage: Usage; model: string }
  | { ok: false; error_code: ErrorCode; message: string; ms: number; model: string };

/**
 * The only part of the SDK we use. The real Anthropic client is adapted to this;
 * tests pass a fake with the same shape so the REAL client code path runs offline.
 */
export type AiSdk = {
  messages: {
    create(params: MessageCreateParamsNonStreaming, options: { timeout?: number; maxRetries?: number; signal?: AbortSignal }): Promise<Message>;
  };
};

export type TriageOptions = {
  db: Db;
  /** Defaults to getConfig() (env). Tests pass their own. */
  config?: AiConfig;
  /** Injected SDK for tests. Defaults to the real client built from config.apiKey. */
  sdk?: AiSdk;
  /** Contents of business.md. Defaults to reading BUSINESS_FILE or ./business.md. */
  businessFacts?: string;
  /** Link the ai_calls row to an enquiry. */
  enquiryId?: number | null;
  now?: () => number;
};

/**
 * Overall deadline for one triage call. The SDK applies timeoutMs to EACH attempt and
 * retries up to maxRetries times, so the outer deadline must cover every attempt plus a
 * little backoff; otherwise a retry could never finish.
 */
export function overallDeadlineMs(cfg: Pick<AiConfig, "timeoutMs" | "maxRetries">): number {
  return cfg.timeoutMs * (cfg.maxRetries + 1) + cfg.maxRetries * RETRY_BACKOFF_MARGIN_MS;
}
const RETRY_BACKOFF_MARGIN_MS = 2_000;

/** Dollar estimate from token counts, using the prices in config. */
export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  cfg: Pick<AiConfig, "priceInPerMTok" | "priceOutPerMTok">,
): number {
  return (inputTokens * cfg.priceInPerMTok + outputTokens * cfg.priceOutPerMTok) / 1_000_000;
}

export function realSdk(apiKey: string): AiSdk {
  const client = new Anthropic({ apiKey });
  return { messages: { create: (params, options) => client.messages.create(params, options) } };
}

class DeadlineError extends Error {}

/** One model call with our own timer as well as the SDK's, so a hung transport cannot block forever. */
export async function createWithDeadline(sdk: AiSdk, params: MessageCreateParamsNonStreaming, cfg: Pick<AiConfig, "timeoutMs" | "maxRetries">): Promise<Message> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new DeadlineError("deadline"));
    }, overallDeadlineMs(cfg));
  });
  try {
    return await Promise.race([
      sdk.messages.create(params, { timeout: cfg.timeoutMs, maxRetries: cfg.maxRetries, signal: controller.signal }),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function classify(err: unknown): { code: ErrorCode; message: string } {
  if (err instanceof DeadlineError || err instanceof APIConnectionTimeoutError) {
    return { code: "timeout", message: "The AI call timed out" };
  }
  if (err instanceof APIUserAbortError) return { code: "unexpected", message: "The AI call was aborted" };
  if (err instanceof APIError) {
    // status only; err.message can quote the request, so do not pass it on.
    return { code: "api_error", message: `The AI service returned an error (status ${err.status ?? "none"})` };
  }
  if (err instanceof Error && err.name === "TypeError") {
    return { code: "api_error", message: "Could not reach the AI service" };
  }
  return { code: "unexpected", message: "Unexpected error during the AI call" };
}

/**
 * Triage one enquiry. NEVER throws: every outcome is returned, and exactly one
 * ai_calls row (metadata only, no enquiry text) is written for each call.
 */
export async function triage(input: EnquiryInput, opts: TriageOptions): Promise<TriageOutcome> {
  const now = opts.now ?? Date.now;
  const start = now();
  let cfg: AiConfig | undefined;
  let model = "unknown";

  const record = (o: { ok: boolean; code?: ErrorCode; tokens?: { in: number; out: number } }) => {
    try {
      insertAiCall(opts.db, {
        enquiryId: opts.enquiryId ?? null,
        time: start,
        model,
        inputTokens: o.tokens?.in ?? null,
        outputTokens: o.tokens?.out ?? null,
        ms: now() - start,
        ok: o.ok,
        errorCode: o.code ?? null,
      });
    } catch {
      // Logging must not break triage; the caller still gets the outcome.
    }
  };
  const fail = (code: ErrorCode, message: string): TriageOutcome => {
    record({ ok: false, code });
    return { ok: false, error_code: code, message, ms: now() - start, model };
  };

  try {
    try {
      cfg = opts.config ?? getConfig();
      model = cfg.mode === "mock" ? "mock" : cfg.model;
    } catch (e) {
      const code = e instanceof ConfigError && e.code === "no_key" ? "no_key" : "bad_config";
      return fail(code, e instanceof Error ? e.message : "Invalid AI configuration");
    }

    if (cfg.mode === "mock") {
      const result = mockTriage(input);
      record({ ok: true, tokens: { in: 0, out: 0 } });
      return { ok: true, result, usage: { inputTokens: 0, outputTokens: 0, ms: now() - start, costUsd: 0 }, model };
    }

    const sdk = opts.sdk ?? (cfg.apiKey ? realSdk(cfg.apiKey) : undefined);
    if (!sdk) return fail("no_key", "AI_MODE=real needs ANTHROPIC_API_KEY");

    const format = zodOutputFormat(triageResultSchema);
    const facts = opts.businessFacts ?? loadBusinessMd();
    const params: MessageCreateParamsNonStreaming = {
      model: cfg.model,
      max_tokens: cfg.maxTokens,
      system: buildSystemPrompt(facts, knowledgeFor(facts, input)),
      messages: [{ role: "user", content: buildUserMessage(input) }],
      output_config: { format },
      // No tools: the model can only return text.
    };

    let message: Message;
    try {
      message = await createWithDeadline(sdk, params, cfg);
    } catch (e) {
      const { code, message: msg } = classify(e);
      return fail(code, msg);
    }

    const tokens = { in: message.usage?.input_tokens ?? 0, out: message.usage?.output_tokens ?? 0 };
    const failWithTokens = (code: ErrorCode, msg: string): TriageOutcome => {
      record({ ok: false, code, tokens });
      return { ok: false, error_code: code, message: msg, ms: now() - start, model };
    };

    // Check stop_reason before parsing: a cut-off reply is a different failure from bad JSON.
    if (message.stop_reason === "max_tokens") return failWithTokens("truncated", "The AI reply was cut off (max_tokens)");
    if (message.stop_reason === "refusal") return failWithTokens("refused", "The AI declined to answer");

    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let result: TriageResult;
    try {
      result = format.parse(text);
    } catch {
      return failWithTokens("invalid_output", "The AI reply was not valid triage JSON");
    }

    record({ ok: true, tokens });
    return {
      ok: true,
      result,
      usage: { inputTokens: tokens.in, outputTokens: tokens.out, ms: now() - start, costUsd: estimateCostUsd(tokens.in, tokens.out, cfg) },
      model,
    };
  } catch {
    return fail("unexpected", "Unexpected error during triage");
  }
}
