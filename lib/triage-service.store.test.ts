import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getConfig } from "../config";
import { openDb, type Db } from "../db/client";
import * as queries from "../db/queries";
import { handleTriageRequest, MAX_REQUEST_BYTES, processEnquiry, TriageStoreError } from "./triage-service";

// A pass-through wrapper, so single tests can make updateTriage throw.
vi.mock("../db/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../db/queries")>();
  return { ...actual, updateTriage: vi.fn(actual.updateTriage) };
});

const businessMd = readFileSync(join(__dirname, "..", "business.md"), "utf8");
const SECRET = "test-secret-0123456789abcdef-0123456789";
const good = { sender: "a@example.com", subject: "Saturday opening times", body: "What time do you open on Saturday?" };

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "enquireroute-store-"));
  const opened = openDb(join(dir, "t.db"));
  db = opened.db;
  close = () => opened.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(queries.updateTriage).mockReset(); // back to the real implementation, call count 0
});
afterEach(() => {
  vi.restoreAllMocks();
  close();
  rmSync(dir, { recursive: true, force: true });
});

const deps = () => ({ db, businessMd, config: getConfig({ AI_MODE: "mock" }) });
const all = () => queries.listEnquiries(db);

function throwOnce(times = 1) {
  const update = vi.mocked(queries.updateTriage);
  const real = update.getMockImplementation()!;
  update.mockImplementation((...args) => {
    if (update.mock.calls.length <= times) throw new Error("disk is full");
    return real(...args);
  });
  return update;
}

describe("processEnquiry when storing the outcome fails", () => {
  it("marks the row failed (not an empty waiting shell) and throws a controlled error", async () => {
    throwOnce(1);
    await expect(processEnquiry(deps(), good)).rejects.toBeInstanceOf(TriageStoreError);
    const rows = all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "failed", needsPerson: true, draft: null, reasons: ["Triage did not finish"] });
  });

  it("when even the failed-marking throws, the row keeps its safe defaults", async () => {
    throwOnce(5);
    await expect(processEnquiry(deps(), good)).rejects.toBeInstanceOf(TriageStoreError);
    expect(all()[0]).toMatchObject({ status: "waiting", needsPerson: true, draft: null, reasons: ["Triage did not finish"] });
  });

  it("the route-level handler answers 500 with a generic body", async () => {
    throwOnce(1);
    const res = await handleTriageRequest(request(JSON.stringify(good)), deps, { DESK_SECRET: SECRET });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "server error" });
    expect(all()[0].status).toBe("failed");
  });
});

function request(body: BodyInit, headers: Record<string, string> = {}, init: RequestInit = {}) {
  return new Request("http://localhost/api/triage", {
    method: "POST",
    headers: { "x-desk-secret": SECRET, ...headers },
    body,
    ...init,
  });
}

describe("handleTriageRequest", () => {
  it("500 when getDeps throws, with nothing inserted and no 'storage error' label", async () => {
    const res = await handleTriageRequest(
      request(JSON.stringify(good)),
      () => {
        throw new Error("cannot open database");
      },
      { DESK_SECRET: SECRET },
    );
    expect(res.status).toBe(500);
    expect(all()).toHaveLength(0);
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).not.toContain("storage error");
    expect(logged).not.toContain("cannot open database");
  });

  // Whitespace after the JSON is legal, so the body can be padded to an exact byte size.
  const padded = (bytes: number) => {
    const json = JSON.stringify(good);
    return json + " ".repeat(bytes - Buffer.byteLength(json));
  };
  const streamOf = (text: string, chunkSize: number) => {
    const bytes = new TextEncoder().encode(text);
    return new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += chunkSize) c.enqueue(bytes.slice(i, i + chunkSize));
        c.close();
      },
    });
  };

  it("accepts a body of exactly MAX_REQUEST_BYTES", async () => {
    const res = await handleTriageRequest(request(padded(MAX_REQUEST_BYTES)), deps, { DESK_SECRET: SECRET });
    expect(res.status).toBe(201);
    expect(all()).toHaveLength(1);
  });

  it("refuses a body one byte over MAX_REQUEST_BYTES with 413 and stores nothing", async () => {
    const res = await handleTriageRequest(request(padded(MAX_REQUEST_BYTES + 1)), deps, { DESK_SECRET: SECRET });
    expect(res.status).toBe(413);
    expect(all()).toHaveLength(0);
  });

  it("enforces the cap on a chunked body with no Content-Length", async () => {
    const over = request(streamOf(padded(MAX_REQUEST_BYTES + 1), 4096), {}, { duplex: "half" } as RequestInit);
    expect(over.headers.get("content-length")).toBeNull();
    expect((await handleTriageRequest(over, deps, { DESK_SECRET: SECRET })).status).toBe(413);
    expect(all()).toHaveLength(0);

    const ok = request(streamOf(JSON.stringify(good), 7), {}, { duplex: "half" } as RequestInit);
    expect((await handleTriageRequest(ok, deps, { DESK_SECRET: SECRET })).status).toBe(201);
    expect(all()).toHaveLength(1);
  });
});
