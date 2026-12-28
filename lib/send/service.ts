import { and, eq, gt, ne, sql } from "drizzle-orm";
import { sendStatus, type SendStatus } from "../../config";
import type { Db } from "../../db/client";
import { getEnquiry } from "../../db/queries";
import { sends, type Enquiry } from "../../db/schema";
import { replySubject } from "../after-approval";
import { AUTO_DECIDER } from "../auto-draft";
import { noteReply, noteSent } from "../cases";
import { approveEnquiry, editThenApprove, parseId, type ActionResult } from "../review-actions";
import { flagsCleared, flagsOn, shownKey } from "./flags";
import { gmailTransport } from "./gmail";
import { canReceiveMail } from "./message";
import { latestSend, stateOf } from "./records";
import { mockTransport, type SendOutcome, type SendTransport } from "./transport";

/**
 * The only code that sends an email to a customer.
 *
 * It is called from one place, the review page's server actions, after a sign-in check. A test
 * (lib/send/boundary.test.ts) fails if an API route, script, AI module or the triage service can reach it.
 * The recipient, subject and thread come from the stored enquiry, never from the browser or the AI.
 */
export type SendOptions = {
  env?: Record<string, string | undefined>;
  /** Tests pass their own. */
  transport?: SendTransport;
  now?: number;
  /** Contents of business.md, or null when it cannot be read. */
  facts: string | null;
};

const HOUR_MS = 60 * 60 * 1000;
type On = Extract<SendStatus, { on: true }>;
const refuse = (error: string): ActionResult => ({ ok: false, error });

function pick(on: On, given?: SendTransport): SendTransport {
  if (given) return given;
  return on.config.mode === "gmail" ? gmailTransport(on.config.gmail) : mockTransport();
}

/**
 * Takes the one send slot for this enquiry, or records why not. Runs inside a transaction. The unique
 * index makes a second live or sent row impossible even if two processes get here together.
 */
function claim(db: Db, row: Enquiry, by: string, on: On, transport: SendTransport["name"], now: number): { id: number; go: boolean } {
  const used = db
    .select({ n: sql<number>`count(*)` })
    .from(sends)
    .where(and(gt(sends.time, now - HOUR_MS), ne(sends.state, "failed")))
    .get()!.n;
  const go = used < on.config.maxPerHour;
  const { id } = db
    .insert(sends)
    .values({
      enquiryId: row.id,
      time: now,
      sentBy: by,
      recipient: row.sender.trim(),
      transport,
      ...(go ? { state: "sending" as const } : { state: "failed" as const, errorCode: "hourly_cap", finishedAt: now }),
    })
    .returning()
    .get();
  return { id, go };
}

async function deliver(db: Db, sendId: number, row: Enquiry, transport: SendTransport, opts: SendOptions): Promise<void> {
  let out: SendOutcome;
  try {
    out = await transport.send({
      to: row.sender.trim(),
      subject: replySubject(row.subject),
      text: row.finalReply!,
      threadId: row.threadId ?? undefined,
      inReplyTo: row.messageIdHeader ?? undefined,
    });
  } catch {
    out = { result: "unknown", code: "unexpected" };
  }
  const done = opts.now ?? Date.now();
  db.update(sends)
    .set({
      state: out.result,
      messageId: out.result === "sent" ? out.messageId : null,
      errorCode: out.result === "sent" ? null : out.code,
      finishedAt: done,
    })
    .where(and(eq(sends.id, sendId), eq(sends.state, "sending")))
    .run();
  if (out.result !== "sent") console.warn(`send ${out.result}: enquiry=${row.id} code=${out.code}`);
  if (out.result === "failed") return;
  try {
    // The quote's own record. An uncertain send counts as quoted, but not as seen sent.
    if (opts.facts !== null) noteReply(db, row, opts.facts, done);
    if (out.result === "sent" && transport.name === "gmail" && row.threadId) noteSent(db, [{ thread_id: row.threadId, time: done }]);
  } catch {
    console.warn(`case update failed: enquiry=${row.id}`);
  }
}

export type ReplyChoice =
  | { kind: "draft" }
  | { kind: "suggestion" }
  /** Text the person typed. */
  | { kind: "edit"; text: unknown };

/**
 * A person approves one waiting enquiry, and that sends the reply. The approval and the send slot are
 * saved together before anything leaves. ok means the approval was saved: the send record says
 * whether the email went out. An error means nothing was approved and nothing was sent.
 */
export async function approveAndSend(
  db: Db,
  rawId: unknown,
  choice: ReplyChoice,
  input: { by: string | null; shown: unknown; openedAt?: unknown },
  opts: SendOptions,
): Promise<ActionResult> {
  const on = sendStatus(opts.env);
  if (!on.on) return refuse("Sending is off now. Reload the page. Nothing was approved or sent.");
  const by = input.by;
  if (!by || by === AUTO_DECIDER) return refuse("Sign in to send a reply. Nothing was approved or sent.");
  const now = opts.now ?? Date.now();
  const transport = pick(on, opts.transport);

  const step = db.transaction(
    (): ActionResult & { claimed?: { id: number; go: boolean }; row?: Enquiry } => {
      const id = parseId(rawId);
      const row = id === null ? undefined : getEnquiry(db, id);
      if (!row) return refuse("That enquiry no longer exists.");
      if (row.status !== "waiting") return refuse(`This enquiry was already ${row.status}, so it cannot be decided again.`);
      if (!canReceiveMail(row.sender)) return refuse("The sender's address cannot receive a reply, so nothing was approved or sent.");
      if (!flagsCleared(row, flagsOn(db, row, opts.facts))) return refuse("Read and clear the checks first. Nothing was approved or sent.");
      const text = choice.kind === "edit" ? null : choice.kind === "draft" ? row.draft : row.proposal;
      if (input.shown !== shownKey(row, text, on.config.mode)) return refuse("This page is out of date. Reload it and read the reply again. Nothing was approved or sent.");

      const decision = { openedAt: input.openedAt, now, by };
      const saved =
        choice.kind === "draft" ? approveEnquiry(db, row.id, decision)
        : editThenApprove(db, row.id, choice.kind === "edit" ? choice.text : (text ?? ""), decision);
      if (!saved.ok) return saved;
      const approved = getEnquiry(db, row.id)!;
      return { ok: true, row: approved, claimed: claim(db, approved, by, on, transport.name, now) };
    },
    { behavior: "immediate" },
  );
  if (!step.ok) return step;
  if (step.claimed!.go) await deliver(db, step.claimed!.id, step.row!, transport, opts);
  return { ok: true };
}

/**
 * Tries again after a send that did not go out. It needs an earlier attempt, which only a person's
 * approval creates, so a reply approved by the drafting rules or before sending was on can never start here.
 * An uncertain send needs the person to say they looked in Sent and it is not there.
 */
export async function retrySend(
  db: Db,
  rawId: unknown,
  input: { by: string | null; checkedSent?: boolean; /** The mode the page showed. */ mode: unknown },
  opts: SendOptions,
): Promise<ActionResult> {
  const on = sendStatus(opts.env);
  if (!on.on) return refuse("Sending is off, so nothing was sent.");
  const by = input.by;
  if (!by || by === AUTO_DECIDER) return refuse("Sign in to send a reply.");
  if (input.mode !== on.config.mode) return refuse("The send setting changed since you opened this page. Reload it. Nothing was sent.");
  const now = opts.now ?? Date.now();
  const transport = pick(on, opts.transport);

  const step = db.transaction(
    (): ActionResult & { claimed?: { id: number; go: boolean }; row?: Enquiry } => {
      const id = parseId(rawId);
      const row = id === null ? undefined : getEnquiry(db, id);
      const last = row && latestSend(db, row.id);
      if (!row || !last || !row.finalReply?.trim() || (row.status !== "approved" && row.status !== "edited") || !row.decidedBy || row.decidedBy === AUTO_DECIDER) {
        return refuse("There is no approved reply to send here.");
      }
      if (!canReceiveMail(row.sender)) return refuse("The sender's address cannot receive a reply.");
      const state = stateOf(last, now);
      if (state === "sent") return refuse("This reply was already sent.");
      if (state === "sending") return refuse("This reply is being sent now. Wait a moment, then reload the page.");
      if (state === "unknown") {
        if (!input.checkedSent) return refuse("Look in Gmail's Sent folder first, then tick the box.");
        db.update(sends).set({ state: "failed", errorCode: "checked_not_sent", finishedAt: now }).where(eq(sends.id, last.id)).run();
      }
      return { ok: true, row, claimed: claim(db, row, by, on, transport.name, now) };
    },
    { behavior: "immediate" },
  );
  if (!step.ok) return step;
  if (step.claimed!.go) await deliver(db, step.claimed!.id, step.row!, transport, opts);
  return { ok: true };
}
