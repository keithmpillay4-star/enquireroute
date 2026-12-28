import { and, eq, gt, isNotNull, ne, sql } from "drizzle-orm";
import { autoStatus, getConfig, sendStatus, type AutoConfig } from "../../config";
import type { Db } from "../../db/client";
import { decide, getEnquiry } from "../../db/queries";
import { enquiries, sends, shadow, type Enquiry } from "../../db/schema";
import { autoBasis, isAutoCategory } from "../auto-gates";
import { categorySwitch, isPaused, isUnlocked, trackRecord } from "../auto-record";
import { AUTO_SENDER } from "../deciders";
import { claim, deliver, hourHasRoom, pick, type On, type SendOptions } from "./dispatch";
import { flagsOn } from "./flags";
import { canReceiveMail } from "./message";
import { autoAttempts } from "./records";

/**
 * The only way a reply is sent with no person. Off by default (AUTO_SEND). Only the /api/triage route
 * calls it, once, straight after the reply was drafted and checked.
 *
 * Every gate is read again here, inside the transaction that takes the send slot. If any one fails the
 * enquiry is left exactly as it was: waiting for a person, whose approval sends it.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
/** A reply is only sent automatically while its enquiry is fresh, never from an old row. */
export const FRESH_MS = 10 * 60 * 1000;

/** Everything that stops this reply. Empty only when every gate is open. */
export function closedGates(db: Db, row: Enquiry, o: { cfg: AutoConfig; on: On; basis: string; facts: string | null; now: number }): string[] {
  const out: string[] = [];
  const gate = (open: boolean, closed: string) => {
    if (!open) out.push(closed);
  };
  const { now } = o;

  // The owner's switches and the category's record.
  gate(!isPaused(db), "paused");
  if (!isAutoCategory(row.category)) return [...out, "category"];
  gate(categorySwitch(db, row.category)?.on === true, "category_off");
  gate(isUnlocked(trackRecord(db, row.category, o.basis), o.cfg), "locked");

  // This reply: the code checks, the sources, the second AI check and the mail checks all found nothing.
  gate(row.status === "waiting" && row.decidedBy === null, "not_waiting");
  gate(row.autoHeld !== null && row.autoHeld.length === 0, "held");
  gate(row.autoBasis === o.basis, "other_rules");
  gate(!row.needsPerson && row.reasons.length === 0 && flagsOn(db, row, o.facts).length === 0, "flagged");
  gate(Boolean(row.draft?.trim()) && Boolean(row.sources?.length), "no_sources");
  gate(!row.proposal && !row.followUp, "not_a_first_draft");
  gate(now - row.receivedAt <= FRESH_MS, "not_fresh");

  // The address: a real inbox message, the first in its thread, and nobody we just answered.
  gate(canReceiveMail(row.sender) && Boolean(row.sourceId && row.threadId && row.messageIdHeader), "address");
  const sameThread = row.threadId
    ? db.select({ id: enquiries.id }).from(enquiries).where(and(eq(enquiries.threadId, row.threadId), ne(enquiries.id, row.id))).get()
    : undefined;
  gate(!sameThread, "same_thread");
  const answered = db
    .select({ id: sends.id })
    .from(sends)
    .where(and(isNotNull(sends.autoCategory), gt(sends.time, now - DAY_MS), sql`lower(${sends.recipient}) = ${row.sender.trim().toLowerCase()}`))
    .get();
  gate(!answered, "same_sender");

  // The caps. Every automatic attempt counts, whatever became of it.
  const today = autoAttempts(db, now);
  gate(today.total < o.cfg.maxPerDay, "daily_cap");
  gate((today.by.get(row.category) ?? 0) < o.cfg.maxPerCategoryPerDay, "category_cap");
  gate(hourHasRoom(db, o.on, now), "hourly_cap");
  return out;
}

const FAILED_REASON = "It was going to be sent automatically, but the sending failed. Nothing went out";

/** "held": nothing was approved or sent, a person decides. "tried": it was handed to Gmail, see the send log. */
export async function sendAutomatically(db: Db, id: number, opts: Partial<SendOptions> = {}): Promise<"held" | "tried"> {
  const auto = autoStatus(opts.env);
  const on = sendStatus(opts.env);
  if (!auto.on || !on.on || on.config.mode !== "gmail") return "held";
  const config = getConfig(opts.env);
  if (config.mode !== "real") return "held";
  const transport = pick(on, opts.transport);
  if (transport.name !== "gmail") return "held";
  const now = opts.now ?? Date.now();
  const facts = opts.facts ?? null;

  const step = db.transaction(
    () => {
      const row = getEnquiry(db, id);
      if (!row) return null;
      const closed = closedGates(db, row, { cfg: auto.config, on, basis: autoBasis(config.model), facts, now });
      if (closed.length > 0) return null;
      const approved = decide(db, id, { action: "approve" }, { by: AUTO_SENDER, reviewSeconds: 0, now });
      return { row: approved, send: claim(db, approved, AUTO_SENDER, on, transport.name, now, approved.category) };
    },
    { behavior: "immediate" },
  );
  if (!step) return "held";

  const stillOn = () => {
    try {
      return !isPaused(db) && isAutoCategory(step.row.category) && categorySwitch(db, step.row.category)?.on === true;
    } catch {
      return false;
    }
  };
  const result = await deliver(db, step.send.id, step.row, transport, { ...opts, facts }, stillOn);
  if (result === "failed") {
    // It certainly did not go out, so it goes back to a person like any other flagged reply.
    db.transaction(() => {
      db.update(enquiries)
        .set({ status: "waiting", finalReply: null, decidedAt: null, decidedBy: null, reviewSeconds: null, needsPerson: true, reasons: [FAILED_REASON] })
        .where(and(eq(enquiries.id, id), eq(enquiries.decidedBy, AUTO_SENDER)))
        .run();
      db.delete(shadow).where(and(eq(shadow.enquiryId, id), eq(shadow.outcome, "automatic"))).run();
    });
  }
  return "tried";
}
