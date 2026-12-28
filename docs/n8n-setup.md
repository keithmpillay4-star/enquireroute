# n8n setup

Two workflows connect n8n to the app. Intake: n8n receives an enquiry and passes it to the app. Approval: when you approve a reply, the app tells n8n, and n8n creates a **Gmail draft**. n8n never sends anything: there is no send node. (The app can send a reply itself if you turn that on. It does not use n8n or this Gmail credential: see [sending](sending.md).)

Checked against the installed n8n 2.49.9 in `tools\n8n` (read from its source, n8n was not started). Anything marked **UNVERIFIED** needs a real run.

## 1. Environment variables

Put these in `.env.local` (the app) and use the same `DESK_SECRET` for n8n:

| Variable | Value |
|---|---|
| `DESK_SECRET` | At least 32 random characters, not `change-me` (generate with `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`). Same value for the app, `send-sample` and n8n. Everything refuses a shorter one. |
| `N8N_APPROVAL_URL` | `http://127.0.0.1:5678/webhook/enquiry-approved` (app side). Leave unset to run the app without n8n. |

## 2. Start n8n (localhost only)

From `tools\n8n`, in PowerShell. Replace the secret with the value from `.env.local`:

```powershell
$env:N8N_USER_FOLDER = "$PWD\data"
$env:N8N_LISTEN_ADDRESS = "127.0.0.1"
$env:N8N_BLOCK_ENV_ACCESS_IN_NODE = "false"
$env:EXECUTIONS_DATA_SAVE_ON_SUCCESS = "none"
$env:EXECUTIONS_DATA_SAVE_ON_ERROR = "none"
$env:DESK_SECRET = "<same value as in .env.local>"
.\node_modules\node\bin\node.exe .\node_modules\n8n\bin\n8n start
```

Why each line:

- `N8N_LISTEN_ADDRESS=127.0.0.1`: n8n listens on all interfaces by default (the default in its config is `::`). `N8N_HOST` only changes the URLs n8n shows, it does not restrict who can connect. Use `N8N_LISTEN_ADDRESS`.
- `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`: n8n 2.x blocks `{{ $env.X }}` in nodes unless this is exactly `false`. Both workflows read `$env.DESK_SECRET`. Without this the intake call fails, and the approval check fails closed (no draft is made).
- `EXECUTIONS_DATA_SAVE_ON_SUCCESS=none` and `..._ON_ERROR=none`: n8n otherwise stores each run's input and output in its own database, which would hold enquiry text and reply text outside the app (and outside the app's delete button). The workflow files also set "save successful executions" to off. The cost: failed runs cannot be inspected in the n8n UI afterwards. Turn `ON_ERROR` back to `all` only while debugging, then delete the executions.
- The shared-secret value lives only in your shell and `.env.local`, never in the workflow files. Read it into the shell from `.env.local` yourself; do not write it to a script or file.

**Warning: any workflow can read n8n's environment.** With `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, every node in every workflow (including ones you import later) can read every variable in the shell n8n was started from. Start n8n from a shell that does NOT have `ANTHROPIC_API_KEY` (or any other key) set, and only import workflows you have read.

Open http://localhost:5678 in the browser (use `localhost`, not `127.0.0.1`, so the Google sign-in in section 5 works; n8n still only listens on the local machine).

## 3. First run

On first visit n8n asks you to create an owner account. **Do this yourself in the browser** and keep the password to yourself. (Nothing in this repo creates an account.)

## 4. Import the two workflows

For each of `n8n\intake.workflow.json` and `n8n\approval.workflow.json`: in n8n, create a new workflow, open the `...` menu, **Import from file**, pick the file. Verified 2026-12-12: both import cleanly. Two things to know. (1) Each webhook node's `webhookId` must differ from its `path`; if they are equal n8n treats the id as auto-generated and rewrites the path to a random UUID, so the URL 404s (the files now carry distinct ids). (2) After import press Ctrl+S, open the Gmail node once so it picks up your credential, then **Publish**. n8n drops the `saveDataSuccessExecution` setting on import, so rely on the environment variables in section 2.

## 5. Gmail credential (approval workflow only)

Verified on 2026-12-12 with a throwaway Gmail account (no billing, no free trial; everything used here is free).

1. **Google side** (signed in as the throwaway account): create a Cloud project, enable the **Gmail API**, set up the OAuth consent screen as **External**, publishing status **Testing**, and **add the throwaway address under Test users** (save it and check the page says "1 user (1 test)"; without this Google answers `403 access_denied`). Create an OAuth client of type **Web application** with the redirect URI that n8n shows in its credential dialog (`http://localhost:5678/rest/oauth2-credential/callback`).
**Which scopes?** The steps below set up drafting only. If you also want Gmail inbox intake, quote follow-ups, or drafts inside the same mail thread, enable **both** `https://www.googleapis.com/auth/gmail.drafts.create` and `https://www.googleapis.com/auth/gmail.readonly`. The second can read all your mail. Neither can send. See [n8n workflows](n8n-workflows.md).

2. **Least-privilege scope.** n8n's built-in Gmail credential asks for six scopes by default, including `https://mail.google.com/`, which Google describes as "read, compose, send, and permanently delete all your email". The workflow only creates drafts, so in the credential turn on **Custom Scopes** and set **Enabled Scopes** to just `https://www.googleapis.com/auth/gmail.drafts.create` (Google's description: "Compose new draft emails"). The consent screen then lists exactly that one permission. (`gmail.compose`, which I first expected, is described as "manage drafts and send emails", so it can send.)
3. Paste the Client ID and Client Secret into the n8n credential yourself. **Check for a leading or trailing space** after pasting: a stray space in the Client ID gives Google's `401 invalid_client` ("The OAuth client was not found"). Google shows a client secret only once, when it is created; if it is lost, add a new one and paste it straight away.
4. **Use n8n at `http://localhost:5678`, not `http://127.0.0.1:5678`, for this step.** Google redirects back to `localhost`, and n8n 2.x requires the n8n login cookie on that callback. A login made at `127.0.0.1` is a different cookie, so the callback fails with "Error: Unauthorized" (n8n's log: `decodeCsrfState`, before any call to Google). Sign in at `localhost`, open the credential, click **Sign in with Google**, choose the throwaway account, **Advanced**, continue, **Allow**. It should show "Account connected".
5. Do not turn on `N8N_SKIP_AUTH_ON_OAUTH_CALLBACK`; it is not needed once you use the `localhost` address.
6. While the app is in Testing mode Google expires the sign-in after about 7 days; sign in again if drafts stop working.

**Verified 2026-12-12:** n8n's "Create a draft" works with only the `gmail.drafts.create` scope; an approved enquiry produced a draft in Drafts. No need for `gmail.compose` (which can also send).

## 6. Publish both workflows

In n8n 2.x the button is **Publish**, not "Activate" (A7). Only a published workflow answers the production webhook URL.

## 7. Test

1. Start the app (`npm run dev`) with `AI_MODE=mock` and the env vars above.
2. `npm run send-sample -- 1` should print a 200 status. The enquiry appears on the review page.
3. Open it, approve it (or edit then approve). You return to the list with no warning.
4. Check **Drafts** in the Gmail account: a draft "Re: <subject>" addressed to the sender, with the final reply as the body.
5. Failure check: stop n8n and approve another. The approval still saves, and the list shows "Approved, but the draft could not be sent to n8n".

## Gotchas

- **Production vs test URL.** Published workflows answer `/webhook/<path>`. The editor's "Listen for test event" uses `/webhook-test/<path>`, which only works while the editor is waiting. The app and `send-sample` use `/webhook/...`.
- **Webhook header names are lowercase** inside n8n (`headers['x-desk-secret']`).
- **A wrong or missing secret** makes the approval webhook answer 401, and the app shows the n8n warning. A missing `DESK_SECRET` in n8n's shell has the same effect.
- **Approval is not undone** if n8n is down: the decision is saved first, the notice is sent second and only logged as an id and error code (never text).
- **The intake workflow waits** for the app's triage answer, so a triage error shows up as a non-200 in `send-sample`.
- **Workflow exports** contain no credentials, ids or secret values. If you re-export after connecting Gmail, delete the `"credentials"` block before committing (the test in `n8n/workflows.test.ts` will fail if you forget).
- **The webhooks are not password-protected by n8n itself**: both workflows check `X-Desk-Secret` in an IF node (equal to `$env.DESK_SECRET`, not empty, `DESK_SECRET` not `change-me` and at least 32 characters) and answer 401 otherwise. Both webhooks set `allowedOrigins` to `http://no-browser-origin.invalid` (option name read from the installed n8n source, `n8n/dist/webhooks/webhook-request-handler.js`), so n8n no longer echoes a web page's Origin back and a browser page cannot read the answers. This is not authentication: curl ignores CORS, and the secret is what protects the webhooks. Keep n8n on localhost.
- **The intake workflow now answers through a Respond to Webhook node** (so it can return 401). A missing or wrong secret returned 401 and a correct one returned 200 in the 2026-12-12 run. A failed triage call has not been tried through n8n.
- **`send-sample` always sends the secret**, in every mode, and refuses to run without a real `DESK_SECRET`.
