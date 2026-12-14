/**
 * Pure helpers for scripts/send-sample.ts: argument parsing, choosing where to
 * send, and building the request body. No network and no file access here, so
 * the unit tests run offline.
 */
import { usableSecret } from "../lib/desk-secret";
import type { FixtureCase } from "../fixtures/schema";

export const DEFAULT_INTAKE_URL = "http://127.0.0.1:5678/webhook/enquiry-intake";
export const DIRECT_URL = "http://127.0.0.1:3000/api/triage";

export type SetName = "tuning" | "holdout";

export type SendOptions = {
  /** Requested number of cases, before clamping. Defaults to 1. */
  count: number;
  set: SetName;
  /** Explicit --url, if given. */
  url: string | undefined;
  direct: boolean;
};

/** A problem with how the script was called or configured. The message is safe to print. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

/** The body the intake webhook and /api/triage both accept. Nothing else is sent. */
export type SamplePayload = {
  sender: string;
  subject: string;
  body: string;
};

export type SendTarget = {
  url: string;
  headers: Record<string, string>;
};

function checkUrl(raw: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new UsageError(`${label} is not a valid URL: ${raw}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UsageError(`${label} must start with http:// or https://`);
  }
  return raw;
}

/**
 * Parses the argv after the script name. Accepts `3`, `--set holdout`,
 * `--set=holdout`, `--url <url>` (or `--url=<url>`) and `--direct`.
 * A bare `--` (which npm may pass through) is ignored.
 */
export function parseArgs(argv: readonly string[]): SendOptions {
  let count: number | undefined;
  let set: SetName = "tuning";
  let url: string | undefined;
  let direct = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") continue;

    if (!arg.startsWith("--")) {
      if (count !== undefined) throw new UsageError("Give the number of samples only once");
      if (!/^-?\d+$/.test(arg)) {
        throw new UsageError(`The sample count must be a whole number, got "${arg}"`);
      }
      count = Number(arg);
      continue;
    }

    const eq = arg.indexOf("=");
    const name = eq === -1 ? arg : arg.slice(0, eq);
    const inline = eq === -1 ? undefined : arg.slice(eq + 1);
    const readValue = (): string => {
      if (inline !== undefined) return inline;
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new UsageError(`${name} needs a value`);
      }
      i += 1;
      return next;
    };

    if (name === "--set") {
      const value = readValue();
      if (value !== "tuning" && value !== "holdout") {
        throw new UsageError(`--set must be "tuning" or "holdout", got "${value}"`);
      }
      set = value;
    } else if (name === "--url") {
      url = checkUrl(readValue(), "--url");
    } else if (name === "--direct") {
      if (inline !== undefined) throw new UsageError("--direct takes no value");
      direct = true;
    } else {
      throw new UsageError(`Unknown option ${name}`);
    }
  }

  return { count: count ?? 1, set, url, direct };
}

/** Keeps the requested count between 1 and the number of cases available. */
export function clampCount(requested: number, available: number): number {
  return Math.min(Math.max(1, Math.trunc(requested)), available);
}

/** The first N cases, with N clamped. */
export function selectCases(cases: readonly FixtureCase[], requested: number): FixtureCase[] {
  return cases.slice(0, clampCount(requested, cases.length));
}

/** Only sender, subject and body. Expected labels and notes never leave this script. */
export function buildPayload(c: FixtureCase): SamplePayload {
  return { sender: c.sender, subject: c.subject, body: c.body };
}

/**
 * Chooses the URL and headers. The secret is required in EVERY mode (the intake
 * webhook checks it too) and is sent only in the X-Desk-Secret header. Throws
 * UsageError if it is missing, the placeholder or shorter than 32 characters.
 * The secret is never part of the error message.
 */
export function resolveTarget(options: SendOptions, env: Record<string, string | undefined>): SendTarget {
  const secret = usableSecret(env.DESK_SECRET);
  if (!secret) {
    throw new UsageError(
      "DESK_SECRET must be set to at least 32 random characters (not empty or change-me). Set it in .env.local.",
    );
  }
  const headers: Record<string, string> = { "content-type": "application/json", "X-Desk-Secret": secret };

  if (options.direct) return { url: options.url ?? DIRECT_URL, headers };
  if (options.url) return { url: options.url, headers };
  const fromEnv = env.N8N_INTAKE_URL?.trim();
  const url = fromEnv ? checkUrl(fromEnv, "N8N_INTAKE_URL") : DEFAULT_INTAKE_URL;
  return { url, headers };
}

/** True when the error (or one of its causes) is a refused TCP connection. */
export function isConnectionRefused(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth++) {
    if ((current as { code?: unknown }).code === "ECONNREFUSED") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
