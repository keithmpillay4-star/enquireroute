/**
 * Read-only report of what is waiting, for n8n reminders and digests. It carries METADATA ONLY:
 * id, category, urgency, whether a person is needed, and age. Never the sender, subject, body,
 * draft or reasons, so a notification built from it cannot leak customer text.
 *
 * Auth: the same X-Desk-Secret header as /api/triage. A sign-in session never opens it.
 * REPLY_TARGET_HOURS (default 24): an enquiry waiting longer than this counts as overdue. This is
 * plain elapsed time, not working hours.
 */
import type { Db } from "../db/client";
import { listEnquiries } from "../db/queries";
import type { Enquiry } from "../db/schema";
import { AUTO_DECIDER } from "./auto-draft";
import { caseStats, listCases, type CaseStats } from "./cases";
import { checkSecret } from "./triage-service";

export const DEFAULT_TARGET_HOURS = 24;
const HOUR_MS = 60 * 60 * 1000;

export function targetHours(env: Partial<NodeJS.ProcessEnv> = process.env): number {
  const raw = env.REPLY_TARGET_HOURS?.trim();
  if (!raw || !/^\d{1,3}$/.test(raw)) return DEFAULT_TARGET_HOURS;
  const n = Number(raw);
  return n >= 1 && n <= 720 ? n : DEFAULT_TARGET_HOURS;
}

export type WaitingItem = {
  id: number;
  category: string | null;
  urgency: string | null;
  needs_person: boolean;
  age_minutes: number;
  overdue: boolean;
};

export type WaitingReport = {
  generated_at: string;
  target_hours: number;
  waiting: number;
  needs_person: number;
  overdue: number;
  /** Drafted by the owner's rules with no in-app approval, and approved replies whose Gmail draft failed. */
  drafted_by_rules: number;
  gmail_draft_failed: number;
  /** Approved replies that were the assistant's suggestion, unchanged. */
  suggestions_used: number;
  cases?: CaseStats;
  oldest_age_minutes: number | null;
  by_category: Record<string, number>;
  items: WaitingItem[];
};

export function buildWaitingReport(rows: Enquiry[], now: number, target: number, onlyOverdue = false): WaitingReport {
  const waiting = rows.filter((r) => r.status === "waiting");
  const all: WaitingItem[] = waiting
    .map((r) => {
      const age = Math.max(0, now - r.receivedAt);
      return {
        id: r.id,
        category: r.category,
        urgency: r.urgency,
        needs_person: r.needsPerson,
        age_minutes: Math.floor(age / 60_000),
        overdue: age > target * HOUR_MS,
      };
    })
    .sort((a, b) => b.age_minutes - a.age_minutes);
  const by_category: Record<string, number> = {};
  for (const w of all) {
    const k = w.category ?? "unsorted";
    by_category[k] = (by_category[k] ?? 0) + 1;
  }
  return {
    generated_at: new Date(now).toISOString(),
    target_hours: target,
    waiting: all.length,
    needs_person: all.filter((w) => w.needs_person).length,
    overdue: all.filter((w) => w.overdue).length,
    drafted_by_rules: rows.filter((r) => r.decidedBy === AUTO_DECIDER).length,
    gmail_draft_failed: rows.filter((r) => r.draftHandoff === "failed").length,
    suggestions_used: rows.filter((r) => r.usedProposal).length,
    oldest_age_minutes: all.length ? all[0].age_minutes : null,
    by_category,
    items: onlyOverdue ? all.filter((w) => w.overdue) : all,
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** GET handler body. `?overdue=1` returns only the overdue items (the counts still cover all waiting). */
export function handleWaitingRequest(
  request: Request,
  getDb: () => Db,
  now: number = Date.now(),
  env: Partial<NodeJS.ProcessEnv> = process.env,
): Response {
  const auth = checkSecret(request.headers.get("x-desk-secret"), env.DESK_SECRET);
  if (auth !== "ok") return json(401, { error: "unauthorized" });
  try {
    const onlyOverdue = new URL(request.url).searchParams.get("overdue") === "1";
    const db = getDb();
    return json(200, { ...buildWaitingReport(listEnquiries(db), now, targetHours(env), onlyOverdue), cases: caseStats(listCases(db)) });
  } catch {
    console.error("waiting report failed: storage error");
    return json(500, { error: "server error" });
  }
}
