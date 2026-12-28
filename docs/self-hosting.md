# Self-hosting

EnquireRoute is built for **one small team**. Each reviewer has their own username and password, and every decision records who made it. There is no sign-up page, no roles (everyone who can sign in can review) and no password-reset email: whoever can run commands on the server manages the accounts.

## Two ways to run it

1. **On your own computer (default).** No password is needed. The app listens on `127.0.0.1` only and refuses any Host name other than localhost.
2. **Anywhere else.** Set a password first. Without one, the app refuses every non-local Host name with a 503, so a mistake fails closed.

## Accounts

```bash
npm run db:migrate            # once, creates the accounts table
npm run user -- add alex      # asks for a password of at least 12 characters, twice (hidden)
npm run user -- add sam
npm run user -- list          # usernames only
npm run user -- passwd alex   # change a password; ends alex's sign-ins at once
npm run user -- remove sam    # delete the account; ends sam's sign-ins at once
```

Then put `REQUIRE_LOGIN=1` in `.env.local` and restart. Usernames are 3 to 32 characters: lower-case letters, digits, dot, dash or underscore. The scripts never print or save a password; only a scrypt hash goes in the database. Past decisions keep the username of whoever made them ("Decided by" on the enquiry page, and `decided_by` in the export).

**Single password (older option).** `npm run set-password` prints an `OWNER_PASSWORD_HASH=...` line for `.env.local`. It also turns sign-in on, and you sign in as the user `owner`. An account named `owner` in the database takes precedence.

There is no reset email. Whoever can run `npm run user` on the server (and so read the database) can reset any password.

## What sign-in does

- Hashes the password with scrypt (Node's built-in; about 32 MiB and 100 ms per check).
- Keeps a random token in an `HttpOnly`, `SameSite=Strict` cookie. Only a hash of the token is stored, in the `sessions` table. A session ends after 12 hours unused or 7 days in total, or at sign-out.
- After 5 wrong tries from one client, or 5 wrong tries on one username, makes the next try wait 30 seconds, then 1 minute, doubling up to 15 minutes. It is a delay, not a lock, so a stranger cannot lock you out. A wrong username and a wrong password give the same message and take about the same time. Behind a proxy, set `TRUST_PROXY=1` so visitors are counted separately; otherwise all visitors share one counter.
- Checks the session inside **every page and every action**, not only in the proxy.
- Leaves `/api/shopify/orders` open to Shopify only, by checking its signature.
- Leaves `/api/triage` (the intake endpoint) on its own `X-Desk-Secret` header. A session never opens it, and the secret never opens the review pages.

## Putting it on a server

Only with HTTPS in front of it (a reverse proxy such as Caddy or nginx), and with these in `.env.local`:

```
OWNER_PASSWORD_HASH=...
ALLOWED_HOSTS=desk.example.com
COOKIE_SECURE=1
TRUST_PROXY=1
```

Keep n8n on the same machine and off the public internet. Do not use the shared `PUBLIC_DEMO_PASSCODE` preview mode for real data: it is one shared passcode for a throwaway demo.

## Sending from a server

Sending is off unless you set `SEND_MODE`. Before you turn it on anywhere but your own computer, remember that **anyone who can sign in can then email your customers as you.** Give each reviewer their own account, remove accounts you no longer need, keep `SEND_MAX_PER_HOUR` low, and protect `.env.local`: it holds a token that can send mail. The setup, and how to revoke it, is in [sending.md](sending.md).

With Docker, the values come from `.env.local` like the others. Run `docker compose exec app npm run db:migrate` after updating, then `docker compose exec app npm run doctor` to see whether sending is on.

## Do

- Run it on your own computer or a private network you control.
- Keep `.env.local` out of version control and off shared drives.
- Set a spending limit on your Anthropic key if you use real mode.

## Do not

- Do not put it on a public server, a tunnel or a port forward without a login and HTTPS.
- Do not start n8n with your Anthropic key in its environment.
- Do not give any n8n workflow a credential that can send email, and do not reuse the app's `gmail.send` token in n8n. Drafting needs `gmail.drafts.create`. Inbox intake, follow-ups and threading also need `gmail.readonly` (it can read all your mail). Neither can send.

## Checking your setup

```bash
npm run doctor
```

Prints OK, WARN or FAIL for each setting (Node version, secret length, AI mode, database tables, owner password, hosts, retention, sending, n8n). It never prints a secret.

## Docker

Copy `.env.example` to `.env.local` and fill it in first, then:

```bash
docker compose up --build     # the app only, on http://127.0.0.1:3000
```

The app runs as a non-root user, keeps its database in a named volume, and is published on `127.0.0.1` only. No secret is baked into the image: values come from `.env.local`. After changing `.env.local`, run `docker compose up -d` again.

Commands that work on the database run inside the container:

```bash
docker compose exec app npm run user -- add alex    # then set REQUIRE_LOGIN=1
docker compose exec app npm run doctor              # it warns that .env.local is not found: expected, the values arrive as environment variables
```

### With n8n

Stop any n8n already using port 5678, then add the second file. Keep using both files and `--env-file` for every later command.

```bash
docker compose --env-file .env.local -f docker-compose.yml -f docker-compose.n8n.yml up -d --build
```

n8n shares the app's network, so the workflows work unchanged. To import and publish one from the command line (or import it in the editor at http://127.0.0.1:5678):

```bash
alias er='docker compose --env-file .env.local -f docker-compose.yml -f docker-compose.n8n.yml'
er cp n8n n8n:/tmp/wf
er exec n8n n8n import:workflow --input=/tmp/wf/intake.workflow.json
er exec n8n n8n list:workflow                      # shows the id
er exec n8n n8n publish:workflow --id=<id>
er restart n8n
```

In Git Bash on Windows, run `export MSYS_NO_PATHCONV=1` first so the `/tmp` paths are not rewritten. The approval workflow also needs your Gmail credential, added in the editor ([n8n setup](n8n-setup.md)).

Checked on Docker Desktop for Windows (Docker 29.10.1, Compose 5.8.1): build, start, sign-in, intake through n8n, and data surviving a restart. **Not** checked: Gmail drafts and the notification workflows inside Docker, and Docker on Linux or macOS.

## No browser setup page

There is no `/setup` web page. Creating the password and the config happens in your terminal (`npm run set-password`, editing `.env.local`), because a web page that writes secrets to disk would be one more thing to secure.
