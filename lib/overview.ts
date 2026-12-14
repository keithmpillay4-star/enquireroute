import type { Enquiry } from "../db/schema";
import { categoryLabel } from "./labels";

export const UNSORTED = "Not sorted yet";

export type CategoryShare = { label: string; count: number };
export type Overview = {
  waiting: number;
  needsPerson: number;
  /** Waiting enquiries by category, biggest first, ties alphabetical; "Not sorted yet" last. */
  byCategory: CategoryShare[];
};

/**
 * What the side panel on the review page shows, worked out from the rows already loaded.
 * Only waiting enquiries count: the panel answers "what is in front of me right now".
 */
export function summariseWaiting(rows: Pick<Enquiry, "status" | "category" | "needsPerson">[]): Overview {
  const waiting = rows.filter((r) => r.status === "waiting");
  const tally = new Map<string, number>();
  for (const r of waiting) {
    const label = r.category ? categoryLabel(r.category) : UNSORTED;
    tally.set(label, (tally.get(label) ?? 0) + 1);
  }
  const byCategory = [...tally.entries()]
    .map(([label, count]) => ({ label, count }))
    // "Not sorted yet" is not a category, so it always goes last, whatever its count.
    .sort((a, b) => Number(a.label === UNSORTED) - Number(b.label === UNSORTED) || b.count - a.count || a.label.localeCompare(b.label));
  return { waiting: waiting.length, needsPerson: waiting.filter((r) => r.needsPerson).length, byCategory };
}
