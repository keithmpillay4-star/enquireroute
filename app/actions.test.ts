import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as dbClient from "../db/client";
import { openDb, type Db } from "../db/client";
import { insertEnquiry, listEnquiries } from "../db/queries";

const { revalidatePath } = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath }));

import { deleteAllAction } from "./actions";

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-actall-"));
  const opened = openDb(join(dir, "t.db"));
  db = opened.db;
  close = () => opened.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
  vi.spyOn(dbClient, "getDb").mockReturnValue(db);
  vi.spyOn(console, "error").mockImplementation(() => {});
  revalidatePath.mockClear();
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

describe("deleteAllAction", () => {
  it("refuses without the tick", async () => {
    insertEnquiry(db, { receivedAt: 1, sender: "a@example.com", subject: "s", body: "b" });
    const r = await deleteAllAction({ error: null }, form({}));
    expect(r.error).toMatch(/tick/i);
    expect(listEnquiries(db)).toHaveLength(1);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("deletes, reports the count and revalidates the list", async () => {
    insertEnquiry(db, { receivedAt: 1, sender: "a@example.com", subject: "s", body: "b" });
    const r = await deleteAllAction({ error: null }, form({ confirm: "yes" }));
    expect(r).toEqual({ error: null, message: "Deleted 1 enquiries." });
    expect(revalidatePath).toHaveBeenCalledWith("/");
  });

  it("returns {error} on a database error", async () => {
    close();
    const r = await deleteAllAction({ error: null }, form({ confirm: "yes" }));
    expect(r.error).toMatch(/went wrong/i);
    expect(revalidatePath).not.toHaveBeenCalled();
    const again = openDb(join(dir, "t.db"));
    close = () => again.sqlite.close();
  });
});
