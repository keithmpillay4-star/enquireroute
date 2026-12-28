import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, openDb } from "../../../db/client";
import { listEnquiries } from "../../../db/queries";
import { MAX_REQUEST_BYTES } from "../../../lib/triage-service";
import * as routeModule from "./route";
const { POST } = routeModule;

const SECRET = "test-secret-0123456789abcdef-0123456789";
let dir: string;
let dbPath: string;
let handle: ReturnType<typeof openDb>;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-route-"));
  dbPath = join(dir, "route.db");
  handle = openDb(dbPath);
  migrate(handle.db, { migrationsFolder: join(__dirname, "..", "..", "..", "drizzle") });
});
afterAll(() => {
  closeDb(); // the app's cached connection, so Windows can delete the temp dir
  handle.sqlite.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("DB_PATH", dbPath);
  vi.stubEnv("AI_MODE", "mock");
  vi.stubEnv("DESK_SECRET", SECRET);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const good = { sender: "a@example.com", subject: "Saturday opening times", body: "What time do you open on Saturday?" };
function req(body: unknown, headers: Record<string, string> = { "x-desk-secret": SECRET }) {
  return new Request("http://localhost/api/triage", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const count = () => listEnquiries(handle.db).length;

describe("POST /api/triage", () => {
  it("401 with no header, and stores nothing", async () => {
    const before = count();
    const res = await POST(req(good, {}));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(count()).toBe(before);
  });

  it("401 with a wrong header (including a different length)", async () => {
    expect((await POST(req(good, { "x-desk-secret": "nope" }))).status).toBe(401);
    expect((await POST(req(good, { "x-desk-secret": SECRET + "x" }))).status).toBe(401);
  });

  it("refuses everything when the secret is the placeholder or unset", async () => {
    vi.stubEnv("DESK_SECRET", "change-me");
    expect((await POST(req(good, { "x-desk-secret": "change-me" }))).status).toBe(401);
    vi.stubEnv("DESK_SECRET", "");
    expect((await POST(req(good, { "x-desk-secret": "" }))).status).toBe(401);
    vi.stubEnv("DESK_SECRET", undefined);
    expect((await POST(req(good))).status).toBe(401);
  });

  it("400 for a sender that is a list, a display name or has a line break", async () => {
    const before = count();
    for (const sender of ["a@example.com, b@example.com", "Bob <a@example.com>", "a@example.com\r\nBcc: x@example.com"]) {
      const res = await POST(req({ ...good, sender }));
      expect(res.status).toBe(400);
      expect((await res.json()).fields).toEqual(["sender"]);
    }
    expect(count()).toBe(before);
  });

  it("stores a subject with CR/LF as a single line", async () => {
    const res = await POST(req({ ...good, subject: "Hi\r\nBcc: x@y.z" }));
    expect(res.status).toBe(201);
    const row = listEnquiries(handle.db)[0];
    expect(row.subject).not.toMatch(/[\r\n]/);
  });

  it("refuses a 31-character secret", async () => {
    const short = "x".repeat(31);
    vi.stubEnv("DESK_SECRET", short);
    expect((await POST(req(good, { "x-desk-secret": short }))).status).toBe(401);
  });

  it("checks the secret before reading the body", async () => {
    const res = await POST(req("not json at all", {}));
    expect(res.status).toBe(401);
  });

  it("400 with field names only for an invalid body, never echoing it", async () => {
    const secretText = "UNIQUE-ENQUIRY-TEXT-xyz";
    const res = await POST(req({ sender: "a@example.com", subject: "x".repeat(301), body: secretText }));
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "invalid fields", fields: ["subject"] });
    expect(text).not.toContain(secretText);
  });

  it("400 for non-JSON and for missing fields", async () => {
    expect((await POST(req("{nope"))).status).toBe(400);
    const res = await POST(req({ sender: "a@example.com" }));
    expect(res.status).toBe(400);
    expect((await res.json()).fields.sort()).toEqual(["body", "subject"]);
  });

  it("400 when the body is over 10,000 characters", async () => {
    const res = await POST(req({ ...good, body: "y".repeat(10_001) }));
    expect(res.status).toBe(400);
  });

  it("413 when the raw request is too large", async () => {
    const res = await POST(req({ ...good, body: "z".repeat(MAX_REQUEST_BYTES + 1) }));
    expect(res.status).toBe(413);
  });

  it("201 for a valid request, with only the summary fields", async () => {
    const before = count();
    const res = await POST(req(good));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(Object.keys(json).sort()).toEqual(["category", "id", "needs_person", "reason_count", "status", "urgency"]);
    // Not a recorded sample, so the demo fallback cannot know the answer and asks for a person.
    expect(json).toMatchObject({ status: "waiting", category: "opening_hours", needs_person: true });
    expect(JSON.stringify(json)).not.toContain(good.body);
    expect(count()).toBe(before + 1);
  });

  it("201 with status failed when the AI step fails (bad AI config)", async () => {
    vi.stubEnv("AI_MODE", "real");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const res = await POST(req(good));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ status: "failed", needs_person: true, reason_count: 1 });
  });

  it("exports POST only", () => {
    expect(Object.keys(routeModule)).toEqual(["POST"]);
  });
});

describe("inbox mail whose sender address cannot be used", () => {
  it("is kept for the owner as a failed row, once, instead of being refused", async () => {
    const mail = { sender: "José <jose@exämple.com>", subject: "Hall price", body: "Main hall on Friday?", source_id: "bad-1", thread_id: "th-bad" };
    const first = await POST(req(mail));
    expect(first.status).toBe(201);
    const again = await POST(req(mail));
    expect(again.status).toBe(200);
    const rows = listEnquiries(handle.db).filter((r) => r.sourceId === "bad-1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "failed", needsPerson: true, draft: null });
    expect(rows[0].reasons[0]).toContain("could not be read");
  });

  it("is still refused when it is not inbox mail", async () => {
    const res = await POST(req({ ...good, sender: "not an address" }));
    expect(res.status).toBe(400);
  });
});
