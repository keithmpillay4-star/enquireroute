/**
 * Reviewer accounts. Several people can each have their own username and password, and every
 * decision records who made it. Database-level functions; managed from the terminal with
 * `npm run user` (there is deliberately no sign-up page and no admin web page).
 *
 * The old single-password setting (OWNER_PASSWORD_HASH) still works: it signs in as the user "owner".
 * A database account called "owner" takes precedence over it.
 */
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { sessions, users } from "../db/schema";
import { hashPassword, verifyPassword } from "./password";

export const LEGACY_OWNER = "owner";
export const USERNAME_RULE = "3 to 32 characters: lower-case letters, digits, dot, dash or underscore, starting with a letter or digit";

/** Lower-cases and trims, then returns null unless the name follows the rule. */
export function normalizeUsername(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const u = raw.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(u) ? u : null;
}

export function listUsers(db: Db): { username: string; createdAt: number }[] {
  return db.select({ username: users.username, createdAt: users.createdAt }).from(users).orderBy(users.username).all();
}

export async function addUser(db: Db, rawName: unknown, password: string, now: number = Date.now()): Promise<string> {
  const username = normalizeUsername(rawName);
  if (!username) throw new Error(`Invalid username. Use ${USERNAME_RULE}.`);
  if (db.select().from(users).where(eq(users.username, username)).get()) throw new Error(`The user "${username}" already exists.`);
  const passwordHash = await hashPassword(password); // also enforces the minimum length
  db.insert(users).values({ username, passwordHash, createdAt: now }).run();
  return username;
}

/** Change a password. Ends that person's sessions so an old sign-in cannot outlive the old password. */
export async function setUserPassword(db: Db, rawName: unknown, password: string): Promise<void> {
  const username = normalizeUsername(rawName);
  const row = username ? db.select().from(users).where(eq(users.username, username)).get() : undefined;
  if (!username || !row) throw new Error("No such user.");
  const passwordHash = await hashPassword(password);
  db.update(users).set({ passwordHash }).where(eq(users.id, row.id)).run();
  db.delete(sessions).where(eq(sessions.username, username)).run();
}

/** Remove an account and end its sessions. Past decisions keep the name as a record. */
export function removeUser(db: Db, rawName: unknown): boolean {
  const username = normalizeUsername(rawName);
  if (!username) return false;
  db.delete(sessions).where(eq(sessions.username, username)).run();
  return db.delete(users).where(eq(users.username, username)).returning().all().length > 0;
}

// A real hash with a throwaway password, checked when the username is unknown so that a wrong
// username and a wrong password take about the same time and cannot be told apart.
let decoy: Promise<string> | undefined;
const decoyHash = () => (decoy ??= hashPassword("decoy-password-not-a-real-account"));

/** The signed-in username if the pair is right, else null. Never says which half was wrong. */
export async function verifyLogin(
  db: Db,
  rawName: unknown,
  password: string,
  env: Partial<NodeJS.ProcessEnv> = process.env,
): Promise<string | null> {
  const username = normalizeUsername(rawName);
  const row = username ? db.select().from(users).where(eq(users.username, username)).get() : undefined;
  let stored: string | undefined = row?.passwordHash;
  if (!stored && username === LEGACY_OWNER) stored = env.OWNER_PASSWORD_HASH?.trim() || undefined;
  const ok = await verifyPassword(password, stored ?? (await decoyHash()));
  return stored && ok && username ? username : null;
}
