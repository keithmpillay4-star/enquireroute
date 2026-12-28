# Shopify order notes as enquiries

A customer types a note on an order ("can you deliver on Friday?"). This turns that note into an enquiry: sorted, drafted, and waiting for a person. Nothing is sent to the customer by itself, and shop notes never qualify for automatic sending; an approved reply becomes a Gmail draft, or is sent if you turned [sending](sending.md) on, like any other.

**Status: tested with signed sample requests on a local build. Not yet tested against a real Shopify store.**

## Try it locally (no store needed)

1. Put `SHOPIFY_WEBHOOK_SECRET=` followed by any 16 or more characters in `.env.local`, and start the app.
2. Run `npm run send-shopify-sample`. It signs `examples/shopify-order.json` the way Shopify does and posts it.
3. The enquiry appears on the list. Run it again: the repeat is ignored.

## Connect a store

Shopify needs a public **HTTPS** address, so first set the app up as in [self-hosting.md](self-hosting.md) (sign-in on, `ALLOWED_HOSTS`, `COOKIE_SECURE=1`). If you can, let your reverse proxy expose only `/api/shopify/orders` to the internet and keep the review pages private.

1. In Shopify admin open **Settings**, then **Notifications**, then **Webhooks**, and create a webhook: event **Order creation**, format **JSON**, URL `https://your-host/api/shopify/orders`.
2. The same page shows the key your webhooks are signed with. Put it in `.env.local` as `SHOPIFY_WEBHOOK_SECRET` yourself, and restart. Never commit it.
3. Your theme needs a cart note field (many have one). Place a test order with a note.

## What it does with an order

- **Checks the signature first** (HMAC-SHA256 of the raw body, compared in constant time). A wrong or missing signature gets 401 and nothing is read.
- **Keeps three things:** the customer's email, the order name and the note. Names, addresses, phone numbers and line items are discarded.
- **Ignores** (answers 200, stores nothing): orders without a note, without one plain email address, other event types, and a repeat of the same note on the same order.
- **Answers quickly:** the enquiry is saved, Shopify gets its answer, and the AI step runs afterwards.
- **Limits:** bodies up to 512 KB; the note is cut at 10,000 characters.

## Limits

- Only order notes. Shopify's contact form is emailed to you and has no webhook.
- Editing a note on an existing order does not send `orders/create` again.
- If your plan or app type hides customer data from webhooks, orders arrive without an email and are ignored. Check with a test order.
- There is no rate limit; Shopify is the only caller that can produce a valid signature.
