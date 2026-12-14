import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "../../../db/client";
import { getEnquiry, insertEnquiry } from "../../../db/queries";
import * as dbClient from "../../../db/client";

const { redirect, revalidatePath } = vi.hoisted(() => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/cache", () => ({ revalidatePath }));

import { approveAction, deleteAction, editAction, rejectAction } from "./actions";

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-act-"));
  const opened = openDb(join(dir, "t.db"));
  db = opened.db;
  close = () => opened.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "..", "..", "drizzle") });
  vi.spyOn(dbClient, "getDb").mockReturnValue(db);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("N8N_APPROVAL_URL", "");
  redirect.mockClear();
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
const add = () =>
  insertEnquiry(db, { receivedAt: Date.now(), sender: "a@example.com", subject: "s", body: "b", draft: "Draft", status: "waiting" });
const prev = { error: null };

describe("review action wrappers", () => {
  it("approve: redirects to the list and revalidates the list and the enquiry page", async () => {
    const e = add();
    await expect(approveAction(String(e.id), prev, form({}))).rejects.toThrow("NEXT_REDIRECT:/");
    expect(getEnquiry(db, e.id)?.status).toBe("approved");
    expect(revalidatePath).toHaveBeenCalledWith("/");
    expect(revalidatePath).toHaveBeenCalledWith(`/enquiry/${e.id}`);
  });

  it("approve: the n8n failure notice is kept", async () => {
    vi.stubEnv("N8N_APPROVAL_URL", "not a url");
    vi.stubEnv("DESK_SECRET", "x".repeat(40));
    const e = add();
    await expect(approveAction(String(e.id), prev, form({}))).rejects.toThrow("NEXT_REDIRECT:/?notice=n8n-failed");
  });

  it("edit and reject and delete redirect on success", async () => {
    const a = add();
    await expect(editAction(String(a.id), prev, form({ finalReply: "Edited" }))).rejects.toThrow("NEXT_REDIRECT:/");
    expect(getEnquiry(db, a.id)).toMatchObject({ status: "edited", finalReply: "Edited" });
    const b = add();
    await expect(rejectAction(String(b.id), prev, form({ reason: "No" }))).rejects.toThrow("NEXT_REDIRECT:/");
    const c = add();
    await expect(deleteAction(String(c.id), prev, form({ confirm: "yes" }))).rejects.toThrow("NEXT_REDIRECT:/");
    expect(getEnquiry(db, c.id)).toBeUndefined();
  });

  it("a validation error is returned, with no redirect and no revalidate", async () => {
    const e = add();
    const r = await rejectAction(String(e.id), prev, form({ reason: " " }));
    expect(r.error).toMatch(/reason/i);
    expect(redirect).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("a database error becomes {error}, not a thrown exception", async () => {
    const e = add();
    close(); // every query now throws "The database connection is not open"
    for (const run of [
      () => approveAction(String(e.id), prev, form({})),
      () => editAction(String(e.id), prev, form({ finalReply: "x" })),
      () => rejectAction(String(e.id), prev, form({ reason: "x" })),
      () => deleteAction(String(e.id), prev, form({ confirm: "yes" })),
    ]) {
      const r = await run();
      expect(r.error).toMatch(/went wrong/i);
    }
    expect(redirect).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
    // reopen so afterEach can close and remove the directory
    const again = openDb(join(dir, "t.db"));
    close = () => again.sqlite.close();
  });
});
