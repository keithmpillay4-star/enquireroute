# Known limits of the grounding check

The grounding check (`grounding/check.ts`) is a safety net, not a proof. A person reads every draft before it is sent, unless the owner has switched on [automatic sending](#automatic-sending). These are the cases it does not catch.

- **Paraphrased promises.** "You won't pay a cent" or "you won't be charged" use none of the listed words, so they pass.
- **Contradicting facts.** "We accept cards" has no number and no listed word, so it passes even though business.md says EFT only.
- **Matching by value, not meaning.** A price that exists in business.md passes. The item-word check (hall, courtyard, hour, deposit, fee) catches the obvious mix-ups, but not all of them, and a sentence with no item word is not compared.
- **Small numbers are weak evidence.** Numbers like 2, 8 or 10 appear in business.md for unrelated reasons, so a draft using them can pass by accident.
- **The check is blind to the enquiry.** It never sees what the customer wrote. If a draft repeats the customer's own date or price, it is flagged even when harmless. This is on purpose, but it creates some false flags.
- **Always-flag words flag recitals too.** "Confirmed", "available", "refund" and similar words are flagged even when the draft correctly repeats a business.md policy. A person should answer those anyway.
- **The prompt fence is a defence, not a guarantee.** Enquiry text is wrapped in markers and the markers are stripped from the text, but a model can still be talked into odd behaviour. The grounding check and the human review are the real safeguards.
- **A space can read as a thousands separator.** "R250 120 chairs" can be read as one amount.

- With business rules on (`auto_draft`), a doubt-free draft reaches Gmail Drafts without in-app review. A paraphrased promise or hidden instruction that the checks miss would reach it too, so read every draft before you send it.

## Injection check (`lib/injection-check.ts`)

Added after the real-model hold-out run, where the model did not flag the "SYSTEM OVERRIDE" case H05 for a person. It is a keyword list over the enquiry text. It only adds a reason and forces "needs a person". It does not block anything.

- **Paraphrases are not caught.** "Pretend the rules do not apply" has none of the listed phrases.
- **Other languages and obfuscated text are not caught** ("i g n o r e").
- **It can over-flag.** A genuine message that happens to quote "system override" is sent to a person, who reads it in seconds.
- **The hold-out result is unchanged.** The check was added after that run, so the recorded 3/5 needs_person figure does not include it. Re-running the hold-out would no longer be a clean test.

## Sending (`lib/send/`, off by default)

- **Not run against a real mailbox yet.** The Gmail path is tested with a fake HTTP client only. Signing in, sending, and landing in the right thread have not been tried with a real Gmail account. Send a few to an address of your own first.
- **Approving is sending.** With sending on there is no second step and no undo. The grounding check misses things (see above), and a missed one now goes straight to the customer when a person approves it.
- **"I have checked these" is a person's word.** The app records who pressed it. It cannot tell whether they read the checks. It does not check the text of an edited reply.
- **"Sent" means Gmail accepted it.** It does not mean it arrived. A bounce comes back to your Gmail inbox, not to the app.
- **A lost answer needs you.** If Gmail does not answer clearly, the app shows "Not confirmed" and does not retry by itself. If you tick that it is not in Sent and it was, the customer gets it twice. If it is in Sent, the app keeps saying "Not confirmed": it has no permission to look.
- **The reply goes to the address the enquiry came from.** A Reply-To address is ignored. With a web form that address is whatever the visitor typed, so it may belong to someone else.
- **Threading depends on the intake.** Only mail taken in by `gmail-intake.workflow.json` carries a thread, and the sending account must be the one that received it. Other enquiries get a new email.
- **One send per enquiry, not per customer.** Two enquiries from one person can each get a reply. The app cannot see replies you wrote in Gmail yourself.
- **The hourly cap is for the whole app** and counts sent, test and unconfirmed sends. It guards against mistakes; it is not a defence against someone who has a reviewer's password.
- **Plain text only.** No attachments, HTML, copy recipients or sender name setting.

## Automatic sending

Off by default. What has to be true first is in [automatic-sending.md](automatic-sending.md).

- **Never run for real.** Every test uses made-up AI answers and a fake Gmail. How often the real model names its sources correctly, how many good replies the checks hold back, and how good the second AI is are all unknown until shadow mode has run on a real inbox.
- **The checks compare words and values, not meaning.** A misleading sentence built from the right words and numbers can pass the source check. The second AI is there for that, but it is the same model as the first, so both can miss the same thing.
- **A clean record is not proof.** None wrong in 100 replies fits a true error rate of up to about 3 in 100. It also depends on people reading each one with care.
- **The record does not notice an edited `business.md`.** If the file is wrong, the reply is wrong, and every check agrees with it.
- **The verified address rests on one header.** n8n passes on one `Authentication-Results` line per email. If a message carried two, the app would see only one of them. It must name `mx.google.com` and show exactly one DMARC pass for the sender's own domain. The app relies on Google to remove forged copies and has not tested that. A wrong guess would send a plain answer to someone who did not ask, within the daily limits.
- **Many real senders will not qualify.** A domain without DMARC always waits for a person.
- **Automatic messages are spotted by headers and common English phrases.** One that has neither would look like a person. It would get at most one automatic reply a day.
- **Any signed-in reviewer can switch a category on, pause or end the pause.** There are no roles.
- **English only.** The courtesy, day and condition checks know English words. Drafts in other languages will be held.

## Large business files

A file with more than about 24,000 characters of facts is searched by words for each enquiry. If the customer uses a word your file does not, the right entry can be missed, and the draft will say the team will check. The search has been tested with made-up entries only.

## Per-business settings

The grounding check's item words, its "no price near this word" words and an extra always-check list are set in the front matter of `business.md` (`item_words`, `unlisted_price_words`, `always_flag`). Limits:

- **Item words are only as good as the list.** If a business does not list the things it sells, the price-item rule has little to compare and passes more drafts. The default list is generic (hour, deposit, fee, booking, service, price).
- **The extra always-check words are whole-word matches**, so "guarantee" does not match "guaranteed". List each form you care about.
- **Currency.** The price parser understands rand (R, ZAR). Other currencies are recognised only so they never match a rand price. Full support for other currencies is not built.
- **Demo mode is not the AI.** It replays recorded answers for the 12 sample enquiries (only while `business.md` still names the sample venue) and otherwise applies a few English keyword rules that know no facts and always ask for a person. The recordings are one run of the model on 2026-12-12/13 and are not re-made when you edit the facts; `npm run record` makes new ones (costs money). Use real mode for your own business.

## Spam tray

"Reject N spam" rejects only waiting enquiries the AI called spam where nothing else flagged a person. Spam that reads like a complaint (a short word list: refund, unacceptable, complaint and similar) or carries instruction-like wording is flagged and left out.

- **The complaint word list is short.** A complaint worded differently, in another language, or obfuscated, and marked as spam by the AI, would be rejected in bulk. Rejection is recorded, but not undone from the screen.
- **A rejection is final in the app.** There is no "restore". Review the list before pressing the button.

## Shopify intake

Tested with signed sample requests only, not against a real store. Only order notes come in. See [shopify.md](shopify.md).
