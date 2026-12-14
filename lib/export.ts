/**
 * Export enquiries to CSV or JSON. By default only METADATA is exported (ids, dates, status,
 * category, urgency, review time). Customer text (sender, subject, body, draft, final reply, reject
 * reason) is included only when asked for, because an export is a copy outside the app's delete button.
 *
 * CSV cells that start with = + - @ or a tab/CR are prefixed with an apostrophe so a spreadsheet
 * cannot run them as a formula (a customer controls the subject and body).
 */
import type { Enquiry } from "../db/schema";

const META = ["id", "received_at", "status", "category", "urgency", "needs_person", "decided_at", "decided_by", "review_seconds"] as const;
const TEXT = ["sender", "subject", "body", "summary", "draft", "final_reply", "reject_reason"] as const;
export type ExportColumn = (typeof META)[number] | (typeof TEXT)[number];

const iso = (ms: number | null) => (ms === null ? "" : new Date(ms).toISOString());

function value(e: Enquiry, c: ExportColumn): string | number | boolean | null {
  switch (c) {
    case "id": return e.id;
    case "received_at": return iso(e.receivedAt);
    case "status": return e.status;
    case "category": return e.category;
    case "urgency": return e.urgency;
    case "needs_person": return e.needsPerson;
    case "decided_at": return e.decidedAt === null ? null : iso(e.decidedAt);
    case "decided_by": return e.decidedBy;
    case "review_seconds": return e.reviewSeconds;
    case "sender": return e.sender;
    case "subject": return e.subject;
    case "body": return e.body;
    case "summary": return e.summary;
    case "draft": return e.draft;
    case "final_reply": return e.finalReply;
    case "reject_reason": return e.rejectReason;
  }
}

export function columns(includeText: boolean): ExportColumn[] {
  return includeText ? [...META, ...TEXT] : [...META];
}

export function csvCell(v: string | number | boolean | null): string {
  let s = v === null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: readonly Enquiry[], includeText: boolean): string {
  const cols = columns(includeText);
  const lines = [cols.join(",")];
  for (const r of rows) lines.push(cols.map((c) => csvCell(value(r, c))).join(","));
  return lines.join("\r\n") + "\r\n";
}

export function toJson(rows: readonly Enquiry[], includeText: boolean): string {
  const cols = columns(includeText);
  const out = rows.map((r) => Object.fromEntries(cols.map((c) => [c, value(r, c)])));
  return JSON.stringify(out, null, 2) + "\n";
}
