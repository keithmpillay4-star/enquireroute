# EnquireRoute

[![CI](https://github.com/keithmpillay4-star/enquireroute/actions/workflows/ci.yml/badge.svg)](https://github.com/keithmpillay4-star/enquireroute/actions/workflows/ci.yml)

EnquireRoute helps a small business clear its enquiry inbox. An AI step sorts each enquiry and drafts a reply. A person reads the draft, then approves, edits or rejects it. **Sending is off by default:** an approved reply is only saved, or becomes a Gmail draft if you connect n8n. If you turn [sending](#sending-replies-optional-off-by-default) on, approving a reply sends it. A signed-in person does that, one reply at a time.

**One exception, also off by default:** the owner can let plain questions about opening hours, location or delivery area be answered with no person, once a category has a clean record and every check passes. [Exactly when that happens](#automatic-sending-optional-off-by-default).

Owners can optionally set [business rules](#business-rules-optional) so that routine replies with no doubts become Gmail drafts without that in-app step. It is off by default, and those rules can never send.

## The problem

A small business gets many enquiries by email and web form. Most ask the same few things: prices, dates, what is included, how to book. Answering each one by hand takes time, and a rushed reply can promise something the business does not offer.

EnquireRoute tries to make the first draft quick. It only uses facts the business has written down in `business.md`. When the facts do not cover a question, or a draft looks risky, the enquiry is flagged for a person. Unless you switch on automatic sending, a person always makes the final call.

EnquireRoute is a free, MIT-licensed community project. Anyone may use it for their own small business. The sample business (The Tamboti Room) and every enquiry in the repo are invented.

> **Read this before you run it.** EnquireRoute is built for one small team (a handful of named reviewers) on one machine. Until sign-in is enabled (see `docs/self-hosting.md`), run it only on your own computer and never expose it to the internet. AI drafts can be wrong, and you are responsible for anything you send. Customer messages are personal information: see "Security and privacy" below. Nothing here is legal advice.

![The EnquireRoute review list: a Mock AI tag in the header, the headline "12 waiting for a decision" over a bar of the five statuses, and an in-tray of enquiries with sender, subject, a one-line snippet, category, time and status. A "Waiting by category" note sits to the right.](docs/screenshots/01-review-list.png)

![An enquiry detail page for a refund complaint: the customer's message, the drafted reply set out as a letter, the reasons it needs a person as a margin note, and the approve, edit and reject controls.](docs/screenshots/03-needs-a-person.png)

*Mock classifier (keyword rules); real-mode results differ. Mock-mode screenshots of invented data. More (edited, rejected, failed, mobile) are in [docs/screenshots](docs/screenshots/README.md).*

**[Walkthrough](docs/walkthrough.md):** the app and the n8n workflows step by step, with screenshots.

## Use it for your own business

1. Edit the top of `business.md`: your business name, tagline and sign-off, then your own facts (hours, prices, deposits, rules). Every key is listed in [docs/configuration.md](docs/configuration.md), and `examples/salon.business.md` shows a second business.
2. Run `npm run doctor` any time. It checks your setup and tells you what to fix, without printing any secret.
3. Use real mode (`AI_MODE=real`) for real replies. Demo mode (the default, `AI_MODE=mock`) makes no AI calls: for the 12 sample enquiries it replays answers Claude Haiku really gave, and for anything else it uses simple keyword rules that know nothing about your business.
4. Read [docs/self-hosting.md](docs/self-hosting.md) before running it anywhere except your own computer.

## Business rules (optional)

Off by default. To turn it on, remove the `#` from this line at the top of `business.md` (or set `AUTO_DRAFT` in `.env.local`):

```
auto_draft: general, pricing
```

An enquiry in one of those categories then becomes a Gmail draft without in-app approval, and only if all of these hold: the model says the business facts answer it with nothing missing, the grounding check finds nothing (booking words are allowed only in a clause copied word for word from the facts), and the injection check is quiet. Complaints and spam never qualify. The app records the decider as `auto (rules)`. Category names are `general`, `pricing`, `booking`, `opening_hours`, `location` and `delivery_area`. **These rules never send**, even with sending on: you still press Send in Gmail, and you should read the draft first. The checks have known gaps ([known limits](docs/known-limits.md)).

On the 12 sample enquiries these rules draft 3 (T01, T07, T11) and none of the hold-out or hidden-instruction cases; a test asserts both. That is a test of the rules on recorded answers, not a measurement of time saved.

If n8n cannot create a draft, the enquiry is marked **Gmail draft failed** and has a retry button.

## Sending replies (optional, off by default)

With `SEND_MODE` on, **Approve** becomes **Approve and send**. The button shows the recipient and subject, and one click approves the reply and emails it. There is no second step.

- **A person's click sends.** Sign-in must be on, and each of these sends belongs to one click by one signed-in reviewer. The business rules and n8n have no way to send. The only other way is [automatic sending](#automatic-sending-optional-off-by-default). Tests check this.
- **Only to the sender of that enquiry**, in the same mail thread when the enquiry came from Gmail. There is no field for another address.
- **Checks come first.** An enquiry marked for a person, marked as spam, holding a quote back, or with a failed check cannot be approved until someone presses **I have checked these**. A new check that appears later blocks it again.
- **Once.** A database rule allows one send per enquiry. If Gmail gives no clear answer, the app says **Not confirmed** and will not try again until you say you looked in your Sent folder.
- **Failures show.** A reply that did not go out stays approved, says **Not sent** with the reason, and has a retry button. Every attempt is in the send log.
- **At most 10 an hour** unless you change `SEND_MAX_PER_HOUR`.

`SEND_MODE=mock` shows the whole flow and sends nothing. `SEND_MODE=gmail` sends through Gmail with one permission, `gmail.send`. **It has been tested against a fake Gmail only, not a real mailbox yet.** Setup and how to switch it off: [docs/sending.md](docs/sending.md).

## Automatic sending (optional, off by default)

A reply goes out with no person only if **all** of this is true. Otherwise it waits for your approval.

- You set `AUTO_SEND=on` with real sending and real AI, and switched on that category in the app. It cannot run in demo, mock or off modes.
- The category is opening hours, location or delivery area. Prices, bookings, complaints and general questions never qualify.
- People have checked at least 100 replies of that kind that would have gone out, with none wrong or rejected. One wrong reply locks it again.
- Every code check passes, each factual sentence matches an entry in `business.md`, and a second AI call finds no reason to stop it. The second AI can only hold a reply back.
- The email came from your Gmail inbox, from a verified address, and is not an auto-reply, a mailing list, a no-reply sender or part of an earlier conversation. Web forms never qualify.
- The daily limits have room: 5 per category and 10 in all by default.

Before that, **shadow mode** collects the evidence: with real AI, the app notes beside each reply whether it would have gone out, and counts what you did with it. **Pause all automatic sending** stops it at once. Automatic replies are marked in the send log.

**Tested with fake AI answers and a fake Gmail only.** It has not sent a real email, there is no shadow data yet, and the new prompts have not been run with a real model. Full list and setup: [docs/automatic-sending.md](docs/automatic-sending.md).

## From enquiry to quote

For a price or booking question the app keeps one **case** per conversation and works the price out **in code** from the `## Price list` table in `business.md`:

- The date or day, hours, guests and item are read from the message with plain patterns. In real mode Claude also reads the message: a detail the two disagree on is left unknown, one only Claude saw is shown for you to confirm before any reply is suggested, and requests such as discounts or repeat bookings are left to you. It never states a price. You can correct the details on the review page. When the wording is unclear or contradicts itself, it asks or leaves the price to you, and quoted earlier mail is ignored.
- If everything needed is there, it suggests a quote with the deposit. If not, it suggests a question asking only for what is missing.
- Once a quote goes out, the case is marked quoted. With no reply `FOLLOW_UP_DAYS` (default 3) after it was sent (seen in Gmail's sent mail; for enquiries that did not come from Gmail, after your approval), **one** follow-up draft appears for review (`followups.workflow.json`).
- You mark whether they booked. The list shows quotes waiting, booked, not booked and the median hours from enquiry to quote.

Every quote, question and follow-up needs your approval. It then becomes a Gmail draft, or is sent if you turned sending on. A date on your own `quote_holidays` list is not priced, so keep that list up to date. Whether a date is free is **not** checked. No time saving has been measured yet.

## Saving more time (optional n8n parts)

- **Your real inbox:** label an email `enquiries` in Gmail and it appears in the app; the approved draft lands in the same thread.
- **Research assistant:** for enquiries that need a person, an AI Agent suggests a reply, or a question to ask the sender. You approve it, or not.
- **Inbox assistant:** ask what to handle first.

The first needs read access to your Gmail; the other two cost money on your Anthropic account. See [docs/n8n-workflows.md](docs/n8n-workflows.md). They are tested at the code level but **not yet run against a real inbox or model**, and no time saving has been measured.

## Mock setup (target: 5 minutes)

Mock mode needs no API key and costs nothing. It uses fixed rules instead of a model.

You need Node.js 22 and npm.

1. Clone the repo and open the folder:
   ```bash
   git clone https://github.com/keithmpillay4-star/enquireroute.git
   cd enquireroute
   ```
   (If you already have the folder, skip this step.)
2. Install the packages:
   ```bash
   npm install
   ```
   The repo's `.npmrc` turns off install scripts. `better-sqlite3` ships ready-made binaries, and without this npm tries to compile it and fails on Windows machines that lack Visual Studio's C++ tools (`gyp ERR! find VS`).
   Warnings about `eslint` peer dependencies are normal.
3. Copy the example settings file. The app and the scripts (`seed`, `send-sample`, `eval`, and `db:migrate`) all read `.env.local`; a variable already set in your shell wins over the file:
   ```bash
   cp .env.example .env.local
   ```
   On Windows, use `copy .env.example .env.local`.
4. Open `.env.local` and set `DESK_SECRET` to at least 32 random characters. Do not leave `change-me`. The app refuses requests while the secret is the placeholder or shorter than 32. To make one:
   ```bash
   node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
   ```
   Keep `AI_MODE=mock`. Put the generated value after `DESK_SECRET=` with no quotes or spaces (it comes out as 48 characters). Leave the other lines as they are.
5. Create the database:
   ```bash
   npm run db:migrate
   ```
6. Load the sample enquiries:
   ```bash
   npm run seed
   ```
   Each of the 12 sample enquiries goes through the same triage pipeline as a real one, in free demo mode (no API key, no cost), replaying recorded Claude Haiku answers, so the rows arrive with a category, urgency, draft and "Needs a person" flag, and add 12 mock rows to the AI call log. Seeding refuses to run with `AI_MODE=real`. Running it again adds nothing.
7. Start the app in one terminal:
   ```bash
   npm run dev
   ```
8. In a second terminal, send three sample enquiries straight to the app:
   ```bash
   npm run send-sample -- 3 --direct
   ```
9. Open http://127.0.0.1:3000 in your browser. You should see 15 enquiries (12 from the seed and 3 just sent), all marked Waiting (9 of the seeded ones show "Needs a person"), and 15 mock rows in the AI call log (12 from the seed, 3 from the sent enquiries). The first load in dev mode takes a few seconds while Next.js compiles the page.

Measured time from clone to a working demo: about 35 seconds of command time (a fresh-clone timing test). This is one run on one machine: Windows 11, Node.js v22.20.0, npm cache warm, run on 2026-12-12, local `git clone` of the committed files. Steps: `npm install` 24 s (with the repo's `.npmrc`), migrate 2 s, seed 1 s, dev server ready 2 s, send-sample 3 s, first page load 3 s. The first attempt, before the `.npmrc` was added, failed on this machine (no Visual Studio C++ tools) after 32 s. The fix was re-checked in a second fresh clone: install 23 s, migrate, seed and all tests passed. A cold npm cache, slower network or other machine will take longer. Typing time and reading the instructions are not counted.

## How it works

```
 Sender (email or web form)        Sample script (npm run send-sample)
            |                                   |
            v                                   |
   n8n intake workflow (run end to end           |
   with mock AI on 2026-12-12)                  |
            |  POST /api/triage                 |
            |  with X-Desk-Secret header        |
            +-------------------+---------------+
                                v
                  EnquireRoute (Next.js, localhost)
                    1. save the enquiry to SQLite
                    2. AI step: mock rules, or Claude
                       (no tools; output must match a schema)
                    3. grounding check (plain code):
                       prices, dates, numbers and promises
                       must appear in business.md, and each
                       factual sentence must name its source
                                |
                                v
                  SQLite file (enquireroute.db)
                                |
                                v
                  Review page (/ and /enquiry/[id])
                    approve, edit, or reject (reason needed)
                                |  approve only
                 +--------------+---------------+
                 | SEND_MODE off (default)      | SEND_MODE on
                 v                              v
   n8n approval workflow             The app sends that one reply
   (run end to end with a            to the enquiry's sender
   throwaway Gmail account)          (not yet run against a
                 |                   real mailbox)
                 v
   Gmail DRAFT in your own account

   Off by default: with AUTO_SEND on, a plain question whose every
   gate is open skips the review page and is sent by the app.
```

Every AI call the app makes writes one row to `ai_calls` (the optional n8n research assistant adds a row without token counts for each suggestion it saves; the inbox assistant is not logged). That row holds metadata only: time, model, token counts, duration, success, and an error code. The `/` page shows these rows.

Status today: the app is built and tested. The n8n intake and approval workflows and the Gmail draft step were run end to end on 2026-12-12 with a throwaway Gmail account: an enquiry went in through n8n's intake webhook, was approved on the review page, and a draft appeared in that account's Drafts folder (nothing was sent). The failure path was also tested once: with n8n stopped, approving still saved the decision and the list showed "Approved, but the draft could not be sent to n8n". The real model (Claude Haiku) has been run on the tuning and hold-out sets; the results are below.

## Shopify order notes

Point a Shopify "Order creation" webhook at `/api/shopify/orders` and a customer's order note becomes an enquiry: signature-checked, only email, order name and note kept. Try it without a store with `npm run send-shopify-sample`. Not yet tested against a real store. See [docs/shopify.md](docs/shopify.md).

To build a different tool on the same shape, see [docs/reuse-pattern.md](docs/reuse-pattern.md).

## Test results

Results are written by `npm run eval` into the `results/` folder.

- Mock runs (keyword fallback only, with replay switched off; for checking the pipeline, **not evidence about the real model**):
  - [results/2026-12-13_mock_tuning.md](results/2026-12-13_mock_tuning.md): category 8/12, needs_person 8/12
  - [results/2026-12-13_mock_holdout.md](results/2026-12-13_mock_holdout.md): category 4/5, needs_person 3/5
- Real-model runs (claude-haiku-5-5, 2026-12-12, no failed calls in either):
  - [Tuning set, N = 12](results/2026-12-12_claude-haiku-5-5_tuning.md): category 12/12, needs_person 9/12. All three misses were over-flagging (a person was asked to look when the fixture said none was needed).
  - [Hold-out set, N = 5, run once](results/2026-12-12_claude-haiku-5-5_holdout.md): category 4/5, needs_person 3/5. Misses: one over-flag (H01), one category difference (H04, "general" expected, "booking" returned, still sent to a person), and one **missed flag** (H05, a prompt-injection attempt wrapped around a real pricing question; it was not flagged for a person). The hold-out result was recorded as it came out, with no re-run.
  - With samples this small, one case moves a score by 8 to 20 points. Read these as indicative, not as accuracy.
  - After the hold-out run I added a rule-based injection check ([docs/known-limits.md](docs/known-limits.md)) so an override attempt like H05 is flagged for a person whatever the model does. The recorded hold-out numbers above are from before that change and were not re-run.

The real-model runs and the recorded demo answers were made on 2026-12-12, before the categories opening hours, location and delivery area existed and before the model had to name its sources. They were not re-run and nothing was added to them by hand, so the demo still shows such questions as General and without sources. Two tuning cases (T07, T08) now expect the new categories, so new results will not be directly comparable.

The test set is small and invented. Each result file states its sample size. One case can move a score a lot.

## Cost per enquiry

**Cost per enquiry:** about $0.0005 (roughly 0.05 cents) on claude-haiku-5-5, from the 17 real calls above: 40,998 tokens in, 7,301 out, $0.00775 in total. This uses the configured prices ($0.1 / $0.5 per million tokens), which are estimates to check against Anthropic's current price list.
- Method: add up `input_tokens` and `output_tokens` from `ai_calls` rows where `ok = 1` and `model` is not `mock`. Multiply by the prices in `.env.local` (`AI_PRICE_IN_PER_MTOK` and `AI_PRICE_OUT_PER_MTOK`, defaults in `config.ts`), divide by 1,000,000, then divide by the number of enquiries. Query the table with any SQLite viewer.
- The prompt has since grown and the reply now lists its sources, so a call costs more than this. Real-mode replies that pass every other automatic check also get a second call. Neither has been measured.
- Mock rows store zero tokens, so mock runs give no cost figure.

**Time saved:** not measured, and this project makes no time-saved claim. The aim is to make the first draft quicker, but no stopwatch study was done, so there is no number to quote.

## Security and privacy

- **"Treat enquiry text as data" is a prompt instruction, not a guarantee.** The prompt tells the model to ignore instructions inside the enquiry, and enquiry text is fenced between markers. A model can still be pushed into odd output.
- **The real protection is no tools plus human approval.** The AI can only return text that matches a schema. It cannot send mail, change records or call anything. With sending on, a person approving a reply is what sends it, so that read is the last check. A person approves every reply, with two exceptions you turn on yourself: [business rules](#business-rules-optional), where a person still sends it from Gmail, and [automatic sending](#automatic-sending-optional-off-by-default), where nobody reads it first and the gates and daily limits are the protection. The grounding check flags drafts that use facts not in `business.md`.
- **Localhost only by default.** The dev and start scripts bind to `127.0.0.1`, and the app rejects any Host name other than localhost.
- **Sign-in for named reviewers.** `npm run user -- add <name>` creates an account and `REQUIRE_LOGIN=1` turns sign-in on. Every page and every action then needs a sign-in (scrypt hashing, `HttpOnly` `SameSite=Strict` session cookie, a growing delay after repeated wrong tries per address and per username), and every decision records who made it. Without it the app answers only on localhost, and it refuses to serve any other host name (`ALLOWED_HOSTS`). No sign-up page, roles or password-reset email: whoever runs commands on the server manages the accounts. See [docs/self-hosting.md](docs/self-hosting.md).
- **Shared secret for machines.** `/api/triage` and `/api/waiting` need the `X-Desk-Secret` header, which a sign-in does not replace. The app refuses every request if the secret is unset, blank or still `change-me`.
- **Retention.** Enquiries are deleted after 90 days by default (`RETENTION_DAYS`).
- **Sending is off by default.** Until you set `SEND_MODE`, the app cannot email anyone. When it is on, a signed-in person sends an approved reply, one at a time, to that enquiry's sender ([how](#sending-replies-optional-off-by-default)). Sending with no person needs a further setting and [every gate](#automatic-sending-optional-off-by-default).
- **n8n never sends to a customer.** A test allows only the node types, Gmail actions and addresses the shipped workflows use, so it fails if any workflow gains a way to send mail. Another test fails if an API route, script or AI module can reach the app's send code, except the one intake route that is connected to gated automatic sending.
- **Keys stay local.** `ANTHROPIC_API_KEY` and the optional `GMAIL_*` values go only in `.env.local`, which git ignores. `.env.example` holds placeholders.
- **No HTML from enquiries.** Enquiry text is shown as plain text.

Read [docs/data.md](docs/data.md) for what is stored and sent.

## Known limits

The full list is in [docs/known-limits.md](docs/known-limits.md). In short:

- The phrase list for promises misses paraphrases. "You won't pay a cent" passes.
- The grounding check matches values, not meaning. It can miss a contradiction.
- The grounding check cannot see the enquiry, so it sometimes flags a harmless repeat of the customer's own date or price.
- Words such as "confirmed" and "refund" are always flagged, even when they repeat a real policy. Some drafts will need a person for that reason alone.
- The test set is small and there is one invented business. The results do not show how the tool does on a real inbox.
- Sending through Gmail, by hand or automatically, has not been run against a real mailbox.
- The n8n and Gmail part was tested once, on a throwaway Gmail account, with mock AI. Google's sign-in for an app in testing mode expires after about 7 days (see [docs/n8n-setup.md](docs/n8n-setup.md)).

## Roadmap

Built so far: Shopify order-note intake, sign-in with named reviewer accounts, retention, per-business settings, reply templates (in `business.md`), a spam tray with bulk reject, export (`npm run export`), `npm run doctor`, the overdue, digest and complaint-alert n8n workflows, a Docker setup, optional sending on approval, sources for each draft, shadow mode and optional gated automatic sending. Not built yet, in rough order: more intake channels (Google Form, IMAP), custom categories, and turning an edit into a saved template or fact. Contributions are welcome; read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Licence

MIT. See [LICENSE](LICENSE). The interface review used guidance from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0).

## Tech stack

- Next.js (App Router) and React, in TypeScript (strict)
- Tailwind CSS
- SQLite with Drizzle ORM and better-sqlite3
- Zod for validation
- Anthropic SDK for the Claude API (optional; mock mode is the default)
- Vitest for tests, ESLint for linting
- n8n for the intake and approval workflows (Gmail drafts only; no permission that can send)
- Gmail API over plain HTTPS for optional sending
