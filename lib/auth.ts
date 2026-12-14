/**
 * Owner sign-in: sessions and the delay after repeated failures. Database-level functions only;
 * the cookie and redirect handling live in lib/session.ts. Time is passed in so tests are exact.
 *
 * Sessions: a random 32-byte token goes in the cookie. Only its SHA-256 is stored, so a leaked
 * database cannot be replayed as a cookie. A session ends after 12 hours without use or 7 days in
 * total, whichever comes first.
 *
 * Failures: after 5 failed sign-ins from one client key within 15 minutes, further attempts are
 * refused for a delay that doubles (30 s, 1 min, 2 min ... capped at 15 min). It is a delay, not a
 * hard lockout, so someone else cannot lock the owner out by guessing wrongly.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, lt } from "drizzle-orm";
import type { Db } from "../db/client";
import { loginAttempts, sessions } from "../db/schema";

export const IDLE_MS = 12 * 60 * 60 * 1000;
export const ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;
export const FAILURE_WINDOW_MS = 15 * 60 * 1000;
export const FREE_FAILURES = 5;
const BASE_DELAY_MS = 30_000;

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Start a session and return the cookie token. Also clears sessions that have expired. */
export function createSession(db: Db, now: number, username: string | null = null): string {
  purgeExpired(db, now);
  const token = randomBytes(32).toString("base64url");
  db.insert(sessions).values({ tokenHash: hashToken(token), createdAt: now, lastSeen: now, username }).run();
  return token;
}

/** True if the token is a live session. A live session has its last-seen time refreshed. */
export function checkSession(db: Db, token: string | undefined, now: number): boolean {
  return sessionUser(db, token, now) !== null;
}

/** The username of a live session, or null. Sessions made before accounts existed are "owner". */
export function sessionUser(db: Db, token: string | undefined, now: number): string | null {
  if (!token || token.length > 200) return null;
  const row = db.select().from(sessions).where(eq(sessions.tokenHash, hashToken(token))).get();
  if (!row) return null;
  if (now - row.lastSeen > IDLE_MS || now - row.createdAt > ABSOLUTE_MS) {
    db.delete(sessions).where(eq(sessions.id, row.id)).run();
    return null;
  }
  // Refresh at most once a minute, so a busy page does not write on every request.
  if (now - row.lastSeen > 60_000) {
    db.update(sessions).set({ lastSeen: now }).where(eq(sessions.id, row.id)).run();
  }
  return row.username ?? "owner";
}

export function destroySession(db: Db, token: string | undefined): void {
  if (!token) return;
  db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token))).run();
}

export function destroyAllSessions(db: Db): void {
  db.delete(sessions).run();
}

export function purgeExpired(db: Db, now: number): void {
  db.delete(sessions).where(lt(sessions.lastSeen, now - IDLE_MS)).run();
  db.delete(sessions).where(lt(sessions.createdAt, now - ABSOLUTE_MS)).run();
  db.delete(loginAttempts).where(lt(loginAttempts.time, now - FAILURE_WINDOW_MS)).run();
}

export function recordFailure(db: Db, clientKey: string, now: number): void {
  db.insert(loginAttempts).values({ clientKey, time: now }).run();
}

export function clearFailures(db: Db, clientKey: string): void {
  db.delete(loginAttempts).where(eq(loginAttempts.clientKey, clientKey)).run();
}

/** The longest wait across several keys (the client address and the username being tried). */
export function waitMsFor(db: Db, keys: readonly string[], now: number): number {
  return Math.max(0, ...keys.map((k) => waitMs(db, k, now)));
}

/** Milliseconds this client must still wait before trying again; 0 means it may try now. */
export function waitMs(db: Db, clientKey: string, now: number): number {
  const since = now - FAILURE_WINDOW_MS;
  const recent = and(eq(loginAttempts.clientKey, clientKey), gt(loginAttempts.time, since));
  const n = db.select({ n: count() }).from(loginAttempts).where(recent).get()?.n ?? 0;
  if (n < FREE_FAILURES) return 0;
  const last = db.select({ time: loginAttempts.time }).from(loginAttempts).where(recent).orderBy(desc(loginAttempts.time)).limit(1).get();
  if (!last) return 0;
  const delay = Math.min(FAILURE_WINDOW_MS, BASE_DELAY_MS * 2 ** (n - FREE_FAILURES));
  return Math.max(0, last.time + delay - now);
}
