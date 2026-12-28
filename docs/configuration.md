# Configuration

Two places: environment variables (in `.env.local`, copied from `.env.example`) and the top of `business.md`.

## Environment variables

| Variable | Default | What it does |
|---|---|---|
| `AI_MODE` | `mock` | `mock` (demo mode) is free: recorded answers for the samples, simple keyword rules otherwise. `real` calls Claude and costs money. |
| `ANTHROPIC_API_KEY` | none | Needed for `real`. Never commit it. |
| `AI_MODEL` | `claude-haiku-5-5` | Model used in real mode. |
| `AI_PRICE_IN_PER_MTOK`, `AI_PRICE_OUT_PER_MTOK` | `0.1`, `0.5` | Price per million tokens, used for the cost estimate only. Check your provider's current prices. |
| `DESK_SECRET` | none (required) | Shared secret for `/api/triage` and `/api/waiting` and for n8n. At least 32 characters, not `change-me`. |
| `DB_PATH` | `./enquireroute.db` | SQLite file. |
| `BUSINESS_FILE` | `./business.md` | The business facts and profile. |
| `N8N_RESEARCH_URL` | unset | Turns on the research assistant for enquiries that need a person. Costs money per enquiry. See docs/n8n-workflows.md. |
| `FOLLOW_UP_DAYS` | `3` | Days without a reply before one follow-up is drafted. |
| `AUTO_DRAFT` | unset | Categories that skip in-app approval, e.g. `general,pricing`. Overrides `auto_draft` in business.md. See the README. |
| `N8N_APPROVAL_URL` | unset | When set, approving a reply tells n8n to make a Gmail draft. With `SEND_MODE` on, only replies approved by your `auto_draft` rules do. |
| `SEND_MODE` | `off` | `off`: approving never sends. `mock`: approving goes through the send steps and records a test send, but no email leaves. `gmail`: approving emails the reply. Both `mock` and `gmail` need sign-in (`REQUIRE_LOGIN=1`), and `gmail` also needs `AI_MODE=real`. Any other value, or a missing setting, means off, with a warning on the page. See [sending.md](sending.md). |
| `SEND_MAX_PER_HOUR` | `10` | Most sends in any 60 minutes, for the whole app. 1 to 100. |
| `AUTO_SEND` | `off` | `on` allows [automatic sending](automatic-sending.md) for categories you then switch on in the app, once they are unlocked. Needs `SEND_MODE=gmail`. Any other value means off, with a warning. |
| `AUTO_SEND_MIN_SAMPLE` | `100` | Checked replies with none wrong before a category unlocks. 30 or more. |
| `AUTO_SEND_MAX_PER_DAY` | `10` | Most automatic replies in any 24 hours. 1 to 50. |
| `AUTO_SEND_MAX_PER_CATEGORY_PER_DAY` | `5` | The same, for each category. 1 to 50. |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` | none | Needed for `SEND_MODE=gmail`. The token may hold the `gmail.send` permission only. Never commit them. |
| `N8N_INTAKE_URL` | local n8n | Where `npm run send-sample` posts. |
| `AI_MAX_TOKENS` | 2048 | Output limit per enquiry. Too low and long replies are cut off and marked failed. |
| `SHOPIFY_WEBHOOK_SECRET` | unset | Turns on `/api/shopify/orders` and checks its signatures. See [shopify.md](shopify.md). |
| `REQUIRE_LOGIN` | unset | `1` turns sign-in on. Accounts come from `npm run user -- add <name>`. |
| `OWNER_PASSWORD_HASH` | unset | Older single password from `npm run set-password`; signs in as `owner` and also turns sign-in on. |
| `ALLOWED_HOSTS` | none | Extra Host names. The app refuses to serve them without a password. |
| `COOKIE_SECURE` | unset | `1` when served over HTTPS (secure cookie, `__Host-` prefix). |
| `TRUST_PROXY` | unset | `1` only behind your own reverse proxy, so failed sign-ins are counted per visitor. |
| `RETENTION_DAYS` | `90` | Days to keep an enquiry. `0` or `off` keeps everything. |
| `REPLY_TARGET_HOURS` | `24` | After this long, a waiting enquiry counts as overdue. |
| `PUBLIC_DEMO_PASSCODE` | unset | A single shared passcode for a throwaway hosted demo. Not for real data. |

## The top of business.md

A small block of `key: value` lines between two `---` lines, before the facts:

```
---
name: The Tamboti Room
tagline: Venue hire, Pretoria
sign_off: Kind regards, The Tamboti Room team
item_words: hall, courtyard, hour, deposit, fee
unlisted_price_words: sunday, public holiday
always_flag: guarantee, allergy
---
```

| Key | What it does |
|---|---|
| `name` | Shown in the header and on the letter. |
| `tagline` | Shown under the name on the letter. Optional. |
| `sign_off` | Used by the mock replies. The real model writes its own, and the source check accepts these words as a closing. |
| `item_words` | Words for the things you sell. A price in a draft must share one with a line of your facts holding that price. A short, accurate list makes the check better. |
| `unlisted_price_words` | Any price near these words is flagged, because your facts list none (for example a day you do not price). Optional. |
| `always_flag` | Extra words that always send a draft to a person, on top of the built-in list. Whole-word match, so list each form. Optional. |

Everything after the second `---` is your facts: opening hours, prices, deposits, rules. The AI may only use those facts, and the grounding check flags any price, date or promise that is not in them. See `examples/salon.business.md` for a second, non-venue example, and `docs/known-limits.md` for what the check does not catch.

## Quotes

Quotes are worked out in code from a table under a `## Price list` heading in your facts:

```
## Price list
| Item | Days | Hours | Price |
|---|---|---|---|
| Main hall | Monday to Thursday | 4 | R1,200 |
| Main hall | Friday or Saturday | 4 | R2,400 |
| Extra hour | | 1 | R250 |
```

Only `Item` and `Price` are required. A row without `Hours` is a fixed price, and a row without `Days` applies every day. `Extra hour` is added to a shorter booking. A price such as "from R650" is not exact, so it is never quoted.

These optional keys go in the top block of `business.md`:

| Key | Example | What it does |
|---|---|---|
| `quote_earliest_start` | `08:00` | An earlier start is not priced. |
| `quote_latest_end` | `23:00` | A booking ending later is not priced. |
| `quote_deposit_percent` | `30` | Deposit shown in the suggested quote. |
| `quote_capacity` | `main hall 120, garden courtyard 60` | More guests than this is not priced. |
| `quote_holidays` | `01-01, 12-25, 2027-03-26` | Dates not priced from day rates. `MM-DD` repeats each year. |
| `quote_hold_words` | `catering, dj, decor` | Things not on your price list: a message mentioning one is left for you to price. |
| `quote_note` | `VAT included` | Added after the price. |

## Reply templates

Add a heading called `Reply templates` to `business.md` (any level from `#` to `###`), with your standard replies under it. See `examples/salon.business.md`.

- When the heading is present, the prompt tells the model to base a draft on a matching template and change only what the sender asked about.
- Template text is part of `business.md`, so the grounding check treats it as a known fact: a price in a template is accepted, and a price that is in neither your facts nor your templates is still flagged.
- Results in `results/` were produced without templates, and before each draft had to name its sources.
- An **exact reply** is a template the app uses word for word: see [automatic sending](automatic-sending.md#exact-replies).
- Limit: the model may still merge or reword a template. A person still approves these replies, and the check can only compare values and wording, not meaning.
