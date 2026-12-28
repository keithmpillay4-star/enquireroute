import { eq } from "drizzle-orm";
import { sendStatus } from "../../config";
import type { Db } from "../../db/client";
import { getEnquiry } from "../../db/queries";
import { sends, type Enquiry } from "../../db/schema";
import { AUTO_DECIDER, AUTO_SENDER } from "../deciders";
import { approveEnquiry, editThenApprove, parseId, type ActionResult } from "../review-actions";
import { claim, deliver, pick, type SendOptions } from "./dispatch";
import { flagsCleared, flagsOn, shownKey } from "./flags";
import { canReceiveMail } from "./message";
import { latestSend, stateOf } from "./records";

export type { SendOptions };

/**
 * Sending because a person approved it. It is called from one place, the review page's server actions,
 * after a sign-in check. A test (lib/send/boundary.test.ts) fails if an API route, script, AI module or
 * the triage service can reach it. The other way to send, with no person, is lib/send/auto.ts.
 */
const refuse = (error: string): ActionResult => ({ ok: false, error });

export type ReplyChoice =
  | { kind: "draft" }
  | { kind: "suggestion" }
  /** Text the person typed. wordingOnly: they say the draft was right. */
  | { kind: "edit"; text: unknown; wordingOnly?: boolean };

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
  if (!by || by === AUTO_DECIDER || by === AUTO_SENDER) return refuse("Sign in to send a reply. Nothing was approved or sent.");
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
        : editThenApprove(db, row.id, choice.kind === "edit" ? choice.text : (text ?? ""), { ...decision, wordingOnly: choice.kind === "edit" && choice.wordingOnly });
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
 * Tries again after a send that did not go out. It needs an earlier attempt, so a reply
 * approved by the drafting rules or before sending was on can never start here. An automatic send whose
 * answer was lost can: this click is then the person's approval.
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
  if (!by || by === AUTO_DECIDER || by === AUTO_SENDER) return refuse("Sign in to send a reply.");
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
