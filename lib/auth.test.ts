import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../db/client";
import { sessions } from "../db/schema";
import {
  ABSOLUTE_MS,
  checkSession,
  clearFailures,
  createSession,
  destroyAllSessions,
  destroySession,
  FAILURE_WINDOW_MS,
  FREE_FAILURES,
  hashToken,
  IDLE_MS,
  purgeExpired,
  recordFailure,
  waitMs,
} from "./auth";

let dir: string;
let db: Db;
let close: () => void;
const T0 = 1_800_000_000_000;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-auth-"));
  const opened = openDb(join(dir, "t.db"));
  db = opened.db;
  close = () => opened.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

describe("sessions", () => {
  it("a new session is valid, and only the hash is stored", () => {
    const token = createSession(db, T0);
    expect(checkSession(db, token, T0 + 1000)).toBe(true);
    const rows = db.select().from(sessions).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hashToken(token));
    expect(rows[0].tokenHash).not.toContain(token);
  });
  it("rejects missing, unknown and oversized tokens", () => {
    createSession(db, T0);
    expect(checkSession(db, undefined, T0)).toBe(false);
    expect(checkSession(db, "", T0)).toBe(false);
    expect(checkSession(db, "not-a-real-token", T0)).toBe(false);
    expect(checkSession(db, "x".repeat(500), T0)).toBe(false);
  });
  it("ends after 12 hours idle, but use keeps it alive", () => {
    const token = createSession(db, T0);
    expect(checkSession(db, token, T0 + IDLE_MS - 1000)).toBe(true);
    expect(checkSession(db, token, T0 + 2 * IDLE_MS - 2000)).toBe(true);
    expect(checkSession(db, token, T0 + 3 * IDLE_MS)).toBe(false);
    expect(db.select().from(sessions).all()).toHaveLength(0);
  });
  it("ends after 7 days in total even if used all the time", () => {
    const token = createSession(db, T0);
    for (let t = T0; t < T0 + ABSOLUTE_MS; t += IDLE_MS / 2) expect(checkSession(db, token, t)).toBe(true);
    expect(checkSession(db, token, T0 + ABSOLUTE_MS + 1000)).toBe(false);
  });
  it("logout ends one session; destroyAll ends them all", () => {
    const a = createSession(db, T0);
    const b = createSession(db, T0);
    destroySession(db, a);
    expect(checkSession(db, a, T0)).toBe(false);
    expect(checkSession(db, b, T0)).toBe(true);
    destroyAllSessions(db);
    expect(checkSession(db, b, T0)).toBe(false);
  });
  it("purgeExpired removes old sessions and old failures", () => {
    createSession(db, T0);
    recordFailure(db, "k", T0);
    purgeExpired(db, T0 + ABSOLUTE_MS + 1000);
    expect(db.select().from(sessions).all()).toHaveLength(0);
    expect(waitMs(db, "k", T0 + ABSOLUTE_MS + 1000)).toBe(0);
  });
});

describe("delay after repeated failures", () => {
  it("allows the first few failures with no delay", () => {
    for (let i = 0; i < FREE_FAILURES - 1; i += 1) recordFailure(db, "ip", T0 + i);
    expect(waitMs(db, "ip", T0 + 10)).toBe(0);
  });
  it("starts a 30 second delay at the fifth failure and doubles it", () => {
    for (let i = 0; i < FREE_FAILURES; i += 1) recordFailure(db, "ip", T0);
    expect(waitMs(db, "ip", T0)).toBe(30_000);
    expect(waitMs(db, "ip", T0 + 30_000)).toBe(0);
    recordFailure(db, "ip", T0 + 30_000);
    expect(waitMs(db, "ip", T0 + 30_000)).toBe(60_000);
  });
  it("caps the delay at 15 minutes", () => {
    for (let i = 0; i < 30; i += 1) recordFailure(db, "ip", T0);
    expect(waitMs(db, "ip", T0)).toBe(FAILURE_WINDOW_MS);
  });
  it("counts clients separately, so one cannot lock out another", () => {
    for (let i = 0; i < 10; i += 1) recordFailure(db, "attacker", T0);
    expect(waitMs(db, "attacker", T0)).toBeGreaterThan(0);
    expect(waitMs(db, "owner", T0)).toBe(0);
  });
  it("forgets failures after the window, and after a good sign-in", () => {
    for (let i = 0; i < 8; i += 1) recordFailure(db, "ip", T0);
    expect(waitMs(db, "ip", T0 + FAILURE_WINDOW_MS + 1)).toBe(0);
    clearFailures(db, "ip");
    expect(waitMs(db, "ip", T0)).toBe(0);
  });
});
