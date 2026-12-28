# Security policy

## Reporting a vulnerability

Please report security problems privately, using GitHub's "Report a vulnerability" button on the Security tab of this repository. Do not open a public issue for a vulnerability, and do not include real customer messages, API keys or secrets in any report.

You can expect an acknowledgement within about a week. This is a volunteer project, so fixes are best effort.

## What this project does and does not protect

See the "Security and privacy" section of the README and `docs/known-limits.md`. In short: EnquireRoute is built for one small team of named reviewers, sends email to customers only if its owner turns sending on and a signed-in person approves that reply (or the owner also turns on [automatic sending](docs/automatic-sending.md) and all its gates are open), and must not be exposed to the internet without the login and HTTPS described in `docs/self-hosting.md`.

## Supported versions

Only the latest release on the default branch receives fixes.
