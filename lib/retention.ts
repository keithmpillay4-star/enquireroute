/**
 * Automatic deletion of old enquiries, so customer text does not sit in the database forever.
 *
 * RETENTION_DAYS: how many days to keep an enquiry, counted from when it was received, whatever
 * its status. Default 90. "0" or "off" keeps everything (you then own the clean-up). Anything
 * that is not a whole number from 1 to 3650 falls back to the default, because a typo must never
 * turn into "delete everything".
 *
 * Only the enquiry rows are deleted. The AI call log holds no enquiry text and is kept. Copies
 * outside the app (Gmail drafts, n8n, backups) are not touched; docs/data.md lists them.
 */
import type { Db } from "../db/client";
import { deleteEnquiriesBefore } from "../db/queries";

export const DEFAULT_RETENTION_DAYS = 90;
const MAX_DAYS = 3650;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Days to keep, or 0 for "keep everything". */
export function retentionDays(env: Partial<NodeJS.ProcessEnv> = process.env): number {
  const raw = env.RETENTION_DAYS?.trim().toLowerCase();
  if (raw === undefined || raw === "") return DEFAULT_RETENTION_DAYS;
  if (raw === "0" || raw === "off") return 0;
  if (!/^\d{1,4}$/.test(raw)) return DEFAULT_RETENTION_DAYS;
  const n = Number(raw);
  return n >= 1 && n <= MAX_DAYS ? n : DEFAULT_RETENTION_DAYS;
}

/** Delete enquiries older than `days`. Returns how many. Does nothing for days <= 0. */
export function runRetention(db: Db, days: number, now: number): number {
  if (!Number.isFinite(days) || days <= 0) return 0;
  return deleteEnquiriesBefore(db, now - days * DAY_MS);
}
