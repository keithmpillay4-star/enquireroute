# Data: what is stored, sent and kept

This page says what EnquireRoute does with personal information. It describes the code as it is in the repo today.

## 1. What is sent to Anthropic

Only when `AI_MODE=real`:

- **The enquiry:** the sender (for example an email address), the subject and the body. The app sends these inside fenced markers so the model can tell them apart from instructions.
- **The business facts:** the full contents of `business.md`. These are sent in the system prompt on every real call. A very large file is searched first and only the matching entries are sent.
- **The draft reply,** in a second call that looks for problems, together with the enquiry and the facts. Only for replies that passed every other [automatic sending](automatic-sending.md) check, whether or not that is switched on.

In `AI_MODE=mock` (the default), **nothing is sent to Anthropic**. The mock rules run on your own machine.

If you turn on `SEND_MODE=gmail`, each reply a person approves (or that [automatic sending](automatic-sending.md) sends, if you turned it on) goes to Google (Gmail) to be delivered: the recipient, subject, text and thread id.

The app sends no tools to the model. The model can only return text in a fixed shape.

With the optional n8n agents: the **research assistant** also sends Anthropic one enquiry (subject and message), its draft, the business facts and your last three replies to that sender. The **inbox assistant** sends counts and categories only. Both are off until you add an Anthropic credential in n8n.

## 2. Anthropic's retention

I re-read Anthropic's current page on this on 2026-12-12 (checked 2026-12-12):
https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organizations-data

The page says (quoted as written):

- Default: "we automatically delete inputs and outputs on our backend within 30 days of receipt or generation"
- Exceptions named on the page include: "When you use a service with longer retention under your control (e.g. Files API)", "When you and we have agreed otherwise (e.g. zero data retention agreement)", "If we need to retain them for longer to enforce our Usage Policy (UP)", and "In compliance with the law".
- Flagged content: "We retain inputs and outputs for up to 2 years".
- Feedback: "we retain data associated with that submission for 5 years".

The page shows "July 1, 2026" under its title. It is not labelled as a last-updated date.

EnquireRoute does not use the Files API and does not have a zero data retention agreement. Check the page again before you rely on this for real customer data. Your own account terms may differ.

## 3. What is kept locally

- **The database:** `enquireroute.db` in the project folder by default (set `DB_PATH` to move it). It is git-ignored. It holds each enquiry's sender, subject, body, draft, final reply, reasons and decision time. It has **no expiry**. It stays until you delete it.
- **The AI call log (`ai_calls` table):** metadata only: time, model, token counts, duration, success flag, error code, and a link to the enquiry. It holds **no enquiry text**. When an enquiry is deleted, its link is cleared and the log row stays.
- **The send log (`sends` table, empty unless you turn sending on):** one row per attempt to send a reply: time, who pressed the button (or that nobody did), the recipient's address, the result, an error code and Gmail's message id. It holds **no reply text**. When an enquiry is deleted, the address and the link are cleared and the rest of the row stays.
- **The automatic sending record (`shadow` table):** for each reply that would have gone out with no person: the time, category, model and rules, what a person did with it, and that person's user name. No customer text or address. When an enquiry is deleted, the link is cleared and the row stays. The `auto_switches` table holds your switches and who last changed each one.
- **Mail headers** used to check the sender are read once and not stored.
- **Deleted text:** the database runs with `secure_delete` on and the write-ahead log is truncated after every delete, so deleted enquiry text is not left in `enquireroute.db` or `enquireroute.db-wal`. Backups or copies you made yourself are not touched.
- **Gmail drafts already created by n8n are not removed by the app.** Deleting an enquiry here does not delete its draft in Gmail; delete those in Gmail yourself.
- **Emails you sent** stay in your Gmail Sent folder and with the customer. Deleting an enquiry here does not remove them.
- **Server logs:** the app logs error codes, not enquiry text, addresses or tokens.

## 4. How to delete

- **One enquiry:** open the enquiry page (`/enquiry/<id>`), tick the box in the delete section, then press **Delete this enquiry**. This removes the enquiry and its text.
- **All enquiries:** on the list page (`/`), open **Data controls: delete all enquiries**, tick the box, then press **Delete all enquiries**. This removes every enquiry. The AI call log keeps metadata only.
- **Automatically:** the app deletes enquiries older than `RETENTION_DAYS` (default **90**, counted from when each arrived, whatever its status) at start-up and every 6 hours. Set `RETENTION_DAYS=off` to keep everything. For a one-off clean-up sooner, run `npm run purge -- --days 30`. Only enquiry rows are deleted; the AI call log (no enquiry text) is kept. Copies outside the app are **not** touched: Gmail drafts, any n8n execution data and your own backups. You must clear those yourself.
- **Everything:** stop the app, then delete `enquireroute.db`, `enquireroute.db-wal` and `enquireroute.db-shm` from the project folder. Deleting only the `.db` file can leave the other two behind.

## Export

`npm run export -- --format csv` (or `json`) writes ids, dates, status, category, urgency and review time. Add `--include-text` to include sender, subject, body, draft, final reply and reject reason. That is a copy of customer data outside the app and outside its delete button: delete the file when you are done. CSV cells that start with `=`, `+`, `-` or `@` are prefixed so a spreadsheet cannot run them as a formula. There is deliberately no export button in the web interface.

## 5. The n8n and Gmail part (tested once, 2026-12-12)

The workflows (n8n/*.workflow.json) were run end to end on a throwaway Gmail account with mock AI: one approved enquiry produced one draft in that account's Drafts folder. Nothing was sent.

- **Gmail drafts** are created in the user's own Gmail account. They are drafts, not sent mail. Anyone with access to that account can see them. No permission the workflows ask for can send mail. (The app's own optional sending uses a separate `gmail.send` token: see [sending](sending.md).) Making drafts needs `gmail.drafts.create` only. Inbox intake, follow-ups and drafting inside the same thread also need `gmail.readonly`, which **can read all the mail in that account**, although the workflows only ask for labelled mail and for the thread ids and times of sent mail. See [n8n workflows](n8n-workflows.md).
- **n8n execution data holds enquiry text unless you turn it off.** With n8n's defaults, every run is stored in its database (`tools\n8n\data\.n8n\database.sqlite`) with the full request, including the enquiry text, the draft and the `X-Desk-Secret` value. Two test runs made before the settings below were applied did store all three; that was found by reading the database.
- **What fixes it (checked on this machine):** start n8n with `EXECUTIONS_DATA_SAVE_ON_SUCCESS=none` and `EXECUTIONS_DATA_SAVE_ON_ERROR=none`. After that, three further runs left no new execution rows. The `saveDataSuccessExecution: none` line in the workflow JSON files did not survive import (n8n dropped it from the stored settings), so the environment variables are what actually does the work.
- **Leftovers:** with pruning on, n8n soft-deletes then removes old runs after about an hour. If you turn pruning off, delete old executions by hand or remove the database file in that folder while n8n is stopped.

## 6. POPIA (NOT LEGAL ADVICE)

This paragraph is a plain summary for a developer. It is **not legal advice** and does not say the project complies with POPIA.

- Enquiry senders' names, email addresses and messages are personal information under the Protection of Personal Information Act (South Africa).
- Use it only for the purpose the sender asked for: replying to their enquiry. Do not reuse it for other purposes.
- Keep it only as long as needed, and delete it when it is no longer needed. The app has no automatic deletion yet.
- The business that uses EnquireRoute is the responsible party. The project author is not.
- Before you use real customer data, get a proper review from someone qualified in privacy law. That review should cover the Anthropic terms, your own records, and who can see the database and the Gmail drafts.

The repo uses invented enquiries and an invented business only.
