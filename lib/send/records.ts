import { desc, eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { sends, type Send, type SendState } from "../../db/schema";

/** Longer than the transport's own time limits. A row still "sending" after this lost its answer. */
export const STALE_MS = 2 * 60 * 1000;

/** A "sending" row whose process died is uncertain, never safe to repeat. */
export function stateOf(s: Send, now: number = Date.now()): SendState {
  return s.state === "sending" && now - s.time > STALE_MS ? "unknown" : s.state;
}

export const latestSend = (db: Db, enquiryId: number): Send | undefined =>
  db.select().from(sends).where(eq(sends.enquiryId, enquiryId)).orderBy(desc(sends.id)).limit(1).get();

export const sendsFor = (db: Db, enquiryId: number): Send[] =>
  db.select().from(sends).where(eq(sends.enquiryId, enquiryId)).orderBy(desc(sends.id)).all();

/** Newest first. */
export const listSends = (db: Db, limit: number): Send[] => db.select().from(sends).orderBy(desc(sends.id)).limit(limit).all();

/** The latest attempt for each enquiry. */
export function latestByEnquiry(db: Db): Map<number, Send> {
  const out = new Map<number, Send>();
  for (const s of db.select().from(sends).orderBy(sends.id).all()) if (s.enquiryId !== null) out.set(s.enquiryId, s);
  return out;
}

const ERRORS: Record<string, string> = {
  hourly_cap: "The hourly send limit was reached. Try again later",
  bad_recipient: "The sender's address cannot receive a reply",
  sign_in: "Google refused the sign-in. It may have expired or been revoked",
  sign_in_unreachable: "Google's sign-in could not be reached",
  wrong_scope: "The Gmail token has more or other permissions than gmail.send. Make a new one",
  not_allowed: "Gmail did not allow this account to send",
  thread_not_found: "Gmail could not find this conversation. Check that you send from the account that received the enquiry",
  gmail_limit: "Gmail's own sending limit was reached. Try again later",
  rejected: "Gmail rejected the message",
  checked_not_sent: "A person checked, and it had not been sent",
  no_answer: "Gmail did not answer",
  gmail_error: "Gmail had an error",
  no_message_id: "Gmail did not confirm the message",
  unexpected: "Something went wrong while sending",
};

export const sendError = (code: string | null): string => ERRORS[code ?? ""] ?? "No answer was recorded";

/** Written state. A mock send is never called sent. */
export function sendLabel(s: Send, now?: number): string {
  const state = stateOf(s, now);
  if (state === "sent") return s.transport === "mock" ? "Test only, no email sent" : "Sent";
  return { sending: "Sending", failed: "Not sent", unknown: "Not confirmed" }[state];
}
