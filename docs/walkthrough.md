# Walkthrough

How EnquireRoute takes an enquiry from the inbox to a Gmail draft. Every name and message here is invented. The screenshots are in demo mode, which makes no AI calls.

**This walkthrough has sending off, the default.** An approved reply becomes a draft, and you press Send yourself. With [sending](sending.md) on, the approve button says "Approve and send" and emails the reply.

## In the app

### 1. The inbox

![The review list with waiting enquiries, their categories and status.](screenshots/01-review-list.png)

Each enquiry is sorted by category and urgency and gets a first draft. You see what is waiting and what to open first.

### 2. Checks before you approve

![A refund complaint with its draft reply and the reasons it needs a person.](screenshots/03-needs-a-person.png)

Plain code checks the draft against the facts in `business.md`. If a price, date or promise is not there, or the message is a complaint, the enquiry is marked for a person, with the reason beside the letter.

### 3. A quote

![A Friday booking enquiry with a suggested reply quoting R2,900 and the price breakdown.](screenshots/15-quote-suggested.png)

"Main hall, Friday, 6 hours, 80 people" becomes R2,900: R2,400 for four hours plus two extra hours at R250. Code does the sum from your price list. AI never sets a price. The note reminds you to check the date is free, which the app cannot know. The margin note at the top is about the first, generic draft, which is kept below for comparison.

### 4. Something is missing

![An enquiry with no date or hours, with a suggested reply asking for both.](screenshots/16-quote-asks.png)

With no date or hours there is no price. The suggested reply asks for exactly those two things.

### 5. Something the price list does not cover

![A booking that also asks for catering, with no price suggested.](screenshots/17-quote-held.png)

Catering is not on the price list, so no price is suggested and the app says why.

## In n8n

n8n is the connection to Gmail. The app holds the rules and the review page; each workflow does one small job. All nine are in [`n8n/`](../n8n), and you import only the ones you want.

### The main path

**Gmail intake** (every 2 minutes)

`Every 2 minutes` → `Read labelled mail` → `Send to EnquireRoute`

Reads mail you labelled `enquiries` and passes it to the app, which takes each email in once. It does not move, mark or send anything.

**Approved reply to Gmail draft** (when you approve)

`Approval webhook` → `Header matches` → `Create Gmail draft` → `Respond ok`

The app calls this when you approve (with sending off). A call without the shared secret gets `Respond 401` and nothing else happens. The only Gmail action is creating a draft.

**Quote follow-ups** (daily at 09:00)

`Every morning` → `Read sent mail` → `Draft due follow-ups`

Tells the app which conversations you have sent mail in (thread ids and times only). For a sent quote with no reply after three days, the app drafts one follow-up for you to approve.

### Optional

| Workflow | Path | What you get |
|---|---|---|
| Intake | `Enquiry intake webhook` → `Header matches` → `Send to triage` → `Respond triage result` | Enquiries from a web form or other tool |
| Overdue reminder | `Every 2 hours` → `Get overdue enquiries` → `Any overdue?` → `Notify owner` | A nudge when a reply is late |
| Daily digest | `Weekdays at 08:00` → `Get waiting summary` → `Anything waiting?` → `Send digest to owner` | A morning count of what is waiting |
| Complaint alert | `Every 15 minutes` → `Get waiting enquiries` → `New complaint or urgent?` → `Alert owner` | A quick warning about complaints |
| Research assistant | `Research request` → `Header matches` → `Research assistant` (Claude, with `get_case` and `post_suggestion`) | A suggested reply for a hard enquiry |
| Inbox assistant | `Ask the assistant` → `Inbox assistant` (Claude, with `inbox_status`) | Chat about what to handle first |

The owner notices carry counts only, never customer text. The two assistants cost money on your Anthropic account.

## What has and has not been tried

- Tried: the intake and approval workflows, end to end with a throwaway Gmail account and demo-mode AI, on 2026-12-12.
- Tried: the three notification workflows, run once each by hand against a local stand-in for the notification service.
- **Not yet tried against real Gmail:** Gmail intake, drafting inside the same thread and the sent-mail check for follow-ups.
- **Not yet tried against real Gmail:** sending from the app.
- **Not yet tried with a model:** the two assistants.

Setup steps are in [n8n setup](n8n-setup.md), and each workflow is described in [n8n workflows](n8n-workflows.md).
