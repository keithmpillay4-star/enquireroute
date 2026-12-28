# Contributing

Thanks for helping. EnquireRoute is a small project with one strict rule: **nothing reaches a customer unless a signed-in person approved that exact reply, or it passed every gate of [automatic sending](docs/automatic-sending.md), which is off by default.** A change may add a gate. It may not remove or loosen one without saying so plainly. Sending is off by default; with it off, approved replies only become Gmail drafts. Changes that break that rule will not be merged.

## Ground rules

- **No real customer data, ever.** Fixtures, screenshots, issues and pull requests must use invented people and businesses. Do not paste real enquiries into an issue.
- **No secrets.** Never commit `.env.local`, API keys, tokens or databases. `.env.example` holds placeholders only.
- **One send path.** Only `lib/send/service.ts` sends, and only the review page's actions call it. Do not call it from an API route, script, rule or AI module (`lib/send/boundary.test.ts` fails if you do), and never add automatic sending.
- **n8n never sends.** Do not add a Gmail send/reply node, an SMTP node, or a credential scope that can send. `n8n/workflows.test.ts` fails if you do.
- **No test sends real email.** Use `mockTransport()` or a fake `fetch`. The test setup blocks calls to Google.
- **Be honest in docs.** New limits go in `docs/known-limits.md`. Do not claim legal compliance.

## Setup

```bash
npm ci
cp .env.example .env.local   # then edit: set DESK_SECRET (32+ characters)
npm run db:migrate
npm run dev
```

The default AI mode is `mock` (recorded answers and keyword rules, free). Real mode needs `ANTHROPIC_API_KEY` and costs a little per enquiry.

## Before you open a pull request

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

Add or update tests for what you change. Keep pull requests small and say what you tested. If you change the prompt or the grounding check, run `npm run eval` on the tuning set and describe the result. The hold-out set is for a single final check, so please do not tune against it.

## Style

TypeScript strict, small files, plain names. Prefer a short explanation of why over a clever trick.
