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
