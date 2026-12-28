# Changelog

All notable changes are listed here. The format follows Keep a Changelog.

## Unreleased

### Added

- **Optional automatic sending, off by default.** With `AUTO_SEND=on`, a plain question about opening hours, location or delivery area can be answered with no person, once that category has at least 100 checked replies with none wrong or rejected, the owner switched it on, and every check passes. Pause-all, daily limits, and a clear mark in the send log. Every gate is listed in `docs/automatic-sending.md`. Tested with fake AI answers and a fake Gmail only.
- **Shadow mode.** With real AI, each reply shows whether it would have gone out with no person and why not. A new **Automatic sending** page counts what people did with them and what error rate that supports.
- **Sources.** The model must name the `business.md` entry behind each factual sentence. Code checks the entry exists and that its prices, numbers, dates, days and times match. A missing or wrong source flags the draft. `business.md` files work unchanged.
- **A second AI check** that can only hold a reply back. It runs in real mode, only on replies that passed every other automatic check.
- **Exact replies:** owner-written replies the app uses word for word.
- Large business files are searched with SQLite full-text search.
- Categories `opening_hours`, `location` and `delivery_area`.

- **Optional sending.** With `SEND_MODE=gmail`, approving a reply emails it to that enquiry's sender, in the same thread where possible. It is off by default, and with it off approving works as before. Needs sign-in. See `docs/sending.md`. Tested against a fake Gmail only, not a real mailbox yet.
- `SEND_MODE=mock`, which goes through the same steps and sends nothing.
- With sending on, a flagged enquiry cannot be approved until a person clears the checks.
- A send log, a "Not sent" state with a retry, a "Not confirmed" state that never retries by itself, and an hourly cap (`SEND_MAX_PER_HOUR`, default 10).
- `npm run doctor` reports whether sending is on.

### Changed

- **The promise.** It was "nothing is ever sent to a customer". It is now "nothing is sent unless you turn sending on and a signed-in person approves that reply, or you also turn on automatic sending and every one of its gates is open". The `auto_draft` rules and n8n still cannot send.
- **The n8n guard test is stricter, not looser.** The old checks stay. A new one covers every workflow file with an allow list of node types, Gmail actions and addresses, so a workflow that could send still fails. `lib/send/boundary.test.ts` is new and fails if an API route, script or AI module can reach the send code. Only the intake route is connected to the gated automatic path.
- `gmail-intake.workflow.json` also passes on each email's Message-ID and the headers that show an automatic or unverified sender. Import it again if you use it and want sending.
- **If you use `auto_draft: general`,** questions about hours, location and delivery are now their own categories in real mode. Add their names if you still want drafts for them.
- The drafting prompt is new and has not been run with a real model. Expect more drafts to be flagged for a missing source. The recorded demo answers and the results in `results/` are from the old prompt and were left as they are.

### Upgrade

- Run `npm run db:migrate` (adds the `sends`, `shadow` and `auto_switches` tables and seven columns to `enquiries`).

## 0.1.0

First public release.
