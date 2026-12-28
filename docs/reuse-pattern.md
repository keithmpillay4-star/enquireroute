# The pattern, for your next tool

EnquireRoute is one instance of a shape that fits many small-business jobs: **something arrives, an AI prepares a response, code checks it, a person decides, and only then does anything leave.** Quote requests, returns, supplier emails and review replies all fit.

## Copy these

| Part | Where | Why |
|---|---|---|
| Save a safe default before calling the AI | `lib/triage-service.ts` (`processEnquiry`) | A crash or timeout leaves a row flagged for a person, never a lost or unflagged one. |
| Rules may only add flags, never remove them | `grounding/check.ts`, `lib/injection-check.ts`, `lib/spam.ts` | A wrong rule costs a minute of review, not a wrong reply. |
| AI client that cannot throw, with metadata-only logging | `ai/client.ts` | Every failure is a value you can show; no customer text in logs. |
| No tools for the model; one send path, behind a person | `ai/client.ts`, `lib/send/`, `lib/send/boundary.test.ts`, `n8n/workflows.test.ts` | The strongest defence against injection, and tests keep it true. |
| Three answers from a send: sent, failed, not confirmed | `lib/send/transport.ts` | A lost answer is not a failure. Treating it as one sends twice. |
| Verify every caller | `lib/desk-secret.ts`, `lib/shopify.ts` | Shared secret or provider signature, constant-time, fail closed. |
| Eval set, `results/` folder, sample size stated | `scripts/eval.ts`, `fixtures/` | You can show what was measured, and the hold-out set stays honest. |
| Demo mode that replays real answers | `ai/replay.ts`, `scripts/record.ts` | A stranger can try it free, and sees what the model really said. |
| `doctor` command and a known-limits page | `lib/doctor.ts`, `docs/known-limits.md` | Fewer support questions, fewer surprises. |

## Change these for each business

- `business.md`: the facts, sign-off and word lists.
- Categories, in `fixtures/schema.ts` and `ai/schema.ts`.
- The fixtures, then run the eval again and record new demo answers.

## Do not copy blindly

- `grounding/check.ts` knows about rand, dates and hire-style items. Take the idea (only allow figures that exist in the facts), not the code.
- The complaint and injection word lists are short and English only.
- SQLite and one process suit one small team. A multi-business service needs a different design: tenant separation, a queue, rate limits.

## Adding another way in

`lib/shopify.ts` is the template: verify the caller, cap the size, keep only the fields you need, turn them into `{ sender, subject, body }`, ignore repeats, and call `processEnquiry`. Everything after that is shared.
