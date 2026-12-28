/**
 * Is this email from a real person, at the address it claims, starting a new conversation? Pure code over
 * the headers the Gmail intake passes on. Every "no" keeps the reply for a person. None of this blocks the
 * enquiry itself: it is still drafted and shown as usual.
 *
 * Web forms and shop notes send no headers, so their address is unverified and never passes.
 */
import { z } from "zod";

/** The headers the intake workflow passes on. n8n/workflows.test.ts asserts the workflow asks for these. */
export const MAIL_HEADERS = [
  "authentication-results", "auto-submitted", "content-type", "feedback-id", "in-reply-to", "list-id", "list-post",
  "list-unsubscribe", "precedence", "references", "reply-to", "return-path", "x-auto-response-suppress",
  "x-autoreply", "x-autorespond", "x-failed-recipients",
] as const;
type Name = (typeof MAIL_HEADERS)[number];

/** Header lines as n8n gives them: "Reply-To: someone@example.com". Odd input counts as no headers. */
export const mailHeadersSchema = z.partialRecord(z.enum(MAIL_HEADERS), z.string().max(4000)).optional().catch(undefined);
export type MailHeaders = z.infer<typeof mailHeadersSchema>;

const NO_REPLY = /^(?:(?:no|do-?not|dont)[._-]?reply|mailer-daemon|postmaster|bounces?|notifications?|alerts?|news(?:letter)?|marketing|automated|automailer|daemon|robot|bot|system|mailer|updates?|webmaster|abuse)(?:[._+-]|\d|$)|no-?reply|donotreply/i;
const AUTO_SUBJECT = /^\s*(?:auto(?:matic|mated)?[ -]?(?:reply|response|antwort)?\s*:|automatic reply|auto[ -]?reply|autoreply|out of (?:the )?office|ooo\b|on leave\b|away from|undeliver|delivery (?:status|failure|has failed)|mail delivery|returned mail|failure notice|vacation)/i;
const REPLY_SUBJECT = /^\s*(?:re|fw|fwd|aw|antw|tr)\s*(?:\[\d+\])?\s*:/i;
const AWAY_BODY = /\b(?:i am|i'm|i’m|i will be) (?:currently )?(?:out of (?:the )?office|on (?:annual |maternity |paternity |sick )?leave|away (?:from|until))|\bthis is an? auto(?:matic|mated)\b|\bautomatic reply\b/i;

const address = (s: string) => (/<([^<>\s]+@[^<>\s]+)>/.exec(s)?.[1] ?? /[^\s<>,;"]+@[^\s<>,;"]+/.exec(s)?.[0] ?? "").toLowerCase();

export type MailFacts = { sender: string; subject: string; body: string; source_id?: string; thread_id?: string; message_id?: string; headers?: MailHeaders };

/** Why this message may not get an automatic reply. Empty means none of these apply. */
export function mailProblems(m: MailFacts): string[] {
  const out = new Set<string>();
  const sender = m.sender.trim().toLowerCase();
  const [local, domain] = sender.split("@");
  const h = (name: Name) => (m.headers?.[name] ?? "").replace(/\s+/g, " ").replace(new RegExp(`^\\s*${name}\\s*:`, "i"), "").trim();

  // Google's own result, not one a sender wrote: it must name mx.google.com first and pass for this very domain.
  const auth = h("authentication-results").toLowerCase();
  const dmarc = [...auth.matchAll(/\bdmarc=(\w+)/g)].map((x) => x[1]);
  const from = [...auth.matchAll(/\bheader\.from=([^\s;]+)/g)].map((x) => x[1]);
  const verified = auth.startsWith("mx.google.com;") && dmarc.length === 1 && dmarc[0] === "pass" && from.length === 1 && Boolean(domain) && from[0] === domain;
  if (!m.source_id || !m.thread_id || !m.message_id || !verified) out.add("The sender's address is not verified");

  if (NO_REPLY.test(local ?? "")) out.add("The sender is a no-reply or system address");
  const auto = h("auto-submitted").toLowerCase();
  if ((auto && auto !== "no") || h("x-autoreply") || h("x-autorespond") || h("x-auto-response-suppress") || h("x-failed-recipients") || /^multipart\/report/i.test(h("content-type")) || /^<?>?$/.test(h("return-path")) && h("return-path") !== "") {
    out.add("This looks like an automatic message");
  }
  if (AUTO_SUBJECT.test(m.subject) || AWAY_BODY.test(m.body)) out.add("This looks like an automatic message");
  if (h("list-id") || h("list-post") || h("list-unsubscribe") || h("feedback-id") || /\b(?:bulk|list|junk|auto_reply)\b/i.test(h("precedence"))) out.add("This came from a mailing list or bulk sender");
  const replyTo = h("reply-to");
  if (replyTo && address(replyTo) !== sender) out.add("Replies are meant to go to a different address");
  if (h("in-reply-to") || h("references") || REPLY_SUBJECT.test(m.subject)) out.add("This is part of an earlier conversation");
  return [...out];
}
