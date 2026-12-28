# Changelog

All notable changes are listed here. The format follows Keep a Changelog.

## Unreleased

### Added

- **Optional sending.** With `SEND_MODE=gmail`, approving a reply emails it to that enquiry's sender, in the same thread where possible. It is off by default, and with it off approving works as before. Needs sign-in. See `docs/sending.md`. Tested against a fake Gmail only, not a real mailbox yet.
- `SEND_MODE=mock`, which goes through the same steps and sends nothing.
- With sending on, a flagged enquiry cannot be approved until a person clears the checks.
- A send log, a "Not sent" state with a retry, a "Not confirmed" state that never retries by itself, and an hourly cap (`SEND_MAX_PER_HOUR`, default 10).
- `npm run doctor` reports whether sending is on.

### Changed

- **The promise.** It was "nothing is ever sent to a customer". It is now "nothing is sent unless you turn sending on and a signed-in person approves that reply". The AI, the `auto_draft` rules, webhooks and n8n still cannot send.
- **The n8n guard test is stricter, not looser.** The old checks stay. A new one covers every workflow file with an allow list of node types, Gmail actions and addresses, so a workflow that could send still fails. `lib/send/boundary.test.ts` is new and fails if an API route, script or AI module can reach the send code.
- `gmail-intake.workflow.json` also passes on each email's Message-ID. Import it again if you use it and want sending.

### Upgrade

- Run `npm run db:migrate` (adds the `sends` table and four columns to `enquiries`).

## 0.1.0

First public release.
