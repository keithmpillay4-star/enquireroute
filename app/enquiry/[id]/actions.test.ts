import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "../../../db/client";
import { getEnquiry, insertEnquiry } from "../../../db/queries";
import * as dbClient from "../../../db/client";

const { redirect, revalidatePath, requireOwner } = vi.hoisted(() => ({
  requireOwner: vi.fn(async (): Promise<string | null> => null),
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/cache", () => ({ revalidatePath }));

vi.mock("../../../lib/session", () => ({ requireOwner }));

import { approveAction, approveSuggestionAction, clearFlagsAction, deleteAction, editAction, rejectAction, retryDraftAction, retrySendAction } from "./actions";
import { shownKey } from "../../../lib/send/flags";
import { latestSend, sendsFor } from "../../../lib/send/records";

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
  requireOwner.mockReset().mockResolvedValue(null);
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

describe("approve and send", () => {
  const on = () => {
    vi.stubEnv("SEND_MODE", "mock");
    vi.stubEnv("REQUIRE_LOGIN", "1");
    requireOwner.mockResolvedValue("alex");
  };

  it("approve and edit send, go to the enquiry page, and make no Gmail draft", async () => {
    on();
    vi.stubEnv("N8N_APPROVAL_URL", "not a url"); // would give the n8n warning if it were called
    vi.stubEnv("DESK_SECRET", "x".repeat(40));
    const a = add();
    await expect(approveAction(String(a.id), prev, form({ shown: shownKey(a, "Draft", "mock") }))).rejects.toThrow(`NEXT_REDIRECT:/enquiry/${a.id}`);
    expect(latestSend(db, a.id)).toMatchObject({ state: "sent", transport: "mock", sentBy: "alex", recipient: "a@example.com" });
    const b = add();
    await expect(editAction(String(b.id), prev, form({ shown: shownKey(b, null, "mock"), finalReply: "Edited" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(getEnquiry(db, b.id)).toMatchObject({ status: "edited", finalReply: "Edited", draftHandoff: null });
    expect(latestSend(db, b.id)?.state).toBe("sent");
    // The draft retry must not make a draft of a reply that already went out.
    await expect(retryDraftAction(String(a.id))).rejects.toThrow(`NEXT_REDIRECT:/enquiry/${a.id}`);
    expect(getEnquiry(db, a.id)?.draftHandoff).toBeNull();
  });

  it("a recipient put in the form is ignored", async () => {
    on();
    const e = add();
    await expect(approveAction(String(e.id), prev, form({ shown: shownKey(e, "Draft", "mock"), to: "other@example.com", sender: "other@example.com", recipient: "other@example.com" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(latestSend(db, e.id)?.recipient).toBe("a@example.com");
  });

  it("a page opened before sending was turned on, or after it was turned off, does nothing", async () => {
    const e = add();
    expect((await approveAction(String(e.id), prev, form({ shown: shownKey(e, "Draft", "mock") }))).error).toMatch(/off/);
    on();
    expect((await approveAction(String(e.id), prev, form({}))).error).toMatch(/out of date/);
    expect((await editAction(String(e.id), prev, form({ finalReply: "Typed" })))).toMatchObject({ finalReply: "Typed" });
    expect((await approveSuggestionAction(String(e.id), prev, form({}))).error).toBeTruthy();
    expect(getEnquiry(db, e.id)?.status).toBe("waiting");
    expect(sendsFor(db, e.id)).toEqual([]);
  });

  it("signed out: every sending action stops at the sign-in check", async () => {
    on();
    const e = add();
    requireOwner.mockImplementation(async () => redirect("/login"));
    const f = form({ shown: shownKey(e, "Draft", "mock"), finalReply: "x", checkedSent: "yes" });
    for (const act of [approveAction, editAction, approveSuggestionAction, retrySendAction, clearFlagsAction]) {
      await expect(act(String(e.id), prev, f)).rejects.toThrow("NEXT_REDIRECT:/login");
    }
    expect(getEnquiry(db, e.id)).toMatchObject({ status: "waiting", flagsClearedBy: null });
    expect(sendsFor(db, e.id)).toEqual([]);
  });

  it("with sending off, approve leaves no send record", async () => {
    const e = add();
    await expect(approveAction(String(e.id), prev, form({}))).rejects.toThrow("NEXT_REDIRECT:/");
    expect(sendsFor(db, e.id)).toEqual([]);
    expect((await retrySendAction(String(e.id), prev, form({ checkedSent: "yes", mode: "mock" }))).error).toMatch(/off/);
  });
});
