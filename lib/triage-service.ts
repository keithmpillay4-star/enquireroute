import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { triage, type AiSdk } from "../ai/client";
import { reviewReply } from "../ai/reviewer";
import { getConfig, type AiConfig } from "../config";
import type { Db } from "../db/client";
import { decide, findBySourceId, getEnquiry, insertEnquiry, markSeen, updateTriage, wasSeen } from "../db/queries";
import type { Enquiry, Status } from "../db/schema";
import { checkGrounding } from "../grounding/check";
import { checkSources } from "../grounding/sources";
import { afterApproval } from "./after-approval";
import { requestResearch } from "./agent";
import { joinCase, suggest } from "./cases";
import { readBooking } from "../ai/booking";
import { parsePriceList } from "./quote";
import { AUTO_DECIDER, mayAutoDraft } from "./auto-draft";
import { autoBasis, whyHeld } from "./auto-gates";
import { checkInjection } from "./injection-check";
import { knowledgeFor } from "./knowledge";
import { mailHeadersSchema, mailProblems, type MailHeaders } from "./mail-check";
import type { NotifyResult } from "./notify-approval";
import { loadProfile, type Profile } from "./profile";
import { looksLikeComplaint } from "./spam";
import { usableSecret } from "./desk-secret";
import { isMessageId, singleEmailSchema } from "./email-address";
import { MAX_BODY_CHARS } from "./limits";

/** Raw request cap in bytes: 10k chars of UTF-8 can be 4 bytes each, plus JSON overhead. */
export const MAX_REQUEST_BYTES = 64 * 1024;

const mailId = z
  .string()
  .regex(/^[A-Za-z0-9_.:<>@+=-]{0,200}$/)
  .optional()
  .transform((s) => s || undefined);

/** The email's own Message-ID header. An odd one is dropped, never a reason to refuse the mail. */
const messageIdHeader = z
  .string()
  .optional()
  .catch(undefined)
  .transform((s) => (s && isMessageId(s.trim()) ? s.trim() : undefined));

export const enquiryBodySchema = z.object({
  sender: singleEmailSchema,
  /** CR/LF become a space so a subject can never carry a header line. */
  subject: z.string().max(300).transform((s) => s.replace(/[\r\n]+/g, " ")),
  body: z.string().min(1).max(MAX_BODY_CHARS),
  /** Optional mail ids from an inbox intake. Empty strings count as absent. */
  source_id: mailId,
  thread_id: mailId,
  message_id: messageIdHeader,
  /** A few header lines from an inbox intake. Read once by lib/mail-check.ts and not stored. */
  headers: mailHeadersSchema,
});

/** The schema's output, with the mail ids optional so other intake routes can leave them out. */
export type EnquiryInputData = { sender: string; subject: string; body: string; source_id?: string; thread_id?: string; message_id?: string; headers?: MailHeaders };

export type AuthResult = "ok" | "denied" | "misconfigured";

/**
 * Fail closed: an unset, blank or placeholder DESK_SECRET refuses everything.
 * Both values are hashed first so timingSafeEqual always gets equal-length input
 * and the length of the secret does not leak.
 */
export function checkSecret(header: string | null, secret: string | undefined): AuthResult {
  const good = usableSecret(secret);
  if (!good) return "misconfigured";
  if (!header) return "denied";
  const a = createHash("sha256").update(header.trim()).digest();
  const b = createHash("sha256").update(good).digest();
  return timingSafeEqual(a, b) ? "ok" : "denied";
}

export type TriageDeps = {
  db: Db;
  /** Contents of business.md. */
  businessMd: string;
  /** Business profile. Defaults to the one in business.md. */
  profile?: Profile;
  config?: AiConfig;
  sdk?: AiSdk;
  /** How an auto-drafted reply reaches n8n. Scripts that must not create Gmail drafts pass a no-op. */
  notify?: (db: Db, id: number) => Promise<NotifyResult>;
  /** Asks the research assistant about an enquiry that needs a person. Off unless N8N_RESEARCH_URL is set. */
  research?: (db: Db, id: number) => Promise<unknown>;
  /** The model's second reading of booking details. Only runs in real mode. */
  readBooking?: typeof readBooking;
  /**
   * Gated automatic sending (lib/send/auto.ts). Only the /api/triage route passes it: this file cannot
   * send, and neither can a script, the seed data or another intake route. "held" means it did nothing.
   */
  autoSend?: (db: Db, id: number) => Promise<"held" | "tried">;
};

export type TriageResponse = {
  id: number;
  status: Status;
  category: string | null;
  urgency: string | null;
  needs_person: boolean;
  /** Only the count: the reason text stays in the database. */
  reason_count: number;
  /** True when this email was already stored: nothing new was done. */
  duplicate?: boolean;
};

/** Thrown when the outcome of a triage could not be stored. The row is left 'failed' (best effort). */
export class TriageStoreError extends Error {
  constructor(readonly enquiryId: number) {
    super("triage outcome could not be stored");
    this.name = "TriageStoreError";
  }
}

const UNFINISHED_REASON = "Triage did not finish";

/**
 * Store one enquiry, triage it, store the outcome. Never throws for an AI failure:
 * the row ends up 'failed' and needs a person. Enquiry text is never logged.
 * The row is first inserted with safe defaults (needs a person, 'Triage did not finish'),
 * so if storing the outcome fails the row is never an empty, unflagged shell: it is marked
 * 'failed' (best effort) and TriageStoreError is thrown for the caller to turn into a 500.
 */
export async function processEnquiry(
  deps: TriageDeps,
  input: EnquiryInputData,
  opts: { receivedAt?: number } = {},
): Promise<TriageResponse> {
  if (input.source_id) {
    const seen = findBySourceId(deps.db, input.source_id);
    if (!seen && wasSeen(deps.db, input.source_id)) {
      // Taken in before and since deleted: it stays deleted.
      return { id: 0, status: "waiting", category: null, urgency: null, needs_person: false, reason_count: 0, duplicate: true };
    }
    if (seen) {
      return { id: seen.id, status: seen.status, category: seen.category, urgency: seen.urgency, needs_person: seen.needsPerson, reason_count: seen.reasons.length, duplicate: true };
    }
  }
  if (input.source_id) markSeen(deps.db, input.source_id, Date.now());
  const row = insertEnquiry(deps.db, {
    sourceId: input.source_id ?? null,
    threadId: input.thread_id ?? null,
    messageIdHeader: input.message_id ?? null,
    receivedAt: opts.receivedAt ?? Date.now(),
    sender: input.sender,
    subject: input.subject,
    body: input.body,
    status: "waiting",
    needsPerson: true,
    reasons: [UNFINISHED_REASON],
  });

  try {
    return await finishTriage(deps, input, row.id);
  } catch {
    try {
      updateTriage(deps.db, row.id, {
        status: "failed",
        category: null,
        urgency: null,
        summary: null,
        draft: null,
        needsPerson: true,
        reasons: [UNFINISHED_REASON],
      });
    } catch {
      // Best effort: the row keeps its safe defaults (waiting, needs a person).
    }
    throw new TriageStoreError(row.id);
  }
}

async function finishTriage(
  deps: TriageDeps,
  input: EnquiryInputData,
  id: number,
): Promise<TriageResponse> {
  const outcome = await triage({ sender: input.sender, subject: input.subject, body: input.body }, {
    db: deps.db,
    enquiryId: id,
    businessFacts: deps.businessMd,
    config: deps.config,
    sdk: deps.sdk,
  });

  if (!outcome.ok) {
    console.error(`triage failed for enquiry ${id}: ${outcome.error_code}`);
    const reasons = [`AI step failed (${outcome.error_code})`];
    updateTriage(deps.db, id, {
      status: "failed",
      category: null,
      urgency: null,
      summary: null,
      draft: null,
      needsPerson: true,
      reasons,
    });
    return { id, status: "failed", category: null, urgency: null, needs_person: true, reason_count: reasons.length };
  }

  const r = outcome.result;
  let draft: string | null = null;
  let reasons: string[] = [];
  let needsPerson = false;
  let groundingReasons: string[] = [];
  let allowed: string[] = [];
  let missing = 0;
  const profile = deps.profile ?? loadProfile();
  const config = deps.config ?? getConfig();
  const knowledge = knowledgeFor(deps.businessMd, input);
  let sources: Enquiry["sources"] = null;
  let usedExact = false;

  if (r.category === "spam") {
    reasons.push("AI marked as spam: check before discarding");
  } else {
    draft = r.draft_reply;
    // The model may only point at one of the owner's exact replies. The words come from the file.
    const answered = r.facts_answer_question && !r.missing_facts.some((m) => m.trim());
    const exact = answered ? knowledge.exact.find((e) => e.id === r.exact_reply_id && e.category === r.category) : undefined;
    if (exact) {
      draft = exact.text;
      usedExact = true;
      sources = [{ sentence: "Your exact reply, word for word", ids: [exact.id] }];
    }
    // An exact reply must agree with the facts themselves, so an old template is caught when the facts change.
    const g = checkGrounding(draft, exact ? knowledge.facts : deps.businessMd, {
      factsAnswerQuestion: r.facts_answer_question,
      itemWords: profile.itemWords,
      unlistedPriceWords: profile.unlistedPriceWords,
      extraFlagWords: profile.extraFlagWords,
    });
    const cited = !exact && r.claims && draft.trim() ? checkSources(draft, r.claims, knowledge.entries, profile.signOff) : null;
    if (cited) sources = cited.sources;
    groundingReasons = [...g.reasons, ...(cited?.reasons ?? [])];
    reasons = [...groundingReasons];
    allowed = profile.autoDraft;
    if (!draft.trim()) {
      draft = null;
      reasons.push("The AI produced no draft reply");
    }
    if (r.category === "complaint") reasons.push("Complaint: a person should reply");
    // Each thing the model says the facts do not cover becomes a reason (kept short).
    const missingFacts = r.missing_facts.map((m) => m.trim()).filter(Boolean);
    missing = missingFacts.length;
    for (const m of missingFacts) reasons.push(`Not in the business facts: ${m.slice(0, 120)}`);
    needsPerson =
      groundingReasons.length > 0 ||
      !r.facts_answer_question ||
      missingFacts.length > 0 ||
      r.category === "complaint" ||
      draft === null;
    if (needsPerson && reasons.length === 0) reasons.push("The business facts do not fully answer the question");
  }

  // Spam must not hide a complaint: if it reads like one, a person looks at it instead of bulk reject.
  if (r.category === "spam" && !needsPerson && looksLikeComplaint(input.subject, input.body)) {
    reasons.push("Marked as spam but reads like a complaint: read it before discarding");
    needsPerson = true;
  }

  // Rule-based second line of defence: does not depend on what the model noticed.
  const inj = checkInjection(input.subject, input.body);
  if (inj.flagged) {
    reasons.push(...inj.reasons);
    needsPerson = true;
  }

  // Shadow mode. The second AI check is only paid for when every other check has already passed.
  let autoHeld = whyHeld({
    realModel: config.mode === "real",
    result: r,
    draft,
    needsPerson,
    reasons,
    subject: input.subject,
    body: input.body,
    mail: mailProblems(input),
    hasExact: knowledge.exact.some((e) => e.category === r.category),
    usedExact,
    sourced: Boolean(sources?.length),
  });
  let secondCheckFailed = false;
  if (autoHeld.length === 0) {
    const second = await reviewReply(
      { enquiry: { sender: input.sender, subject: input.subject, body: input.body }, reply: draft!, category: r.category, entries: knowledge.entries },
      { db: deps.db, config, enquiryId: id, sdk: deps.sdk },
    );
    if (second.held.length > 0) {
      autoHeld = second.held;
      reasons.push(...second.held);
      needsPerson = true;
      secondCheckFailed = true;
    }
  }

  const auto = !secondCheckFailed && mayAutoDraft({
    category: r.category,
    draft,
    allowed,
    factsAnswer: r.facts_answer_question,
    missingFacts: missing,
    injectionFlagged: inj.flagged,
    groundingReasons,
    facts: deps.businessMd,
  });
  if (auto) needsPerson = false;

  updateTriage(deps.db, id, {
    category: r.category,
    urgency: r.urgency,
    summary: r.summary,
    draft,
    needsPerson,
    reasons,
    sources,
    autoHeld,
    autoBasis: autoBasis(outcome.model),
  });
  // The case and its quote are extra help: a failure here must not lose the enquiry.
  let suggested = false;
  try {
    let reading = null;
    try {
    if (r.category === "pricing" || r.category === "booking") {
      const items = parsePriceList(deps.businessMd).items;
      if (items.length) {
        reading = await (deps.readBooking ?? readBooking)(
          { sender: input.sender, subject: input.subject, body: input.body },
          { db: deps.db, config, items, enquiryId: id },
        );
      }
    }
    } catch {
      console.error(`AI booking read skipped for enquiry ${id}`);
    }
    joinCase(deps.db, id, deps.businessMd, Date.now(), reading, profile);
    if (!auto) suggested = suggest(deps.db, id, deps.businessMd, deps.profile);
  } catch {
    console.error(`case update failed for enquiry ${id}`);
  }

  if (autoHeld.length === 0 && deps.autoSend) {
    let did: "held" | "tried" = "tried"; // after an error it may have gone out, so nothing else may answer
    try {
      did = await deps.autoSend(deps.db, id);
    } catch {
      console.error(`automatic sending failed for enquiry ${id}`);
    }
    if (did === "tried") {
      const now = getEnquiry(deps.db, id);
      return { id, status: now?.status ?? "waiting", category: r.category, urgency: r.urgency, needs_person: now?.needsPerson ?? true, reason_count: now?.reasons.length ?? 0 };
    }
  }

  if (auto) {
    decide(deps.db, id, { action: "approve" }, { by: AUTO_DECIDER, reviewSeconds: 0 });
    await (deps.notify ?? afterApproval)(deps.db, id);
    return { id, status: "approved", category: r.category, urgency: r.urgency, needs_person: false, reason_count: reasons.length };
  }
  // Code already worked out a quote or a question: no need to pay for the assistant.
  if (needsPerson && !suggested && r.category !== "spam" && r.category !== "complaint") {
    await (deps.research ?? requestResearch)(deps.db, id);
  }
  return { id, status: "waiting", category: r.category, urgency: r.urgency, needs_person: needsPerson, reason_count: reasons.length };
}

const json = (status: number, body: unknown) => Response.json(body, { status });

export const UNADDRESSABLE_REASON = "The sender's address could not be read, so no reply can be drafted here. Answer it from Gmail yourself.";

/**
 * Stores inbox mail (it has a source_id) whose sender is not one plain address, as a failed row with
 * no AI call. Returns null when the request is not inbox mail or is otherwise invalid.
 */
export function keepUnaddressable(db: Db, parsed: unknown): (TriageResponse & { duplicate?: boolean }) | null {
  const rest = enquiryBodySchema.omit({ sender: true }).safeParse(parsed);
  if (!rest.success || !rest.data.source_id) return null;
  const raw = (parsed as { sender?: unknown }).sender;
  const sender = (typeof raw === "string" ? raw : "").replace(/[\r\n\t]+/g, " ").trim().slice(0, 320) || "(no sender address)";
  const seen = findBySourceId(db, rest.data.source_id);
  if (seen || wasSeen(db, rest.data.source_id)) {
    return { id: seen?.id ?? 0, status: seen?.status ?? "failed", category: null, urgency: null, needs_person: true, reason_count: 1, duplicate: true };
  }
  markSeen(db, rest.data.source_id, Date.now());
  const row = insertEnquiry(db, {
    sourceId: rest.data.source_id,
    threadId: rest.data.thread_id ?? null,
    receivedAt: Date.now(),
    sender,
    subject: rest.data.subject,
    body: rest.data.body,
    status: "failed",
    needsPerson: true,
    reasons: [UNADDRESSABLE_REASON],
  });
  return { id: row.id, status: "failed", category: null, urgency: null, needs_person: true, reason_count: 1 };
}

/** Whole request pipeline. Auth is checked before the body is read. */
export async function handleTriageRequest(
  request: Request,
  getDeps: () => TriageDeps,
  env: Record<string, string | undefined> = process.env,
): Promise<Response> {
  const auth = checkSecret(request.headers.get("x-desk-secret"), env.DESK_SECRET);
  if (auth === "misconfigured") {
    console.error("DESK_SECRET is unset or still the placeholder; refusing all /api/triage requests");
    return json(401, { error: "unauthorized" });
  }
  if (auth === "denied") return json(401, { error: "unauthorized" });

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) return json(413, { error: "request too large" });

  // Read with a running byte count so a missing or false Content-Length cannot get past the cap.
  let raw = "";
  try {
    const reader = request.body?.getReader();
    if (reader) {
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_REQUEST_BYTES) {
          await reader.cancel();
          return json(413, { error: "request too large" });
        }
        chunks.push(value);
      }
      raw = Buffer.concat(chunks).toString("utf8");
    }
  } catch {
    return json(400, { error: "invalid request" });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return json(400, { error: "invalid JSON" });
  }
  const v = enquiryBodySchema.safeParse(parsed);
  if (!v.success) {
    const fields = [...new Set(v.error.issues.map((i) => String(i.path[0] ?? "body")))];
    // Inbox mail whose sender address cannot be used is kept for the owner, not refused: a refusal
    // would make n8n stop at that email on every poll, and the owner would never see it.
    if (fields.length === 1 && fields[0] === "sender") {
      try {
        const kept = keepUnaddressable(getDeps().db, parsed);
        if (kept) return json(kept.duplicate ? 200 : 201, kept);
      } catch {
        console.error("triage request failed: could not store mail with an unusable sender");
        return json(500, { error: "server error" });
      }
    }
    return json(400, { error: "invalid fields", fields });
  }

  let deps: TriageDeps;
  try {
    deps = getDeps();
  } catch {
    console.error("triage request failed: could not open the database or business facts");
    return json(500, { error: "server error" });
  }
  try {
    const out = await processEnquiry(deps, v.data);
    return json(out.duplicate ? 200 : 201, out);
  } catch (e) {
    console.error(e instanceof TriageStoreError ? `triage request failed: could not store the outcome for enquiry ${e.enquiryId}` : "triage request failed: storage error");
    return json(500, { error: "server error" });
  }
}
