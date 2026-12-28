import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { Details } from "../lib/quote";

export const STATUSES = ["waiting", "approved", "edited", "rejected", "failed"] as const;
export type Status = (typeof STATUSES)[number];

/**
 * All timestamps are integer milliseconds since the Unix epoch (UTC).
 * Convert to a string only at the display edge.
 */
export const enquiries = sqliteTable(
  "enquiries",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    receivedAt: integer("received_at").notNull(),
    sender: text("sender").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    status: text("status", { enum: STATUSES }).notNull().default("waiting"),
    category: text("category"),
    urgency: text("urgency"),
    summary: text("summary"),
    draft: text("draft"),
    finalReply: text("final_reply"),
    needsPerson: integer("needs_person", { mode: "boolean" }).notNull().default(false),
    /** JSON text array of strings, e.g. ["asks about a price we do not list"]. */
    reasons: text("reasons", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'`),
    rejectReason: text("reject_reason"),
    decidedAt: integer("decided_at"),
    /** Username of the person who decided (null for rows decided before accounts existed). */
    decidedBy: text("decided_by"),
    reviewSeconds: integer("review_seconds"),
    /** Did n8n accept the approved reply for a Gmail draft? Null when n8n is not set up or nothing was approved. */
    draftHandoff: text("draft_handoff", { enum: ["ok", "failed"] }),
    /** The mail system's message id, so the same email is stored once. Null for other intake routes. */
    sourceId: text("source_id"),
    /** Mail thread to put the draft in. */
    threadId: text("thread_id"),
    /** The research assistant's suggested reply or question. Never used until a person approves it. */
    proposal: text("proposal"),
    proposalKind: text("proposal_kind", { enum: ["reply", "question"] }),
    /** What the assistant says it looked at. */
    proposalNote: text("proposal_note"),
    /** What the app's own checks found in the proposal. */
    proposalReasons: text("proposal_reasons", { mode: "json" }).$type<string[]>(),
    /** SHA-256 of the one-time token that lets the assistant open this enquiry only. */
    agentTokenHash: text("agent_token_hash"),
    /** True when the approved reply is the assistant's suggestion, unchanged. */
    usedProposal: integer("used_proposal", { mode: "boolean" }),
    /** The customer conversation this message belongs to. */
    caseId: integer("case_id"),
    /** True for a follow-up the app drafted: there is no new message from the customer. */
    followUp: integer("follow_up", { mode: "boolean" }),
    /** The Message-ID header of the customer's email, so a sent reply can name it (In-Reply-To). */
    messageIdHeader: text("message_id_header"),
    /** A person cleared the flags on this enquiry, so its reply may be sent. Only used when sending is on. */
    flagsClearedAt: integer("flags_cleared_at"),
    flagsClearedBy: text("flags_cleared_by"),
    /** Fingerprint of the flags that were cleared. New or changed flags do not match it. */
    flagsClearedFor: text("flags_cleared_for"),
    /** The knowledge entries each sentence of the draft was matched to. Null when the draft had no sources. */
    sources: text("sources", { mode: "json" }).$type<{ sentence: string; ids: string[] }[]>(),
    /**
     * Shadow mode: why this reply could not have been sent without a person. An empty list means it would
     * have been. Null when it was never assessed. It is a record and never a permission (lib/send/auto.ts).
     */
    autoHeld: text("auto_held", { mode: "json" }).$type<string[]>(),
    /** The model and rules that judged it. A sample from other rules does not count towards automatic sending. */
    autoBasis: text("auto_basis"),
  },
  (t) => [index("enquiries_status_idx").on(t.status), uniqueIndex("enquiries_source_idx").on(t.sourceId)],
);

export const STAGES = ["new", "asked", "quoted", "won", "lost"] as const;
export type Stage = (typeof STAGES)[number];

/** One customer conversation (a mail thread, or a single message without one), from enquiry to outcome. */
export const cases = sqliteTable("cases", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  sender: text("sender").notNull(),
  details: text("details", { mode: "json" }).$type<Details>().notNull().default(sql`'{}'`),
  stage: text("stage", { enum: STAGES }).notNull().default("new"),
  quotedCents: integer("quoted_cents"),
  firstAt: integer("first_at").notNull(),
  lastInboundAt: integer("last_inbound_at").notNull(),
  quotedAt: integer("quoted_at"),
  followedUpAt: integer("followed_up_at"),
  /** When the quote was seen in Gmail's sent mail. Approval alone does not mean the customer has it. */
  sentAt: integer("sent_at"),
});
export type Case = typeof cases.$inferSelect;

/**
 * One row per email already taken in: a SHA-256 of the mail id, no text. It outlives the enquiry,
 * so deleting an enquiry is not undone when the inbox is read again.
 */
export const seenMail = sqliteTable("seen_mail", {
  sourceHash: text("source_hash").primaryKey(),
  time: integer("time").notNull(),
});

export const SEND_STATES = ["sending", "sent", "failed", "unknown"] as const;
export type SendState = (typeof SEND_STATES)[number];

/**
 * One row per attempt to send an approved reply. Never the reply text.
 *  sending  claimed, the provider has not answered yet
 *  sent     the provider accepted it and gave a message id
 *  failed   it certainly did not go out
 *  unknown  no clear answer: it may have gone out, so it is never retried without a person checking
 */
export const sends = sqliteTable(
  "sends",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    /** SET NULL on delete: the record of the send stays, and db/queries.ts clears the recipient. */
    enquiryId: integer("enquiry_id").references(() => enquiries.id, { onDelete: "set null" }),
    time: integer("time").notNull(),
    /** Signed-in username of the person whose click caused this attempt, or AUTO_SENDER when nobody clicked. */
    sentBy: text("sent_by").notNull(),
    /** Set only when the app sent this without a person: the enquiry's category, which the daily caps count. */
    autoCategory: text("auto_category"),
    recipient: text("recipient"),
    transport: text("transport", { enum: ["mock", "gmail"] }).notNull(),
    state: text("state", { enum: SEND_STATES }).notNull(),
    messageId: text("message_id"),
    errorCode: text("error_code"),
    finishedAt: integer("finished_at"),
  },
  (t) => [
    // The guarantee against sending twice: one live, sent or uncertain row per enquiry. Failed rows do not count.
    uniqueIndex("sends_once_idx").on(t.enquiryId).where(sql`state <> 'failed'`),
    index("sends_time_idx").on(t.time),
  ],
);
export type Send = typeof sends.$inferSelect;

export const SHADOW_OUTCOMES = ["unchanged", "wording", "wrong", "rejected", "automatic"] as const;
export type ShadowOutcome = (typeof SHADOW_OUTCOMES)[number];

/**
 * What a person did with each reply that would have been sent automatically. No customer text. It outlives
 * the enquiry, so deleting an enquiry cannot improve (or lose) a category's record.
 *  unchanged  approved as drafted
 *  wording    edited, and the person said the draft was right
 *  wrong      edited otherwise, or marked wrong later
 *  rejected   not used
 *  automatic  sent with no person, so it is not evidence of anything until someone marks it wrong
 */
export const shadow = sqliteTable(
  "shadow",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    enquiryId: integer("enquiry_id").references(() => enquiries.id, { onDelete: "set null" }),
    time: integer("time").notNull(),
    category: text("category").notNull(),
    basis: text("basis").notNull(),
    outcome: text("outcome", { enum: SHADOW_OUTCOMES }).notNull(),
    by: text("by").notNull(),
  },
  (t) => [uniqueIndex("shadow_enquiry_idx").on(t.enquiryId), index("shadow_category_idx").on(t.category, t.time)],
);

/** The owner's switches for automatic sending. No row means off. `key` is a category, or "pause" for the pause-all. */
export const autoSwitches = sqliteTable("auto_switches", {
  key: text("key").primaryKey(),
  on: integer("on", { mode: "boolean" }).notNull(),
  /** Only replies decided after this count. Moves when the owner starts the count again. */
  countFrom: integer("count_from").notNull().default(0),
  changedAt: integer("changed_at").notNull(),
  changedBy: text("changed_by").notNull(),
});

/** Metadata only. Never put enquiry text in this table. */
export const aiCalls = sqliteTable("ai_calls", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** SET NULL on delete: the cost/latency record stays, the link to the enquiry goes. */
  enquiryId: integer("enquiry_id").references(() => enquiries.id, { onDelete: "set null" }),
  time: integer("time").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  ms: integer("ms"),
  ok: integer("ok", { mode: "boolean" }).notNull(),
  errorCode: text("error_code"),
});

/** Owner sessions. Only the SHA-256 of the cookie token is stored, never the token itself. */
export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: integer("created_at").notNull(),
  lastSeen: integer("last_seen").notNull(),
  /** Who this session belongs to. Null on sessions made before accounts existed (treated as "owner"). */
  username: text("username"),
});

/** Reviewer accounts. Passwords are stored only as scrypt hashes. Usernames are lower case. */
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: integer("created_at").notNull(),
});

/** Failed sign-in attempts, per client key, for the delay after repeated failures. No passwords here. */
export const loginAttempts = sqliteTable(
  "login_attempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    clientKey: text("client_key").notNull(),
    time: integer("time").notNull(),
  },
  (t) => [index("login_attempts_key_time_idx").on(t.clientKey, t.time)],
);

export type Enquiry = typeof enquiries.$inferSelect;
export type NewEnquiry = typeof enquiries.$inferInsert;
export type AiCall = typeof aiCalls.$inferSelect;
export type NewAiCall = typeof aiCalls.$inferInsert;
