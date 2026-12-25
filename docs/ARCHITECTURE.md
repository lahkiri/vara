# Architecture — VARA

**English** · [العربية](ar/ARCHITECTURE.md)

A **deep** document: how everything works and why it was designed that way. To just run the tool, see the [README](../README.md).

---

## 1. Overview

```
                     ┌──────────────────────────────────────────┐
   You ────────────► │  Terminal UI (Ink/React)   cli.tsx       │
   (TUI, run, web)   │  headless `vara run`, browser UI (host)  │
                     └───────────────┬──────────────────────────┘
                                     │ Session + Provider
                     ┌───────────────▼──────────────────────────┐
                     │  Engine (src/core/engine.ts)             │
                     │  one loop: turns ⇄ tools                 │
                     │  ┌────────────────────────────────────┐  │
                     │  │ authorize() → tool → evidence      │  │
                     │  └────────────────────────────────────┘  │
                     │  on `complete`: independent verification │
                     └───────┬──────────────────┬───────────────┘
                             │                  │
              ┌──────────────▼───┐   ┌──────────▼──────────────┐
              │ Provider (llm/)  │   │ Store (core/store.ts)   │
              │ direct HTTP+SSE  │   │ ~/.vara/sessions/<id>/  │
              │ pricing, usage   │   │ state.json+events.jsonl │
              └──────────────────┘   └─────────────────────────┘
                  every model/tool output is scrubbed before it is saved
```

| Layer | Path | Single responsibility |
| --- | --- | --- |
| Domain | `src/core/types.ts` | All types — the single source of truth |
| Engine | `src/core/engine.ts` | The loop, budgets, proof, rejecting false completion |
| Intent | `src/core/intent.ts` | Classify each message: chat / question / task / goal |
| Tools | `src/tools/*` | Real execution + permission enforcement |
| MCP | `src/mcp/*` | Model Context Protocol client (stdio + HTTP) and server hub |
| Skills | `src/core/skills.ts`, `builtin-skills.ts` | Discover and index `SKILL.md` playbooks |
| Memory · proposals | `src/core/memory.ts`, `proposals.ts`, `tools/memory-tool.ts`, `tools/proposal-tool.ts` | Notes that persist between sessions (token-budgeted, secrets refused); skills the agent proposes (the owner approves) — [AUTOMATION.md](AUTOMATION.md) |
| Schedule | `src/schedule/*` | `vara schedule`: interval / cron specs, job store, headless runs with a log (off by default, owner only: the CLI, the browser or the phone app; the running host ticks due jobs) |
| Runner | `src/core/runner.ts`, `runner-factory.ts` | Engine lifecycle across pauses; the one place that wires a session to provider, skills, budgets, MCP |
| Models | `src/llm/*` | HTTP/SSE, normalisation, pricing, model discovery |
| Security | `src/security/*` | Secret encryption and output scrubbing |
| Host | `src/server/*` | Shared sessions, invites, permissions, local HTTP API, management API |
| Storage | `src/core/store.ts` | State snapshot + event log |
| Terminal UI | `src/tui/*` | Rendering only — no business logic |
| Web UI | `ui/` | React app embedded into the release bundle |

Design rule: **the interfaces hold no business logic**, and the engine knows nothing about them (it speaks through `EngineEvent`), so the terminal UI, the browser UI and headless runs all use the same engine.

### 1.1 What is actually in the tree

The table above is the shape; this is the weight. Counts are a snapshot of v0.9.1 on 2026-12-23 (`node scripts/size.mjs` prints them), and they are here so a reader can size the project instead of guessing from the README's feature list:

| Directory | Files | Lines | Content |
| --- | --- | --- | --- |
| `src/core/` | 53 | 11,915 | engine, intent, router, repomap, compaction, summarize, swarm, skills, memory, prompt, store, session |
| `src/tools/` | 29 | 4,389 | 37 built-in tools, `authorize()`, the file guard and checkpoints |
| `src/tui/` | 30 | 6,635 | the full-screen Ink app (45 commands, keymap, themes, side panel) |
| `src/server/` | 24 | 8,752 | host, HTTP + SSE, grants, manage, tunnels, uploads, service mode |
| `src/llm/` | 14 | 2,147 | OpenAI + Anthropic on raw HTTP/SSE, retry, cache, pricing, discovery, capabilities |
| `src/mcp/` | 8 | 2,074 | MCP client (stdio + HTTP), hub, connectors, OAuth |
| `src/gateway/` | 8 | 1,134 | Telegram, Discord and Slack bridges with approvals |
| `src/eval/` | 6 | 1,054 | the measuring harness: 19 tasks, scripted and real providers, report |
| `src/web/` | 4 | 593 | web search chain, page extraction, provider keys |
| `src/browser/` | 10 | 2,386 | DevTools-protocol driver, launch, policy per site |
| `src/schedule/` | 4 | 510 | cron/interval spec, job store, headless runs |
| `src/config/` | 5 | 955 | config shape, paths, provider presets, secret refs |
| `src/update/` | 2 | 412 | release fetch, SHA-256, atomic swap, rollback |
| `src/preview/` | 1 | 365 | the reverse proxy that fronts your dev server |
| `src/security/` | 11 | 1,123 | the vault (AES-256-GCM) and the scrubber |
| `src/desktop/` | 2 | 302 | screen capture and input, with a kill switch |
| `src/*.ts(x)` | 7 | 1,130 | entry points and wiring (`cli`, `doctor`, `runtime`, `version`) |
| **`src/` total** | **191** | **39,176** | |
| `ui/src/` | 93 | 19,190 | the React workbench: 55 components plus pure logic modules (`layout`, `tabs`, `parity`, `swarm-model`, `md`) |
| `android/app/` | 103 Kotlin files | 24,661 | VARA Mobile (Jetpack Compose); its own unit and screenshot tests are 34 files / 4,410 lines |
| `tests/` | 192 test files | 28,821 | Vitest, run on Linux, Windows and macOS × Node 20/22 |

There are exactly **four** runtime dependencies (`ink`, `react`, `zod`, and `qrcode-generator` for the pairing QR code; `tests/docs-size.test.ts` keeps this sentence equal to `package.json`). The HTTP/SSE clients, the MCP client, the DevTools protocol browser driver, the static file server and the cron spec parser are written against the Node standard library — that is why the install is small and the transitive supply-chain surface is nearly empty.

---

## 2. The execution loop

`Engine.run()` loops until the session reaches a final or waiting state:

0. **Intent routing** (`routeIntent`, using `classifyIntent` in `intent.ts`) — before the first turn: what kind of message is this? A session pinned by hand (TASK/GOAL) is not classified; unfinished work stays work; anything else is classified, and the model has the last word through the `escalate` tool. Chat has no tools, a question has read tools, work has all tools. **A text-only reply in chat/question ends the turn** (`ready`) — no repeating.
1. **Late instructions** — any follow-up the user typed while it worked is injected at the start of the next safe turn, and its turn is recorded (`appliedAtTurn`) so it is transparent.
2. **Budget check** — `maxTurns` / `maxDurationMs` / `maxModelCalls`, counted from the start of the current run, with the limits set now; `0` = no limit (`core/budget.ts`). Warnings at 70% (review requirements), 80% (stop non-essential work) and 90% (mandatory checkpoint report); each fires once.
3. **Model call** — system message (`prompt.ts`) + transcript (compacted) + follow-ups.
4. **Tool execution** — every call goes through the single `authorize()` (see §4). The result is recorded as a `tool` message.
5. **Stall detection** — turns with no text, no tools and no evidence move the session to `waiting_user` instead of burning budget; the stall counter only resets on real progress (a successful tool or a completion claim).
6. **Repeat** until completion, failure or the user stops it.

**Against repeated failure:** two failures in a row of the same tool force a change of strategy, not a blind retry. Identical consecutive tool calls are detected as a loop.

**Broken JSON from the model:** models sometimes emit truncated JSON in a tool call. `repairTruncatedJson()` fixes it when possible; otherwise the error goes back to the model as text it can act on instead of crashing the loop.

---

## 3. State machine

`SessionState` in `types.ts`; every transition has a recorded reason (`stateReason`):

| State | Meaning |
| --- | --- |
| `idle` | Created, not started |
| `running` | The loop is active; accepts follow-ups at safe points |
| `ready` | A chat/question was answered; waiting for your next message |
| `waiting_user` | The agent stopped and waits for your decision (or progress stalled) |
| `paused` | You paused it — state saved, messages queue up |
| `interrupted` | The process died mid-turn — **the previous turn is not assumed to have succeeded** |
| `completed` | Requirements verified and evidence recorded |
| `failed` | Attempts/budget exhausted, with a reason |
| `stopped` | Stopped by hand |

**Recovery from interruption:** a session opened while saved as `running` becomes `interrupted` with an explicit note to the model: inspect what is in the folder and continue — do not assume the earlier step worked. This prevents the worst case: building on an assumed foundation.

---

## 4. Tools and permissions

| Tool | plan | build |
| --- | --- | --- |
| `read_file` `list_dir` `glob` `grep` | ✓ | ✓ |
| `git_status` `git_diff` `git_log` | ✓ | ✓ |
| `write_file` `edit_file` `delete_file` | ✗ | ✓ |
| `shell` | ✗ (forbidden outright — it would bypass the write ban) | ✓ with command policy; risky commands wait for the owner's yes (step 5) |
| `git_commit` | ✗ | ✓ |
| `gh` | ✗ | ✓ (writes need publishing enabled; VARA decides from the arguments what is a write: only known reads such as `repo view`, `pr list`, `search`, `api` with GET pass without it) |
| `ask_user` | ✓ — pauses the session until you answer | ✓ |
| `delegate` `skill` `escalate` | ✓ | ✓ |
| `switch_mode` | ✓ (needs approval) | ✓ (needs approval) |
| `skill_write` `skill_toggle` `mcp_manage` | ✗ | ✓ (each needs approval, §7.7) |
| `complete` | The / and @ menus in the message box (Tab or Enter picks) | same |
| MCP tools (`mcp__<server>__<tool>`) | only those the server marks read-only | ✓ |

**The core principle:** permissions are **enforced on the tool itself**, not by telling the model not to write. The only path to execution is `authorize()` in `tools/permissions.ts`:

1. `checkToolAllowed` — `plan` mode rejects any tool that is not `readonly`.
2. A per-tool `guard` (injects `cwd`, checks paths…).
3. `checkModePolicy` — the session's **custom mode** (§7.6.1) can only add refusals: tool allow/deny lists, hidden from the model as well.
4. `checkCommandAllowed`:
   - **Always destructive:** `rm` or `find -delete` aimed at the root or the home folder in any spelling (`rm -rf /*`, `rm -fr ~`, `rm -r "$HOME"`, `--no-preserve-root`, `find / -delete`) or at a whole system folder (`/etc`, `/home`, `/usr`, `C:\Windows`…; a path inside one is not refused), the same after `cd /`, `chmod -R`/`chown -R` on them, `dd of=/dev/sd…`, `mkfs`, `format C:` … → flat refusal. Each command of a line (`a && b; c | d`) is checked with its quotes removed.
   - **Publishing:** `git push` (also behind git's own options: `git -c k=v push`, `git -C dir push`), `gh repo create/edit/delete`, `gh api POST/PATCH/DELETE`, `npm publish`, `docker push` … → refused unless `allowPublish` is on for that session.
   - **Custom-mode command lists** (`allowCommands` / `denyCommands`), evaluated last. With an allow list, substitution and redirection (`` ` ``, `$()`, `<`, `>`) are refused because they hide a second command. A line splits on `&&`, `||`, `;`, `|`, `|&` and a single `&` (also inside quotes, so `curl "…?a=1&b=2"` counts as two parts, as quoted `;` and `|` already did). A deny list is also matched against what is inside `$()`, backticks and `sh -c "…"`, with paths (`/bin/rm`), `\rm`, `X=1` and wrapper words (`env`, `sudo`, `xargs`, `timeout`…) taken off. **A deny list is an accident guard, not a sandbox** (`python3 -c`, scripts and aliases are out of its sight); an allow list is the real restriction, and neither replaces running untrusted work in a container.
5. `commandApproval` — run by the `shell` and `preview` tools themselves, after step 4, so the model cannot skip it. `agent.shellApproval` (owner only; the agent cannot change it) decides which commands need a yes:
   - **`risky` (default):** commands that can lose work or change the machine — recursive deletes (`rm -r`, `find -delete`, `Remove-Item -Recurse`, `rmdir /s`), `git reset --hard`, `git clean -f`, `git checkout -- .`, `git push --force`, `sudo`, `chmod/chown -R`, `curl … | sh`, `kill -9`/`pkill`, `shutdown`/`systemctl stop`, `docker system prune`/`rm`, `DROP TABLE`. The list is `RISKY_COMMANDS` in `permissions.ts`; each entry says what the owner is told.
   - **`all`:** every command asks. **`off`:** none asks — only where the folder is disposable (a container per customer, a CI box).
   - **Who answers:** the person watching, through the same approval card as §7.7 (terminal: `/approve` · `/deny`; browser: Allow · Decline). A headless run (`vara run`, `vara schedule`), a guest's session and a sub-agent have nobody to ask, so the command is **refused** with a way out, never run silently and never left waiting. `vara run --yes` turns the questions off for that run; `vara eval` turns them off because each task runs in a throwaway folder.
   - A regular-expression list cannot catch every way to lose work (a script can do anything its author wrote). It is a guard for the common cases, not a sandbox: on a machine that matters, keep guests on Plan and use `all` when you are unsure.
   - **Per session (permission modes):** the owner can override the setting for one session, from the browser or the phone (`POST /api/sessions/:id/permissions`, or `permissions` when creating it). **`ask`** = every command asks; **`risky`** = as above; **`auto`** = no command asks; **`bypass`** = the highest permission, at the owner's own responsibility: nothing asks and nothing waits — publishing (`git push`, `npm publish`…), opening private files, using the folder's own files (in that chat only; nothing is saved to the trusted list), changes to VARA itself and memory, the desktop tool, and the guarded steps after outside text (below) are all answered yes at once, headless and in sub-agents too. Only the owner can set it: a guest, even inside the session, gets 403, a guest's session never runs in bypass, and a guest's turn in the owner's bypass chat works at the guest's level, never with bypass power (`Engine.ownerBypass`). Plan mode and a custom mode's limits still bind. In every mode the commands aimed at the whole machine (`rm -rf /`, `rm -rf ~`, `mkfs`, `dd of=/dev/sd…`) stay refused. The session view reports the mode in effect (`permissions`). In the browser the picker sits beside the mode in the message box, and on the start screen for a new session ("Default permissions" sends nothing and keeps the host's setting); bypass is drawn in the warning colour and its tooltip says what it allows. The picker is only a control: the host checks the owner and the value on every request. In the terminal: `/permissions [mode]` (the current session, or the next one from the start screen) and `vara run --permissions <mode>` (that run only).

---

## 5. The proof path (the heart of the project)

```
The model calls `complete` ──► rejected unless every requirement is covered by number
      │
      ▼
The ENGINE (not the model) gathers evidence independently:
   • files actually changed
   • git status
   • the configured verify command (e.g. npm test) — real exit code
      │
      ▼
Verification failed? ── yes ──► rejection + clear reason; the session carries on or fails
      │ no
      ▼
Accepted + evidence log (EvidenceRecord) in the session
```

- `activeRequirements` holds every active requirement: the original ones plus every applied follow-up. `complete` is rejected when the model ignores a requirement added along the way.
- **`verifiedRequirements` is mandatory:** "verified 0 of 0" is not success — the model must answer each requirement by number.
- **Checked or not, said plainly.** With no verify command set (per chat, or `defaultVerifyCommand` in Settings → How it works), acceptance rests on requirement coverage and the model's own report. The session still completes, but `completionClaim.checkedBy` is `null` and the `completed` and `session_summary` events carry `checkedBy: null`. The web shows **done · not checked** in amber, with a note on how to set a command, and the terminal heading says *NOT CHECKED AUTOMATICALLY*. When a command ran and passed, `checkedBy` names it ("Checked by `npm test`"). A completion never reads as proven when nothing proved it.
- Evidence is written to `session.evidence` **by the engine only**. The model cannot write the evidence log.

---

## 6. Cost truthfulness (unknown ≠ 0)

The problem: a system shows "cost $0.0000" as if it had been measured when it had not.

VARA's answer has two layers:

1. **A call ledger** (`ModelCallRecord[]`): every model call is recorded on its own — tokens as reported by the provider (`usageSource: 'provider'`) or as estimated (`'estimated'`), and the cost or `null` with a reason. Session totals are **derived from the whole ledger**, never added in place, so nothing is counted twice on resume or restart.
2. **The golden refusal:** tokens that were not reported stay `null`, never 0. Cost is computed only from explicit pricing in the model registry (`llm/registry.ts`); otherwise `costUsd: null` and `unpricedCalls` counts the unknowns.

Interfaces show `unknown` honestly (with a `+` when part of the cost is unpriced) and never fake a zero.

---

## 7. Model layer

- **No SDK:** direct HTTP to the provider with SSE streaming (`llm/sse.ts`), two equal providers:
  - `openai.ts` — any OpenAI-compatible endpoint.
  - `anthropic.ts` — the Anthropic API, including extended-thinking blocks.
- **Event contract** (`provider.ts`): `text` (the answer), `thinking` (the model's reasoning — shown scrubbed and **not** written to the audit log, because thinking is display evidence, not proof), `retry` (the request goes out again: why, which try, when), `done` (result + usage), `error`. The engine turns the first moment of a call and each `retry` into `model_wait`, live only like `thinking`; the session view carries the current one as `waiting` (owner only). A provider that sends no byte for the limit in `llm/patience.ts` ends the call with a reason of its own (`provider_silent`).
- **Retry** (`retry.ts`): only transient errors (429/500/502/503/529), exponential backoff with jitter and a cap. 4xx errors are never retried — a client error is not transient.
- **Provider construction:** `provider.ts` builds the provider from config; `runtime.ts` resolves the key (vault first, environment variable as fallback) and refuses to build the provider if `apiKeySecret`/`apiKeyEnv` hold a key instead of a name (`config/refs.ts`).
- **Providers and discovery** (`config/providers.ts`, `llm/presets.ts`, `llm/discovery.ts`): `providers` in the config holds each provider (protocol, URL, secret name, models); `provider` stays the active one, so the rest of the code is unchanged. Models are listed from the provider's own `/models`, and a model is proven with a tiny real request (green = answered, red = failed with the reason, 429 = unknown). Nothing is tested automatically (it costs money).
- **Model registry** (`registry.ts`): context window and pricing per known model. An unregistered model means unknown pricing, hence cost `null` — correct, not a guess. Its window is taken as 128K until it is known.
- **A model's thinking goes back to it** (`openThinking` in `provider.ts`, `openai.ts`): OpenAI-compatible servers that show it (`reasoning_content`, OpenRouter's `reasoning`) get it back in the same field, never another model's. Without it such a model starts over at every step, and DeepSeek refuses the request. A server that knows no such field gets the request again without it. It counts in the context, and old thinking is shortened together with old tool output.
- **Context per model:** manual → reported by the API → built-in registry → marked "assumed"; the output reserve is capped at a quarter of the window. A provider that refuses a request as too long teaches the session its real limit: the conversation is shortened and sent again.
- **A lost connection does not end the work** (`runTurn` in the engine): a request that broke off, or met a busy provider, is sent again up to three times, after 2, 8 and 20 seconds.
- **Usage normalisation** (`usage.ts`): unifies the providers' formats and honestly distinguishes "the provider reported" from "we estimated".

## 7.1 Thinking (`llm/capabilities.ts`)

`thinkingSupport({type, baseUrl, model})` decides from the model id and endpoint whether the model supports thinking and by which mechanism: `effort` (OpenAI o-series/gpt-5, Gemini), `budget` (Claude 3.7 and 4.0–4.5: extended-thinking token budget), `adaptive` (newer Claude: adaptive thinking + `output_config.effort`), `openrouter`. An unknown model means no support, so **no parameter is sent**. The level is stored per model (`models[id].thinking`) and sent only on **work** turns. With Anthropic, signed thinking blocks are kept (`reasoning`) and returned with tool turns, as the API requires.

For Claude, `claudeThinkStyle()` reads the generation from the id and `anthropicThinkingPlan()` builds every thinking-related field of the request:

| Style | Models | Work turn | Turn without thinking |
| --- | --- | --- | --- |
| `budget` | 3.7, 4.0–4.5 | `{type:'enabled', budget_tokens}` | no field |
| `opt-in` | Opus 4.6–4.8, Sonnet 4.6 | `adaptive` + effort | no field |
| `default-on` | Opus 5, Sonnet 5 | `adaptive` + effort | `{type:'disabled'}` |
| `always-on` | Fable 5 | `adaptive` + effort | `adaptive` + effort `low` (cannot be switched off) |
| `bound` | Haiku 5.5, Sonnet 5.5, Opus 5.5, Fable 5.1+, later generations | `adaptive` + effort + `block_binding: drop_block` + beta header | the same with effort `low` |

`bound` models tie each thinking block to the exact conversation before it. VARA compacts and trims old turns, so a replayed block can stop matching; `drop_block` makes the API drop that block instead of rejecting the request. `display: 'summarized'` is sent so the reasoning stream is not empty (it changes what is shown, not what is billed). A `refusal` stop reason (a safety classifier declined) is reported as an error, not as an empty answer.

## 7.2 The cost-saving engine (in `engine.ts` and `anthropic.ts`)

| Mechanism | Effect |
| --- | --- |
| **Stable prefix** | The system message does not change between turns; what does change (turn number, latest evidence) goes in a final `[STATE]` message. This is what makes providers' caches work. |
| **Anthropic `cache_control`** | On the system message, the tool list and the last message. |
| **Compaction** (`compactIfNeeded`) | Nothing is shortened until the conversation fills 60% of what a request may hold (100K tokens at most). Then old tool output goes down to half of that **in one batch**, oldest first; the last 16 messages stay intact, and the full text stays in the audit log. A little on every turn would break the provider's cache each time and make the agent read again what was taken from it. |
| **Token-budget trimming** | `toModelMessages` honours the real `requestBudgetTokens`: newest to oldest, dropping the oldest tool outputs first; a message that carries `toolCalls` is never dropped. |
| **No repeated reads** | A full `read_file` of a file whose mtime is unchanged and whose content is still in the conversation is answered instantly without sending it again. |
| **Model routing** | `agent.cheapModel` for chat, questions and sub-agents. |
| **Sub-agents** | A small clean context instead of inflating the main conversation. |

**Cost engine v2** (full detail, research and measured numbers: [COST.md](COST.md)) adds, all in new files except a few small hooks in `engine.ts`:

| Mechanism | File | Effect |
| --- | --- | --- |
| **Model router** (strong / standard / cheap, quality floor, escalation, hysteresis, eco, visible reason) | `core/router.ts`, `core/cost-wiring.ts` | the engine asks `decideRoute()` every turn and emits a `route` event; tiers may live on another configured provider (`EngineOptions.providerFor`) |
| **Output compression** + `tool_output` + identical-output pointers | `core/outputs.ts`, `tools/repo-tools.ts` | long command output keeps head, tail and error lines; the full text is stored per session and one tool call away |
| **Repo map**, `read_symbol`, outline for long files | `core/repomap.ts`, `tools/repo-tools.ts`, `tools/fs-tools.ts` | find code without reading files |
| **Summaries** of old turns (R5) | `core/summarize.ts` | one cheap-model call; messages are marked `summarized`, never deleted |
| **Four Anthropic breakpoints**, `prompt_cache_key` | `llm/cache.ts`, `llm/openai.ts` | cache survives unusual turns |
| **Waste control**: loop stop, skipped re-verification, parallel read-only tools (R4) | `engine.ts` | active when `EngineOptions.costSettings` is present |
| **Usage meter**: limit, pace, plan-percentage calibration, savings report, eco | `core/usage-meter.ts`, `core/cost-report.ts`, `server/cost-api.ts` | ledger `~/.vara/usage.jsonl`; `/limit`, `/savings`, `/route`; web `CostMeter`/`CostBoard` |

**A chat's own provider.** `config.provider` is the default. A chat whose model was chosen from another provider keeps that provider's name in its own config, and `chatConfig()` (`config/providers.ts`) gives it the settings with that provider in place. That view is only read: whatever the chat changes starts from the real settings, or the choice of one chat would become everybody's default. Keys are resolved per call, prices are the provider's own, a guest cannot name a provider, and a chat whose provider was removed goes back to the default.

**Models of the person's OpenCode (`src/opencode/`).** `server.ts` runs one `opencode serve` on this machine, with a password, an empty folder, a database of its own and none of the person's plugins or MCP servers. `bridge.ts` offers VARA's tools to it over MCP at a secret loopback address. `provider.ts` is an ordinary `Provider`: a chat is one OpenCode session, a tool call ends VARA's turn and waits (for hours, when a person has to allow it) until the engine comes back with the result, and a changed history starts a new session with the story as text. So permissions, proof and limits are the engine's, as for every model. OpenCode reports what a step used only after its tools ran: such a turn is marked `late` and its ledger entry is written with the next one, never as unknown.

**Signing in instead of a key (`src/signin/`).** `flows.ts` opens a loopback door for one browser answer, with `state` and PKCE; for ChatGPT it follows OpenAI's flow for open-source programs and checks the signed identity. `tokens.ts` keeps the result in the vault under the name the key would have, and `resolveApiKey` gives out a token that is good now, renewed once however many ask. `llm/responses.ts` is the Responses API as the plan route wants it. The two addresses `opencode://local` and `chatgpt://plan` stand where a web address would, so older versions can still read the settings.

**How heavy a request is.** Four characters a token is wrong for Arabic, Chinese and dense code. After each call the engine compares its count with what the provider reported (`Session.tokenScale`) and plans with that. A refusal as too long is recognised in the providers' own words (`TOO_LONG` in `core/problem.ts`), and the request is made smaller and sent again, files written in old calls included.

Every mechanism that changes what the model sees (compression, summaries, outline, loop stop, parallel reads, verification reuse) is off unless `EngineOptions.costSettings` is present, and the router with no tiers configured reproduces v0.4.0's model choice; `makeSessionRunner` passes everything through `costExtras()`. Always on: compaction keeps error lines, the four Anthropic breakpoints, two guidance lines in the work prompt, and the `route` event.

Counters live in `session.savings`, shown by `/cost`, the terminal side panel and the web *Cost* tab (which also estimates dollar savings from cache and compaction when pricing is known). Sub-agent cost is added to the parent's ledger so the numbers stay honest.

## 7.3 Sub-agents and the swarm (`delegate`)

`delegate` calls `Engine.spawnSubagents`, which validates a plan (`planSwarm` in `core/swarm.ts`) and runs it (`runSwarm`). A plan is up to `maxTasks` tasks; each may have an `id`, a **role** and `dependsOn`.

- **Roles:** `researcher` and `reviewer` are read-only, `implementer` and `tester` may edit files; a role adds its instructions to the sub-agent's prompt. An explicit `kind` beats the role; in PLAN mode every task is read-only.
- **Your own agents (`core/agents.ts`, tested in `tests/custom-agents.test.ts`):** a name, a role (its instructions), a colour (`blue`, `green`, `purple`, `orange`, `red`, `teal`, `pink`, `yellow`, `gray`), a one-line description, and whether it may change files. Kept agents are in `config.json` → `swarm.roles` (older entries without a colour get purple); an agent for one chat only is in that session's `config.agents` and never shadows a kept one. The main agent's prompt lists them (`# Your agents`). Writing `@Name` hands the request to that agent through `delegate` (role `Name`); a short message that names an agent is treated as a question, not small talk, so its sub-agent reads only unless the message asks for a change. `agent_manage` lets the agent create, edit or delete them (scope `chat` or `kept`), always with approval, only in the owner's sessions; names are a letter then letters, digits, `-` or `_` (max 24), never a built-in role, and a role that looks like a secret is refused. A guest's own session gets no kept agents (not in its prompt, its `delegate` roles or its session view), only agents made in that chat; the owner's shared sessions keep them (tested in `tests/guest-agents.test.ts`). **Web** (`ui/src/components/MyAgents.tsx`, tested in `tests/agents-web.test.tsx`): Settings → How it works → Your agents edits the kept ones through `GET /api/manage/agents` and `PUT|DELETE /api/manage/agents/:name` (owner only, the same checks as `agent_manage`, run on the host); the session view carries `agents` (name, colour, description, kind, scope; never the instructions) for `@` completion, coloured `@Name` tags in messages, and the Agents panel.
- **Shared task list:** every sub-agent is shown the whole plan (who does what) and, for a task that depends on others, the reports of those tasks. A task starts only when its dependencies are done; if one fails, what depends on it is skipped and the rest still runs. A plan with an unknown id, a duplicate or a cycle is refused with a reason the model can act on.
- **Limits** (`config.json` → `swarm`, also Settings → How it works): `maxTasks` is 4 and `maxParallel` 3 unless the owner sets another size, up to 32 and 16 (the size `tests/swarm-load.test.ts` runs); `maxModelCalls` (default 120) is spent by the whole swarm and no new sub-agent starts after it; `maxCostUsd` stops new sub-agents once the **known** cost reaches it. Unknown cost is never counted as zero, so the call cap is the guard that always works.
- **One merged report:** a header (done / failed / skipped, calls, cost) and every report in plan order; if a file-editing agent ran, the parent is told to verify before claiming anything.
- **Live:** each status change is a `subagent` event (id, title, role, dependsOn, status `waiting|running|done|failed|skipped`, plus `swarm` — which `delegate` call —, `kind`, `steps`, and when finished `calls`, `costUsd` (`null` = unknown, never 0), the scrubbed `report` and `cancelled`); a `swarm_report` event carries the merged report and totals. The terminal shows them in the conversation, in a side-panel section and in `/agents` (§9); the browser as a board.
- **Cancel:** `Engine.cancelSubagents(id?)` (via `SessionRunner.cancelAgents`) stops one running sub-agent or, with no id, the whole swarm: running ones are stopped (`child.stop()`), queued ones are skipped (`runSwarm`'s `shouldStop`), a cancelled agent reports `failed` + `cancelled`, and what depended on it is skipped by the normal rule. A sub-agent that ends *paused / stopped / interrupted* (a provider error, its own budget) is reported **failed**, whatever text it left.
- **Using it well:** the work prompt (`DELEGATION_NOTE` in `core/prompt.ts`) and the `delegate` description say: send every independent task in ONE call (they run together), give roles, make prompts self-contained, order with `id`/`dependsOn`, verify the merged report. `tests/delegation-eval.test.ts` measures it with a scripted model: three reviews in one call overlap (peak concurrency 3, measured), a dependency serialises, a failure skips dependants, a cancel stops one agent.

Each agent is an **ephemeral** session (not saved, events not logged) with the parent's mode **and custom-mode policy**, the parent's per-session skill/MCP switches, a small budget (25 turns for `work`, 12 for `explore`), the cheaper model, and no `delegate` of its own. Its model calls are added to the parent's ledger.

## 7.4 MCP (`src/mcp`)

`McpClient` speaks JSON-RPC over stdio (JSON lines) or HTTP (JSON/SSE with `mcp-session-id`). `McpHub` manages connections in the background (a broken server does not affect the others) and turns server tools into `Tool`s named `mcp__<server>__<tool>`, with the server's raw JSON schema. `readOnlyHint` decides what runs in PLAN and in questions. **Secrets:** the config holds vault secret names (`secretEnv`, `bearerSecret`), never their values. `src/mcp/input.ts` turns what a person types (a command line or a URL) into a server config.

**A key for a custom remote server (Settings → Tools).** Adding a URL offers *Sign-in: None / Key or token*. A key goes to the vault under a name derived from the server (`MCP_<NAME>_KEY`, never one the caller picks, and never one a provider, connector or another server already owns: 409); the config holds only the name — `bearerSecret` for the `Authorization` header (sent as `Bearer <key>`), or `headers: { "X-API-Key": "${MCP_<NAME>_KEY}" }` for another header. Header names are token characters only; transport headers (`Host`, `Content-Length`, `Cookie`, `mcp-session-id`, …) are refused, and so are keys with line breaks. A server that answers **401/403**, or whose key is missing from the vault, is marked `needsAuth` (`McpAuthError`): the screen says it needs a key or a sign-in and offers **Enter key** (`PUT /api/manage/mcp/:name/key`, owner only) instead of the raw reply, which is never kept because it can echo what was sent. Removing the server deletes its own derived key and signs out an OAuth server.

**A browser sign-in for a custom remote server.** The same choice offers *Sign in* (OAuth). The flow is the connectors' one (`src/mcp/oauth.ts`: discovery, dynamic registration, PKCE, tokens only in the vault under `OAUTH_TOKENS_<NAME>`), reached at `POST|GET|DELETE /api/manage/mcp/:name/login`, `POST …/login/code` and `POST …/logout` (owner only). It is open only for a configured server reached by URL; a local command is refused, and so is a name whose vault entry another server or connector maps to (`a-b` and `a_b`: 409). After the sign-in the server switches to `oauth: true` and drops the key it used before (its own derived name only). A server that is not signed in is `needsAuth`, so the row offers **Sign in** (and **Enter key** for a server that is not OAuth).

**Editing a server.** Each row in Settings → Tools is one line (state, name, local or remote, tools count, on/off); tapping it shows where the server runs, its tools and its actions (Edit, Replace key, Sign out, Reconnect, Remove). A server that asks for a key or sign-in says so without a tap. *Edit* changes the command or the URL (`PATCH /api/manage/mcp/:name {input}`, owner only); the name stays, since its key and sign-in are stored under it. A command stays a command (its environment and `secretEnv` kept) and a URL stays a URL. A URL that moves to **another origin** drops the key (`bearerSecret`, every header, and the derived vault entry when nothing else uses it) and the sign-in instead of sending them to the new host; any URL change of a signed-in server signs it out. A connector's server is changed under Connectors.

### 7.4.1 The shelf: tools that are not sent with every request (`tools/shelf.ts`)

Every tool definition is paid for on every request. The tools that change VARA itself (settings, skills, modes, agents, MCP servers, connectors) are needed once in many sessions, and a few MCP servers can bring a hundred tools. Those wait on a shelf: the management tools always (except `switch_mode`), and MCP tools once their definitions pass 10,000 characters. The model gets two small tools instead: `find_tool` returns the matching tools with their arguments, `use_tool` runs one. The engine opens `use_tool` **before** anything else looks at the call, so `authorize()`, approvals, plan mode, custom modes, records and the display all see the real tool. The two definitions never change, so finding a tool does not disturb the prompt cache. Tested in `tests/shelf.test.ts`.

## 7.5 Skills

`discoverSkills(cwd)`: built-in → `~/.vara/skills` → `<project>/.vara/skills` (the later one wins a name clash). The index (name + description) goes in the system message; the body is loaded through the `skill` tool only when needed. Skills named in `skills.disabled` are hidden from the agent.

The built-in skills are in `core/builtin-skills.ts` (`/skills` lists them). A description is at most 60 characters, so all of them together cost under 300 tokens in a request; the steps themselves cost nothing until one is opened. `tests/builtin-skills.test.ts` keeps both limits and checks that a skill names only tools that exist.

---

## 7.6.1 Custom modes (`core/modes.ts`)

`config.json` → `modes` (or Settings → How it works in the browser) defines named modes. A mode **stands on** `plan` or `build` and can only narrow it: `allowTools` / `denyTools` (wildcards like `mcp__github__*`) and `allowCommands` / `denyCommands`. The session stores the base in `config.mode` — so every existing plan/build rule still runs first — and the name in `config.customMode`. The policy reaches `authorize()` through `ToolContext.modePolicy`, is also used to hide refused tools from the model, and is inherited by sub-agents. A name that no longer exists fails **closed** (read-only). A guest can only pick a mode whose base is within their grant. Select with `/mode <name>` or `Tab` (cycles) in the terminal, or the selector next to the message box.

## 7.7 Self-management with approval (`tools/self-tools.ts`, `core/selfmanage.ts`)

Four tools let the agent change its own setup: `skill_write`, `skill_toggle`, `mcp_manage`, `switch_mode`. None acts alone: the tool calls `ctx.approve()`, the engine emits `approval_request` with the exact change (the full command line of an MCP server, the full text of a skill), puts the session in `waiting_user`, and waits. The owner answers with **Allow / Decline** in the browser (`POST /api/sessions/:id/approvals/:aid`) or `/approve` / `/deny` in the terminal; stopping the run declines. No approver means *denied*: headless runs, sub-agents and **guests' agents** (the host gives an admin port only to the owner's own sessions) cannot use these tools at all. The change itself goes through `AdminPort` — one implementation shared by both front ends. A custom mode that does not list a tool cannot use it; `skill_write`, `skill_toggle` and `mcp_manage` are build-only, `switch_mode` also works in plan.

**The card's grammar (`core/approval-rules.ts`, tested in `tests/approval-grammar.test.ts`).** An approval request carries its folder, whether a person must answer every time (`alwaysAsk`: private files, sending data out after outside text, shell reach outside the folder, trusting a project folder, guarded self-management after outside text), whether it can be edited before approving (`editable`/`editLabel`/`editValue` — shell and preview commands, a memory note, a web-fetch address, MCP arguments as JSON, `gh` arguments; the edited text is what runs and goes through every gate again), and the rule it proposes (`rule.kind`/`rule.pattern`). The answer (`ApprovalDecision`) is scope (`action`/`session`/`folder`/`all`) × duration (`once`/`hour`/`day`/`always`) × rule kind (`exact`/`prefix`: more arguments, never a second command after `;`, `&&`, a pipe, a redirect or `$(…)`/`action`), plus the optional edited text; the host validates it (`validateApprovalDecision`) and refuses a bad one with 400 rather than turning it into a plain yes. Session rules live on the session, folder/all rules in `~/.vara/approval-rules.json` (0600, capped, pruned when expired); patterns are stored secret-scrubbed. Text over 500 characters or holding a secret cannot be told apart from another once stored, so it is marked `rule.partial`: it can be allowed once, or by action, but not remembered word for word (a remembered decline still applies). `GET /api/manage/approval-rules` lists every folder and everywhere rule and `DELETE …/:id` forgets one (web Settings → Permissions; app: Remembered choices). A matching deny beats a matching allow at any scope; rules never apply inside sub-agents, for guests, or during a guest turn, and `alwaysAsk` requests neither save nor use them. Every decision is recorded on the session (last 100: who, when asked/decided, waited time, scope/duration/rule, edited text, auto-rule/expired) and the session view derives `proofReceipt` (state, checked-by, evidence counts and latest, approvals waiting, last 10 decisions for the owner) plus `approvalRules` with `DELETE /api/sessions/:id/approval-rules/:ruleId` to forget one. Bypass mode still answers non-human approvals without a card and records no decision receipt. The terminal card states the proposed rule and that `/approve` means allow once; the full grammar is web/app.

**A system-aware agent (`core/systeminfo.ts`, `tools/system-tools.ts`).** The agent also knows its own environment, like an assistant that can open its own settings. `AdminPort.system` (only in the owner's own sessions — the host never gives it to a guest, a sub-agent or a headless run) adds:
- **`vara_system` (read-only):** `self` (read from the running program, `core/self.ts`: version, where it runs, this session, its folder and attachments, the model and whether it sees pictures, every tool offered in this request and why others are not, the browser's state, permissions and limits; never shortened), `overview`, `features` (what VARA can do, live: each feature's purpose, whether it is on here, the agent's tools for it and where this person changes it on their screen; `core/feature-map.ts`, tested in `tests/feature-map.test.ts`; the prompt tells the agent to answer questions about VARA from it), `settings`, `providers`, `skills`, `skill <name>`, `mcp`, `connectors`, `modes`, `sessions` (this folder, another `folder`, or `all`), `session <id>` (`summary|transcript|usage|evidence`), `usage`, `update`, `host`. Offered in questions, plan mode and work turns of a session that can ask the owner; never in plain chat.
- **Changes, each behind `ctx.approve()` with the exact change on the card:** `skill_delete`, `mode_manage` (create / replace / delete a custom mode), `setting_change` (every setting is one of three: changed on this card, changed with a tool of its own, or by the owner by hand with the reason; `tests/self-control.test.ts` holds that against the whole of `ConfigSchema` and takes each one through a no, a yes and an undo. By hand stay publishing, `agent.shellApproval`, `agent.privacy`, `agent.kinds`, `agent.desktop`, the verify command, notes without asking, gateways, outside agents, providers and keys. The card is worded in the person's language, `core/setting-cards.ts`: the name, the value now, the value after. What cannot be done, or is so already, gets no card), `model_use` (a model of a provider that already has a key: it is asked for one word first; a run keeps the provider it started with, so another provider's model takes over with the next message, `Session.nextModel`), `connector_manage` (a missing token is asked for on the card: `ApprovalRequest.secret` names it, the typed value goes from the request to the vault in `server/http.ts` and never into the session, the log or the model; GitHub uses its read-only address unless `write` is asked for; "connected" is said only when the server answered, and a refusal is put back). With `skill_write`, `skill_toggle`, `mcp_manage` and `switch_mode` from above, "make me a skill", "install an MCP server", "turn off skill Q here", "switch to mode M" are all things the agent does itself, after a yes.
- **Undo (`core/self-changes.ts`, tested in `tests/self-changes.test.ts` and `tests/ui-changes.test.tsx`):** every config write the agent makes through its admin port is diffed into the exact keys it touched (`path`, before, after) and kept in `~/.vara/self-changes.json` (last 50); an agent made for one chat is recorded against that chat. `vara_system` topic `changes` lists them; `undo_change` (approval) puts one back: only those keys, and only while each still holds what the agent wrote, so a change made by hand since is never overwritten. A chat's own agent is undone only in that chat. The owner sees the same list in Settings → How it works → Changes the agent made, with Undo (`GET /api/manage/changes`, `POST /api/manage/changes/:id/undo`, owner only). The owner's own Settings changes are not recorded. Nothing new became changeable: this only reverses changes the agent could already make with approval.
- **Prompt and skills:** `SELF_MANAGE_NOTE` (static, so the prompt stays cache-stable) is added only when the port exists; built-in skills `create-skill`, `setup-mcp` and `vara-environment` teach the procedure.

**How things stand, not where to look (`core/live-state.ts`).** `self` and `features` count what the settings do not say, on every call: notes, skills, MCP servers and their state, the GitHub sign-in with the repositories opened, scheduled jobs with their next run, guests and invites, workspaces, paired phones, a newer version. What cannot be read says so.

**The Android app knows itself as well (`AppSelf.kt`, `engine/Self.kt`, tested in `SelfTest.kt`).** Its light agent has the same two tools, `vara_system` and `setting_change`, over the settings of the app (language, look, notifications, browser layout, updates, spending limit, letters of the terminal). The VARA in the phone's Linux reaches the harmless ones through the door that lends it the browser (`app`, `plan`, `set`; `core/phone-app.ts`) and asks on its own card; the spending limit and how the app updates are not offered there.

**Other chats (`agent.otherChats`, decided by the owner alone, in the settings or on a card the agent asks with; `core/chat-inbox.ts`, tested in `tests/other-chats.test.ts`).** One switch decides how far a chat reaches into the others: `off` (the default: reading another chat's messages costs tokens), `workspace` (chats in the same workspace; a chat in none reaches none) or `all`. `otherChatAccess()` is the single check, used by every path: `vara_system` `session` with `transcript` or `evidence` (the short `summary` and the `sessions` list stay available), `session_search` (never in a guest's chat), and the two tools offered only while the switch is on, in the owner's own top-level chats: `chat_read` (`list` / `read`: scrubbed, no thinking blocks, capped, fenced as untrusted data) and `chat_share` (behind `ctx.approve()`). A shared note goes to the target's `inbox.jsonl`, never into its `state.json`, and starts nothing: `SessionRunner.send()` adds one line to the next message someone sends there saying notes wait (who from, never their text), and that chat's agent reads them once with `chat_read` `notes`, fenced as `<shared-note>` and marked as information. So a note never becomes part of the user's request, is never repeated in the `[STATE]` note, and costs nothing unless read; the web host also shows it in that chat at once. Nothing is shared into a guest's chat or a chat shared with guests, and a guest's chat reaches nothing. With `agent.otherFiles` as well, `chat_read` `files` and `file` list and read the files in those chats' folders; private files (keys, `.env`) never, and nothing can be changed there. Both settings are under the hosted lock.

**A folder for every chat (`core/own-folders.ts`, tested in `tests/own-folders.test.ts`).** In the phone's Linux chats used to share `/root/work`. A new chat now gets a folder of its own there, named after its first words (`agent.ownFolder`; on by default where `VARA_RUNTIME` starts with `android`, a switch elsewhere). The chats that shared one are separated once, when the host starts: each gets a folder with the files it made or worked on, and undo goes on working there. Nothing is deleted: a file moves to the chat that used it last, others that worked on it get a copy (up to 300 MB; above that the chat is told where it is), and what no chat touched stays in the shared folder. A separation that was interrupted goes on at the next start. A chat in a project that the owner opened stays in that project.

**Where the person sees the agent (`core/surfaces.ts`, tested in `tests/surfaces.test.ts`).** Every client says who it is in `x-vara-client: <surface>; v=<version>; lang=<ar|en>`: `android-app` (the phone app, to the computer and to the phone's own Linux), `pc-web` (the browser), `tui`, `headless` (`vara run`, schedules) and `gateway`. `parseClientHeader()` takes only a known surface, a plain version and `ar`/`en`, at most 200 characters; anything else is ignored and the session keeps what it had. Create stores it in `session.config.client`; a message from another surface updates it, so the same session opened on the phone and then in the browser is answered for where it is read now. The engine adds where it runs itself from `VARA_RUNTIME` (`android-linux` when the app starts it in the phone's Linux, otherwise a computer). The prompt gets a "Where you are" section built from both, with the app's real screens in the person's language and the rule never to invent a menu path; `vara_system` topic `surface` returns the same facts, and every refusal that names a setting (other chats, owner-only settings) says where *this* person changes it, or says plainly that the app has no such screen yet and what to use instead. The header is a hint only: it grants nothing, and permissions are still enforced where the action runs.

**The privacy rule — enforced in code, tested in `tests/system-privacy.test.ts`:** no tool in this family can return a secret. The vault is asked for **names only** (`namesOnly`: the listing's `hint` carries the first characters of a value and is never passed on); provider keys are `vault | env | none` plus the secret's *name*; MCP `env`, headers and `secretEnv` are listed by name, URLs lose credentials, query and fragment, and arguments after `--token`/`--api-key`/… are hidden; everything else — other sessions' transcripts, skill bodies, server errors — goes through `scrubSystem` (`security/redact.ts`: everything `scrubAll` removes plus `password=…`-style assignments, JWTs, well-known token shapes and VARA's own 43-character token format) and transcripts are wrapped as `UNTRUSTED_SESSION_DATA`. No query takes a path: a session is found by id through the session store (an id is `[A-Za-z0-9-]{3,64}`), so nothing here can open `~/.vara/vault` or `~/.vara/host`. Sessions of other folders are readable only because only the owner's agent has the port.

**Per-session switches:** `config.disabledSkills` and `config.disabledMcp` hide a skill (from the prompt, so `/skill-name` refuses it) or an MCP server (its tools and its line in the prompt) for one session only. Browser: *Tools* tab of the side panel (`POST /api/sessions/:id/toggle`); terminal: `/disable <name>` and `/enable <name>`.

## 7.6 Hosting and shared sessions (`src/server`)

`vara ui` / `vara serve` runs a **host** on your machine: a local HTTP server (REST for commands + Server-Sent Events for live output, no dependencies). The engine, keys and folder are all yours; a guest sends text and receives events — no key ever reaches them.

| File | Responsibility |
| --- | --- |
| `access.ts` | Roles and powers (`Grant`), invites and guests (tokens stored only as SHA-256), and `authorize()` — **the single decision point** |
| `host.ts` | `VaraHost`: hosts sessions and runners, a per-session event buffer (replay with `after=id`; ids start from the clock, so they keep growing across host restarts, and a client resuming from before the buffer or a restart first gets a `resync` event telling it to reload), per-guest usage, per-session extras (insights, markdown export, stop, task↔goal, project file search for `@`) |
| `http.ts` | The server and its hardening; routes |
| `manage.ts` | `Manager`: owner-only management of providers, models, settings, skills and MCP (`/api/manage/*`). Every change goes through one queue and then `apply()`, which builds the provider **first** (a change that cannot work — e.g. a missing key — is refused before it is saved). Network and vault dependencies are injected for tests. |
| `paired.ts` | Paired phones: QR codes, the host key, signed challenges, revocation |
| `commands.ts` | `vara ui/serve/invite/guests`; owns the live config and swaps the provider when settings change |
| `ui-assets.ts` | Generated (git-ignored) from `ui/` by `scripts/build-ui.mjs`: the esbuild bundle of the React UI embedded as strings, served at `/`, `/join/*` and `/assets/*` with a strict CSP. The owner token arrives in `#token=`, is moved to sessionStorage and removed from the address bar; powers are computed on the server (`view.can`) and the UI only displays them. |

**API surface:** `GET /api/me`, `/api/models`, `/api/files?q=` (owner); `/api/sessions` (list, create), `/api/sessions/:id` (get), `…/messages`, `…/pause`, `…/mode`, `…/model`, `…/share`, `…/kind`, `…/stop`, `…/events` (SSE), `…/insights`, `…/export`, `…/folder` (owner: move a chat that points at a folder VARA refuses, such as a whole home folder, to a project folder; tested in `tests/session-folder.test.ts`); `/api/admin/*` (overview, invites, guests — owner only); `/api/manage/*` (providers, settings, skills, MCP — owner only).

**Also:** `POST /api/uploads` (raw bytes, `x-file-name`; returns an id to send as `attachments:[…]` with a message), `GET /api/sessions/:id/attachments/:file` (whoever can read the session), `GET|POST|DELETE /api/sessions/:id/preview` (owner only).

**Roles:** the owner (everything) · a guest with a `Grant`: `watch` (see the shared session), `sendShared` (write in it — the model receives it prefixed `[from <name>]`), `ownSession` (their own session in the same folder), `modelPolicy` (`locked` | `list` | `any`), `mode` as a power ceiling (`plan` = read-only | `build`) and `canChangeMode`, `canInterrupt`, caps `maxModelCalls`/`maxCostUsd`, and an expiry. Presets: `viewer` · `participant` · `collaborator`. The owner can edit or revoke a grant and it takes effect on the guest's **next request** (their agents are stopped within seconds).

**No chat works in a home, root or system folder, and private files stay private.** `security/wide-folders.ts` names those folders (the disk root, a home folder, `/etc`, `/opt`, `/tmp`…). `createSession` gives a chat started in one a folder of its own (`~/vara-chats/<id>`, `VARA_CHATS` moves it) and records where it was started (`config.startedIn`, said in the prompt); `authorize` refuses every disk tool for an older chat that still points at one; the host refuses such a folder as the folder for new chats and for a workspace. Private files are one rule (`security/secret-files.ts`): dot-folders except project ones, `.env`, keys and credentials. `security/private-access.ts` applies it to the owner's agent too: `list_dir`, `grep`, `glob`, `repo_map` and a whole-tree `git_diff` leave them out (the listing says how many), and `read_file`, `write_file`, `edit_file`, `delete_file`, a search inside one and `git_diff` of one ask the person every time (`approvePrivate`; nobody to ask = refused) — except in the owner's bypass mode, which opens private files like any file for that session whatever `agent.privacy` says (a guest is always `block`). `security/shell-reach.ts` does the same for `shell` and `preview`: a command that names the home folder (`~`, `$HOME`), a private file, or an existing place outside the chat's folder (except programs, temp files and device streams) waits for that yes. The owner's `agent.privacy` setting is `ask` (default), `block` or `open`; a guest is always `block`. The limit: the shell check reads the command's words, so a path built while the command runs (`$(…)`, a script the agent wrote) is not seen — it stops wandering and instructed reads, it is not a sandbox.

**Outside text cannot steer the agent into changing VARA or sending data out (`security/untrusted.ts`, tested in `tests/untrusted-gate.test.ts` and `tests/guest-turn-host.test.ts`).** A tool whose result is outside text — `web_search`, `web_fetch`, `browser`, `chat_read` and every MCP tool — marks the session (`Session.taint`: the kind of source, its site, MCP tool or guest name, and when), once, and emits `outside_read`; a guest's message in the owner's shared chat marks it too. From then on `ctx.approve()` (the guarded changes to VARA: settings, memory, skills, agents, MCP, connectors) names the source in the title and needs a person (`requestApproval(…, { human: true })`; headless = refused) — except in the owner's bypass mode, where the owner has taken that responsibility and nothing waits, `sendOutGate` in the shell tool does the same for a command that sends data to another machine (`sendsOut`: uploads and POSTs, a GET or a name lookup whose address is built from a command's output, inline Python/Node/Ruby/PHP/Perl that talks to the network, raw sockets, `scp`/`rsync` to a host, `ssh`, `git push`, `gh gist|issue|pr|api…`, package publishing), `preview` the same, the `gh` tool for a GitHub write, an MCP tool that is not read-only (`mcp/hub.ts`), the `memory` tool asks even when `memory.agentWrites` is `auto`, and `web_fetch` asks before an address whose query or path carries a long encoded payload (`urlCarriesData`). MCP results are wrapped like web pages (`wrapUntrusted`, naming the server), and `cleanHidden` removes Unicode tag letters, bidi controls and zero-width characters from both first. Sub-agents get the parent's `taint` and `guestTurn`, and bypass itself (so an owner's bypass helper is not refused for want of somebody to ask, and a guest's helper gains nothing), and a sub-agent that reads outside text marks the parent. A guest's message in the owner's shared chat carries the guest on its `FollowUp`; `Engine.injectFollowUps` sets `Session.guestTurn` when it delivers that message and clears it when it delivers one of the owner's, so the level follows the words the model acts on, not their arrival: the engine's tool context then uses the guest's mode, `guest: true` (no private files), an environment without vault secrets, no publishing, and at least `risky` shell approval. The session view carries `outside`, `outsideKind` and `outsideDetail`; the web and the app name the source in the person's language. Gateways serve only the paired owner chat (`gateway/chat-bridge.ts`), and guests cannot answer approvals (`resolveApproval` needs admin). The limits: commands are read by their words, as in the shell reach check, and a read-only MCP tool still runs, so its arguments reach that server.

**A folder's own instructions need the owner's yes (`security/project-trust.ts`, tested in `tests/project-trust.test.ts`).** What a folder brings — every instruction file `INSTRUCTION_FILES` reads, `.vara/skills/*/SKILL.md` and `.vara/memory.md` (`projectInputs`) — is fingerprinted (sha256 of names and contents) and checked against `VARA_HOME/trusted-projects.json` (keyed by real path, written atomically, mode 0600). `Engine.checkProjectTrust()` runs at the start of each top-level run, before skills load: `none` (no such files) and `trusted` use them; `new` or `changed` turn them off for this chat (`Session.projectOff`: `projectBlock` returns nothing, project skills are filtered out, `memoryBlock` leaves out the project notes, the `memory` tool refuses the project scope) and emit `project_untrusted`. Then, unless the turn is a guest's (`guestTurn` or a participant), the owner declined this exact fingerprint in this chat (`projectDeclined`), or the run has nobody to ask, the engine asks once with `requestApproval({ action: 'project_trust' }, { human: true })` (the owner's bypass mode trusts the folder at once, also headless); the detail lists the files, `scanForOrders` warnings and an excerpt of each. A yes stores the fingerprint and reloads them; a no is remembered for the chat. Sub-agents take the parent's `projectOff`. VARA's own writes after a yes (`memory` project notes, `skill_write` to the project, when the chat has not read outside text) refresh the stored fingerprint (`keepTrust`), so they do not ask again; anything else that changes the files does. The owner can trust from the session (`POST /api/sessions/:id/trust-folder`, owner only; the view's `projectOff` lists the files to the owner only), with `vara run --trust-project`, and review or forget folders in `GET /api/manage/trusted-folders` / `POST …/trusted-folders/forget`. The scanner (`scanFindings`: `hidden` = `cleanHidden` count, `override` = `ORDER_WORDS` in English and Arabic, `sends` = `sendsOut` per line, `private` = names `hiddenPath` treats as private) is also applied to skills: the `skill_write` approval starts with its warnings, and `Manager.skills()` (not built-in ones) and `Manager.proposals()` return `warnings`, which the web shows in the person's language and the terminal prints above a proposal. Warnings inform; they do not block. Limit: the scan reads words and can be avoided by wording; the yes is the control.


**A guest's agent never opens the owner's private files.** Its file tools (`read_file`, `write_file`, `edit_file`, `list_dir`, `glob`, `grep`) refuse or leave out dot-files except project ones (`.github`, `.gitignore`…), `.env` files, and key or credential files (`*.pem`, `*.key`, `credentials.json`…), the same rule as the file browser (`security/secret-files.ts`). The engine marks a guest's session (`ToolContext.guest`). A guest's shell, when a grant allows build mode, is not a sandbox: it gets no vault secrets, but it can read files a command can reach. Give guests plan mode in a folder with secrets.

**Guest caps are enforced where the work runs.** `maxModelCalls` bounds each run of the guest's own session too (the host passes it to the engine as a per-run cap, `callCap` in `core/runner-factory.ts`), so one message cannot run past it: the check before sending only stops the *next* message. A conversation has no turn or time limit, but one reply never runs past the model-call cap. `maxCostUsd` fails closed: once a call has run with no price (the provider reports none), the limit cannot be checked, so new messages and sessions are refused with that reason — give a guest on such a model a call limit instead. `maxCostUsd` also holds inside a run: the host gives the engine a cost ceiling for the guest's session (its cost so far plus what is left of the limit, `costCeiling`), checked before every model call, so one message can pass the limit by the price of one call at most (and a call whose cost becomes unknown stops the run). Limit: runs in the owner's shared session are the owner's (bounded by the owner's own per-run budget, not counted to the guest).

**A guest's agent never sees the owner's memory.** A guest's own session, and any shared session (where guests write and watch), get no `memory` tool and no memory block in the prompt (`core/runner-factory.ts`, `ownNotes()`, checked every turn, so sharing a chat takes effect from its next turn): the notes about the owner (`~/.vara/memory/MEMORY.md`), the project's and the chat's stay with the owner's private sessions. Tested in `tests/guest-memory.test.ts`.

**Workspaces (`core/workspaces.ts`, owner only).** A workspace groups the owner's chats: a name, instructions and an optional folder, stored in `workspaces.json`. A session points at one with `workspaceId`; before every run the host copies the workspace's current name and instructions into `config.workspace`, and `prompt.ts` adds them to both the work and the conversation prompt, fenced as `<workspace-instructions>`. A workspace lists its chats from every folder; deleting it leaves its chats in none. Guests cannot reach `/api/workspaces` (403), a workspace they ask for is ignored, and `workspaceId` is stripped from everything they read. Routes: `GET|POST /api/workspaces`, `PATCH|DELETE /api/workspaces/:id`, `POST /api/sessions/:id/workspace`, `GET /api/sessions?workspace=`.

**Rules that are never broken:**
1. Permissions are enforced in `authorize()` on the server, not in the interface.
2. Another guest's session **does not exist** for you (404, not 403).
3. The working folder is always the host's; a guest does not choose it, and `allowPublish` is off for their sessions.
4. Unknown cost ≠ zero: the cap that protects the owner when cost is unknown is `maxModelCalls`.
5. The model's private reasoning is streamed to the owner only.
6. Management (providers, keys, settings, skills, MCP), `@file` attachments and project file search are owner-only; no key is ever returned in any response.

**As a service (`vara serve`, `server/daemon.ts`, `server/doctor-server.ts`; guide: [DEPLOYMENT.md](DEPLOYMENT.md)).** `parseServeSettings` turns flags and `VARA_*` variables into one validated object (an empty variable means "not set"; bad port, `--lan` with `--bind`, a short or doubled token, a malformed `--public-host` are refused with a reason; a non-loopback bind always warns). The owner's credential is a **digest**: `resolveOwnerAuth` uses a provided token (file / variable / flag — never stored, never printed) or the SHA-256 saved in `host/owner-token.sha256` (`0600`) by an earlier start, or makes a token, returns it ONCE to be printed and saves only its digest (`--rotate-token` replaces it). `startServer({ ownerTokenDigest, trustProxy })` compares in constant time and, behind a trusted proxy, counts failed logins per the last `X-Forwarded-For` entry (own namespace). `makeLogger` writes `text`, `json` or `journal` (syslog `<N>` priorities) and never logs a request. `makeShutdown` runs the steps in order, once, with a per-step timeout (stop sessions, close the public link, drop connections, close MCP), and a second signal exits at once. `/api/health` (no auth) is the probe for Docker and proxies. `vara doctor --server` checks the whole setup with injectable probes.

**Paired devices (`server/paired.ts`, `server/devices-cli.ts`; guide: [MOBILE.md](MOBILE.md)).** A phone pairs once, on the same network: the owner shows a QR (`vara devices pair` or Settings → Devices) carrying the LAN address, a 10-character single-use code (10 minutes, 5 wrong tries across all open codes burn them) and the fingerprint of the host's own P-256 key (`host-identity.pem`). The phone sends its **public** key (ECDSA P-256 from the Android Keystore, or Ed25519) and a nonce to `POST /api/pair/complete`; the host answers with its key and a signature over the nonce, the code and the fingerprint of the key it received, so the phone knows it reached the host it scanned and that nobody on the LAN swapped its key. Nothing is trusted until the owner accepts on the host. Afterwards the phone signs a 60-second challenge (`/api/device/challenge` → `/api/device/session`) for a one-hour `vk_` token kept only as a hash in memory. `paired.json` (mode 600) holds public keys and hashes only, and is re-read when the CLI changes it. A paired token works through the public link; the owner token does not, and pairing itself is refused through the tunnel. `DELETE /api/devices/:id` (or `vara devices revoke`) stops the token at once and cuts its open streams; every stream re-checks its token every 5 seconds as well.

**The phone app (`android/`; guide: [MOBILE.md](MOBILE.md)).** One Compose activity with stateless screens (`ui/`), an `AppModel` that reads both places, and two chat controllers. **Phone sessions** run in `engine/` (plain Kotlin): `Engine` loops model → tools → approvals and writes everything to an append-only `events.jsonl` per session (`LocalStore`), with the conversation rebuilt from its `msg` events. Clients are `AnthropicClient` (Messages API, streamed) and `OpenAiClient` (chat completions). `Tools` is a closed list confined to the session's folder (`Workspace.resolve`) and public web addresses (`WebPolicy`). The places a phone permission is decided are the engine and the tool, not the UI. The provider key is sealed by an Android Keystore AES key (`SecretBox`) and bound to the provider and address it was typed for. **Computer sessions** use the host's API and stream; each opened one is mirrored to `filesDir/mirror` for offline reading. Moving phone → computer posts `Engine.exportBundle` to `POST /api/sessions/import`, which the host validates (owner only, words only, size caps, idempotent by `uid`) before the phone marks its copy as moved.

**Hardening:** binds to `127.0.0.1` unless `--lan` is given; a secret token on every call (the owner's is random per run and travels in the URL fragment, so it is never sent to the server); `Host` check (blocks DNS rebinding — on a LAN only private IP addresses are accepted, not domain names) and `Origin` check (blocks cross-site requests); rate limits on failed attempts and invite guessing; a body size limit; security headers (strict CSP, no framing, no sniffing); internal errors are never leaked to the client.

> **Core warning:** a guest with `build` power is an agent running commands on **your machine**. The default is `plan` (read-only); the owner must raise it explicitly, and the tool warns when the invite is created. Remote access (outside your network) goes through a tunnel — one you run yourself (`--public-host`) or the temporary one VARA opens for you (`--share`, §7.7); VARA has no relay server of its own.

---

## 7.7 Attachments, live preview, public link, updates

| Piece | Where | The rule that matters |
| --- | --- | --- |
| **Attachments** | `core/attachments.ts`, `server/uploads.ts`, `tui/mentions.ts` | A file is judged by its **bytes**: PNG/JPEG/GIF/WebP images (≤5 MB) go to vision models, a larger one is kept as a file, text and text-PDFs are inlined (≤120 KB of text), and anything else — video, zip, binary, scanned PDF, SVG — is stored as a `binary` attachment, never rendered or inlined. A file may have 500 MB (50 MB from a guest), a message 20 of them; uploads and downloads go through the disk, not through memory. It waits in staging (`~/.vara/uploads`, bound to who uploaded it, expires in 1 h), is moved into `sessions/<id>/attachments/` when its message is sent, and the transcript holds only `<image id="…"/>` / `<attachment id="…"/>`. The model is given the stored file's exact path with an honest note that it was not sent as media; the file tools may read **only that session's attachments folder** by exact attachment id, and the shell-reach gate exempts exactly that path, so the agent can unzip/probe it. Ids must match a fixed pattern and resolve **inside that session's folder only**; typed text is `neutralize()`d so nobody can forge a marker. Downloads serve only real images inline; everything else is `application/octet-stream` as a download. |
| **Where an attached file lies** | `core/attachments.ts` | Every chat keeps an index of what was attached (name, size, place). In a folder that VARA made for the chat a copy lies in `uploads/<name>`. The message names that path, says whether this model sees pictures and which models here do, so nobody searches for the file. The page warns before sending. `GET /api/sessions/:id/attachments` lists them, `DELETE …/attachments/:file` removes one (owner only) |
| **Vision** | `llm/capabilities.ts` (`visionSupport`), engine `toModelMessages` | Detected from the model id or the provider's list (`models[].vision` overrides). With vision the marker becomes an image block (OpenAI `image_url` data URL / Anthropic `image` base64); without, a one-line honest note. Each image counts ~1,600 tokens against the context budget. |
| **Live preview** | `preview/manager.ts`, `tools/preview-tool.ts` | The dev server runs with `PORT` set; VARA fronts it with a reverse proxy on **127.0.0.1 and its own port** (own origin, websockets relayed, `Host` checked, framing limited to the host page). The web UI frames it with `sandbox`. The tool is build-mode only and obeys the same command policy as `shell`. API `/api/sessions/:id/preview` is **owner-only** (404 for guests). **From a phone:** the owner's app reads the page through `/api/sessions/:id/preview/page/…`: the host fetches it from its own 127.0.0.1 and answers with a sandboxing policy and no VARA token in reach of the page, so no port is opened to the network. Websockets do not pass this way. |
| **Ways in, while the host runs** | `server/reach.ts`, `server/cloudflared.ts` | The Team screens (browser and app) open one before an invite is made: `POST /api/admin/reach` with `lan` (one more listener, on the machine's private address only; the app tells the phone's Linux which one it is) or `public` (the temporary link, a day at most). An invite made `via` one of them carries that address or is refused, and never outlives a temporary link. `GET` says what is open, `DELETE` closes it; what the host was started with cannot be closed there. Without cloudflared, Cloudflare's build is fetched from its GitHub releases into `VARA_HOME/bin`, only when a public link is asked for, and kept only if its SHA-256 matches the one GitHub publishes. |
| **Public link** | `server/tunnel.ts`, `server/share.ts` | A tunnel *provider* is a recipe (binary, arguments, how to spot the public URL): cloudflared quick tunnel, or an ssh reverse tunnel (slow: localhost.run throttles free links, and moves them to a new address now and then, which is followed). cloudflared gets a settings file of its own, so that the machine's other tunnels are left out. The link is handed out only after VARA's own health answer came back through it; one that leads elsewhere is closed. On a request whose `Host` is the tunnel's: the **owner token is refused**, rate limits use the forwarded client address in their own namespace (so strangers cannot lock the owner out), `/api/me` tells the owner the link is live. If the tunnel process dies (network change, relay restart), it is reopened with the same tool up to 3 times (2 s, 5 s, 15 s apart; the allowance comes back after a minute up), keeping the expiry. A quick tunnel comes back under a new address: the old host name leaves the allow-list at once and the owner is told the new link. The ssh tunnel sends keep-alives every 15 s and gives up after 45 s of silence, so a dead relay is noticed. Torn down on expiry, on the last failed reopen, or on host close. **Browser side** (`ui/src/api.ts` `streamEvents`): a live stream with no byte for 40 s (the host pings every 15 s) is dropped and reopened, the retry skips its backoff when the network comes back or the tab is shown again, and every reconnect reloads the session, because events may have been missed. Lists and the Team page stop polling while the tab is hidden (`usePolling`). |
| **Updates** | `update/updater.ts` | Latest stable release → archive for this OS → SHA-256 against `SHA256SUMS.txt` → unpack → run the new `--version` and require the release's version → swap entry by entry (atomic renames; unchanged launchers untouched) with the old files kept in `<install>.prev`; any failure restores. Only for the packaged install. The notice checks once a day, never throws, and is off with `updates.check=false` or `VARA_NO_UPDATE_CHECK`. Network, extraction and process execution are injected for tests. |

---

## 7.8 Browser use, desktop control, connectors, project instructions

**Browser (`src/browser/`, `src/tools/browser-tool.ts`).** The `browser` tool drives a real Chrome, Edge, Chromium or Brave found on the machine, through the DevTools protocol, with no new dependency. Where there is none, a card offers to fetch Google's own "Chrome for Testing" (about 200 MB) into VARA's folder. The person sees the same pages live next to the chat and can take the browser over.
- **Reading.** `reader.ts` is one script that runs in a world of its own beside the page, where the page cannot see or change it. It gives the page as text in reading order with every control where it stands, as `[12 button "Send"]`; it goes into frames and open shadow roots, and leaves out text nobody can see. After an action the model gets only what is new. A screenshot is for how something looks. The app carries the same script.
- **Acting.** Real mouse, touch and key events, menus, scrolling, dragging, files of the project into a page (`upload`) and out of one (`download`, into `downloads/`), tabs and new windows.
- **Accounts.** Sign-ins last, in folders of VARA's own under `VARA_HOME/browser/accounts/<name>`; your everyday browser is never touched (Chrome itself no longer lets anything drive its main profile). A guest's chat, a run with nobody to ask and the search fallback get a browser that is signed in nowhere and forgets everything. Chrome is spoken to over pipes, not a port, so no other program on the machine can reach it.
- **What it may do** is enforced in code. Each new site asks, also when a page jumps there by itself, and its request waits for the answer. Banking and crypto sites on a small list are never worked on. Passwords, codes and card numbers are never typed or read by the agent. A control that sends, buys or deletes, a form's Enter, an upload and a download each ask, and the card shows what the form holds. Private networks and metadata addresses are refused.
- **A page may load what it needs from the internet, but not from this machine or its network.** `tab.ts` judges every request, and all traffic leaves through a small proxy in VARA (`way-out.ts`) that also catches WebSockets and names that lead to a private address. Earlier versions blocked every other host as well, which broke sites that keep their scripts elsewhere; a site's own server could always pass on what it was given, so that protected little.
- **Taking over (`chats.ts`, `server/browser-api.ts`).** One holds the browser at a time. While a person does, the agent's calls wait, it reads nothing, and what is typed goes to the page and nowhere else: not into the chat, the log or the model. For a sign-in, a code, a payment or an "are you human" check the agent asks with `hand_over`, a card that bypass does not answer. VARA does not disguise the browser to get past such checks, and some sites refuse it.
- **Giving back** lets go first and tidies up after, each step with a time limit, so one press is enough even when a page hangs. Only `control` takes the browser: a resize (a keyboard that opens or closes) goes through `room` and never does.
- **Phone or computer (`view.ts`).** The person chooses how pages are laid out, on the browser's own screen, and it stays for that VARA until they choose again (`VARA_HOME/browser/view.json`). Taking and giving back do not change it. The agent changes it only with its action `view`, when asked. Pictures are scaled, and a press is put back where the page has it (`spot`).
- **Offered in every chat** of the owner, in a question and in `vara run` too (`Tool.anytime`); the prompt says that it is there and that it is not `web_fetch`. A stored `browser: false` from before the switch was a choice does not turn it off (`browserSet`). Where nobody can be asked it goes to public pages in the account that forgets, and sends nothing.
- The picture is Chrome's own screencast over `GET /api/sessions/:id/browser/frame`: a client asks for the next one, so a slow line gets fewer pictures and not older ones, and none are made when nobody looks. Owner only, and only from devices with full rights. In the terminal the browser opens in a window of its own; over ssh it cannot be taken over.
- **Ubuntu's own Chromium is a snap** and cannot see hidden folders or `/tmp`. For it the accounts, and files on their way in or out, live in `~/snap/chromium/common/vara-…`, the one place both can use.
- **Limits.** Page text comes back as untrusted data, which lowers the risk that a page steers the agent and does not end it; with lasting sign-ins that matters more, and it is why sending always asks. When VARA runs as root, Chrome runs without its sandbox and the browser says so. Chrome takes a few hundred MB while it is open; it closes after ten idle minutes. Settings, Agent: `agent.browser` (on; off by default where an operator holds the settings).

**Desktop (`src/desktop/`, `src/tools/desktop-tool.ts`).** The `desktop` tool takes screenshots and moves the mouse/types like a person: PowerShell + user32 on Windows (verified on Windows 10), `screencapture` + AppleScript on macOS and `xdotool` + `scrot`/ImageMagick on Linux (written to the same interface but **not verified** in this build). Off by default (`agent.desktop`), offered only in sessions that can ask the owner, approved once per session, and never for guests, headless runs or public links. It refuses to act while a password-manager, bank, sign-in or security-prompt window is in front, never sends keys that leave the app (Win+R, Ctrl+Alt+Del, Alt+F4…), pastes non-ASCII or long text instead of typing it, keeps an action budget (40 a minute, 300 a session), returns a screenshot after every action as evidence, and has a **kill switch**: pausing or stopping the session cancels the next action at once (`killDesktop`, called from `SessionRunner.pause`). Coordinates are in the pixels of the last screenshot (downscaled to 1280 wide); `policy.ts` maps them back.

**Connectors (`src/mcp/connectors.ts`).** A catalogue of ready-made MCP servers (Filesystem, Memory, Sequential thinking, Context7, Fetch, Playwright, GitHub, Notion, Sentry, Supabase). Adding one stores its token(s) in the encrypted vault and writes an ordinary MCP server entry named after the connector, so it shows in `/mcp`, can be switched off per session and its tools reach the agent like any MCP tool. Only packages/endpoints that were checked are listed (each entry says how); the `*-remote` entries sign in with OAuth (`src/mcp/oauth.ts`, [docs/OAUTH.md](OAUTH.md)): discovery, dynamic client registration, PKCE, loopback redirect plus a paste fallback, refresh, revoke; the tokens are one vault secret per connector (`OAUTH_TOKENS_<ID>`), handed only to the HTTP transport (`McpClient`'s token provider, refreshed on expiry and once after a 401) and never to the agent, the API or the UI. The owner endpoints are `/api/manage/connectors/:id/login|login/code|logout`. Web: Settings → Tools; terminal: `/connectors`, `vara connectors add <id>` (asks for the token without echoing it).

**Project instructions and verification (`src/core/project.ts`).** When a session is created VARA reads `VARA.md`, else `AGENTS.md`, else `CLAUDE.md`, else `.vara/instructions.md` (first found, 8,000 characters at most) and keeps it with the session, so the system prompt is identical every turn. It is labelled as repository data: guidance, never permission. If no verify command is configured, one is detected from the project (`npm`/`pnpm`/`yarn test` when a real test script exists, `cargo test`, `go test ./...`, `pytest`) — and nothing when unsure.

**The visible plan.** The read-only `todo` tool keeps a checklist; the web side panel shows the newest one (and plan mode allows it).

## 7.8 Permissions, connections and the record

One structure behind every card, every connection and every line of the record. Nothing has a general permission: an act has an owner, a place, a time, a reason and a proof.

| Piece | Where | The rule that matters |
|---|---|---|
| **The envelope** | `security/envelope.ts` | Every card says why, what it touches, the network, what leaves this machine, and whether it can be taken back. Tools fill in what they know, the kind of act fills in the rest. A yes belongs to a digest of the action, the whole text, the place and the folder |
| **Remembered choices** | `core/approval-rules.ts` | Once, this chat, this project, always. A rule is bound to the place it was made for: a yes for one repository or one tool answers for no other. A no beats a yes |
| **GitHub** | `github/account.ts`, `connect.ts`, `intent.ts` | "Connect my GitHub" raises the card in the person's words, before any model is asked. Sign-in by code (a GitHub App, no secret) or a key GitHub's own form is filled in for; the owner opens single repositories, to read or also to push. Connecting copies nothing |
| **The door** | `github/broker.ts` | git reaches github.com through 127.0.0.1, where VARA adds the key. The key is in no command, file or output, so a model cannot read or send it. Other private repositories are refused, and every push stops there with the branches and commits git itself named: one yes is one push, also from inside a script |
| **Standing rules** | `security/sharing.ts` | Per connection (read, change or send, delete), per matter (work, mail, calendar, contacts, location, health, money) and per person: allow, ask or never; the strictest wins. Without rules, reading is free, what changes or sends asks, personal matters ask even to be read and never reach a guest. Kept in a file no tool writes |
| **Connections** | `server/connections.ts` | One list and one way to cut: running work stops, the vault forgets, the other side is told to end the sign-in, and for GitHub the old key is tried until it is refused. Copies are deleted only when nothing in them is only there |
| **The record** | `security/audit.ts` | `VARA_HOME/audit/<month>.jsonl`: asked, allowed, declined, done, failed, not certain, connected, cut, undone; also what bypass answered. Each line holds the hash of the one before, so a change shows. It is a record, not a lock: whoever owns the machine can delete it |
| **Keys typed in a chat** | `security/typed-secrets.ts` | Stopped before a session, a log or a model has them. The owner may have them kept in the vault; only the name is sent |
| **Devices** | `server/paired.ts`, `deviceMay` in `http.ts` | A paired device has everything, may write and answer, or may only look |

`tests/permissions-gate.test.ts` is the gate: a real host, real git and a GitHub that behaves like the real one.

---

## 8. Security

| Component | What it does |
| --- | --- |
| `security/vault.ts` | AES-256-GCM. The master key is generated locally and protected by **DPAPI** (Windows) or the login **Keychain** (macOS); elsewhere it is a `0600` file. Secrets carry a scope (`global` or a session scope). Nothing is unlocked when no secret is stored. |
| `security/redact.ts` | Every text leaving a tool or the model passes `scrubAll` before saving: known key patterns plus every secret registered live are wiped. |
| `security/shell-env.ts` | What commands see. The shell, verify command and preview get the environment **minus VARA's own credentials**: provider keys (built-in names and the config's `apiKeySecret`/`apiKeyEnv`), gateway bot tokens, `VARA_*` tokens and keys, MCP `secretEnv`/`bearerSecret` and any `${NAME}` an MCP header refers to, MCP sign-in tokens and OAuth app credentials (`OAUTH_TOKENS_*`, `OAUTH_CLIENT_ID_*`, `OAUTH_CLIENT_SECRET_*`, by name shape, never passed through), web-search keys, the plan key. Secrets the owner stored for their own work stay; the owner can let a name back in with `agent.shellPassthrough` (never a `VARA_*` credential; owner only, kept by the hosted lock). A guest's session, and its sub-agents, get no vault secrets and only basic variables (`PATH`, `HOME`, locale, temp folder…). The preview button uses the same environment. Every hidden value is still registered for scrubbing, and the scrub list only grows (it was cleared at each run start, dropping other sessions' secrets). |
| `.gitignore` | `.env` and variants are ignored; only `.env.example` is tracked. |

**Non-negotiable:** any new path that shows model or tool output must pass `scrubAll` before it is saved or displayed.

**Known limit:** a secret the shell can see can still be sent over the network by a command; scrubbing only keeps it out of what is shown and stored. Keep project secrets the agent does not need out of the vault's global scope, and run untrusted work in a container. The stored transcript keeps the model's own text and tool arguments as sent (rewriting them would break the append-only request prefix); views scrub them.

---

**The file browser (`src/server/file-tree.ts`, `GET /api/sessions/:id/tree`, `/tree-file`, `/tree-file/raw`; owner only).** It shows a chat's working folder, never the machine: a folder that is the disk's root, a home folder or a system folder (`tooWide`) is refused with a reason; inside any folder `hiddenName` keeps out dot-entries (except project files such as `.github`, `.gitignore`, `.vscode`), `.env*` and key or credential files (`id_*`, `*.pem`, `*.key`, `credentials.json`, …) from listing, search, reading and download, also when typed as a path; links are never followed and downloads are sent as `application/octet-stream` attachments. The app's `FileTree.kt` applies the same rule to phone and Linux sessions and drops such rows from a computer's answer. This limits the browser only; the agent's tools keep their own rules.

## 9. Terminal UI

- **Ink** (React for the terminal). State lives in `App.tsx`; rendering is in small components. **Theme** `theme.ts`: a live palette swapped in place (`applyTheme`); the first three palettes carry the values of `design/tokens.mjs`, and `tests/tui-design.test.ts` compares them.
- **The thread (`steps.ts`, `entries.tsx`):** the transcript is one line from the request to the proof. `toView` turns tool calls into steps in plain words (`Read 6 files`, `Changed src/tax.ts +9 −2`, `Ran npm test 45 passed`), the same words the browser uses; only the newest change shows its lines, `/diff` (`changes.tsx`) shows them all. The line turns amber where something waits and green where the points are proven (`core/proof.ts`). The heading of the closing card never says more than that record.
- **What waits for you (`Gate`):** the card at the end of the thread shows the command, why, what it touches and which network it opens. A message that is only `y`, `a` or `n`, then Enter, answers it. Enter is required on purpose: a message that merely starts with one of these letters can never allow anything.
- **Screens (`screen.tsx`):** settings, models, tools, sessions, help, cost, changes and agents each take the whole frame with the same head and the same line of keys. `Ctrl K` (`palette.tsx`) finds commands, settings and sessions in one place.
- **The side panel** opens by itself from 140 columns; `Ctrl B` shows it from 100.
- **Frame stability:** full-screen mode (alternate buffer) with a frame of `rows-1` height (a frame as tall as the terminal makes Ink redraw everything); fixed rows are `flexShrink={0}`, otherwise they are squeezed when content overflows. Streaming updates are batched every 80 ms. Scrolling: mouse wheel (SGR 1006) or arrow keys.
- **`resolveKey` in `keymap.ts` is the only input policy:** every key becomes one `KeyAction`; labels and tests derive from it. No competing scattered handlers.
- **Documented design lesson:** `useInput` is re-attached on every render and a key can arrive before effects run, so a bound handler could read a stale closure. The fix: **ref mirrors** written every render (`overlayRef`, `escArmedRef`, `draftKindRef`…) from which the handler reads exclusively.
- `Esc` closes the layer at **application level** in `resolveKey` — it works even before an overlay's subscription attaches, and `onClose` closes again safely (idempotent).
- Multi-character input arriving as one chunk is a paste; its line breaks are kept.

- **Agents (`tui/agents.ts`, `agents-view.tsx`):** a pure reducer folds `subagent` / `swarm_report` events into swarms of rows (status, role, dependencies, steps, calls, cost — unknown shown as "cost unknown", never `$0`), the single source for the three views: one line per agent in the conversation (replaced in place as it changes) plus a summary line when the swarm ends; a side-panel section (`ui.sections.agents`, Settings → Side panel) showing the latest swarm; and the `/agents` overlay (↑↓ pick, Enter report, `c` cancel it, `C` cancel all, `m` merged report, ←/→ older swarms). `/agents cancel <id|all>`, `/agents report`, `/agents list` work without the overlay. Settings → How it works has the swarm limits (tasks ≤ 4, parallel ≤ 3 — they can only be lowered —, model-call budget, cost cap).

The reference list of shortcuts is `KEYS` in `tui/commands.ts`. `/help` (`tui/help.tsx`) shows the commands by group, then the keys, laid out for the terminal width; typing filters it (`/help cost` opens it filtered), ↑/↓ and PgUp/PgDn scroll, Esc closes.

## 9.1 Web UI (`ui/`)

React 18 bundled by esbuild into the host (see `ui-assets.ts`). Key points:

- **Same powers, one source:** the UI shows controls from what the server computed (`view.can`, `me.role`), never from guesses.
- **Safe rendering:** a small markdown parser produces nodes (no `innerHTML`); only `http(s)` and `mailto` links are clickable.
- **Live updates:** `fetch`-based SSE so the token stays in a header; reconnects with backoff and resumes after the last event id. Events carry the host's timestamp, so a replay after a reload keeps the real timeline.
- **Commands everywhere:** one command list (`ui/src/commands.ts`) feeds `/` in the message box, the palette (`Ctrl K`) and `/help`; a command that is not allowed for the person is simply absent.
- **A workbench, not a page** (`Workbench.tsx`): the sidebar, and one sheet with the conversation and the work beside it.
  - *The thread* (`steps.ts`, `Thread.tsx`): one line runs from the request to the proof. Tool calls become steps in plain words ("Read 6 files", "Changed coupons.ts +5 −5", "Ran npm test, 45 passed"); a finished run folds into one line, and its last command stays in view. What waits for the person (an approval, a question, a problem) ends the thread as a card, and is the only thing with a coloured edge.
  - *The work* (`Work.tsx`): Proof, Changes, Terminal, Preview, Files; Agents when there are any; Cost, Tools and Log under More. A step opens its own evidence: a changed file opens in Changes, a command in Terminal.
  - *Resizing is pure math* (`layout.ts`, unit-tested). Drag a handle, or focus it and press ← →; Shift takes 64 px instead of 16, Home / End go to the limits, Enter or a double click resets it. Handles are real ARIA separators. The work keeps at least 380 px: the conversation gives way first, then the sidebar, and the saved sizes are left alone.
  - *Below 960 px* there is one column: Session, Proof, Changes and More are tabs over it, and the sidebar is a drawer. From 1100 px two sessions fit side by side (`Ctrl \`).
  - *Remembered per browser* (`localStorage`: `vara.layout.v2`, `vara.prefs`, open tabs, folder scope) and never sent to the host. Open sessions as tabs is a switch in Appearance.
- **Proof, point by point** (`src/core/proof.ts`): before it changes anything the agent states what must be true at the end (`todo` with `mustBeTrue`); those points replace the single "the objective is met" requirement, and can be joined by others but never dropped. At the end it names the command that checks each point. Whether that command ran, passed, and ran on the final files is VARA's own record; a point is *proven* only by that record, and the page says which points are not. `doubtsOf` then looks for what makes a green result weaker than it seems: tests changed in the same session, tests switched off, a run in which no test ran. When files changed and a point has no check that could have failed, the engine asks for one, once, before it accepts (`askForProof`).
- **Changes** (`src/core/session-changes.ts`): a real line diff of every file the session touched against its first saved copy, with undo per file. Files changed by a command (an install) are not in it, and the page says so.
- **Settings**: thirteen pages in four groups, the same names in the terminal and the app: Agent (Models, Permissions, How it works, Memory, Skills), Connections (Tools, Messaging apps, Devices, Team), Usage (Cost and limits, Schedule), This computer (Appearance, About and updates). Every page is made of the same few parts (`rows.tsx`).
- **Sub-agents are first-class** (`swarm-model.ts`, `AgentsPanel.tsx`, tested): every `delegate` call is a *run*, rebuilt from the saved conversation and the live `subagent` / `swarm_report` events. The Agents tab shows one lane per agent on a shared clock, its time and cost, and what it found. A run read back from the saved conversation has no timestamps, so its lanes are placed by dependency and the page says so. **Cost is never invented:** an unknown cost shows as *unknown*, never `$0`. **Cancel:** `POST /api/sessions/:id/agents/cancel` with `{ "id": "<task>" }` cancels one running agent, with no id all of them; the session itself carries on.
- **Colours** come from one file, `design/tokens.mjs` (see `DESIGN.md`): green is proven, amber waits for you, violet is working, red is removed or broken; everything else is neutral. A test refuses any other colour in a stylesheet and checks the contrast of every pair in every theme.
- **English and Arabic** (`i18n.ts`): right to left with logical CSS properties; code, paths and diffs stay left to right; numbers take the right word form in both languages.
- **Owner token** lives in sessionStorage; a guest's in localStorage. Tests cover the pure logic (`tests/ui-logic.test.ts`, `tests/ui-workbench.test.ts`) and the routes the UI depends on (`tests/agents-http.test.ts`).

### Terminal ↔ browser parity

The terminal is the reference. `ui/src/parity.ts` lists, for every command, key action and full-screen form of the terminal, where it lives in the browser; `tests/ui-workbench.test.ts` fails when a terminal command or key action has no row, when a row names a command the browser does not register, and when these tables stop matching the data. *Adapted* means the same job done the browser's way (the browser keeps Ctrl N, Ctrl W and Tab for itself, so those have other keys); *planned* means the terminal has it and the browser does not yet.

<!-- parity:begin -->

### Commands

| Terminal command | In the browser | Same? |
| --- | --- | --- |
| `/new` | New session (Ctrl Shift O) at the top of the sidebar | same |
| `/palette` | Command palette (Ctrl K) | same |
| `/sessions` | The sidebar: what needs you first, then by day; Search (Ctrl K); /sessions --all for every folder | same |
| `/resume` | Open by the start of an id, or click a session in the sidebar | same |
| `/mode` | Mode menu in the message box; Alt M flips plan/build | same |
| `/permissions` | Permissions menu in the message box (owner); /permissions in the palette | same |
| `/kind` | In a session: task or goal; Auto is chosen on the start screen | adapted |
| `/providers` | Settings → Models | same |
| `/provider` | Makes another provider (and optionally a model) the default | same |
| `/model` | Model menu in the message box | same |
| `/models` | Settings → Models: which model does what, each provider’s list, size, thinking, price, tests | same |
| `/context` | The Context gauge in the header; the Cost tab says what fills it and where the size comes from | same |
| `/settings` | Settings (Ctrl O) | same |
| `/theme` | Settings → Appearance: Match system, Dark, Light, High contrast, and seven palettes | same |
| `/agents` | The Agents tab (Ctrl Shift A): who worked, when, for how long, at what cost, what they found; stop one or all | same |
| `/mcp` | Settings → Tools (add, switch, reconnect, remove) | same |
| `/connectors` | Settings → Tools, under Add a tool | same |
| `/think` | Thinking menu in the message box | same |
| `/gateway` | Settings → Messaging apps: token, pairing code and switch on one page | same |
| `/undo` | /undo; Undo on a file in Changes; Undo all in Proof | same |
| `/diff` | The Changes tab beside the conversation | same |
| `/checkpoints` | The list is not shown in the browser yet; /undo works | planned |
| `/compact` | /compact in the message box or the palette; auto-compact runs on its own | same |
| `/autocompact` | On by default; the web switch for it is not built yet (config context.autoCompact) | planned |
| `/cost` | The Cost tab of a session; Settings → Cost and limits for the month | same |
| `/limit` | Settings → Cost and limits: amount, period, stop at the limit | same |
| `/savings` | Settings → Cost and limits: saved this month; the Cost tab for one session | same |
| `/route` | Settings → Models: which model does what | same |
| `/attach` | Clip button, drag and drop, paste; /attach opens the file picker | same |
| `/preview` | The Preview tab, at the width of a computer, a tablet or a phone; /preview start <command>, stop, logs | same |
| `/export` | Downloads the conversation as a markdown file (the browser picks the folder) | adapted |
| `/skills` | Settings → Skills (list, create, edit, switch; skills the agent proposed wait at the top for your approval) | same |
| `/memory` | Settings → Memory (edit both note files, switch memory on or off) | same |
| `/skill` | Makes the agent apply a skill now; each skill is also its own /name | same |
| `/status` | The words beside the title, and the Proof tab | same |
| `/evidence` | The Proof tab: what must be true, what changed, how it was checked | same |
| `/last` | The Terminal tab, at the last command | same |
| `/pause` | The stop button in the message box; Esc twice | same |
| `/enable` | More → Tools, for this session; /enable <skill\|server> | same |
| `/disable` | More → Tools, for this session; /disable <skill\|server> | same |
| `/approve` | The card at the end of the conversation, or Y; /approve [id] | same |
| `/deny` | The card at the end of the conversation, or N; /deny [id] | same |
| `/stop` | Session menu → Stop (the page stays open) | same |
| `/quit` | Close the tab; the session is saved as it runs (guests: Sign out) | not applicable |
| `/help` | Help and shortcuts (commands and both keyboards) | same |

### Keys

| Terminal key action | In the browser | Same? |
| --- | --- | --- |
| `quit` | Not needed: the host keeps running; close the tab | not applicable |
| `overlay-input` | Dialogs and menus own the keyboard while open | same |
| `close-overlay` | Esc closes a dialog or menu | same |
| `open-palette` | Ctrl K | same |
| `open-help` | /help, or the menu of the account | adapted |
| `open-settings` | Ctrl O | same |
| `open-home` | Ctrl Shift O (the browser keeps Ctrl N) | adapted |
| `close-home` | Close the tab, or open a session | same |
| `home-move` | Tab and arrow keys through the recent list | same |
| `arm-interrupt` | Esc once in the message box while an agent runs | same |
| `interrupt` | Esc a second time pauses it | same |
| `toggle-sidebar` | Ctrl B hides the sidebar; Ctrl . the work beside the conversation | adapted |
| `close-tab` | Alt W (the browser keeps Ctrl W) | adapted |
| `switch-tab` | Alt ← / Alt →; Alt Shift ← / → moves a tab | same |
| `scroll` | Page Up / Page Down in the conversation | same |
| `scroll-line` | Arrow keys and the wheel | same |
| `complete` | The / and @ menus in the message box (Tab or Enter picks) | same |
| `click` | Click (the browser is mouse-first) | same |
| `wheel` | Mouse wheel and touch scrolling | same |
| `scroll-latest` | Ctrl G, or the "New messages" button | same |
| `toggle-mode` | Alt M (Tab stays for moving focus) | adapted |
| `toggle-kind` | The Kind menu on the start screen | adapted |
| `submit` | Enter | same |
| `newline` | Shift Enter or Ctrl J | same |
| `delete-back` | Backspace (native text field) | same |
| `text` | Typing and pasting (native text field) | same |
| `none` | No effect | same |

### Full-screen forms

| Terminal screen or key | In the browser | Same? |
| --- | --- | --- |
| Providers: Enter use · k key · d remove | Settings → Models: Use, key field, remove provider | same |
| Models: t test · a test all · r refresh | Test, Test all, Fetch models | same |
| Models: c context · h thinking | Context dialog, Thinking menu on each model | same |
| Models: n add · x remove | Add a model field, Remove | same |
| Models: / filter | Filter field above the model list (more than six models) | same |
| MCP: Enter add · t on/off · r reconnect · d remove | Settings → Tools: Add, switch, Reconnect, Remove | same |
| Changes (/diff): ↑↓ file · Space scroll | The Changes tab: the files on the left, the lines on the right | same |
| Cost (/cost): l change the limit | Settings → Cost and limits | same |
| Sessions overlay: type to filter · Tab scope · Enter open | Search (Ctrl K) · the folder menu in the sidebar · Enter opens the first match | same |
| Settings: theme, mode, verify command, cheap model, budgets, context, skills | Settings → How it works, Models, Skills, Appearance | same |
| Start screen: recent sessions, Ctrl N tabs | Home page, the sidebar, and session tabs when switched on in Appearance | same |

<!-- parity:end -->

---

## 10. Data on disk

```
~/.vara/                    # moved entirely by the VARA_HOME environment variable
├── config.json             # settings (no secrets — only the names of secrets)
├── vault/                  # encrypted secrets + the device-protected key bundle
├── host/                   # shared-session state: invites, guests, last server address
├── skills/<name>/SKILL.md  # your skills (projects add <cwd>/.vara/skills)
├── memory/MEMORY.md        # your cross-session notes (projects add <cwd>/.vara/memory.md; a chat adds sessions/<id>/memory.md)
├── proposals/<id>.json     # skills the agent proposed, waiting for you
├── schedules.json          # scheduled jobs; schedules/<id>.log = their logs
├── workspaces.json         # the owner's workspaces: name, instructions, optional folder
└── sessions/<id>/
    ├── state.json          # full state snapshot (Session)
    └── events.jsonl        # complete event log (append-only)
```

**The event log is numbered** (`core/event-log.ts`): every line has `seq` (1, 2, 3… per session), written in order the moment the event happens. Streamed text is stored grouped (one record per 100 ms of streaming), so the joined records rebuild the reply exactly; the model's reasoning is never stored. Approvals, answers, completions and errors are flushed to disk (fdatasync) before anything else is written. A line cut short by a crash is skipped, not fatal. Live clients get the same records with the same numbers: the SSE `id` is the `seq`, so a client that reconnects with `Last-Event-ID` (or `?after=` / `?since=`) gets exactly what came after, from memory or from disk, across host restarts; `GET /api/sessions/:id/log?since=&limit=` pages through the log for a first sync. Logs written before numbering count their lines as 1, 2, 3…, and new events continue after them. What is written to `state.json` and `events.jsonl` is scrubbed of secrets.

**The choice:** state is kept as a snapshot plus an event log, not one log that overwrites itself. Resume reads the snapshot; the log stays for archive and diagnosis — so a crash mid-write cannot corrupt history. Snapshots are saved atomically (write, then rename), so a second reader never sees a half-written file.

Sessions are filtered by `cwd` (with a Windows-safe comparison) — `vara sessions` lists the current folder's sessions only (`--all` for every folder).

---

## 11. Current design limits

These are **deliberate decisions**, not omissions:

- **Context is summarised only with a cheaper model** — with one set, old turns are folded into a summary once (`core/summarize.ts`); without one, the oldest tool output is dropped as the window fills.
- **Pricing is limited to the registry** — an unregistered model has cost `null` by design (more correct than guessing).
- **The provider is chosen per session, not per turn** — a session stores the model name, not the provider, so reopening an old session after switching provider may send a model name the new provider does not know.
- **Stall detection is simple** (counting empty turns) — a finer detector is deferred.
- **Remote guests need a tunnel** — one you run (`--public-host`) or `--share`, which uses cloudflared or ssh; there is no VARA relay. The preview is never offered to guests.
- **A PDF is attached as its extracted text** (simple text PDFs; scanned or encrypted ones are refused with a reason) — no layout, no images.
- **`vara update`'s checksum list comes from the same release as the archive**, so it detects corruption and wrong files, not a compromised release.
