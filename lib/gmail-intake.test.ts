import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getConfig } from "../config";
import { openDb, type Db } from "../db/client";
import { listEnquiries } from "../db/queries";
import { afterApproval } from "./after-approval";
import { enquiryBodySchema, processEnquiry } from "./triage-service";

const businessMd = readFileSync(join(__dirname, "..", "business.md"), "utf8");
let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-gmail-"));
  const opened = openDb(join(dir, "t.db"));
  db = opened.db;
  close = () => opened.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

const mail = { sender: "a@example.com", subject: "Hours", body: "When do you open?", source_id: "18f0abc", thread_id: "18f0aaa" };
const deps = () => ({ db, businessMd, config: getConfig({ AI_MODE: "mock" }) });

describe("inbox mail", () => {
  it("is stored once, however often it is delivered", async () => {
    const first = await processEnquiry(deps(), enquiryBodySchema.parse(mail));
    const second = await processEnquiry(deps(), enquiryBodySchema.parse(mail));
    expect(second).toMatchObject({ id: first.id, duplicate: true });
    expect(listEnquiries(db)).toHaveLength(1);
  });

  it("treats empty ids as none, and rejects odd ones", () => {
    expect(enquiryBodySchema.parse({ ...mail, source_id: "", thread_id: "" }).source_id).toBeUndefined();
    expect(enquiryBodySchema.safeParse({ ...mail, thread_id: "a b\n" }).success).toBe(false);
  });

  it("asks for the draft in the same thread", async () => {
    const out = await processEnquiry(deps(), enquiryBodySchema.parse(mail));
    const { decide } = await import("../db/queries");
    decide(db, out.id, { action: "edit", finalReply: "We open at 09:00." }, { by: "owner" });
    const fetch = vi.fn(async (...args: [string, RequestInit?]) => (void args, new Response("", { status: 200 })));
    await afterApproval(db, out.id, { env: { N8N_APPROVAL_URL: "http://127.0.0.1:5678/webhook/enquiry-approved", DESK_SECRET: "x".repeat(40) }, fetch: fetch as unknown as typeof globalThis.fetch });
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toMatchObject({ thread_id: "18f0aaa" });
  });
});

describe("inbox mail, after the fact", () => {
  it("does not come back after it was deleted", async () => {
    const { deleteEnquiry } = await import("../db/queries");
    const first = await processEnquiry(deps(), enquiryBodySchema.parse(mail));
    deleteEnquiry(db, first.id);
    expect(await processEnquiry(deps(), enquiryBodySchema.parse(mail))).toMatchObject({ duplicate: true });
    expect(listEnquiries(db)).toHaveLength(0);
  });

  it("does not double the Re:", async () => {
    const { replySubject } = await import("./after-approval");
    expect(replySubject("Hours")).toBe("Re: Hours");
    expect(replySubject("RE: Hours")).toBe("RE: Hours");
  });
});
