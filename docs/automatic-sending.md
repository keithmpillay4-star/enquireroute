# Automatic sending

**Off by default.** Out of the box, every reply waits for a person. This page says exactly when that is not so.

**Status: tested with fake AI answers and a fake Gmail only.** No reply has been sent this way to a real mailbox, and neither the new drafting prompt nor the second AI check has been run with a real model yet. There is no shadow data yet.

## When a reply goes out with no person

Only when **every** line below is true at that moment. If any one is not, the reply waits on the review page and a person's approval sends it, as before.

**You turned it on**
- `AUTO_SEND=on` is set, with `SEND_MODE=gmail`, `AI_MODE=real` and sign-in. It cannot run in demo, mock or off modes.
- You switched on that category in the app, and nothing is paused.

**The category earned it**
- It is one of three: **opening hours**, **location**, **delivery area**. Prices, bookings, complaints, spam and general or mixed questions can never be sent automatically.
- People have checked at least `AUTO_SEND_MIN_SAMPLE` (default 100) replies of that category that would have gone out, and **none** was rejected or edited because it was wrong. One bad reply locks it again at once.

**The reply passed every check**
- The model says your facts answer the whole question, with nothing missing.
- The grounding check, the hidden-instruction check and the complaint check found nothing. The enquiry is short and not urgent.
- Every sentence that states a fact names an entry in `business.md`. Code checks that the entry exists, that prices, numbers, dates and times in the sentence are in that entry, that days go with their own times, and that a "not" or "only" was not lost.
- If you wrote [exact replies](#exact-replies) for the category, the reply is one of them, word for word.
- A **second AI call** looked for a reason to stop it and found none. It answers in fixed fields. No answer, a late one, a malformed one or any doubt stops the reply. It cannot approve anything: it is one check among all of these.

**The address is safe**
- The enquiry came from your Gmail inbox, and Gmail's own result says the sender's domain passed DMARC. A web form or shop note never qualifies: anyone can type any address there.
- It is not a no-reply address, an out-of-office or other automatic message, a bounce or a mailing list, and replies are not meant for a different address.
- It is the first message in its conversation, and that sender got no automatic reply in the last 24 hours.

**The limits have room**
- At most 5 per category and 10 in all in any 24 hours (`AUTO_SEND_MAX_PER_CATEGORY_PER_DAY`, `AUTO_SEND_MAX_PER_DAY`), and the hourly limit all sending shares.

## Shadow mode: the evidence

With `AI_MODE=real` the app always notes whether each reply *would* have gone out with no person, whatever `AUTO_SEND` says. It shows this beside the reply with the reasons if not. You still approve everything. **Automatic sending** (top of every page) counts what people did, per category:

| | Counts as |
|---|---|
| Approved unchanged | right |
| Edited, and you ticked "The draft was correct. I only changed the wording" | right |
| Edited without that tick | **wrong** |
| Rejected, or marked "This reply was wrong" later | **wrong** |

- Only decisions by a signed-in person count, so sign-in must be on while you collect. Demo answers never count.
- **Read each one properly.** The record is only as good as the reading behind it.
- With none wrong in N replies, the page shows the error rate that supports with 95% confidence: about 3 in 100 for N = 100, and about 1 in 100 for N = 300. It does not show that there are no errors, and it assumes later questions look like these.
- A new model or new checking rules start the count again. **Editing `business.md` does not**, so read a few replies yourself after a big change.
- After a wrong reply, fix the cause, then use **Start the count again**. That also switches the category off.
- Deleting an enquiry keeps its result in the count, with no customer details.
- If a category is in `auto_draft`, the drafting rules decide those replies, nobody reads them in the app, and it gains no record. Leave it out while you collect.

## Turn it on

1. Set up [sending](sending.md) and use it by hand until you trust it.
2. Run `npm run db:migrate`, then import `n8n/gmail-intake.workflow.json` again. The new version passes on the headers the address checks need. With the old one nothing ever qualifies.
3. Answer enquiries as usual until a category shows **Off: ready to switch on**.
4. Set `AUTO_SEND=on`, restart, and run `npm run doctor`.
5. Open **Automatic sending** and switch on one category.
6. Read the send log every day at first. If a reply was wrong, open it and press **This reply was wrong**.

## Stop it

- **Pause all automatic sending** works at once, with no restart. It is checked when a reply is chosen and again after Gmail's sign-in, just before the message is handed over. A message already handed to Gmail cannot be called back.
- **Switch off** does the same for one category.
- `AUTO_SEND=off` and a restart turns off the whole feature. `SEND_MODE=off` stops all sending.

Every automatic send is in the send log as **Sent automatically**, by **automatic (no person)**. If one certainly fails, the enquiry goes back to waiting for you. If Gmail's answer is unclear, it says **Not confirmed** and only a person can retry it.

## Exact replies

The safest automatic reply is one you wrote. Add it to `business.md`:

```
## Reply templates

### Exact reply: opening_hours
Hello,

Thank you for your question. Our office is open Monday to Friday, 08:00 to 17:00, and Saturday, 09:00 to 13:00.

Kind regards,
The Tamboti Room team
```

The heading names the category: `opening_hours`, `location` or `delivery_area`. For more than one, add a note: `### Exact reply: opening_hours (holidays)`. The model may only choose it. The words come from your file.

Prices, numbers, dates and times in an exact reply must also be in your facts, so an old one is caught when your hours change. Words such as "free", "available" and "confirmed" are always flagged, here too.

## Knowledge entries

`business.md` needs no changes. Each bullet, table row and paragraph becomes an entry named after its heading: `opening-hours-1`, `opening-hours-2`. To fix a name, end the line with `{#saturday-hours}`. The review page lists the entries behind each draft.

A file with more than about 24,000 characters of facts is searched for each enquiry with SQLite's built-in full-text search, and the model reads the best matches. It matches words, not meaning, so use the words your customers use. No vectors and no paid search service are involved.

## Limits

See [known limits](known-limits.md#automatic-sending). The main one: checks compare words and values, not meaning, and the second AI can share the first one's blind spot. The caps are what bound the harm.
