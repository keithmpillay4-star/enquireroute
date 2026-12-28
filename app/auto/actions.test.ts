import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as dbClient from "../../db/client";
import { isPaused } from "../../lib/auto-record";

const { requireOwner } = vi.hoisted(() => ({ requireOwner: vi.fn(async (): Promise<string | null> => "alex") }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../../lib/session", () => ({ requireOwner }));
import { categoryAction, pauseAction, restartAction } from "./actions";

let dir: string;
let db: dbClient.Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-autoact-"));
  const o = dbClient.openDb(join(dir, "t.db"));
  db = o.db;
  close = () => o.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "..", "drizzle") });
  vi.spyOn(dbClient, "getDb").mockReturnValue(db);
  requireOwner.mockReset().mockResolvedValue("alex");
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const prev = { error: null };

describe("automatic sending switches", () => {
  it("every action checks the sign-in before anything else", async () => {
    requireOwner.mockRejectedValue(new Error("NEXT_REDIRECT:/login"));
    for (const act of [pauseAction, categoryAction, restartAction]) await expect(act(prev, form({ paused: "yes", confirm: "yes", category: "opening_hours", on: "no" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(isPaused(db)).toBe(false);
  });
  it("pause works at once; an unclear value pauses rather than resumes", async () => {
    expect(await pauseAction(prev, form({ paused: "yes" }))).toEqual({ error: null });
    expect(isPaused(db)).toBe(true);
    await pauseAction(prev, form({ paused: "no" }));
    expect(isPaused(db)).toBe(false);
    await pauseAction(prev, form({}));
    expect(isPaused(db)).toBe(true);
  });
  it("switching on is refused by default, and starting again needs the tick", async () => {
    expect((await categoryAction(prev, form({ category: "opening_hours", on: "yes" }))).error).toContain("AUTO_SEND=on");
    expect((await restartAction(prev, form({ category: "opening_hours" }))).error).toContain("Tick");
    expect(await restartAction(prev, form({ category: "opening_hours", confirm: "yes" }))).toEqual({ error: null });
  });
});
