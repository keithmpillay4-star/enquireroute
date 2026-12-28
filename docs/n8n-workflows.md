# n8n workflows

EnquireRoute ships nine importable n8n workflows in `n8n/`. The promise they all keep:

> **No workflow ever sends to a customer, and no shipped workflow holds a credential that can send email.**

The app itself can send a reply when a signed-in person approves it, if its owner turned that on ([sending](sending.md)). It can also answer some plain questions with no person if the owner turned on [automatic sending](automatic-sending.md). Both happen in the app, never in n8n. With it on, a reply a person approves is sent and the approval workflow is not called for it; replies approved by your `auto_draft` rules still become drafts through it.

A test (`n8n/workflows.test.ts`) fails if any workflow gains a Gmail send or reply, an SMTP, mail or IMAP node, a node type or address the shipped workflows do not use, a credentials block, or a literal secret. Owner notices go to a channel that cannot reach customers, and carry **counts only, never customer text**.

| Workflow | Trigger | What it does | Needs |
|---|---|---|---|
| `intake.workflow.json` | Webhook `enquiry-intake` | Passes an incoming enquiry to the app for sorting. | `DESK_SECRET` |
| `approval.workflow.json` | Webhook `enquiry-approved` | Creates a Gmail **draft** from an approved reply. | `DESK_SECRET`, Gmail credential with `gmail.drafts.create` (add `gmail.readonly` to draft inside the same mail thread) |
| `gmail-intake.workflow.json` | Every 2 minutes: Gmail label `enquiries`, last 7 days | Your real inbox: each labelled email is passed to the app once. It does not mark, move or send mail. | `DESK_SECRET`, Gmail credential with `gmail.readonly` |
| `research.workflow.json` | Webhook `enquiry-research`, called by the app | An AI Agent (Claude) looks at one enquiry that needs a person and saves a suggested reply or question for review. See below. Costs money per enquiry. | `DESK_SECRET`, an Anthropic credential in n8n; `N8N_RESEARCH_URL` set for the app |
| `assistant.workflow.json` | Chat box in the n8n editor | An AI Agent (Claude) tells you what your rules drafted, what needs you and what to open first. Its one tool reads counts and categories, never customer text. It cannot send or change anything. Calls cost money on your Anthropic account. | `DESK_SECRET`, an Anthropic credential in n8n (never an environment variable) |
| `followups.workflow.json` | Daily 09:00 | Reads which conversations you have sent mail in (only thread ids and times go to the app), then has it draft follow-ups for sent quotes with no reply. They wait for your approval. | `DESK_SECRET`, Gmail credential with `gmail.readonly` |
| `overdue-reminder.workflow.json` | Every 2 hours | If any enquiry has waited longer than `REPLY_TARGET_HOURS` (default 24), sends the owner a notice. | `DESK_SECRET`, `NTFY_TOPIC_URL` |
| `daily-digest.workflow.json` | Weekdays 08:00 | Sends the owner a counts-only summary of what is waiting. | `DESK_SECRET`, `NTFY_TOPIC_URL` |
| `complaint-alert.workflow.json` | Every 15 minutes | Alerts the owner when a complaint or high-urgency enquiry arrived in the last 20 minutes. May alert twice for one enquiry (the window is longer than the poll). | `DESK_SECRET`, `NTFY_TOPIC_URL` |

**Status:** `intake` and `approval` were run end to end (see `docs/n8n-setup.md`). The three notification workflows were imported into a throwaway n8n 2.49.9 and run once each on 2026-12-13, against an empty inbox (nothing posted) and against one overdue enquiry plus one new complaint (each posted its alert, with no customer text or secret) with a local listener in place of ntfy and a manual trigger in place of the schedule. The schedules themselves and delivery through a real ntfy topic have **not** been tried: run each once by hand and confirm the notice arrives before relying on them.

## Real inbox intake (not yet run against Gmail)

1. In Gmail, make a label called `enquiries` and a filter that applies it to the mail you want handled.
2. On your n8n Gmail credential, turn on Custom Scopes with `https://www.googleapis.com/auth/gmail.drafts.create https://www.googleapis.com/auth/gmail.readonly` and sign in again. Neither scope can send. Be aware that `gmail.readonly` can read **all** your mail; the workflow only asks for the label.
3. Import `gmail-intake.workflow.json`, pick the credential on the Gmail node, publish.

It re-reads the last 7 days each time and the app drops mail it has already taken in (it keeps a hash of the mail id, not the mail). So mail that arrived while the app was down is picked up later, and a deleted enquiry stays deleted. It reads at most 50 labelled emails per run.

It also passes on each email's Message-ID, so a reply sent from the app can name the message it answers. If you imported this workflow before that was added, import it again before you turn sending on.

Do not use `gmail.modify` or `gmail.compose`: both can send. In Google's testing mode the sign-in expires about every 7 days.

## The research assistant (not yet run with a model)

Off unless the app has `N8N_RESEARCH_URL=http://127.0.0.1:5678/webhook/enquiry-research`. When an enquiry needs a person (spam and complaints excluded), the app sends n8n a one-time token. With the shared secret and that token the agent can read **that one enquiry**, the business facts and your last three replies to the same sender, and save **one** suggestion. The app runs its own checks on the suggestion and shows it on the review page. Nothing uses it until you approve it, and the agent has no mail or draft tool.

The enquiry text goes to Anthropic through n8n. A saved suggestion appears in the app's AI call log without token counts; failed runs and the inbox assistant are not logged, so watch usage in your Anthropic console and set a spend limit.

## The notification channel: ntfy

The three notification workflows post a plain-text message to `NTFY_TOPIC_URL`, for example `https://ntfy.sh/your-long-random-topic-name`. [ntfy](https://ntfy.sh) is free and open source, with phone apps, and can be self-hosted.

- On the public server, **anyone who knows the topic name can read and post to it.** Use a long random name, treat it like a password, and remember the messages hold only counts. Self-host ntfy (or change the notify node to another channel such as Telegram or Discord) if that is not enough.
- Never change a notice to include an enquiry's sender, subject or text.
- Do not replace ntfy with a Gmail or SMTP send: that breaks the rule above, and the test will fail.

## Environment variables for n8n

Set these where n8n starts (see `docs/n8n-setup.md`):

```
DESK_SECRET=<same value as in .env.local>
NTFY_TOPIC_URL=https://ntfy.sh/<your-long-random-topic>
N8N_BLOCK_ENV_ACCESS_IN_NODE=false
EXECUTIONS_DATA_SAVE_ON_SUCCESS=none
EXECUTIONS_DATA_SAVE_ON_ERROR=none
```

`N8N_BLOCK_ENV_ACCESS_IN_NODE=false` lets nodes read `$env`, which means any workflow you import can read all of n8n's environment. Import only workflows you trust, and never put `ANTHROPIC_API_KEY` in n8n's environment.

The workflows call the app at `http://127.0.0.1:3000`. With the provided `docker-compose.n8n.yml`, n8n shares the app's network, so that address works unchanged ([self-hosting](self-hosting.md#docker)).

## The waiting endpoint

`GET /api/waiting` (header `X-Desk-Secret`) returns the report the workflows use: totals, overdue count, oldest age, counts by category and a list of `{id, category, urgency, needs_person, age_minutes, overdue}`. `?overdue=1` lists only the overdue ones. It never returns a sender, subject, body, summary, draft or reason. A sign-in session does not open it, and the secret does not open the review pages.

## Ideas deliberately not shipped

- **Public web-form intake:** needs n8n reachable from the internet. Possible, but not a default.
- **Automatic acknowledgements ("we got your message") and any automatic reply:** they send to a customer.
- **Logging decisions to Google Sheets:** a copy of data outside the app's delete button. If you add it, log ids and dates only, and read `docs/data.md`.
