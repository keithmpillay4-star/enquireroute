# Screenshots

Real captures of the production build in demo mode (`AI_MODE=mock`, no AI calls) on invented data, taken 2026-12-13. The drafts are answers Claude Haiku really gave for the sample enquiries, replayed (`ai/recorded.json`). Nothing is edited or mocked up. Desktop shots are 1440x900 and mobile shots are 390x844, both at device scale factor 2. Full-page shots are taller than the viewport. The interface is always light, so there is one set.

| Name | Shows |
|---|---|
| `01-review-list` | Top of the review page: the headline sentence, the status bar and legend, the spam bar, the in-tray, and the "Waiting by category" note |
| `02-review-list-full` | The whole review page, all 12 enquiries, then the collapsed AI call log and data controls |
| `03-needs-a-person` | Refund complaint: the checks as a margin note beside the letter, the draft as a letter on paper, the decision card |
| `04-clean-draft` | "Saturday opening times": a draft that passed the check (no margin note), before a decision |
| `05-decided` | An approved enquiry: the letter and the result record |
| `06-edited` | An edited reply: the owner's added sentence is in the letter, with the original draft kept in a collapsed section |
| `07-rejected` | A rejected enquiry: the draft faded, and the reason in the record |
| `08-decision-open` | The decision card with Edit and Reject both opened |
| `09-ai-calls-log` | The AI call log opened: the summary line, then exactly six rows with its "Showing 6 of 12 calls. Scroll for more." caption |
| `10-delete-all-expanded` | The bottom of the page with the data controls opened |
| `11-mobile-list` | Full review page at phone width |
| `12-mobile-detail` | Detail page at phone width (top of page) |
| `13-failed-state` | AI call failed (no API key): the app recorded it and carried on. Failed status, the margin note with "Reason: No API key" and the next step, a dashed "No draft was produced" panel instead of a letter |
| `14-failed-log` | The review page of the same database with the AI call log opened: newest row "Failed: No API key" (model and token columns show `-`) |
| `15-quote-suggested` | Friday, 6 hours: a suggested quote with the price breakdown (taken 2026-12-14, three invented enquiries, keyword rules) |
| `16-quote-asks` | No date or hours: a suggested question instead of a price (same run) |
| `17-quote-held` | Catering asked for: no price, with the reason (same run) |

## How the data was produced

- A fresh scratch database outside the repo (never `enquireroute.db`), filled with `npm run seed`: the 12 tuning fixtures through the real triage pipeline in demo mode.
- Decisions were made in a browser through the real forms: 3 approved ("Main hall price", "Courtyard rate?", "Do you supply tables and a sound system?"), 1 edited then approved ("Wedding reception", one sentence added), 1 rejected with a reason ("Late night Saturday rate"). The rest are waiting. The review times are what the app measured. The enquiries were seeded together, so their times are close.
- `13` and `14` come from an older scratch database with one enquiry sent with `AI_MODE=real` and no API key, which really fails with `no_key`. The pages were then viewed in demo mode, because real mode without a key makes the pages throw, so the header tag says demo mode although the failure happened in real mode. The other rows in that database are from an earlier run, so its call count differs from the other shots.

## Things to know when reading the shots

- These are one recorded run of the model on invented data. A new run can word replies differently or flag different things.
- Some "Needs a person" flags are cautious: the model's wording "held" or "available" is enough to trigger one (see the real-model results in `results/`).
- Token counts are 0 and the estimated cost is $0.0000, because demo mode makes no AI calls.
- Sign-in is off in these shots.
- No Gmail draft is shown: n8n was not connected.

## Reproduce

Run with a temp database. `N8N_APPROVAL_URL` is set empty so an approval cannot reach a real n8n.

```bash
export DB_PATH=C:/path/to/scratch/desk.db AI_MODE=mock N8N_APPROVAL_URL=
npm run build && npm run db:migrate && npm run seed
npx next start -H 127.0.0.1 -p 3457 &
# then Playwright (Chromium, colorScheme light, deviceScaleFactor 2): make the decisions through
# the forms, then page.screenshot() each state
```
