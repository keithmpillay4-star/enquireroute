/**
 * Send the invented example order to your own app, signed the way Shopify signs it, to check the
 * intake without a Shopify store.
 *
 *   npm run send-shopify-sample                          posts to http://127.0.0.1:3000
 *   npm run send-shopify-sample -- --url http://127.0.0.1:3457
 *
 * Needs SHOPIFY_WEBHOOK_SECRET (any 16+ characters for a local test) in .env.local.
 */
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadEnvLocal } from "../lib/load-env";

async function main() {
  loadEnvLocal();
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET?.trim();
  if (!secret || secret.length < 16) throw new Error("Set SHOPIFY_WEBHOOK_SECRET (16+ characters) in .env.local first.");
  const i = process.argv.indexOf("--url");
  const base = i >= 0 ? String(process.argv[i + 1]) : "http://127.0.0.1:3000";
  const body = readFileSync(join(__dirname, "..", "examples", "shopify-order.json"));
  const res = await fetch(new URL("/api/shopify/orders", base), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-shopify-topic": "orders/create",
      "x-shopify-hmac-sha256": createHmac("sha256", secret).update(body).digest("base64"),
    },
    body,
  });
  console.log(`HTTP ${res.status} ${await res.text()}`);
  if (!res.ok) process.exit(1);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "Could not send the sample order.");
  process.exit(1);
});
