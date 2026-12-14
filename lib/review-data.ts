import { counts, listEnquiries, type Counts } from "../db/queries";
import type { Db } from "../db/client";
import type { Enquiry } from "../db/schema";

export type ReviewData = { counts: Counts; rows: Enquiry[] };

/** Everything the review list needs, newest first. Pure read; takes the db so tests can use a temp one. */
export function loadReviewData(db: Db): ReviewData {
  return { counts: counts(db), rows: listEnquiries(db) };
}

const formatter = new Intl.DateTimeFormat("en-ZA", {
  timeZone: "Africa/Johannesburg",
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Stable display time: always Africa/Johannesburg, regardless of server or browser locale. */
export function formatReceived(ms: number): string {
  return formatter.format(new Date(ms));
}
