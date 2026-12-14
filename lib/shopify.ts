/**
 * Shopify intake: the note a customer types on an order becomes an enquiry.
 *
 * Point a Shopify "Order creation" webhook (JSON) at /api/shopify/orders. Each request is checked
 * against Shopify's signature (HMAC-SHA256 of the raw body, base64, in X-Shopify-Hmac-SHA256) before
 * anything is read. Off unless SHOPIFY_WEBHOOK_SECRET is set.
 *
 * Data minimisation: an order holds names, addresses and line items. Only the customer's email, the
 * order name and the note are kept. Orders without a note are ignored.
 *
 * Shopify retries slow or failed deliveries, so the enquiry row is saved before we answer, the AI
 * step runs after the answer, and a repeat of the same note on the same order is ignored.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { enquiries } from "../db/schema";
import { MAX_BODY_CHARS } from "./limits";
import { enquiryBodySchema, processEnquiry, type TriageDeps } from "./triage-service";

/** Orders with many lines are large, so this is higher than the plain enquiry limit. */
export const MAX_SHOPIFY_BYTES = 512 * 1024;
export const MIN_SHOPIFY_SECRET_LENGTH = 16;

const orderSchema = z.object({
  name: z.string().max(60).optional(),
  order_number: z.number().int().optional(),
  note: z.string().nullish(),
  email: z.string().nullish(),
  contact_email: z.string().nullish(),
  customer: z.object({ email: z.string().nullish() }).nullish(),
});

export function signatureMatches(rawBody: Buffer, header: string | null, secret: string): boolean {
  if (!header || header.length > 100) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const given = Buffer.from(header, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const json = (status: number, body: unknown) => Response.json(body, { status });

async function readCapped(request: Request, limit: number): Promise<Buffer | null> {
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function alreadyStored(db: Db, sender: string, subject: string, body: string): boolean {
  return Boolean(
    db
      .select({ id: enquiries.id })
      .from(enquiries)
      .where(and(eq(enquiries.sender, sender), eq(enquiries.subject, subject), eq(enquiries.body, body)))
      .get(),
  );
}

export async function handleShopifyOrder(
  request: Request,
  getDeps: () => TriageDeps,
  /** Keeps the AI step running after the response is sent (next/server `after`). */
  defer: (work: Promise<unknown>) => void,
  env: Partial<NodeJS.ProcessEnv> = process.env,
): Promise<Response> {
  const secret = env.SHOPIFY_WEBHOOK_SECRET?.trim() ?? "";
  if (secret.length < MIN_SHOPIFY_SECRET_LENGTH) return json(404, { error: "not found" });

  let raw: Buffer | null;
  try {
    raw = await readCapped(request, MAX_SHOPIFY_BYTES);
  } catch {
    return json(400, { error: "invalid request" });
  }
  if (raw === null) return json(413, { error: "request too large" });
  // Signature first: nothing from an unsigned request is parsed.
  if (!signatureMatches(raw, request.headers.get("x-shopify-hmac-sha256"), secret)) return json(401, { error: "unauthorized" });

  // Anything below is genuinely from Shopify. A 200 "ignored" stops pointless retries.
  const ignored = (why: string) => json(200, { status: "ignored", why });
  if (request.headers.get("x-shopify-topic") !== "orders/create") return ignored("not an orders/create event");

  let order: z.infer<typeof orderSchema>;
  try {
    order = orderSchema.parse(JSON.parse(raw.toString("utf8")));
  } catch {
    return ignored("unreadable order");
  }
  const note = order.note?.trim();
  if (!note) return ignored("order has no note");

  const label = order.name ?? (order.order_number ? `#${order.order_number}` : "");
  const parsed = enquiryBodySchema.safeParse({
    sender: order.email || order.contact_email || order.customer?.email || "",
    subject: `Shopify order ${label}: note from customer`.replace("  ", " ").replace(" :", ":"),
    body: note.slice(0, MAX_BODY_CHARS),
  });
  if (!parsed.success) return ignored("no usable customer email");

  try {
    const deps = getDeps();
    const { sender, subject, body } = parsed.data;
    if (alreadyStored(deps.db, sender, subject, body)) return ignored("already received");
    // processEnquiry saves the row (flagged "needs a person") before its first await, so the
    // enquiry is safe on disk when we answer, even if the AI step is slow or the server stops.
    defer(processEnquiry(deps, parsed.data).catch(() => console.error("shopify intake: processing failed")));
    return json(200, { status: "received" });
  } catch {
    console.error("shopify intake: storage error");
    return json(500, { error: "storage error" }); // Shopify will retry
  }
}
