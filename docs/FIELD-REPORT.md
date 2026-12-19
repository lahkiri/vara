# Field report — VARA as a hosted agent in production

**English** · [العربية](ar/FIELD-REPORT.md)

VARA runs as the AI agent of a Discord bot hosting service. Each customer who turns it on gets their own VARA, working on their own bot's files, with the model paid by the host and limited by the customer's plan. This report collects what was measured there in December 2026: real calls, real costs, the tests, and the problems that testing found and how each was fixed. Every number below comes from a log, a database or a test run, not from memory. Host names, addresses, identifiers and tokens are left out.

## 1. The setup

| Part | What it is |
| --- | --- |
| Agent | `vara serve` in one container per customer (Pterodactyl/Wings), non-root, VARA mounted read-only, the customer's bot folder mounted as the working folder, nothing else |
| Interface | The simple hosted interface (`VARA_DISABLE=providers,team,gateways,tunnel,desktop,browser,folder,connectors,mcp,subagents,goals,expert`), Arabic first, the host's name and colours ([DEPLOYMENT §5.2](DEPLOYMENT.md#52-the-simple-hosted-interface-vara_disableexpert)) |
| Model | Claude Haiku 5.5 only, through the host's metering proxy; the real key never enters a container |
| Plans | Counted in plan tokens, 1M = $0.10: input ×1, cache read ×0.1, cache write ×1.25, output ×5 (Haiku 5.5's price card divided by $0.10) |
| Host tools | One MCP server for the host's panel: bot status, console, start/stop/restart, a console command, backups. It acts only on the bot linked to that agent; the agent never names a server |
| Operator note | `VARA_HOST_NOTE_FILE`: what the agent is, what each tool is for, restart after edits and read the console, back up before risky changes, never touch tokens |

## 2. Real use: seven conversations, 15 model calls, about one cent

All from the host's own test bot, on 2026-12-13. The proxy recorded **15 calls, all HTTP 200, 102,366 plan tokens, $0.0102**.

| | Tokens |
| --- | --- |
| Uncached input | 46 |
| Cache reads | 60,400 (56% of all prompt tokens) |
| Cache writes | 46,679 |
| Output | 7,585 |
| Plan tokens per call | median 6,112 (about $0.0006), 90th percentile 13,890, largest 18,604 |
| Prompt per call | median 5,391 tokens, largest 11,576 — far under Haiku 5.5's long-prompt step at 100K |

| # | What the owner asked (translated) | Intent | Calls | Tools | Plan tokens | Result |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | "Check the latest console errors and tell me why" | question | 3 | `glob`, `list_dir`, (`bot_console` not reachable) | 11,417 | **Failed**: "I can't see the console from here" — see §4.1 |
| 2 | "Look at the latest console errors and tell me the cause" (after the fix) | question | 2 | `bot_console` | 16,543 | Two Discord API errors (40060 "interaction already acknowledged", 10062 "unknown interaction"), what triggers each, and the line in the bot's code |
| 3 | "Show me the errors in the logs, what they are and how to fix them" | question | 4 | `bot_console`, `grep`, `read_file` | 24,106 | Three groups of errors, each with its cause, `file:line` in the bot and a fix |
| 4 | "Read package.json: project name, version, package count; then use bot_status" | task | 2 | `read_file`, `bot_status`, `complete` | 19,046 | Done, and checked by the engine's own verification |
| 5 | "If I edit the bot's files, what has to happen for the change to work? Briefly" | question | 1 | — | 4,956 | Restart, `npm install` on start, then read the console — straight from the operator note, and an offer to do it |
| 6 | "How is the bot right now? One line" | question | 2 | `bot_status` | 7,688 | "Running for about 13.6 days, about 67 MB of memory" |
| 7 | "Who are you and what can you do?" | task | 1 | `complete` | 18,604 | A good answer, but see §4.4 |

The seven rows add up to 102,360 plan tokens; the proxy's 102,366 differs by its per-call rounding up.

**The interface and the bill agree.** The usage tab counts a conversation with the plan's own weights. For conversation 4 it showed 19,046 plan tokens: 8 input + 9,875 cache reads × 0.1 + 10,636 cache writes × 1.25 + 951 output × 5 = 19,045.5. The proxy recorded 19,046 for the same two calls.

An earlier live check of Claude Haiku 5.5 through VARA (three tasks, about $0.004) is in [EVAL.md](EVAL.md).

## 3. Tests

| Suite | Result |
| --- | --- |
| VARA, full (`npx vitest run`) | CI (`npm run check`: typecheck, tests, build) green on Linux, macOS and Windows × Node 20/22. On the production server one more test fails, `tests/cost-bench.test.ts` (140384.6, expected under 132916.05); it fails there on `main` too (138850.7 vs 131596.29) and passes in CI, so it depends on that machine, not on this work |
| Hosted lock (`tests/hosted-lock.test.ts`) | 3 passed |
| Remembered devices (`tests/devices.test.ts`) | 4 passed |
| Hosted `/api/me` and features (`tests/features.test.ts`) | passed, including "names the project only to hosted interfaces" |
| The host's metering proxy (not part of VARA) | 34 passed, including the spending checks of §4.2 |

Checked by hand against a running hosted VARA:

- **The lock holds.** Turning on the browser or desktop tools, choosing a cheap model, publishing or the swarm was put back; the default mode and web search changed; the task limits were clamped to the host's 60 calls / 40 turns / 30 minutes, and lowering them to 20 worked; adding or removing an MCP server answered 403.
- **Sign in once.** After the panel link was opened, the browser held a device token and not the owner token, and the token was gone from the address bar; a new tab with the plain address was signed in; after sign-out the sign-in page showed and the old device token answered 401; a device token could not create another one (403).
- **The container.** The agent runs as an unprivileged user, sees only its own bot's folder, reads VARA read-only, and has no Docker socket. Its proxy token, compared by hash only, matches the proxy's record, and its port is bound to the internal network.

## 4. What testing found, and the fixes

### 4.1 Host tools were invisible to questions
Asked about console errors, the agent answered that it had no way to see them (conversation 1). VARA treats an MCP tool without `annotations.readOnlyHint: true` as a tool that changes things, and a question (and plan mode) may only use read-only tools — so `bot_console`, `bot_status` and `bot_backups` were removed from every question. The host's MCP server now marks those three read-only, and conversation 2 is the same question answered from the real console. **For anyone hosting VARA:** mark every read tool of your MCP server `readOnlyHint: true`, or the agent cannot use it to answer questions.

### 4.2 A call could run far past the balance
The proxy only refused a call when the balance was already at zero. A call started with one token left could still send a prompt of nearly a million tokens (priced at Haiku 5.5's long card) and ask for 32,000 output tokens: about $0.60, twice over with two calls at once, against a smallest daily plan of $0.06 and a ceiling of $4.50 for the whole host per month. The customer can read the proxy token inside their own container, so VARA's own limits cannot stop this; only the proxy can. The proxy now:

- holds each call's worst case (a high estimate of the prompt from its size, images at a fixed 5,000 tokens, plus `max_tokens` at the output price) against what is left, and counts calls still running;
- shortens the answer to what is left, never below 1,024 tokens, so an ordinary call near the end still works; refuses a prompt larger than what is left, before it costs anything;
- counts calls in flight against the host's monthly ceiling;
- refuses images and documents sent by URL or file id, and documents sent inline (a PDF is billed per page, not by its size): only images may travel inside the request.

With that, a limit can be passed by about 100,000 plan tokens ($0.01) per plan window. That bound rests on the estimate: text is assumed at one token per 3 bytes, and unusual text (emoji, rare scripts) can come out higher. One small live call after the change worked normally.

### 4.3 The proxy's admin port was reachable from customer containers
It listens on a Docker bridge for the panel, and any container on the node could connect to it. It already required a secret; it now also refuses every address but the panel's (checked from inside a customer container: 403).

### 4.4 Intent: a capabilities question ran as a task
"Who are you and what can you do?" was routed as a task (conversation 7), not as chat. The answer was fine, but a task costs more (this one wrote a 9,856-token cache for one call). Not fixed yet.

### 4.5 Other changes this deployment led to
- A sign-in page with the host's name and a button back to the panel, instead of terminal instructions a customer cannot use.
- A usage tab in plan tokens instead of dollars.
- The operator note (`VARA_HOST_NOTE_FILE`): after it was added, the agent explained the restart-then-check-the-console routine on its own (conversation 5).
- A line on the home page and an "About VARA" window: the agent says it runs on VARA, what the full version adds, and links to this repository.

## 5. What this does not show

Seven conversations on one bot are a smoke test, not a benchmark. They show that the hosted setup works end to end, that it is cheap for this kind of work (a median call of about $0.0006 on Claude Haiku 5.5, with more than half of each prompt read from cache), and that the interface and the bill agree. They do not measure answer quality across many bots, and no customer traffic is included.
