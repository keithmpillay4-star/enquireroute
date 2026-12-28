/**
 * Enquiry to quote, and quote to an answer.
 *
 * Every conversation is a case. Code reads the details from the message, prices them from the
 * owner's price list, and suggests either the quote or a question for what is missing. A person
 * approves every suggestion. If a quote gets no reply, one follow-up is drafted for review.
 */
import { and, eq, gt, isNull, lte, ne, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { getEnquiry } from "../db/queries";
import { cases, enquiries, type Case, type Enquiry } from "../db/schema";
import type { Booking } from "../ai/booking";
import { extractDetails, mergeReadings } from "./details";
import { checkInjection } from "./injection-check";
import { loadProfile, type Profile } from "./profile";
import { money, parsePriceList, quoteFor, weekdayOf, WEEKDAYS, type Details, type PriceList, type Quote } from "./quote";

const QUOTABLE = ["pricing", "booking"];
const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_FOLLOW_UP_DAYS = 3;

export function getCase(db: Db, id: number | null | undefined): Case | undefined {
  return id ? db.select().from(cases).where(eq(cases.id, id)).get() : undefined;
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

function quoteText(list: PriceList, d: Details, q: Extract<Quote, { ok: true }>, profile: Profile): string {
  const day = weekdayOf(d);
  const item = d.item ?? list.items[0];
  const what = [item, d.hours ? `for ${d.hours} hours` : "", day !== undefined ? `on a ${capital(WEEKDAYS[day])}` : ""].filter(Boolean).join(" ");
  const note = profile.quote.note ? ` (${profile.quote.note})` : "";
  const pct = profile.quote.depositPercent;
  const deposit = pct ? ` A ${pct}% deposit of ${money(Math.round((q.cents * pct) / 100), list.currency)} is due when you book.` : "";
  return `Thank you for your enquiry.\n\n${what}: the price is ${money(q.cents, list.currency)}${note}.${deposit}\n\nWould you like to go ahead? If you asked about anything else, we will come back to you on it.\n\n${profile.signOff}`;
}

function questionText(list: PriceList, missing: string[], profile: Profile): string {
  const ask: Record<string, string> = {
    item: `which you would like (${list.items.join(" or ")})`,
    day: "the date",
    hours: "how many hours you need",
    start: "what time you would like to start",
  };
  return `Thank you for your enquiry. So that we can give you a price, could you tell us:\n\n${missing.map((m) => `- ${ask[m]}`).join("\n")}\n\n${profile.signOff}`;
}

export type CaseView = { case: Case; list: PriceList; quote: Quote };

export function caseView(db: Db, caseId: number | null, facts: string, profile: Profile = loadProfile()): CaseView | null {
  const c = getCase(db, caseId);
  if (!c) return null;
  const list = parsePriceList(facts);
  if (!list.rates.length) return null;
  return { case: c, list, quote: quoteFor(list, c.details, profile.quote) };
}

/** Writes the quote or question for one waiting enquiry as its suggestion. True if it wrote one. */
export function suggest(db: Db, enquiryId: number, facts: string, profile: Profile = loadProfile()): boolean {
  const row = getEnquiry(db, enquiryId);
  if (!row || row.status !== "waiting" || !row.category || !QUOTABLE.includes(row.category)) return false;
  const view = caseView(db, row.caseId, facts, profile);
  if (!view) return false;
  const { quote, list } = view;
  const details = view.case.details;
  let proposal: string;
  let kind: "reply" | "question";
  let note: string;
  // Details only the AI saw are shown to the owner to confirm, never offered as a one-click reply.
  if (quote.ok && details.unconfirmed) return false;
  if (quote.ok) {
    proposal = quoteText(list, details, quote, profile);
    kind = "reply";
    note = `Worked out in code from your price list: ${quote.lines.join("; ")}.`;
  } else if (!quote.blocked && quote.missing.length && (row.category === "pricing" || Object.keys(details).length > 0)) {
    proposal = questionText(list, quote.missing, profile);
    kind = "question";
    note = "Asks only for what the price list needs.";
  } else {
    return false;
  }
  const reasons = [...(quote.ok ? quote.notes : []), ...checkInjection(row.subject, row.body).reasons];
  db.update(enquiries)
    .set({ proposal, proposalKind: kind, proposalNote: note, proposalReasons: reasons })
    .where(eq(enquiries.id, row.id))
    .run();
  return true;
}

/** Puts a new message in its case and reads its details. */
export function joinCase(db: Db, enquiryId: number, facts: string, now: number = Date.now(), reading: Booking | null = null, profile: Profile = loadProfile()): void {
  const row = getEnquiry(db, enquiryId);
  if (!row || row.category === "spam") return;
  const key = row.threadId ? `t:${row.threadId}` : `e:${row.id}`;
  const found = db.select().from(cases).where(eq(cases.key, key)).get();
  // A thread id alone must not let one sender into another's case.
  const c = found && found.sender.toLowerCase() === row.sender.toLowerCase() ? found : undefined;
  const list = parsePriceList(facts);
  let found_ = extractDetails(row.subject, row.body, list.items, now, profile.quote.holdWords);
  if (reading) found_ = mergeReadings(found_, reading, now);
  // A hold, or a detail only the AI saw, stays on the case until the owner corrects the details:
  // a short "thanks, what's the price?" reply must not turn a repeat booking into a one-off quote.
  const details: Details = {
    ...c?.details,
    ...found_,
    hold: found_.hold ?? c?.details.hold,
    unconfirmed: found_.unconfirmed || c?.details.unconfirmed || undefined,
    checkNote: found_.checkNote ?? (c?.details.unconfirmed ? c.details.checkNote : undefined),
  };
  // Say so when a later message changes what the earlier one asked for.
  const before = c?.details;
  const changed = [
    before?.item && details.item && before.item !== details.item ? `Changed from ${before.item}.` : "",
    before && weekdayOf(before) !== undefined && weekdayOf(details) !== undefined && (before.date !== details.date || before.weekday !== details.weekday)
      ? "The day changed from the earlier message."
      : "",
  ].filter(Boolean);
  if (changed.length) details.checkNote = [details.checkNote, ...changed].filter(Boolean).join(" ");
  const id = c
    ? (db.update(cases).set({ details, lastInboundAt: row.receivedAt }).where(eq(cases.id, c.id)).run(), c.id)
    : db.insert(cases).values({ key: found ? `e:${row.id}` : key, sender: row.sender, details, firstAt: row.receivedAt, lastInboundAt: row.receivedAt }).returning().get().id;
  db.update(enquiries).set({ caseId: id }).where(eq(enquiries.id, row.id)).run();
}

/** The owner corrects what was read from the message; the suggestion is worked out again. */
export function updateDetails(db: Db, enquiryId: number, input: Record<string, unknown>, facts: string, profile: Profile = loadProfile()): boolean {
  const row = getEnquiry(db, enquiryId);
  const c = getCase(db, row?.caseId);
  if (!row || !c || row.status !== "waiting") return false;
  const list = parsePriceList(facts);
  const s = (k: string) => String(input[k] ?? "").trim();
  const int = (k: string, max: number) => (/^\d{1,4}$/.test(s(k)) && +s(k) >= 1 && +s(k) <= max ? +s(k) : undefined);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(s("date")) ? s("date") : undefined;
  const details: Details = {
    ...c.details,
    hold: undefined,
    checkNote: undefined,
    unconfirmed: undefined,
    startUnclear: undefined,
    item: list.items.includes(s("item")) ? s("item") : undefined,
    date,
    weekday: date ? undefined : /^[0-6]$/.test(s("weekday")) ? +s("weekday") : undefined,
    hours: int("hours", 24),
    guests: int("guests", 9999),
    start: /^([01]\d|2[0-3]):[0-5]\d$/.test(s("start")) ? s("start") : undefined,
  };
  db.update(cases).set({ details }).where(eq(cases.id, c.id)).run();
  db.update(enquiries).set({ proposal: null, proposalKind: null, proposalNote: null, proposalReasons: null }).where(eq(enquiries.id, row.id)).run();
  suggest(db, row.id, facts, profile);
  return true;
}

/** Called for every approved reply: did it carry the quote, or ask for the missing details? */
export function noteReply(db: Db, row: Enquiry, facts: string, now: number = Date.now(), profile: Profile = loadProfile()): void {
  const view = caseView(db, row.caseId, facts, profile);
  if (!view || !row.finalReply || view.case.stage === "won" || view.case.stage === "lost") return;
  const { case: c, quote, list } = view;
  if (quote.ok && row.finalReply.includes(money(quote.cents, list.currency))) {
    db.update(cases).set({ stage: "quoted", quotedCents: quote.cents, quotedAt: c.quotedAt ?? now }).where(eq(cases.id, c.id)).run();
  } else if (row.proposalKind === "question" && row.usedProposal) {
    db.update(cases).set({ stage: "asked" }).where(eq(cases.id, c.id)).run();
  }
}

export function setOutcome(db: Db, caseId: number, outcome: string): boolean {
  if (outcome !== "won" && outcome !== "lost") return false;
  return db.update(cases).set({ stage: outcome }).where(eq(cases.id, caseId)).run().changes > 0;
}

export function followUpDays(env: Record<string, string | undefined> = process.env): number {
  const raw = env.FOLLOW_UP_DAYS?.trim() ?? "";
  return /^\d{1,2}$/.test(raw) && +raw >= 1 ? +raw : DEFAULT_FOLLOW_UP_DAYS;
}

export type SentMail = { thread_id: string; time: number };

/** Records that mail went out in a quoted conversation. Gmail dates have whole seconds, hence the slack. */
export function noteSent(db: Db, sent: SentMail[]): void {
  for (const m of sent) {
    db.update(cases)
      .set({ sentAt: m.time })
      .where(and(eq(cases.key, `t:${m.thread_id}`), isNull(cases.sentAt), lte(cases.quotedAt, m.time + 60_000)))
      .run();
  }
}

/**
 * One follow-up draft, once, for each quote that has had no reply. It is only a draft in the review
 * list: a person approves it like any other.
 */
export function draftFollowUps(db: Db, now: number = Date.now(), days: number = followUpDays(), profile: Profile = loadProfile(), currency = "R"): number {
  // A mail conversation is timed from the send seen in Gmail; other enquiries from your approval.
  const threaded = (c: Case) => c.key.startsWith("t:");
  const due = db.select().from(cases).where(and(eq(cases.stage, "quoted"), isNull(cases.followedUpAt))).all()
    .filter((c) => {
      const from = threaded(c) ? c.sentAt : c.quotedAt;
      return c.quotedAt !== null && from !== null && now - from >= days * DAY_MS && c.lastInboundAt <= c.quotedAt;
    });
  let made = 0;
  for (const c of due) {
    // Any newer message from this sender counts as a reply, threaded or not.
    const newer = db.select({ id: enquiries.id }).from(enquiries)
      .where(and(eq(enquiries.sender, c.sender), gt(enquiries.receivedAt, c.quotedAt!), or(isNull(enquiries.followUp), ne(enquiries.followUp, true))))
      .get();
    const last = db.select().from(enquiries).where(eq(enquiries.caseId, c.id)).all().at(-1);
    if (newer || !last) continue;
    const total = c.quotedCents !== null ? ` of ${money(c.quotedCents, currency)}` : "";
    db.insert(enquiries).values({
      receivedAt: now,
      sender: c.sender,
      subject: last.subject,
      body: "(No new message from the customer. This is a follow-up on your quote.)",
      status: "waiting",
      category: last.category,
      urgency: "normal",
      summary: "Follow-up on a quote that has had no reply.",
      draft: `Hello,\n\nJust checking that you received our price${total}. Would you like to go ahead, or is there anything you would like to ask?\n\n${profile.signOff}`,
      needsPerson: true,
      reasons: [`Follow-up: no reply to your quote after ${days} day(s). Check that they have not answered another way.`, threaded(c) ? "Check that the message you sent in this conversation included the price." : "Counted from your approval: check that you did send the quote."],
      threadId: last.threadId,
      messageIdHeader: last.messageIdHeader,
      caseId: c.id,
      followUp: true,
    }).run();
    db.update(cases).set({ followedUpAt: now }).where(eq(cases.id, c.id)).run();
    made++;
  }
  return made;
}

export type CaseStats = {
  cases: number;
  quoted: number;
  awaiting_answer: number;
  won: number;
  lost: number;
  followed_up: number;
  /** Quotes in a mail conversation that have not shown up in sent mail. */
  not_seen_sent: number;
  median_hours_to_quote: number | null;
};

export function caseStats(rows: Case[]): CaseStats {
  const quoted = rows.filter((c) => c.quotedAt !== null);
  const hours = quoted.map((c) => (c.quotedAt! - c.firstAt) / 3_600_000).sort((a, b) => a - b);
  const mid = Math.floor(hours.length / 2);
  const median = !hours.length ? null : hours.length % 2 ? hours[mid] : (hours[mid - 1] + hours[mid]) / 2;
  return {
    cases: rows.length,
    quoted: quoted.length,
    awaiting_answer: rows.filter((c) => c.stage === "quoted").length,
    won: rows.filter((c) => c.stage === "won").length,
    lost: rows.filter((c) => c.stage === "lost").length,
    followed_up: rows.filter((c) => c.followedUpAt !== null).length,
    not_seen_sent: rows.filter((c) => c.stage === "quoted" && c.key.startsWith("t:") && c.sentAt === null).length,
    median_hours_to_quote: median === null ? null : Math.round(median * 10) / 10,
  };
}

export const listCases = (db: Db): Case[] => db.select().from(cases).all();
