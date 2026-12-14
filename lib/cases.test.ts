import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getConfig } from "../config";
import { openDb, type Db } from "../db/client";
import { enquiries } from "../db/schema";
import { handleFollowUps } from "./followups";
import { decide, deleteEnquiry, getEnquiry, listEnquiries } from "../db/queries";
import { afterApproval } from "./after-approval";
import { caseStats, draftFollowUps, getCase, listCases, joinCase, noteSent, suggest, updateDetails } from "./cases";
import { splitBusinessFile } from "./profile";
import { enquiryBodySchema, processEnquiry } from "./triage-service";

const facts = splitBusinessFile(readFileSync(join(__dirname, "..", "business.md"), "utf8")).facts;
const DAY = 86_400_000;
let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-cases-"));
  const opened = openDb(join(dir, "t.db"));
  db = opened.db;
  close = () => opened.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
});
afterEach(() => {
  vi.restoreAllMocks();
  close();
  rmSync(dir, { recursive: true, force: true });
});

const research = vi.fn(async () => false);
const take = (body: string, extra: object = {}) =>
  processEnquiry(
    { db, businessMd: facts, config: getConfig({ AI_MODE: "mock" }), research, notify: async () => ({ ok: true }) },
    enquiryBodySchema.parse({ sender: "c@example.com", subject: "Price for the hall", body, ...extra }),
  );
const approveSuggestion = async (id: number) => {
  decide(db, id, { action: "edit", finalReply: getEnquiry(db, id)!.proposal! }, { by: "owner" });
  await afterApproval(db, id, { env: {} });
};

describe("enquiry to quote", () => {
  it("suggests a quote worked out in code, and does not call the paid assistant", async () => {
    research.mockClear();
    const out = await take("What is the price of the main hall on a Friday for 6 hours?");
    const row = getEnquiry(db, out.id)!;
    expect(row.proposalKind).toBe("reply");
    expect(row.proposal).toContain("R2,900");
    expect(row.proposal).toContain("R870");
    expect(research).not.toHaveBeenCalled();
  });

  it("asks for what is missing, then quotes when the customer answers in the same thread", async () => {
    const first = await take("How much is your price for the main hall?", { thread_id: "t1", source_id: "m1" });
    expect(getEnquiry(db, first.id)!.proposalKind).toBe("question");
    await approveSuggestion(first.id);
    const caseId = getEnquiry(db, first.id)!.caseId;
    expect(getCase(db, caseId)!.stage).toBe("asked");

    const second = await take("Price for a Tuesday please, 4 hours.", { thread_id: "t1", source_id: "m2" });
    expect(getEnquiry(db, second.id)!.caseId).toBe(caseId);
    expect(getEnquiry(db, second.id)!.proposal).toContain("R1,200");
    await approveSuggestion(second.id);
    expect(getCase(db, caseId)).toMatchObject({ stage: "quoted", quotedCents: 120_000 });
  });

  it("keeps another sender out of a case, even with the same thread id", async () => {
    const a = await take("Price of the main hall?", { thread_id: "t9", source_id: "a" });
    const b = await take("Price of the hall?", { thread_id: "t9", source_id: "b", sender: "other@example.com" });
    expect(getEnquiry(db, b.id)!.caseId).not.toBe(getEnquiry(db, a.id)!.caseId);
  });

  it("works the suggestion out again when the owner corrects the details", async () => {
    const out = await take("Price of the main hall please?");
    expect(updateDetails(db, out.id, { item: "Garden courtyard", weekday: "2", hours: "4" }, facts)).toBe(true);
    expect(getEnquiry(db, out.id)!.proposal).toContain("R950");
  });

  it("drafts one follow-up for an unanswered quote, and none before it is due", async () => {
    const out = await take("Price of the main hall on a Friday for 4 hours?");
    await approveSuggestion(out.id);
    expect(draftFollowUps(db, Date.now() + DAY, 3)).toBe(0);
    expect(draftFollowUps(db, Date.now() + 4 * DAY, 3)).toBe(1);
    expect(draftFollowUps(db, Date.now() + 9 * DAY, 3)).toBe(0);
    const followUp = listEnquiries(db).find((r) => r.followUp)!;
    expect(followUp).toMatchObject({ status: "waiting", needsPerson: true, finalReply: null });
    expect(followUp.draft).toContain("R2,400");
    expect(caseStats(listCases(db))).toMatchObject({ quoted: 1, awaiting_answer: 1, followed_up: 1 });
  });

  it("drafts no follow-up when the customer has written again", async () => {
    const out = await take("Price of the main hall on a Friday for 4 hours?");
    await approveSuggestion(out.id);
    await new Promise((r) => setTimeout(r, 5));
    await take("Yes please, how do I pay?");
    expect(draftFollowUps(db, Date.now() + 9 * DAY, 3)).toBe(0);
  });

  it("deletes the case with its last enquiry", async () => {
    const out = await take("Price of the main hall?");
    deleteEnquiry(db, out.id);
    expect(listCases(db)).toHaveLength(0);
  });
});

describe("follow-up timing for a mail conversation", () => {
  it("waits for the quote to show as sent, then counts from the send", async () => {
    const out = await take("Price of the main hall on a Friday for 4 hours?", { thread_id: "th", source_id: "x1" });
    await approveSuggestion(out.id);
    expect(draftFollowUps(db, Date.now() + 9 * DAY, 3)).toBe(0);
    noteSent(db, [{ thread_id: "th", time: Date.now() - DAY }]);
    expect(draftFollowUps(db, Date.now() + 9 * DAY, 3)).toBe(0);
    const sent = Date.now() + 2 * DAY;
    noteSent(db, [{ thread_id: "th", time: sent }]);
    expect(draftFollowUps(db, sent + 2 * DAY, 3)).toBe(0);
    expect(draftFollowUps(db, sent + 3 * DAY, 3)).toBe(1);
  });
});

describe("unclear or unconfirmed details", () => {
  it("shows an AI-only reading to the owner and suggests nothing until it is confirmed", async () => {
    const out = await take("How much for the venue?");
    joinCase(db, out.id, facts, Date.now(), { item: "Main hall", date: null, weekday: 1, hours: 4, guests: null, start: null, hold: null });
    db.update(enquiries).set({ proposal: null }).run();
    expect(suggest(db, out.id, facts)).toBe(false);
    expect(updateDetails(db, out.id, { item: "Main hall", weekday: "1", hours: "4" }, facts)).toBe(true);
    expect(getEnquiry(db, out.id)!.proposal).toContain("R1,200");
  });

  it("says when a reply changes the space", async () => {
    const a = await take("Main hall on a Friday for 4 hours, price?", { thread_id: "ch", source_id: "c1" });
    const b = await take("Make it the garden courtyard, price?", { thread_id: "ch", source_id: "c2", subject: "Re: Price" });
    expect(getCase(db, getEnquiry(db, a.id)!.caseId)!.details.checkNote).toContain("Changed from Main hall");
    expect(getEnquiry(db, b.id)!.proposalReasons!.join(" ")).toContain("Changed from Main hall");
  });

  it("reports a failed sent-mail check as an error and records nothing as sent", async () => {
    const env = { DESK_SECRET: "a-test-secret-that-is-long-enough-000" };
    const request = new Request("http://localhost/api/followups", { method: "POST", headers: { "x-desk-secret": env.DESK_SECRET }, body: JSON.stringify({ gmail_ok: false, sent: [] }) });
    const res = await handleFollowUps(request, () => ({ db, businessMd: facts }), env);
    expect(res.status).toBe(502);
  });
});

describe("added time and repeat bookings", () => {
  it("keeps a repeat-booking hold when a short reply follows in the same thread", async () => {
    const a = await take("Main hall on Mondays for 4 hours, for the next 3 weeks. Price?", { thread_id: "rp", source_id: "r1" });
    expect(getEnquiry(db, a.id)!.proposal).toBeNull();
    const b = await take("Thanks, so what is the price?", { thread_id: "rp", source_id: "r2", subject: "Re: Price" });
    expect(getEnquiry(db, b.id)!.proposal).toBeNull();
    expect(getCase(db, getEnquiry(db, b.id)!.caseId)!.details.hold).toContain("repeat booking");
  });

  it("keeps an AI-only reading unconfirmed across a reply", async () => {
    const a = await take("How much for the venue?", { thread_id: "ai", source_id: "a1" });
    joinCase(db, a.id, facts, Date.now(), { item: "Main hall", date: null, weekday: 1, hours: 4, guests: null, start: null, hold: null });
    const b = await take("Any news on the price?", { thread_id: "ai", source_id: "a2", subject: "Re: Price" });
    expect(getCase(db, getEnquiry(db, b.id)!.caseId)!.details.unconfirmed).toBe(true);
    expect(getEnquiry(db, b.id)!.proposalKind).not.toBe("reply");
  });
});
