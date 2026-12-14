import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "../db/client";
import { getEnquiry, insertEnquiry } from "../db/queries";
import { afterApproval } from "./after-approval";
import { editThenApprove, rejectEnquiry } from "./review-actions";
import { notifyApproval } from "./notify-approval";
import { approveEnquiry } from "./review-actions";

const payload = { to: "a@example.com", subject: "Re: Hours", reply: "SECRET-REPLY-TEXT we open at 9." };
const env = { N8N_APPROVAL_URL: "http://127.0.0.1:5678/webhook/enquiry-approved", DESK_SECRET: "s3cret-value-0123456789-abcdefghij" };

type Call = { url: string; init: RequestInit };
function okFetch(status = 200) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response("{}", { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("notifyApproval", () => {
  it("skips silently when N8N_APPROVAL_URL is unset", async () => {
    const { f, calls } = okFetch();
    expect(await notifyApproval(payload, { env: { DESK_SECRET: "x1y2z3-not-the-point-0123456789abc" }, fetch: f })).toEqual({ ok: true, skipped: true });
    expect(calls).toHaveLength(0);
  });

  it("succeeds, with the secret header and a body of only to/subject/reply", async () => {
    const { f, calls } = okFetch();
    expect(await notifyApproval(payload, { env, fetch: f })).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(env.N8N_APPROVAL_URL);
    expect(calls[0].init.method).toBe("POST");
    expect((calls[0].init.headers as Record<string, string>)["X-Desk-Secret"]).toBe(env.DESK_SECRET);
    const body = JSON.parse(String(calls[0].init.body));
    expect(Object.keys(body).sort()).toEqual(["reply", "subject", "to"]);
    expect(body).toEqual(payload);
  });

  it("refuses an unset or placeholder secret without calling out", async () => {
    const { f, calls } = okFetch();
    for (const DESK_SECRET of [undefined, "", "  ", "change-me", "too-short-secret"]) {
      const r = await notifyApproval(payload, { env: { ...env, DESK_SECRET }, fetch: f });
      expect(r).toEqual({ ok: false, error_code: "no_secret" });
    }
    expect(calls).toHaveLength(0);
  });

  it("reports a bad url", async () => {
    const { f } = okFetch();
    expect(await notifyApproval(payload, { env: { ...env, N8N_APPROVAL_URL: "not a url" }, fetch: f })).toEqual({ ok: false, error_code: "bad_url" });
    expect(await notifyApproval(payload, { env: { ...env, N8N_APPROVAL_URL: "file:///x" }, fetch: f })).toEqual({ ok: false, error_code: "bad_url" });
  });

  it("reports a non-2xx answer", async () => {
    const { f } = okFetch(401);
    expect(await notifyApproval(payload, { env, fetch: f })).toEqual({ ok: false, error_code: "http_error", http_status: 401 });
  });

  it("reports a timeout", async () => {
    const hang = ((_u: string, init: RequestInit) =>
      new Promise((_res, rej) => {
        init.signal?.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })));
      })) as unknown as typeof fetch;
    expect(await notifyApproval(payload, { env, fetch: hang, timeoutMs: 20 })).toEqual({ ok: false, error_code: "timeout" });
  });

  it("reports a network error and never throws", async () => {
    const boom = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await notifyApproval(payload, { env, fetch: boom })).toEqual({ ok: false, error_code: "network_error" });
    const weird = (() => {
      throw "not an error";
    }) as unknown as typeof fetch;
    await expect(notifyApproval(payload, { env, fetch: weird })).resolves.toMatchObject({ ok: false });
  });

  it("never puts the reply text or the secret in the result", async () => {
    const { f } = okFetch(500);
    const r = JSON.stringify(await notifyApproval(payload, { env, fetch: f }));
    expect(r).not.toContain("SECRET-REPLY-TEXT");
    expect(r).not.toContain(env.DESK_SECRET);
  });
});

describe("afterApproval", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "notify-"));
    const opened = openDb(join(dir, "t.db"));
    db = opened.db;
    close = () => opened.sqlite.close();
    migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  function add() {
    return insertEnquiry(db, { receivedAt: 1, sender: "who@example.com", subject: "Hours", body: "When?", draft: "We open at 9." }).id;
  }

  it("sends sender, Re: subject and the final reply, and logs no text", async () => {
    const id = add();
    approveEnquiry(db, String(id));
    const { f, calls } = okFetch();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await afterApproval(db, String(id), { env, fetch: f })).toEqual({ ok: true });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ to: "who@example.com", subject: "Re: Hours", reply: "We open at 9." });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("skips the notice and reports bad_recipient when the stored sender is not one plain address", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const sender of ["a@example.com, b@example.com", "Bob <a@example.com>", "a@example.com\r\nBcc: x@y.z"]) {
      const id = insertEnquiry(db, { receivedAt: 1, sender, subject: "Hours", body: "When?", draft: "We open at 9." }).id;
      approveEnquiry(db, String(id));
      const { f, calls } = okFetch();
      expect(await afterApproval(db, String(id), { env, fetch: f })).toEqual({ ok: false, error_code: "bad_recipient" });
      expect(calls).toHaveLength(0);
    }
    warn.mockRestore();
  });

  it("a failed notice keeps the approval and logs only id and code", async () => {
    const id = add();
    approveEnquiry(db, String(id));
    const { f } = okFetch(500);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await afterApproval(db, String(id), { env, fetch: f });
    expect(r.ok).toBe(false);
    expect(getEnquiry(db, id)?.status).toBe("approved");
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain(`enquiry=${id}`);
    expect(logged).toContain("http_error");
    expect(logged).not.toContain("We open at 9");
    expect(logged).not.toContain("who@example.com");
    warn.mockRestore();
  });

  it("skips a missing enquiry or one with no final reply", async () => {
    const { f, calls } = okFetch();
    expect(await afterApproval(db, "999", { env, fetch: f })).toEqual({ ok: true, skipped: true });
    expect(await afterApproval(db, "abc", { env, fetch: f })).toEqual({ ok: true, skipped: true });
    expect(await afterApproval(db, String(add()), { env, fetch: f })).toEqual({ ok: true, skipped: true });
    expect(calls).toHaveLength(0);
  });

  it("an edited row sends the edited final reply, not the original draft", async () => {
    const id = add();
    expect(editThenApprove(db, String(id), "We open at 8, see you then.").ok).toBe(true);
    const { f, calls } = okFetch();
    expect(await afterApproval(db, String(id), { env, fetch: f })).toEqual({ ok: true });
    expect(JSON.parse(String(calls[0].init.body)).reply).toBe("We open at 8, see you then.");
  });

  it("a rejected row is skipped: nothing is sent", async () => {
    const id = add();
    expect(rejectEnquiry(db, String(id), "Not for us").ok).toBe(true);
    const { f, calls } = okFetch();
    expect(await afterApproval(db, String(id), { env, fetch: f })).toEqual({ ok: true, skipped: true });
    expect(calls).toHaveLength(0);
  });

  it("is skipped, and sends nothing, when N8N_APPROVAL_URL is unset", async () => {
    const id = add();
    approveEnquiry(db, String(id));
    const { f, calls } = okFetch();
    const noUrl = { ...env, N8N_APPROVAL_URL: undefined };
    expect(await afterApproval(db, String(id), { env: noUrl, fetch: f })).toEqual({ ok: true, skipped: true });
    expect(calls).toHaveLength(0);
  });
});
