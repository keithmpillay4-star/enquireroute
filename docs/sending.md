# Sending replies

Off by default. With it on, **approving a reply sends it.** The approve button says "Approve and send" and shows the recipient and subject. There is no second step and no undo.

**Status: tested with a fake Gmail and in test mode. Not run against a real mailbox yet.** The Google steps below are written from Google's documentation and have not been walked through for this project.

## What the app will and will not do

| | |
|---|---|
| Who can send | A signed-in reviewer, by approving one reply. Not `auto_draft` rules, not n8n. The one exception is [automatic sending](automatic-sending.md), a separate setting that is off by default. |
| What is sent | The exact text on the page, or your edited text. If anything changed after you opened the page, it refuses and asks you to reload. |
| To whom | The address the enquiry came from. Nothing in the browser can change it. |
| How often | Once per enquiry. At most `SEND_MAX_PER_HOUR` (default 10) in any 60 minutes. |
| Flagged enquiries | Blocked until a person presses "I have checked these". The app records who did. |

Replies approved by your `auto_draft` rules still only become Gmail drafts. A reply that a person approves with sending on is not also made into a draft, so it cannot go out twice.

## Try it without sending (`mock`)

1. Update the database: `npm run db:migrate`.
2. Add an account: `npm run user -- add <name>`.
3. In `.env.local` set `REQUIRE_LOGIN=1` and `SEND_MODE=mock`. Restart.
4. Approve a reply. It is recorded as "Test only, no email sent". A test send uses up that enquiry's one send, so use sample enquiries.

## Turn it on with Gmail

You do these steps yourself, signed in to the Gmail account that receives the enquiries. A reply can only join a thread that is in the same account.

1. **Google Cloud:** in your project, enable the **Gmail API** and set up the OAuth consent screen (see [n8n setup, section 5](n8n-setup.md)). Add one scope: `https://www.googleapis.com/auth/gmail.send`. Google describes it as "Send email on your behalf". It cannot read, list or delete mail.
2. **Make a separate OAuth client** of type **Web application** for the app. Do not reuse the one n8n has. Add the redirect address `https://developers.google.com/oauthplayground`.
3. **Get a refresh token** at [Google's OAuth Playground](https://developers.google.com/oauthplayground): open the settings (gear), tick **Use your own OAuth credentials**, and enter the client ID and secret. In step 1 type the `gmail.send` scope above and nothing else, authorise, then exchange the code for tokens.
4. Put the values in `.env.local`, which git ignores. Never paste them into an issue, a chat or a commit.
   ```
   REQUIRE_LOGIN=1
   AI_MODE=real
   SEND_MODE=gmail
   GMAIL_CLIENT_ID=...
   GMAIL_CLIENT_SECRET=...
   GMAIL_REFRESH_TOKEN=...
   ```
   `AI_MODE=real` calls Claude and costs money per enquiry. Demo mode is not allowed to send real email.
5. Run `npm run db:migrate`, restart, then `npm run doctor`. It should warn that approving now emails the customer.
6. **Test with your own address first.** Send yourself an enquiry from a second address of yours, approve the reply, and check that it arrives once, in the same thread.

**Why `gmail.send`?** Making drafts needs `gmail.drafts.create`, which cannot send. `gmail.compose` and `gmail.modify` can send too, but they can also do much more. The app refuses a token that holds any permission other than `gmail.send`. It never needs to read your mail: the thread and Message-ID come with the enquiry from the Gmail intake workflow.

While your Google project is in **Testing**, the sign-in expires after about 7 days. Sends then fail with "Google refused the sign-in" until you make a new token.

## When a send does not go through

- **Not sent:** it certainly did not leave. The reply is still approved. Fix the reason shown, then press **Retry sending**.
- **Not confirmed:** Gmail did not answer clearly, or the app stopped in the middle. It may have gone out. Look in Gmail's Sent folder. If it is there, do nothing more. If not, tick the box and retry.

Every attempt is on the enquiry page and in the send log on the list page.

## Turn it off and revoke it

1. Set `SEND_MODE=off` (or delete the line) and restart. Nothing can be sent from then on.
2. Delete the three `GMAIL_` lines from `.env.local`.
3. In your Google account, open **Security**, then your connections to third-party apps, and remove the app. This cancels the token even if someone copied it.
4. If the client secret may have leaked, delete the OAuth client in Google Cloud too.
