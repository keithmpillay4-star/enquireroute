/**
 * Each category's track record in shadow mode, and the owner's switches. Nothing here can send.
 *
 * A category unlocks only when people have checked enough replies that would have gone out, and none was
 * wrong or rejected. One wrong reply locks it again at once, whatever its switch says.
 */
import { and, eq, gt } from "drizzle-orm";
import { autoStatus, type AutoConfig } from "../config";
import type { Db } from "../db/client";
import { getEnquiry } from "../db/queries";
import { autoSwitches, shadow, type ShadowOutcome } from "../db/schema";
import { AUTO_CATEGORIES, isAutoCategory, type AutoCategory } from "./auto-gates";
import { AUTO_DECIDER } from "./deciders";
import { categoryLabel } from "./labels";
import { parseId, type ActionResult } from "./review-actions";

const PAUSE = "pause";
const row = (db: Db, key: string) => db.select().from(autoSwitches).where(eq(autoSwitches.key, key)).get();

export const isPaused = (db: Db): boolean => row(db, PAUSE)?.on === true;
export const categorySwitch = (db: Db, category: AutoCategory) => row(db, category) ?? null;

export type TrackRecord = Record<ShadowOutcome, number> & {
  /** Replies a person checked and found right. */
  right: number;
  /** Replies a person checked. */
  checked: number;
};

/** `basis` names the model and rules (lib/auto-gates.ts). Replies judged by others do not count. */
export function trackRecord(db: Db, category: AutoCategory, basis: string): TrackRecord {
  const from = categorySwitch(db, category)?.countFrom ?? 0;
  const n: Record<ShadowOutcome, number> = { unchanged: 0, wording: 0, wrong: 0, rejected: 0, automatic: 0 };
  const rows = db
    .select({ outcome: shadow.outcome })
    .from(shadow)
    .where(and(eq(shadow.category, category), eq(shadow.basis, basis), gt(shadow.time, from)))
    .all();
  for (const r of rows) n[r.outcome] += 1;
  const right = n.unchanged + n.wording;
  return { ...n, right, checked: right + n.wrong + n.rejected };
}

/**
 * With none wrong in n replies, the true error rate is below this with 95% confidence: the exact form of
 * the "rule of three" (about 3/n). It assumes future enquiries look like the ones that were checked.
 */
export const upperBound = (n: number): number => (n > 0 ? 1 - 0.05 ** (1 / n) : 1);

export const isUnlocked = (r: TrackRecord, cfg: Pick<AutoConfig, "minSample">): boolean =>
  r.right >= cfg.minSample && r.wrong === 0 && r.rejected === 0;

type Who = { by: string | null; now?: number };

function save(db: Db, key: string, set: { on: boolean; countFrom?: number }, by: string, now: number): void {
  const values = { ...set, changedAt: now, changedBy: by };
  db.insert(autoSwitches).values({ key, ...values }).onConflictDoUpdate({ target: autoSwitches.key, set: values }).run();
}

/** The pause-all. Sending reads it inside its own transaction, and again just before a message leaves. */
export function setPaused(db: Db, paused: boolean, { by, now = Date.now() }: Who): ActionResult {
  if (!by) return { ok: false, error: "Sign in to change this." };
  save(db, PAUSE, { on: paused }, by, now);
  return { ok: true };
}

/** Switching off always works. Switching on is refused unless the setting is on and the record is good enough. */
export function setCategory(
  db: Db,
  category: unknown,
  on: boolean,
  { by, now = Date.now(), basis, env }: Who & { basis: string; env?: Record<string, string | undefined> },
): ActionResult {
  if (!by) return { ok: false, error: "Sign in to change this." };
  if (!isAutoCategory(category)) return { ok: false, error: "This kind of enquiry can never be sent automatically." };
  if (on) {
    const status = autoStatus(env);
    if (!status.on) return { ok: false, error: status.problem ? `${status.problem}.` : "Automatic sending is off. Set AUTO_SEND=on first." };
    if (!isUnlocked(trackRecord(db, category, basis), status.config)) return { ok: false, error: "This category is still locked." };
  }
  save(db, category, { on }, by, now);
  return { ok: true };
}

/** After the cause of a wrong reply is fixed: switch the category off and count from now. Old results stay stored. */
export function restartCount(db: Db, category: unknown, { by, now = Date.now() }: Who): ActionResult {
  if (!by) return { ok: false, error: "Sign in to change this." };
  if (!isAutoCategory(category)) return { ok: false, error: "This kind of enquiry can never be sent automatically." };
  save(db, category, { on: false, countFrom: now }, by, now);
  return { ok: true };
}

/** A person says a reply that went out was wrong. Locks its category at once. */
export function markWrong(db: Db, rawId: unknown, { by, now = Date.now() }: Who): ActionResult {
  if (!by) return { ok: false, error: "Sign in to change this." };
  const id = parseId(rawId);
  const e = id === null ? undefined : getEnquiry(db, id);
  if (!e || e.autoHeld?.length !== 0 || !e.autoBasis || !e.category || (e.status !== "approved" && e.status !== "edited") || e.decidedBy === AUTO_DECIDER) {
    return { ok: false, error: "This reply is not part of the automatic sending record." };
  }
  // The time moves to now, so starting the count again earlier cannot hide it.
  const values = { time: now, category: e.category, basis: e.autoBasis, outcome: "wrong" as const, by };
  db.insert(shadow).values({ enquiryId: e.id, ...values }).onConflictDoUpdate({ target: shadow.enquiryId, set: values }).run();
  return { ok: true };
}

export const shadowOutcome = (db: Db, enquiryId: number): ShadowOutcome | null =>
  db.select({ o: shadow.outcome }).from(shadow).where(eq(shadow.enquiryId, enquiryId)).get()?.o ?? null;

/** One line for the review list when automatic sending could happen, or null. */
export function autoSummary(db: Db): string | null {
  const on = AUTO_CATEGORIES.filter((c) => categorySwitch(db, c)?.on).map(categoryLabel);
  if (on.length === 0) return null;
  return isPaused(db) ? "Automatic sending is paused. Every reply waits for you." : `Some replies are sent with no person: ${on.join(", ")}. You can pause this under Automatic sending.`;
}
