## What and why

## How I tested it

- [ ] `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` pass
- [ ] No real customer data, secrets or databases in this change
- [ ] Nothing here can send email to a customer except a signed-in person approving that reply or the gated automatic path (`lib/send/auto.ts`), no gate there is loosened, and no test sends real email
