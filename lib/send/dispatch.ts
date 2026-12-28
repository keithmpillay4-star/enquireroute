import { and, eq, gt, ne, sql } from "drizzle-orm";
import type { SendStatus } from "../../config";
import type { Db } from "../../db/client";
import { sends, type Enquiry } from "../../db/schema";
import { replySubject } from "../after-approval";
import { noteReply, noteSent } from "../cases";
import { gmailTransport } from "./gmail";
import { mockTransport, type SendOutcome, type SendTransport } from "./transport";

/**
 * The shared last step: take the one send slot, hand the email over, record the answer. It decides nothing.
 * Only two files may import it (lib/send/boundary.test.ts): service.ts, for a person's approval, and
 * auto.ts, for gated automatic sending. The recipient, subject and thread come from the stored enquiry,
 * never from the browser or the AI.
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
export type On = Extract<SendStatus, { on: true }>;

export function pick(on: On, given?: SendTransport): SendTransport {
  if (given) return given;
  return on.config.mode === "gmail" ? gmailTransport(on.config.gmail) : mockTransport();
}

export function hourHasRoom(db: Db, on: On, now: number): boolean {
  const used = db
    .select({ n: sql<number>`count(*)` })
    .from(sends)
    .where(and(gt(sends.time, now - HOUR_MS), ne(sends.state, "failed")))
    .get()!.n;
  return used < on.config.maxPerHour;
}

/**
 * Takes the one send slot for this enquiry, or records why not. Runs inside a transaction. The unique
 * index makes a second live or sent row impossible even if two processes get here together.
 */
export function claim(db: Db, row: Enquiry, by: string, on: On, transport: SendTransport["name"], now: number, autoCategory: string | null = null): { id: number; go: boolean } {
  const go = hourHasRoom(db, on, now);
  const { id } = db
    .insert(sends)
    .values({
      enquiryId: row.id,
      time: now,
      sentBy: by,
      autoCategory,
      recipient: row.sender.trim(),
      transport,
      ...(go ? { state: "sending" as const } : { state: "failed" as const, errorCode: "hourly_cap", finishedAt: now }),
    })
    .returning()
    .get();
  return { id, go };
}

/** `stillWanted` is asked again just before the message leaves. Returns the recorded result. */
export async function deliver(db: Db, sendId: number, row: Enquiry, transport: SendTransport, opts: SendOptions, stillWanted?: () => boolean): Promise<SendOutcome["result"]> {
  let out: SendOutcome;
  try {
    out = await transport.send({
      to: row.sender.trim(),
      subject: replySubject(row.subject),
      text: row.finalReply!,
      threadId: row.threadId ?? undefined,
      inReplyTo: row.messageIdHeader ?? undefined,
    }, stillWanted);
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
  if (out.result === "failed") return out.result;
  try {
    // The quote's own record. An uncertain send counts as quoted, but not as seen sent.
    if (opts.facts !== null) noteReply(db, row, opts.facts, done);
    if (out.result === "sent" && transport.name === "gmail" && row.threadId) noteSent(db, [{ thread_id: row.threadId, time: done }]);
  } catch {
    console.warn(`case update failed: enquiry=${row.id}`);
  }
  return out.result;
}
