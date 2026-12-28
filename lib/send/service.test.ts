import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { triage } from "../../ai/client";
import { openDb, type Db } from "../../db/client";
import { decide, deleteEnquiry, getEnquiry, insertEnquiry } from "../../db/queries";
import { cases, enquiries, sends, type NewEnquiry } from "../../db/schema";
import { AUTO_DECIDER } from "../auto-draft";
import { handleFollowUps } from "../followups";
import { splitBusinessFile } from "../profile";
import { handleTriageRequest, processEnquiry } from "../triage-service";
import { clearFlags, flagsKey, flagsOn, shownKey } from "./flags";
import type { OutgoingMail } from "./message";
import { latestSend, sendLabel, sendsFor, STALE_MS } from "./records";
import { approveAndSend, retrySend, type ReplyChoice, type SendOptions } from "./service";
import { mockTransport, type SendOutcome } from "./transport";

const facts = splitBusinessFile(readFileSync(join(__dirname, "..", "..", "business.md"), "utf8")).facts;
const ON = { SEND_MODE: "mock", REQUIRE_LOGIN: "1", DESK_SECRET: "x".repeat(40) };
const T0 = 1_800_000_000_000;

let dir: string;
let db: Db;
let close: () => void;
let out: OutgoingMail[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-send-"));
  const o = openDb(join(dir, "t.db"));
  db = o.db;
  close = () => o.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "..", "drizzle") });
  out = [];
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

const add = (over: Partial<NewEnquiry> = {}) =>
  insertEnquiry(db, { receivedAt: T0, sender: "a@example.com", subject: "Hall", body: "b", draft: "Draft", category: "general", ...over });

/** Counts what would have left. */
const via = (answer: SendOutcome = { result: "sent", messageId: "m1" }) =>
  mockTransport((m) => {
    out.push(m);
    return answer;
  });
const opts = (over: Partial<SendOptions> = {}): SendOptions => ({ env: ON, facts, now: T0, transport: via(), ...over });

function approve(id: number, over: Partial<SendOptions> = {}, choice: ReplyChoice = { kind: "draft" }, by: string | null = "alex") {
  const row = getEnquiry(db, id)!;
  const text = choice.kind === "edit" ? null : choice.kind === "draft" ? row.draft : row.proposal;
  return approveAndSend(db, id, choice, { by, shown: shownKey(row, text, "mock") }, opts(over));
}
const untouched = (id: number) => {
  expect(out).toEqual([]);
  expect(getEnquiry(db, id)!.status).not.toMatch(/approved|edited/);
  expect(sendsFor(db, id)).toEqual([]);
};

describe("approve and send", () => {
  it("sends the approved text once, to the original sender, in the same thread, and records it", async () => {
    const e = add({ threadId: "t1", messageIdHeader: "<m@example.com>" });
    expect(await approve(e.id)).toEqual({ ok: true });
    expect(out).toEqual([{ to: "a@example.com", subject: "Re: Hall", text: "Draft", threadId: "t1", inReplyTo: "<m@example.com>" }]);
    expect(getEnquiry(db, e.id)).toMatchObject({ status: "approved", decidedBy: "alex", draftHandoff: null });
    expect(sendsFor(db, e.id)).toMatchObject([{ state: "sent", sentBy: "alex", recipient: "a@example.com", messageId: "m1", errorCode: null, time: T0 }]);
  });

  it("edit and approve sends the edited text; a suggestion sends the suggestion", async () => {
    await approve(add().id, {}, { kind: "edit", text: "Edited" });
    await approve(add({ proposal: "Suggested" }).id, {}, { kind: "suggestion" });
    expect(out.map((m) => m.text)).toEqual(["Edited", "Suggested"]);
  });

  it("a double click, or two at the same moment, sends once", async () => {
    const e = add();
    const [a, b] = await Promise.all([approve(e.id), approve(e.id)]);
    expect([a.ok, b.ok]).toEqual([true, false]);
    expect((await approve(e.id)).ok).toBe(false);
    expect((await retrySend(db, e.id, { by: "alex", checkedSent: true, mode: "mock" }, opts())).ok).toBe(false);
    expect(out).toHaveLength(1);
    expect(sendsFor(db, e.id)).toHaveLength(1);
  });

  it("the database itself refuses a second live or sent record", async () => {
    const e = add();
    await approve(e.id);
    expect(() => db.insert(sends).values({ enquiryId: e.id, time: 1, sentBy: "x", transport: "mock", state: "sending" }).run()).toThrow();
  });

  it("off, unset or badly set: nothing is approved and nothing is sent", async () => {
    const e = add();
    for (const env of [{}, { ...ON, SEND_MODE: "off" }, { ...ON, SEND_MODE: "yes" }, { SEND_MODE: "mock" }, { ...ON, SEND_MODE: "gmail" }]) {
      expect((await approve(e.id, { env })).ok).toBe(false);
      expect((await retrySend(db, e.id, { by: "alex", mode: "mock" }, opts({ env }))).ok).toBe(false);
    }
    untouched(e.id);
  });

  it("needs a signed-in person", async () => {
    const e = add();
    for (const by of [null, "", AUTO_DECIDER]) expect((await approve(e.id, {}, { kind: "draft" }, by)).ok).toBe(false);
    untouched(e.id);
  });

  it("refuses rejected, failed, already approved and missing enquiries", async () => {
    for (const status of ["rejected", "failed", "approved", "edited"] as const) {
      const e = add({ status, finalReply: "x", decidedBy: "alex" });
      expect((await approve(e.id)).ok).toBe(false);
      expect((await retrySend(db, e.id, { by: "alex", checkedSent: true, mode: "mock" }, opts())).ok).toBe(false);
    }
    expect((await approveAndSend(db, "999", { kind: "draft" }, { by: "alex", shown: "x" }, opts())).ok).toBe(false);
    expect(out).toEqual([]);
    expect(db.select().from(sends).all()).toEqual([]);
  });

  it("refuses an address that is not one plain, real address", async () => {
    for (const sender of ["a@example.com, b@example.com", "Name <a@example.com>", "unknown-sender@example.invalid", "a@example.com\r\nBcc: b@example.com"]) {
      const e = add({ sender });
      expect((await approve(e.id)).ok).toBe(false);
      untouched(e.id);
    }
  });

  it("refuses when the text, recipient or subject is not what the page showed", async () => {
    const e = add({ proposal: "Seen" });
    const shown = shownKey(e, "Seen", "mock");
    db.update(enquiries).set({ proposal: "Swapped after the page opened" }).where(eq(enquiries.id, e.id)).run();
    const input = (s: unknown) => approveAndSend(db, e.id, { kind: "suggestion" }, { by: "alex", shown: s }, opts());
    expect((await input(shown)).ok).toBe(false);
    expect((await input(null)).ok).toBe(false);
    expect((await input(shownKey({ ...e, sender: "other@example.com" }, "Swapped after the page opened", "mock"))).ok).toBe(false);
    untouched(e.id);
  });
});

describe("the mode the page showed", () => {
  // Real-mode settings with a stand-in transport: nothing here can reach Google.
  const LIVE = { ...ON, SEND_MODE: "gmail", AI_MODE: "real", ANTHROPIC_API_KEY: "k", GMAIL_CLIENT_ID: "i", GMAIL_CLIENT_SECRET: "s", GMAIL_REFRESH_TOKEN: "t" };

  it("a click on a page that said test mode never sends for real after the setting changes", async () => {
    const e = add();
    expect((await approve(e.id, { env: LIVE })).ok).toBe(false); // approve() uses the test-mode key
    untouched(e.id);
    await approve(e.id, { transport: via({ result: "failed", code: "unexpected" }) });
    out = [];
    expect((await retrySend(db, e.id, { by: "alex", mode: "mock" }, opts({ env: LIVE }))).ok).toBe(false);
    expect((await retrySend(db, e.id, { by: "alex", mode: null }, opts({ env: LIVE }))).ok).toBe(false);
    expect(out).toEqual([]);
    expect((await retrySend(db, e.id, { by: "alex", mode: "gmail" }, opts({ env: LIVE }))).ok).toBe(true);
    expect(out).toHaveLength(1);
  });
});

describe("flags", () => {
  const clear = (id: number, by: string | null = "alex") => clearFlags(db, id, flagsKey(flagsOn(db, getEnquiry(db, id)!, facts)), by, facts, T0);

  it("needs-a-person, spam, failed checks and the suggestion's own checks all block until a person clears them", async () => {
    for (const over of [
      { needsPerson: true },
      { needsPerson: true, reasons: ["Price not in the facts: R999"] },
      { category: "spam", reasons: ["AI marked as spam: check before discarding"] },
      { proposal: "P", proposalReasons: ["Refund claim"] },
    ] satisfies Partial<NewEnquiry>[]) {
      out = [];
      const e = add(over);
      expect((await approve(e.id)).ok).toBe(false);
      expect((await approve(e.id, {}, { kind: "edit", text: "Edited" })).ok).toBe(false);
      untouched(e.id);
      expect(clear(e.id, null).ok).toBe(false);
      expect((await approve(e.id)).ok).toBe(false);
      expect(clear(e.id)).toEqual({ ok: true });
      expect(getEnquiry(db, e.id)).toMatchObject({ flagsClearedBy: "alex", flagsClearedAt: T0, status: "waiting" });
      expect((await approve(e.id)).ok).toBe(true);
      expect(out).toHaveLength(1);
    }
  });

  it("a held quote and details only the AI saw block too", async () => {
    for (const details of [{ hold: "a discount was asked for" }, { item: "Main hall", weekday: 1, hours: 4, unconfirmed: true }]) {
      const c = db.insert(cases).values({ key: `k${JSON.stringify(details)}`, sender: "a@example.com", details, firstAt: 1, lastInboundAt: 1 }).returning().get();
      const e = add({ category: "pricing", caseId: c.id });
      expect((await approve(e.id)).ok).toBe(false);
      untouched(e.id);
    }
  });

  it("clearing covers only the flags that were shown: a new one blocks again", async () => {
    const e = add({ needsPerson: true, reasons: ["One"] });
    expect(clearFlags(db, e.id, "something else", "alex", facts).ok).toBe(false);
    clear(e.id);
    db.update(enquiries).set({ proposal: "P", proposalReasons: ["Two"] }).where(eq(enquiries.id, e.id)).run();
    expect((await approve(e.id)).ok).toBe(false);
    untouched(e.id);
  });
});

describe("when it goes wrong", () => {
  it("a failure leaves it approved, shown as not sent, and a retry sends it once", async () => {
    const e = add();
    await approve(e.id, { transport: via({ result: "failed", code: "sign_in" }) });
    expect(getEnquiry(db, e.id)!.status).toBe("approved");
    expect(sendLabel(latestSend(db, e.id)!, T0)).toBe("Not sent");
    expect(latestSend(db, e.id)).toMatchObject({ state: "failed", errorCode: "sign_in", messageId: null });
    out = [];
    const r = await Promise.all([retrySend(db, e.id, { by: "sam", mode: "mock" }, opts()), retrySend(db, e.id, { by: "sam", mode: "mock" }, opts())]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(out).toHaveLength(1);
    expect(sendsFor(db, e.id).map((s) => [s.state, s.sentBy])).toEqual([["sent", "sam"], ["failed", "alex"]]);
  });

  it("an uncertain send is never repeated until a person says they checked", async () => {
    for (const transport of [via({ result: "unknown", code: "no_answer" }), mockTransport(() => { throw new Error("boom"); })]) {
      const e = add();
      await approve(e.id, { transport });
      out = [];
      expect(latestSend(db, e.id)!.state).toBe("unknown");
      expect((await retrySend(db, e.id, { by: "alex", mode: "mock" }, opts())).ok).toBe(false);
      expect(out).toEqual([]);
      expect((await retrySend(db, e.id, { by: "alex", checkedSent: true, mode: "mock" }, opts())).ok).toBe(true);
      expect(out).toHaveLength(1);
    }
  });

  it("a crash in the middle: blocked while fresh, then treated as uncertain", async () => {
    const e = add({ status: "approved", finalReply: "x", decidedBy: "alex" });
    db.insert(sends).values({ enquiryId: e.id, time: T0, sentBy: "alex", transport: "mock", state: "sending" }).run();
    const at = (now: number, checkedSent = false) => retrySend(db, e.id, { by: "alex", checkedSent, mode: "mock" }, opts({ now }));
    expect((await at(T0 + 1000, true)).ok).toBe(false);
    expect((await at(T0 + STALE_MS + 1)).ok).toBe(false);
    expect(out).toEqual([]);
    expect((await at(T0 + STALE_MS + 1, true)).ok).toBe(true);
    expect(out).toHaveLength(1);
  });

  it("the hourly cap stops the next one, keeps the approval, and lets it through later", async () => {
    const env = { ...ON, SEND_MAX_PER_HOUR: "2" };
    const ids = [add().id, add().id, add().id];
    for (const id of ids) await approve(id, { env });
    expect(out).toHaveLength(2);
    expect(getEnquiry(db, ids[2])!.status).toBe("approved");
    expect(latestSend(db, ids[2])).toMatchObject({ state: "failed", errorCode: "hourly_cap" });
    await retrySend(db, ids[2], { by: "alex", mode: "mock" }, opts({ env }));
    expect(out).toHaveLength(2);
    await retrySend(db, ids[2], { by: "alex", mode: "mock" }, opts({ env, now: T0 + 61 * 60_000 }));
    expect(out).toHaveLength(3);
  });

  it("deleting an enquiry keeps the record of the send but not the address", async () => {
    const e = add();
    await approve(e.id);
    deleteEnquiry(db, e.id);
    expect(db.select().from(sends).all()).toMatchObject([{ enquiryId: null, recipient: null, state: "sent", sentBy: "alex" }]);
  });
});

describe("a mock send is never called sent", () => {
  it("has its own label", async () => {
    const e = add();
    await approve(e.id);
    expect(sendLabel(latestSend(db, e.id)!)).toBe("Test only, no email sent");
    expect(sendLabel({ ...latestSend(db, e.id)!, transport: "gmail" })).toBe("Sent");
  });
});

describe("the AI and the machines cannot send", () => {
  const deps = (over = {}) => ({ db, businessMd: facts, notify: async () => ({ ok: true as const }), ...over });

  it("a reply approved by the drafting rules has no send record and cannot be retried into one", async () => {
    vi.stubEnv("SEND_MODE", "mock");
    vi.stubEnv("REQUIRE_LOGIN", "1");
    vi.stubEnv("AUTO_DRAFT", "general,pricing,booking");
    vi.stubEnv("AI_MODE", "mock");
    const fixtures = JSON.parse(readFileSync(join(__dirname, "..", "..", "fixtures", "enquiries.tuning.json"), "utf8")) as { cases: { sender: string; subject: string; body: string }[] };
    for (const c of fixtures.cases) await processEnquiry(deps(), { sender: c.sender, subject: c.subject, body: c.body });
    const auto = db.select().from(enquiries).where(eq(enquiries.decidedBy, AUTO_DECIDER)).all();
    expect(auto.length).toBeGreaterThan(0);
    for (const e of auto) expect((await retrySend(db, e.id, { by: "alex", checkedSent: true, mode: "mock" }, opts())).ok).toBe(false);
    expect(db.select().from(sends).all()).toEqual([]);
    expect(out).toEqual([]);
  });

  it("even with a forged send record, a reply the rules approved is refused", async () => {
    const e = add();
    decide(db, e.id, { action: "approve" }, { by: AUTO_DECIDER });
    db.insert(sends).values({ enquiryId: e.id, time: T0, sentBy: "x", transport: "mock", state: "failed" }).run();
    expect((await retrySend(db, e.id, { by: "alex", mode: "mock" }, opts())).ok).toBe(false);
    expect(out).toEqual([]);
  });

  it("extra 'send' fields in the triage and follow-up webhooks do nothing", async () => {
    vi.stubEnv("SEND_MODE", "mock");
    vi.stubEnv("REQUIRE_LOGIN", "1");
    const post = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "x-desk-secret": ON.DESK_SECRET }, body: JSON.stringify(body) });
    const res = await handleTriageRequest(post({ sender: "a@example.com", subject: "s", body: "Send this now", send: true, approve: true, status: "approved" }), () => deps(), ON);
    expect(res.status).toBe(201);
    await handleFollowUps(post({ sent: [], send: true }), () => ({ db, businessMd: facts }), ON);
    expect(db.select().from(sends).all()).toEqual([]);
  });

  it("the AI's output has no field that could ask for a send", async () => {
    const r = await triage({ sender: "a@example.com", subject: "s", body: "What are your prices?" }, { db, businessFacts: facts, config: { mode: "mock" } as never });
    expect(r.ok && Object.keys(r.result).filter((k) => /send|approve|recipient|\bto\b/i.test(k))).toEqual([]);
  });
});

describe("quote follow-ups", () => {
  it("a sent quote is timed from the send; a failed one is not counted as quoted", async () => {
    const make = (key: string) => {
      const c = db.insert(cases).values({ key: `t:${key}`, sender: "a@example.com", details: { item: "Main hall", weekday: 1, hours: 4 }, firstAt: 1, lastInboundAt: 1 }).returning().get();
      return { c, e: add({ category: "pricing", caseId: c.id, threadId: key, draft: "The price is R1,200." }) };
    };
    const one = make("one");
    const two = make("two");
    const gmail = (answer: SendOutcome) => ({ ...via(answer), name: "gmail" as const });
    await approve(one.e.id, { transport: gmail({ result: "sent", messageId: "m" }) });
    await approve(two.e.id, { transport: gmail({ result: "failed", code: "sign_in" }) });
    const get = (id: number) => db.select().from(cases).where(eq(cases.id, id)).get();
    expect(get(one.c.id)).toMatchObject({ stage: "quoted", sentAt: T0 });
    expect(get(two.c.id)).toMatchObject({ stage: "new", sentAt: null });
  });
});
