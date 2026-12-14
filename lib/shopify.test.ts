import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb, type Db } from "../db/client";
import { listEnquiries } from "../db/queries";
import { handleShopifyOrder, MAX_SHOPIFY_BYTES, signatureMatches } from "./shopify";

const SECRET = "test-shopify-secret-0123456789";
const businessMd = readFileSync(join(__dirname, "..", "business.md"), "utf8");
const example = readFileSync(join(__dirname, "..", "examples", "shopify-order.json"), "utf8");

let dir: string;
let db: Db;
let close: () => void;
let pending: Promise<unknown>[];
beforeEach(() => {
  vi.stubEnv("AI_MODE", "mock");
  dir = mkdtempSync(join(tmpdir(), "enquireroute-shopify-"));
  const o = openDb(join(dir, "t.db"));
  db = o.db;
  close = () => o.sqlite.close();
  migrate(db, { migrationsFolder: join(__dirname, "..", "drizzle") });
  pending = [];
});
afterEach(async () => {
  await Promise.all(pending);
  close();
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const sign = (body: string, secret = SECRET) => createHmac("sha256", secret).update(body).digest("base64");
function send(body: string, headers: Record<string, string> = {}, env: Record<string, string> = { SHOPIFY_WEBHOOK_SECRET: SECRET }) {
  const request = new Request("http://127.0.0.1/api/shopify/orders", {
    method: "POST",
    headers: { "x-shopify-topic": "orders/create", "x-shopify-hmac-sha256": sign(body), ...headers },
    body,
  });
  return handleShopifyOrder(request, () => ({ db, businessMd }), (w) => pending.push(w), env);
}
const order = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ name: "#1001", email: "buyer@example.com", note: "Can you deliver on Friday?", ...over });

describe("signature", () => {
  it("accepts only the exact HMAC of the exact bytes", () => {
    const b = Buffer.from("{}");
    expect(signatureMatches(b, sign("{}"), SECRET)).toBe(true);
    for (const bad of [null, "", "AAAA", sign("{ }"), sign("{}", "another-secret-0123456789")]) {
      expect(signatureMatches(b, bad, SECRET), String(bad)).toBe(false);
    }
  });
});

describe("Shopify order intake", () => {
  it("is switched off without a secret", async () => {
    for (const env of [{}, { SHOPIFY_WEBHOOK_SECRET: "short" }] as Record<string, string>[]) {
      expect((await send(order(), {}, env)).status).toBe(404);
    }
    expect(listEnquiries(db)).toHaveLength(0);
  });
  it("refuses an unsigned or wrongly signed request and stores nothing", async () => {
    expect((await send(order(), { "x-shopify-hmac-sha256": "" })).status).toBe(401);
    expect((await send(order(), { "x-shopify-hmac-sha256": sign("something else") })).status).toBe(401);
    expect(listEnquiries(db)).toHaveLength(0);
  });
  it("stores the note before answering, keeping only email, order name and note", async () => {
    const res = await send(example);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "received" });
    const [row] = listEnquiries(db); // already there, before the deferred AI step is awaited
    expect(row).toMatchObject({ sender: "shopper.sample@example.com", subject: "Shopify order #1042: note from customer" });
    await Promise.all(pending);
    const stored = JSON.stringify(listEnquiries(db));
    for (const dropped of ["Protea Street", "0821234567", "Scented candle"]) expect(stored).not.toContain(dropped);
    expect(listEnquiries(db)[0]).toMatchObject({ status: "waiting", needsPerson: true });
  });
  it("ignores a repeat delivery of the same order note", async () => {
    await send(order());
    const again = await send(order());
    expect(await again.json()).toMatchObject({ status: "ignored", why: "already received" });
    expect(listEnquiries(db)).toHaveLength(1);
  });
  it.each([
    ["no note", order({ note: "  " }), {}],
    ["no email", order({ email: null }), {}],
    ["two addresses", order({ email: "a@example.com, b@example.com" }), {}],
    ["other topic", order(), { "x-shopify-topic": "orders/updated" }],
    ["not JSON", "hello", {}],
  ])("answers 200 and stores nothing for %s", async (_name, body, headers) => {
    const res = await send(body as string, headers as Record<string, string>);
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("ignored");
    expect(listEnquiries(db)).toHaveLength(0);
  });
  it("uses the customer email when the order has none, and strips line breaks from the order name", async () => {
    await send(order({ email: "", customer: { email: "c@example.com" }, name: "#1\r\nBcc: x" }));
    const [row] = listEnquiries(db);
    expect(row?.sender).toBe("c@example.com");
    expect(row?.subject).not.toMatch(/[\r\n]/);
  });
  it("refuses an oversized body", async () => {
    expect((await send("x".repeat(MAX_SHOPIFY_BYTES + 1))).status).toBe(413);
  });
});
