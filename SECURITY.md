# Security — VARA

**English** · [العربية](docs/ar/SECURITY.md)

VARA runs commands and changes files on your machine. A hole in it matters, so please report one privately.

## Report a vulnerability

1. Open the repository's **Security** tab and choose **Report a vulnerability**. Only the maintainer sees the report.
2. If that button is not there, open an issue that says only "I have a security report" and wait for a private channel. Do not put the details in the issue.

Say which version you run (`vara --version`, or Settings in the app), what you did, and what happened. A command, a file or a page that reproduces it helps the most. Remove your keys and tokens first.

VARA is kept by one maintainer, so there is no promised response time. You will be credited in the changelog unless you ask not to be.

## Which versions get fixes

Fixes land on `dev` and ship in the next **beta**; they reach the **stable** channel with the next stable release. If you need a fix now, run the beta (`vara update` with the channel set to beta).

## What counts

Reports about these are the most useful:

- a guest, a paired device or a web page doing something only the owner may do;
- text from outside (a web page, an MCP server, a guest's message) making the agent change VARA or send data out without the approval it should wait for;
- a key, token or other secret reaching the model, a log, a client or the agent's shell;
- an approval that covers more than the card said;
- a path that leaves the folder a session, a guest or an attachment is limited to.

## What is a known limit, not a hole

- **The shell gates read a command's words.** They catch common ways to lose work or send data out. A script can hide what it does. They are a guard, not a sandbox: where that matters, run VARA in a container.
- **Bypass mode answers every approval with yes**, by the owner's choice. Only commands aimed at the whole machine stay refused.
- **On your own network the phone and the browser talk to the computer over plain HTTP.** Someone who can read that network's traffic can read the session. Use the public link (HTTPS) or a tunnel of your own on a network you do not trust.
- **A folder's trusted instructions are instructions.** Trust a folder only when you trust who can change it.

The design behind these is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
