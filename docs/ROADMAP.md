# Roadmap — VARA

**English** · [العربية](ar/ROADMAP.md)

What is left, in what order, and how to do it safely. **Read this file before proposing a feature or starting work.**

---

## 0. How to choose what to work on

1. **One branch from `main` per item** — one item, not two. Small batches get reviewed and merged quickly; big ones stall and are abandoned.
2. **Proof is mandatory:** a test that fails before the fix and passes after. No exceptions.
3. **`npm run check` is green before every push** — a failure is reported as it is, never frozen or bypassed.
4. **Disputes are settled by experiment:** a small test shows who is right — no circular debate.
5. **Update `CHANGELOG.md` (and `CHANGELOG.ar.md`) in the same batch** — if it is not there, it did not happen.

---

## 1. Done

- ~~R1 · Trim context by tokens instead of characters~~ — `toModelMessages` honours the real `requestBudgetTokens` from `context.ts` (newest to oldest, dropping the oldest tool output first, never dropping a message that carries `toolCalls`), and stall detection is unified (`noteNoProgress`).
- ~~Multiple providers · MCP · sub-agents · the cost-saving engine · intent routing · thinking levels · skills~~
- ~~Shared sessions (invites, roles, permissions) and the browser interface — with every terminal feature available in it~~ (see `CHANGELOG.md`)
- ~~R8 · Agent self-control: custom modes, self-management tools with approval, per-session skill/MCP switches, sub-agent swarm~~ (see §7.3, §7.6.1, §7.7 of `ARCHITECTURE.md`)
- ~~Self-contained releases for Windows x64, macOS arm64 and Linux x64 with one-command installers~~

## 2. Ready to do (by priority)

### VARA Mobile: what comes after phase 1 (v0.6.x)
Phase 1 (the phone as a client of your computer) is built: docs/MOBILE.md. The spec (§9) says a phase starts after the owner accepts the one before it, and phase 1 is accepted **on the Redmi A5**: so the first step is running it there.
- **First:** run the app on the Redmi A5 and fill in docs/MOBILE-MEASUREMENTS.md (`android/tools/measure.sh`), and fix what that shows.
- **Phase 2, done early:** the offline outbox (v0.6.1). One session followed from two devices in turn already works (the host owns sessions).
- **Phase 2, open, each with its reason:**
  - Moving a session between a computer and a server: which host owns it during the move, and how its log, files and approvals follow, is a design question.
  - Full workspaces on the phone: the host has them (`/api/workspaces`), the app does not show them yet.
  - Files and diffs in the app: needs a read-only file and diff view sized for a 3 GB phone.
  - An audit log: which actions are recorded, kept how long, readable by whom.
  - A cost screen across sessions (each session shows its cost since v0.6.1).
  - Fix the spec's second list of defects (§8) before guests are exposed from the phone.
- **Phase 3 (a light agent on the phone):** waits for phase 1 to work on the Redmi A5 (the owner's rule), then decisions on the tools (§6.4), where the provider key lives (Keystore) and the budget.
- **Smaller:** more than one computer per phone; an in-app QR scanner without a library.

### ~~R2 · Automatic verify commands by project type~~ — done (`core/project.ts`: detects npm/pnpm/yarn/cargo/go/pytest, nothing when unsure)
- **Idea:** detect `package.json` / `pyproject.toml` / `Cargo.toml` and suggest the verify command (`npm test` / `pytest` / `cargo test`) instead of leaving it empty.
- **Proof:** a test per project type, and an explicit refusal when the type is unknown (no guessing).

### R3 · Scheduled, recurring goal sessions — **partly done** (R13: `vara schedule` runs a prompt on an interval or cron spec; a goal that is re-evaluated *inside one session* is still open)
- **Idea:** a goal re-evaluated periodically ("review this branch every morning") instead of a session that runs once.
- **Constraint:** the biggest architectural item — discuss the design with the team first (the shape of renewal, budget limits, what prevents repetition).

### ~~R4 · Run read tools in parallel within one turn~~ — done (R11: `prefetchReads` in `engine.ts`, active with `costSettings`)
- **Idea:** several `read_file`/`grep`/`glob` calls in one turn run together (writing tools stay sequential).
- **Effect:** speed, not cost saving. Sub-agents cover the big need today.

### ~~R5 · Summarise the conversation with a cheap model~~ — done (R11: `core/summarize.ts`; needs a cheaper model, otherwise compaction stays)
- **Idea:** near the window limit, summarise the old part instead of trimming/compacting it. Today's compaction (`compactIfNeeded`) uses no model and costs nothing; this would add quality for one extra cheap call.

### R6 · Provider per session
- A session stores the model name, not the provider; storing `providerName` would stop a model name being sent to a provider that does not know it when a session is resumed.

### R7 · Host without a tunnel
- **Partly done:** `vara ui --share` opens a temporary tunnel for the owner (cloudflared or ssh, no VARA relay). What is still open is a way to reach a host with **no** third-party tunnel at all.
- **Idea:** let remote guests reach a host without the owner running a tunnel. **Constraint:** there is deliberately no relay server today; any design must keep keys and execution on the owner's machine.

### R8 · Agent self-control — DONE; design note for the protected files (kept as the record)

Goal: the agent can be given named modes, and can manage its own setup (skills, MCP servers, mode) — **always through an approval the user sees, never silently**. This note is written *before* touching `permissions.ts` and `engine.ts`, as the rules require.

**`src/tools/permissions.ts` — what changes and what must not**
- `ToolContext` gains an optional `modePolicy` (from a user-defined mode: `allowTools`, `denyTools`, `allowCommands`, `denyCommands`).
- `authorize()` gets one more check **after** the existing plan/build check and guard; `checkCommandAllowed()` gets the command lists **after** the forbidden and publishing checks.
- **A policy can only narrow.** A custom mode names a base (`plan` or `build`); the base's rules still run first and unchanged, so a custom mode can never allow what plan/build refuse. A mode whose base is `build` is refused for a guest whose grant ceiling is `plan`.
- No existing rule is removed or reordered; every existing defence-line test stays and new tests are added first (`tests/modes.test.ts`).

**`src/core/engine.ts` — what changes**
- The engine receives the active policy through `EngineOptions` (a getter, read every turn) and passes it to the tool context and to the tool-list filter, so a forbidden tool is also hidden from the model. Sub-agents inherit it (they copy `options`).
- An optional approval hook (`EngineOptions.approve`) is exposed to tools as `ctx.approve()`. A tool that changes the agent's own setup must call it; **no hook (headless run, sub-agent) means denied**, never auto-approved. The engine emits `approval_request` / `approval_resolved` and keeps the session in `waiting_user` while it waits; `stop()` denies everything pending.
- The sub-agent runner is generalised (roles, a shared task list, limits) in a new file `src/core/swarm.ts`; `engine.ts` only wires it. The existing caps (4 tasks, 3 parallel, ephemeral, no nesting) stay as the hard ceiling.

Proof: tests are written first; `npm run check` green before every push.

### R9 · Browser use — design note for the protected file (`engine.ts`)

`engine.ts` gets one small, additive change: a tool may return `images` (image markers); after ALL tool results of a turn are recorded, the engine appends one hidden `[ENGINE]` user message carrying those markers, which the existing `resolveImages` path turns into image blocks for vision models (and an honest "cannot view images" note for the rest). Why in the engine: providers require every tool result of a turn to be consecutive before any other user message. Why it is safe: no permission logic is touched; images are only ever read from the session's own `attachments/` folder; at most 4 per turn; the message is hidden from the interfaces like other `[ENGINE]` messages. Defence-line tests are unchanged and pass. Everything else (policy, CDP, tool) lives in new files under `src/browser/` and `src/tools/browser-tool.ts`, and the tool is offered only when `agent.browser` is on.

### R10 · Still open after the browser/desktop/connector work
- **Desktop control on macOS and Linux is written but unverified** — needs a hand test on real machines (checklist in `docs/DEVELOPMENT.md`).
- **OAuth connectors beyond the first four** (Linear, Google Drive/Gmail/Calendar, Slack remote…) — the OAuth flow exists now ([OAUTH.md](OAUTH.md)); each service still has to be read in its own documentation before it is listed. **The four that are listed (GitHub, Notion, Sentry, Supabase) were never signed in to against the real services.**
- **Prompt-injection residual risk in the browser** — origin/approval/secret controls limit the damage but no model-side defence is perfect; an engine-level "taint" (writes after reading untrusted pages need approval) is the next step.
- **Agent evals** — an offline harness of scripted scenarios (refuses false completion, recovers after a failing tool, does not write in plan mode) beyond the unit tests that exist.
- **R6 (provider per session)** remains open above. R4 and R5 are done (R11).
- **Cost engine v2 still open** (see `docs/COST.md` §8): quality is not measured offline — a live evaluation on real tasks comparing compressed/outlined/summarised context with the plain one; cross-provider tiers have never run against two live providers; the registry lacks current model prices (only confirmed ones are stored); the repo map uses regex extractors (a tree-sitter option would be more exact); Cline/Cursor were not researched.

### R12 · System-aware agent, visible sub-agents, run anywhere — design note for the protected file (`engine.ts`)

Written *before* touching `engine.ts`. `permissions.ts` and `vault.ts` are **not** touched.

**`src/core/engine.ts` — what changes (all additive, no permission logic)**
- The `subagent` event gains optional fields: `swarm` (a counter, so a UI can group one `delegate` call), `kind`, `steps` (tool calls so far), `calls`, `costUsd` (`null` = unknown), `report` (the sub-agent's final text, scrubbed, ≤ 2 000 chars) and `cancelled`. A new event `swarm_report` carries the merged report and the totals. Why in the engine: only `spawnSubagents` knows the child engines; nothing else can produce these facts.
- `Engine.cancelSubagents(id?)` stops one child (or all) and makes the swarm stop starting new ones. It only calls `child.stop()`, which already exists; a cancelled task reports `failed` with the reason "cancelled", so its dependants are skipped by the existing rule. `SessionRunner` exposes it.
- Two more small things in the same function/area: a sub-agent that ends `paused`, `stopped` or `interrupted` (a provider error, its own budget) is now reported **failed** (before, any leftover text made it "done"); and `runTurn` passes one more option to `buildSystemPrompt` (`selfManage: true` when the owner's admin port has the system tools) — a prompt flag, no permission logic.
- `core/swarm.ts` passes the outcome to `onStatus` and accepts an optional `shouldStop` hook; limits and ceilings (4 tasks, 3 parallel, no nesting, ephemeral children) are unchanged.

**Why it is safe:** the new fields are display data; no tool, mode or approval decision reads them. The approval flow, `authorize()`, the custom-mode policy and the "no approver means denied" rule are untouched. Existing swarm and engine tests stay and new ones are added first.

**The system-aware agent** lives in new files (`src/core/systeminfo.ts`, `src/tools/system-tools.ts`) and extends `AdminPort`; every change still goes through `ctx.approve()`, and the read side never returns secrets (names and presence only, `scrubAll` on everything, sessions of other folders only through the owner's admin port).

### R13 · Memory, skill proposals, scheduled runs — design note for the protected file (`engine.ts`)

Written *before* touching `engine.ts`. `permissions.ts` and `vault.ts` are **not** touched. Full description and limits: [AUTOMATION.md](AUTOMATION.md).

**`src/core/engine.ts` — what changes (one additive option, no permission logic):** `EngineOptions.memoryBlock` (a getter, read every turn). `runTurn` calls it for the owner's own non-chat turns (never chat, never sub-agents) and passes the result to `buildSystemPrompt` as `memory`. The block is built by `core/memory.ts` within `memory.maxTokens`. Why in the engine: only `runTurn` builds the system prompt.

**Why it is safe:** the text is labelled as background data; no tool, mode or approval decision reads it. The `memory` and `skill_propose` tools are ordinary extra tools (`runner-factory.ts`): `authorize()`, the custom-mode policy and the "no approver means denied" rule apply to them like any other tool. `skill_propose` only writes a JSON file; installing a skill is the owner's separate action. Scheduled runs build a plain `Engine` with no admin port and no approver, so they can never approve anything.

**Proof:** `tests/memory*.test.ts`, `tests/skill-proposals.test.ts`, `tests/schedule.test.ts`; the defence-line tests are unchanged and pass.

### R14 · A yes before risky commands — design note for the protected files (`permissions.ts`, `engine.ts`)

Why: in build mode the `shell` tool ran any command without a question, and the only guard was a regular-expression list that `rm -rf /*`, `rm -fr ~`, `find / -delete` and `git -c k=v push` all slipped past. Other agents ask before commands; people will not leave theirs running on a machine they care about otherwise.

**`src/tools/permissions.ts` — what changes and what must not:** no existing rule is removed or reordered. `checkCommandAllowed` gains a word-level check (`wipesWholeTree`: `rm`/`find -delete` aimed at the root or the home folder, any spelling, every command of a line) and `dd of=/dev/…`; the publishing pattern also matches git's own options before `push`. A new `commandApproval()` runs **after** `checkCommandAllowed`, inside the `shell` and `preview` tools, and can only refuse: `agent.shellApproval` = `risky` (default: the `RISKY_COMMANDS` list) · `all` · `off`. No approver means refused, as everywhere else.

**`src/core/engine.ts` — one additive option, no new decision:** `EngineOptions.shellApproval` (a getter) is copied into the tool context, and `approveCommand` is the existing `requestApproval` — given only to the top-level run of an interactive session. Sub-agents inherit the option but never the approver.

**Who sets it:** the owner only (`OWNER_ONLY_SETTINGS`; the hosted lock keeps the operator's value). `vara run --yes` → `off` for that run; `vara eval` → `off` (throwaway folder); `vara schedule` → the configured value with nobody to ask.

**Proof:** `tests/shell-approval.test.ts` (fails on the code before this change: 49 of 62 cases), one case in `tests/hosted-lock.test.ts`; the defence-line tests are unchanged and pass.

### R15 · Limits you set or switch off — design note for the protected file (`engine.ts`)

Why: people hit "Budget exhausted" on work that was nowhere near done, and could not do much about it. Three causes: a limit could not be switched off (every field had a minimum of 1); turns and model calls added up over the whole life of a session, so a long conversation that did a little work now and then paused a fresh request at once, and "continue" paused again straight away; and a session kept the limits it was created with, so raising them in Settings did not help a paused session.

**`src/core/engine.ts` — the budget arithmetic moves out, one decision changes:** `checkBudget` and `warnBudget` call `budgetSpent` / `budgetShare` in the new `src/core/budget.ts`. There, a limit of `0` means no limit (it stays `0` in the config and in saved sessions; `Infinity` would become `null` in JSON) and usage is counted from the start of the current run (`usage.runStartTurns`, `usage.runStartModelCalls`, set when a run starts). When a top-level run starts and the engine was given `budgetFor`, the session takes the limits set now. Sub-agents keep the budget their parent gives them; `vara eval` and scheduled runs, which set their own budget and pass no `budgetFor`, are unchanged. The `[STATE]` note shows this run's turn (`turn 3/60`, or `turn 3` with no limit).

**What must not change:** the warnings at 70/80/90% and the honest report on exhaustion; the hosted lock (on a hosted plan `0` becomes the operator's ceiling, never "no limit"); the agent cannot switch its own limits off (its settings tool still requires at least 1). Only a person, in Settings, can choose 0.

**Proof:** `tests/budget-off.test.ts` (5 of 6 fail on the code before this change; the sixth guards the agent's own settings), one case each in `tests/manage.test.ts` and `tests/hosted-lock.test.ts`.
### R16 · A question never writes, even through `delegate` — design note for the protected file (`engine.ts`)

Why: `delegate` is offered to questions, and the read-only rule for sub-agents was tied to plan mode only. In a build session a question could start a "work" sub-agent with write tools and the shell, so asking something could change files.

**`src/core/engine.ts` — one decision moved, nothing removed:** in `spawnSubagents`, `readOnly` is `mode === 'plan' || intent === 'question'`; when read-only, the children are created in `plan` mode and `planSwarm` turns every task into `explore`. Plan and task/goal behaviour are unchanged.

**Proof:** `tests/question-delegate.test.ts` (fails on the code before this change: the child was offered `write_file`); the swarm tests pass unchanged.
### R17 · Commands do not see VARA's own credentials — design note for the protected file (`engine.ts`)

Why: every shell command inherited all of `process.env` plus every vault secret in scope, so a command the model wrote could read the provider keys, the gateway bot tokens and the owner token, including in a guest's session. And `prepareEnv` cleared the global scrub list at each run start, so a session starting dropped the secrets of every other running session (and the parent's after each sub-agent).

**`src/core/engine.ts` — what changes and what must not:** `prepareEnv` no longer calls `clearSecrets()`; it builds the environment with `buildShellEnv` (`security/shell-env.ts`): `process.env` and the vault secrets minus VARA's own names (built-in list, `VARA_*` credentials, and `EngineOptions.internalSecretNames`, a new additive getter the runner factory fills from the config), minus any name in the owner's `agent.shellPassthrough`, and no vault secret and only basic variables when the session has a `participant`. Scheduled runs and the host's preview button use the same builder. Every value, hidden or not, is registered for scrubbing. A guest's sub-agents inherit `participant`. Nothing else in the run changes; the stored transcript is not rewritten.

**Proof:** `tests/shell-env.test.ts` (the two engine cases fail on the code before this change).

### R18 · A numbered session log that clients sync on — design note for the protected file (`engine.ts`)

Why: the phone app (VARA Mobile) must resume a live session after a dropped connection with nothing lost or repeated, and follow it across host restarts. The engine wrote events fire-and-forget (order on disk not guaranteed), without numbers, and never stored the streamed text; the host numbered events separately, in memory, from the clock.

**`src/core/engine.ts` — what changes and what must not:** `emit` hands every event (text and reasoning included) to `sessionLog(id).append()` (`core/event-log.ts`) instead of `appendEvent`; ephemeral sub-agent sessions still store nothing. The log numbers events (`seq`) the moment they are appended, writes them in order, groups text deltas per 100 ms (live clients get the same grouped records), keeps reasoning live only, fdatasyncs approvals, answers, completions and errors, and scrubs what it stores. The engine's behaviour, its callbacks and the transcript are unchanged. The host now delivers to clients from the log (SSE `id` = `seq`; `Last-Event-ID`, `?after=`, `?since=`; `GET /api/sessions/:id/log` pages it); an id the log never handed out (an old clock-based one) gets `resync`.

**Proof:** `tests/event-log.test.ts`, `tests/live-connection.test.ts` (resume across a restart), `tests/server.test.ts` (resume by header and by query, `/log` paging and access).

### R19 · An honest lifecycle — design note for the protected file (`engine.ts`)

Why: a pause stopped the model but not the rest of the turn's tool calls (a write queued after the pause still ran); a message to a completed, failed or stopped session started a new run with fresh limits without saying so; and a message queued during a run lived only in memory until the next safe point, so a crash lost it.

**`src/core/engine.ts` — what changes and what must not:** the tool loop checks `stopped` before each call; a call not run gets a result saying so (the model API needs one per call). `sessionStarted` emits `reopened` (from which state, the new run's limits) and a state reason when the session had ended; nothing else about the run changes. `queueFollowUp` marks the follow-up `queued` and saves the session at once; `run` delivers saved `queued` follow-ups that were never shown to the model; applying one clears the mark. Old sessions (no mark) are untouched.

**Proof:** `tests/lifecycle-honest.test.ts` (all three cases fail on the code before this change).

### R20 · Approvals and questions that always arrive — design note for the protected file (`engine.ts`)

Why: an approval nobody answered held the run forever; an approval asked before a gateway began listening never reached it; `ask_user` reached no gateway; a long detail was cut at 1,500 characters without a word; and a second answer from another device was not told the first had won.

**`src/core/engine.ts` — what changes and what must not:** `requestApproval` gives each request `expiresAt` from the new `EngineOptions.approvalTimeoutMs` (config `agent.approvalTimeoutMin`, default 15, 0 = as long as the run), saves the session at once, and declines the request on its own at that time (`approval_resolved` with `by: "timeout"`, `expired: true`); `resolveApproval` takes who decided (`by`), and stopping a run declines with `by: "stop"`. A question from `ask_user` (top-level runs only) becomes `session.pendingQuestion` and a `question` event; the next message clears it with `question_answered`. What may run, and when an approval is asked, are unchanged. The host answers a second decision with 409 "already approved by …"; gateways get waiting approvals and the question when they start listening, each once, and a detail over 3,000 characters is cut with a visible note.

**Proof:** `tests/approvals-arrive.test.ts`, `tests/telegram.test.ts`.

## 3. Under study (do not implement before agreeing)

| Item | Open question |
| --- | --- |
| Switching provider inside one session between turns | One shared context window or one per model? Per-model pricing in the registry? |
| MCP: OAuth for remote servers | Built (loopback + paste fallback, tokens in the vault only). Open: a device-code flow, scope step-up after a 403, sign-in for custom servers, and a real run against each service. |
| Skills from external repositories | Trust in the source: are they run without review? |

## 4. Not on the table now

A new feature before what exists is stable. If you see a real need, raise an **issue** and explain: the problem, the proposed solution, and its effect on the protected files (`engine.ts` `permissions.ts` `vault.ts`).

## 5. Docs to update with every change

| You changed | Update |
| --- | --- |
| User-visible behaviour | `README.md` / `README.ar.md` (commands, shortcuts) |
| File structure or an execution path | `docs/ARCHITECTURE.md` and `docs/ar/ARCHITECTURE.md` |
| A development mechanism, or a new trap | `docs/DEVELOPMENT.md` and `docs/ar/DEVELOPMENT.md` |
| You took an idea or code from an outside project | `THIRD_PARTY_NOTICES.md` and `.ar.md` (source / version / licence / changes) |
| Anything that reached `main` | `CHANGELOG.md` and `CHANGELOG.ar.md` (same batch) |

---

## 6. R11 · Cost engine v2 — DONE; design note for the protected file (`engine.ts`), kept as the record

Goal: the same work in far fewer limit-units, with no change in what the user types and no lowering of quality. Written **before** touching `engine.ts` (the rule). `permissions.ts` and `vault.ts` are **not** touched; no defence-line test is edited.

**What changes in `src/core/engine.ts` (all additive; everything that changes what the model sees is behind `EngineOptions.costSettings`, absent by default, and the router with no tiers configured reproduces v0.4.0's model choice; always on: compaction keeps error lines, four cache breakpoints, two prompt guidance lines, the `route` event):**
- `EngineOptions.router` (a getter): the per-turn model choice moves out of the engine into the pure `src/core/router.ts`. The engine only calls `decideRoute()` and emits a `route` event with the visible reason. A user-set quality floor is enforced inside `decideRoute()`, never in prompts.
- `EngineOptions.meter`: every model call is also appended to the usage meter (`src/core/usage-meter.ts`) together with an estimate of what the same call would have cost with no technique ("naive baseline"). The engine reads `meter.status()` for soft warnings and the opt-in eco mode.
- Tool-output handling: one call to `compressToolOutput()` (new file) replaces the blind 12 000-character cut; the full output is stored on disk and the model can ask for more with the new read-only `tool_output` tool. Identical repeated outputs are replaced by a pointer.
- Summaries of old turns (ROADMAP R5) through `src/core/summarize.ts`: old messages are *marked* (`summarized`), never deleted from the transcript, so the interfaces keep the full history; the summary message is created once, in one batch, so the cached prefix stays stable.
- Runaway loops: a hard stop after 5 identical calls in a row (the 3rd already warns) — only when `costSettings` is present.
- Re-verification is skipped only when no mutating tool succeeded since the last verification (shell counts as mutating).
- Read-only tools of one turn run in parallel (R4); results are appended in call order.

**Why it is safe:** `authorize()` still runs before every execution, in the same place and order; the prefetch for parallel reads happens only after `authorize()` allowed the call. Verification evidence is still written by the engine only. Escalation to a stronger model can only *raise* the tier; the floor can only be raised by the user.

**Proof:** tests are written with the code (`tests/router.test.ts`, `tests/cost-v2-engine.test.ts`, `tests/usage-meter.test.ts`, …) and the measured numbers come from `scripts/cost-bench.ts` (see `docs/COST.md`).
