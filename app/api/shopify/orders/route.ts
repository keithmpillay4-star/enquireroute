import { after } from "next/server";
import { getDb } from "../../../../db/client";
import { loadBusinessMd } from "../../../../lib/business-facts";
import { handleShopifyOrder } from "../../../../lib/shopify";

// Shopify "Order creation" webhook. See docs/shopify.md and lib/shopify.ts.
export async function POST(request: Request): Promise<Response> {
  return handleShopifyOrder(
    request,
    () => ({ db: getDb(), businessMd: loadBusinessMd() }),
    (work) => after(() => work),
  );
}
