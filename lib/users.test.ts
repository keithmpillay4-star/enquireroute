import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "../db/client";
import { decide, getEnquiry, insertEnquiry } from "../db/queries";
import { createSession, sessionUser, waitMsFor, recordFailure, FREE_FAILURES } from "./auth";
import { hashPassword } from "./password";
import { addUser, listUsers, normalizeUsername, removeUser, setUserPassword, verifyLogin } from "./users";

let dir: string;
let db: Db;
let close: () => void;
let raw: (sql: string) => unknown[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-users-"));
  const o = openDb(join(dir, "t.db"));
  db = o.db;
  close = () => o.sqlite.close();
  raw = (sql) => o.sqlite.prepare(sql).all();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

const PW = "correct horse battery";

describe("usernames", () => {
  it("normalizes case and rejects odd names", () => {
    expect(normalizeUsername("  Alex ")).toBe("alex");
    for (const bad of ["ab", "a b", "-alex", "x".repeat(33), "al/ex", "", 5, null]) expect(normalizeUsername(bad), String(bad)).toBeNull();
  });
});

// Several scrypt hashes per test (slow on purpose): allow for a busy or small CI machine.
describe("accounts", { timeout: 30_000 }, () => {
  it("adds, lists and refuses duplicates", async () => {
    await addUser(db, "Alex", PW);
    await addUser(db, "sam", PW);
    expect(listUsers(db).map((u) => u.username)).toEqual(["alex", "sam"]);
    await expect(addUser(db, "ALEX", PW)).rejects.toThrow(/already exists/);
  });
  it("enforces the password length and never stores the password", async () => {
    await expect(addUser(db, "alex", "short")).rejects.toThrow();
    await addUser(db, "alex", PW);
    const stored = JSON.stringify(raw("select * from users"));
    expect(stored).not.toContain(PW);
    expect(stored).toContain("scrypt:");
  });
  it("verifies the right pair and gives the same null for a wrong user or wrong password", async () => {
    await addUser(db, "alex", PW);
    expect(await verifyLogin(db, "Alex", PW)).toBe("alex");
    expect(await verifyLogin(db, "alex", "wrong password here")).toBeNull();
    expect(await verifyLogin(db, "nobody", PW)).toBeNull();
    expect(await verifyLogin(db, "alex", "")).toBeNull();
  });
  it("the older owner hash still signs in as 'owner', and a database account overrides it", async () => {
    const env = { OWNER_PASSWORD_HASH: await hashPassword("legacy password!!") };
    expect(await verifyLogin(db, "owner", "legacy password!!", env)).toBe("owner");
    expect(await verifyLogin(db, "owner", PW, env)).toBeNull();
    await addUser(db, "owner", PW);
    expect(await verifyLogin(db, "owner", PW, env)).toBe("owner");
    expect(await verifyLogin(db, "owner", "legacy password!!", env)).toBeNull();
  });
  it("changing a password ends that person's sessions only", async () => {
    await addUser(db, "alex", PW);
    await addUser(db, "sam", PW);
    const a = createSession(db, 1000, "alex");
    const s = createSession(db, 1000, "sam");
    await setUserPassword(db, "alex", "a brand new password");
    expect(sessionUser(db, a, 2000)).toBeNull();
    expect(sessionUser(db, s, 2000)).toBe("sam");
    expect(await verifyLogin(db, "alex", PW)).toBeNull();
    expect(await verifyLogin(db, "alex", "a brand new password")).toBe("alex");
  });
  it("removing an account ends its sessions and keeps past decisions attributed", async () => {
    await addUser(db, "alex", PW);
    const tok = createSession(db, 1000, "alex");
    const e = insertEnquiry(db, { receivedAt: 1, sender: "a@example.com", subject: "s", body: "b" });
    decide(db, e.id, { action: "reject", reason: "no" }, { now: 5, by: "alex" });
    expect(removeUser(db, "alex")).toBe(true);
    expect(removeUser(db, "alex")).toBe(false);
    expect(sessionUser(db, tok, 2000)).toBeNull();
    expect(getEnquiry(db, e.id)?.decidedBy).toBe("alex");
  });
});

describe("sessions and attribution", () => {
  it("a session knows its user; sessions with no user count as owner", () => {
    expect(sessionUser(db, createSession(db, 1000, "sam"), 1500)).toBe("sam");
    expect(sessionUser(db, createSession(db, 1000), 1500)).toBe("owner");
    expect(sessionUser(db, "forged", 1500)).toBeNull();
  });
  it("decisions record who made them, or null when sign-in is off", () => {
    const a = insertEnquiry(db, { receivedAt: 1, sender: "a@example.com", subject: "s", body: "b" });
    const b = insertEnquiry(db, { receivedAt: 1, sender: "b@example.com", subject: "s", body: "b" });
    decide(db, a.id, { action: "reject", reason: "x" }, { by: "sam" });
    decide(db, b.id, { action: "reject", reason: "x" });
    expect(getEnquiry(db, a.id)?.decidedBy).toBe("sam");
    expect(getEnquiry(db, b.id)?.decidedBy).toBeNull();
  });
  it("the failure delay applies per account as well as per address", () => {
    for (let i = 0; i < FREE_FAILURES; i++) recordFailure(db, "user:alex", 1000);
    expect(waitMsFor(db, ["1.2.3.4", "user:alex"], 1000)).toBeGreaterThan(0);
    expect(waitMsFor(db, ["1.2.3.4", "user:sam"], 1000)).toBe(0);
  });
});
