import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "../db/client";
import { aiCalls } from "../db/schema";
import { decide, getEnquiry, insertEnquiry } from "../db/queries";
import { handleAgentCase, handleAgentProposal, requestResearch } from "./agent";

const businessMd = readFileSync(join(__dirname, "..", "business.md"), "utf8");
const env = { DESK_SECRET: "s".repeat(40), N8N_RESEARCH_URL: "http://127.0.0.1:5678/webhook/enquiry-research" };
let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-agent-"));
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

const add = (sender: string, subject: string) =>
  insertEnquiry(db, { receivedAt: Date.now(), sender, subject, body: subject + "?", status: "waiting", draft: "Draft.", needsPerson: true, reasons: ["x"] });

async function ask(id: number): Promise<string> {
  let token = "";
  const fetch = (async (_u: unknown, init?: RequestInit) => {
    token = JSON.parse(String(init?.body)).token;
    return new Response("", { status: 200 });
  }) as typeof globalThis.fetch;
  expect(await requestResearch(db, id, { env, fetch })).toBe(true);
  return token;
}

const req = (token: string, body?: unknown, secret = env.DESK_SECRET) =>
  new Request("http://127.0.0.1:3000/api/agent/x", {
    method: body ? "POST" : "GET",
    headers: { "x-desk-secret": secret, "x-agent-token": token },
    body: body ? JSON.stringify(body) : undefined,
  });
const deps = () => ({ db, businessMd });

describe("research assistant door", () => {
  it("is off without N8N_RESEARCH_URL", async () => {
    const fetch = vi.fn();
    expect(await requestResearch(db, add("a@example.com", "Hall").id, { env: { DESK_SECRET: env.DESK_SECRET }, fetch: fetch as never })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("opens only the token's enquiry, with past replies to that sender only", async () => {
    const old = add("a@example.com", "Old question");
    decide(db, old.id, { action: "edit", finalReply: "Old answer to A." }, { by: "owner" });
    const other = add("b@example.com", "Private question from B");
    decide(db, other.id, { action: "edit", finalReply: "Answer to B." }, { by: "owner" });
    const token = await ask(add("a@example.com", "New question").id);
    const res = handleAgentCase(req(token), deps, env);
    const text = JSON.stringify(await res.json());
    expect(res.status).toBe(200);
    expect(text).toContain("New question");
    expect(text).toContain("Old answer to A.");
    expect(text).not.toContain("Private question from B");
    expect(text).not.toContain("Answer to B.");
  });

  it("refuses a wrong secret or token", async () => {
    const token = await ask(add("a@example.com", "Hall").id);
    expect(handleAgentCase(req(token, undefined, "w".repeat(40)), deps, env).status).toBe(401);
    expect(handleAgentCase(req("0".repeat(48)), deps, env).status).toBe(404);
    expect(handleAgentCase(req(""), deps, env).status).toBe(401);
  });

  it("stores one suggestion, checked by the app, and approves nothing", async () => {
    const row = add("a@example.com", "Hall");
    const token = await ask(row.id);
    const suggestion = { kind: "reply", reply: "Your date is confirmed, at R99.", note: "facts" };
    expect((await handleAgentProposal(req(token, suggestion), deps, env)).status).toBe(201);
    const stored = getEnquiry(db, row.id)!;
    expect(stored).toMatchObject({ status: "waiting", finalReply: null, proposalKind: "reply", draft: "Draft." });
    expect(stored.proposalReasons!.join(" ")).toMatch(/confirmed/);
    expect(db.select().from(aiCalls).all().map((c) => c.model)).toEqual(["research assistant (n8n)"]);
    decide(db, row.id, { action: "edit", finalReply: stored.proposal! }, { by: "owner" });
    expect(getEnquiry(db, row.id)!.usedProposal).toBe(true);
    expect((await handleAgentProposal(req(token, suggestion), deps, env)).status).toBe(404);
  });
});
