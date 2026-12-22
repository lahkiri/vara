<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/banners/readme-dark.png">
    <img src="docs/brand/banners/readme-light.png" alt="VARA, an open-source coding agent that shows its proof" width="100%">
  </picture>
</p>

**English** · [العربية](README.ar.md)

An open-source coding agent for your terminal, your browser and your phone, on **your own provider key**. Give it a message; it works out whether that is a chat, a question, a task or a goal, does the work, and shows what is proven: each thing that had to be true, and the check that proves it. The checks are VARA's own record, not the model's word.

```
vara            # terminal interface: start screen, type anything or reopen a session
vara ui         # the same agent in your browser
vara setup      # add a provider, paste the key, fetch and test models
```

---

## What it looks like

<p align="center"><img src="docs/img/demo.gif?v=4" alt="VARA in the browser: a bug is described, the agent reads, writes a failing test, fixes it, asks before installing a package, and shows the proof" width="100%"></p>

**What is proven, and what is not.** Every point is tied to the command that checked it. What nobody checked is listed too.

<p align="center"><img src="docs/img/web-proof.png" alt="The proof: three points, what changed for each, the command that checked it, before and after, what was not checked" width="100%"></p>

**The same in the terminal.**

<p align="center"><img src="docs/img/tui.gif?v=4" alt="The terminal interface: the same work as one thread, from the request to the proof" width="860"></p>

**And on your phone,** with your computer or on its own.

<p align="center"><img src="docs/img/app.png" alt="The Android app: what needs you, an approval with its reasons, the proof, and the changes line by line" width="100%"></p>

<table><tr>
<td width="50%"><img src="docs/img/web-permissions.png" alt="Permissions: allow, ask or never for each kind of action"></td>
<td width="50%"><img src="docs/img/web-light.png" alt="The light theme"></td>
</tr></table>

These are the real interfaces, photographed by [scripts/capture-screens.ts](scripts/capture-screens.ts) and [scripts/capture-terminal.ts](scripts/capture-terminal.ts); the app's come from its own screenshot tests. The engine, the files, the tests and the proof in them are real. The model is a **script** (no provider, no key), so they show the product, not how smart any model is. More pictures and the rules behind them: [DESIGN.md](DESIGN.md).

---

## What is measured, and what is not

The code is built and tested: typecheck, the 1,500+ case Vitest suite and the build are green in CI on Linux, Windows and macOS, and the screenshots in this file are produced by a script rather than mocked. **VARA has been measured against Claude Code** on 13 real bug fixes, with Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5 ([docs/BENCHMARK.md](docs/BENCHMARK.md), 2026-12-19). Both agents solved 13 of 13. At list price VARA spent 12% less in total: even on Haiku, 34% less on Sonnet, 6% less on Opus. Each pair ran once, Sonnet and Opus ran only the 3 easiest tasks, and much of the gap comes from cache-write pricing: re-priced at the same cache lifetime, Claude Code would be cheaper on Haiku and Opus. So this shows VARA can match Claude Code on these tasks, not that it is cheaper in general; the report has the details. VARA's whole side of the test cost $0.91 on an API key capped at $1. The maintainer has tried the Telegram, Discord and Slack gateways on the real services (2026-12-19). **Not measured yet:** long sessions and large repositories, where the cost engine is meant to save the most; VARA Mobile's Linux on a real phone, and its start-up, memory and battery use. OAuth sign-in has only been tried against a local stand-in. Every claim that is not verified is marked where it appears.

---

## Why VARA

| | |
| --- | --- |
| **Understands what you want** | Every message is classified: `chat` (answered without tools) · `question` (reads the project, answers) · `task` (does the work and proves it) · `goal` (keeps going). When unsure it picks the least powerful option, so a guess never changes your files. The model can still `escalate`. |
| **Care with your bill** | Provider prompt caching, compaction of old tool output, no re-reading of unchanged files, a cheaper model for chat/questions/sub-agents, thinking only for real work. `/cost` shows what was saved. **v2:** a model router with a quality floor you set, long-output compression, repo map, summaries of old turns, a limit meter with pace ("lasts N hours") and a savings report — measured offline in [docs/COST.md](docs/COST.md); `vara eval` checks ON vs OFF on 19 coding tasks for quality *and* cost ([docs/EVAL.md](docs/EVAL.md): offline, plus a small live check). Against another agent: [docs/BENCHMARK.md](docs/BENCHMARK.md), VARA vs Claude Code on 13 real bug fixes with the same models. |
| **Any provider** | OpenAI · Anthropic · OpenRouter · DeepSeek · Groq · Gemini · Mistral · xAI · Together · Ollama · LM Studio · any custom OpenAI-compatible or Anthropic endpoint. Every model has a tested status (works / failed / untested) and an editable context window. |
| **Sub-agent swarm** | The `delegate` tool runs up to 4 sub-agents (3 at a time) with named roles (researcher, reviewer, implementer, tester), a shared task list and dependencies, a call/cost budget, live status in the browser — and returns one merged report. |
| **Your own modes** | Beyond plan/build: named modes with tool and command allow/deny lists. A mode can only narrow plan or build, never widen it. |
| **The agent manages itself — with your yes** | It can write a skill, add/toggle an MCP server or switch mode, but each change is an approval card you must allow; skills and servers can be switched off per session. |
| **MCP** | Connect any Model Context Protocol server (local command or remote URL). Its tools reach the agent directly; read-only tools also work in PLAN mode. |
| **Skills** | `SKILL.md` playbooks the agent loads when they fit. 8 are built in (`code-review`, `debug`, `write-tests`, `explain-code`, `git-commit`, plus `create-skill`, `setup-mcp` and `vara-environment` for the agent's own setup); add your own for every project or for one. |
| **Controllable thinking** | VARA detects which models support extended thinking / reasoning effort and offers only the levels they support. |
| **Proof, not claims** | At the start the agent writes down what must be true. At the end the **engine** checks each point against its own record: did that command really run, did it pass, did files change after it, did it fail on the old code. A point without such a record is shown as not proven. Your verify command and the git state are checked too; if they fail, the work is not complete. |
| **Browser and desktop** | The agent can drive an isolated browser (`browser` tool) and, if you allow it, see and operate your screen (`desktop` tool). Both are off by default, ask before risky steps, never type passwords, and the desktop tool has a kill switch. |
| **Connectors** | One-click GitHub, Notion, Sentry, Supabase and more as ready-made MCP servers, with tokens kept in the encrypted vault. |
| **Web search, from your machine** | `web_search` and `web_fetch` look things up on the internet with no paid API: DuckDuckGo from your own connection first, your real browser if you allow it, optional Brave/Tavily/Serper keys if you have them. Results are treated as untrusted text. See [docs/WEB-SEARCH.md](docs/WEB-SEARCH.md). |
| **Remembers, repeats, learns** | Notes that persist between sessions (`/memory`), skills the agent *proposes* and you approve, and scheduled runs (`vara schedule`). All off by default. |
| **Long sessions that stay cheap** | `/compact [what to keep]` folds old turns into a summary on demand; auto-compact does it by itself near the window limit (`/autocompact`). |
| **Point at things** | `/skill-name` runs a skill; `@skill`, `@mcp-server`, `@agents` (parallel sub-agents), `@web`, `@browser` tell the agent what to use. Tab completes them in the terminal; the browser has the same menus. |
| **Sign in, don't paste tokens** | OAuth sign-in for remote connectors (GitHub, Notion, Sentry, Supabase); tokens go straight into the vault. Tried only against a local test server so far — [docs/OAUTH.md](docs/OAUTH.md) says exactly what you do yourself. |
| **On your phone, with or without a computer** | **VARA Mobile** (Android 8+, a 2.3 MB APK on each release) is a full agent app. **Phone sessions** run on the phone with your own model key (encrypted by Android's Keystore): talk, plan, and work on files in the session's own folder, fetch public pages; every file change waits for your approval; no commands or local network. **Computer sessions** are the agent on your computer, steered from the phone: live chat, approvals, questions, notifications, offline copies of what you have seen, and messages queued while offline. Move a phone session to the computer, or continue a computer session on the phone. Arabic and English, dark and light. Screens rendered in tests and the client tested against a real host in CI; not yet measured on the acceptance phone: see [docs/MOBILE.md](docs/MOBILE.md). The browser interface also works on a phone (`vara ui --public` on a server). |
| **From your phone, via Telegram, Discord or Slack** | Each is optional and off by default: you set up only the ones you use (Settings → Messaging apps), pair one private chat, and get Approve / Reject buttons for anything risky. See [docs/GATEWAY.md](docs/GATEWAY.md); tried by the maintainer on the real services (2026-12-19). |
| **Safety** | Permissions are enforced inside the tools, not in the prompt · commands that can lose work (recursive deletes, `git reset --hard`, `sudo`, `curl \| sh`…) wait for your yes, and headless runs refuse them unless you pass `--yes`; you choose allow, ask or never for each kind of action (Settings → Permissions) · encrypted secret vault · every output is scrubbed of secrets · unknown cost is `null`, never `0`. |
| **Share a session** | Invite people by link or QR into your host with exactly the powers you choose; see what they use. Your keys never leave your machine. |

---

## The size of it

The feature list above reads like a small tool. It is a **full application** — these are measured numbers from the checkout (v0.8.1 as on `dev`, 2026-12-22; `node scripts/size.mjs` recounts them), not a target:

| Part | Size | What it is |
| --- | --- | --- |
| `src/` | **188** TypeScript files, ~**37,900** lines | The agent, the terminal app, the host server — everything below |
| `ui/src/` | **82** files, ~**15,200** lines, **54** components | The browser interface: a workbench, not a page |
| `android/app/` | **70** Kotlin files, ~**16,000** lines | VARA Mobile, the Android app (Jetpack Compose), with its own unit and screenshot tests |
| `tests/` | **149** test files, ~**22,200** lines | Vitest, run in CI on Linux, Windows and macOS × Node 20/22 |
| Runtime dependencies | **4** (`ink`, `react`, `zod`, `qrcode-generator`) | No AI SDK, no HTTP framework, no CLI framework |

Sixteen subsystems under `src/`, each a directory with one job:

| Subsystem | Files / lines | What it does |
| --- | --- | --- |
| `core/` | 41 / 9,400 | The engine loop, intent routing, the model router, the repo map, compaction, summaries, skills, memory and the sub-agent swarm |
| `tools/` | 26 / 3,800 | **34** built-in tools and the single `authorize()` gate every call passes through |
| `tui/` | 30 / 6,600 | The full-screen terminal app: **45** commands, 10 themes, one keymap policy |
| `server/` | 19 / 6,800 | The host: REST + SSE, invites and guest grants, service mode, tunnels, uploads |
| `llm/` | 12 / 1,900 | OpenAI-compatible and Anthropic clients written straight on HTTP + SSE, retry, pricing, model discovery |
| `mcp/` | 6 / 1,500 | MCP client (stdio + HTTP), server hub, **14** ready connectors, OAuth |
| `gateway/` | 8 / 1,100 | Telegram, Discord and Slack bridges with approval buttons |
| `eval/` | 6 / 1,100 | The measuring harness: **19** coding tasks, ON/OFF comparison, JSON + Markdown report |
| `config/` `web/` `browser/` `schedule/` `update/` `preview/` `security/` `desktop/` | 32 / 4,500 | Provider presets, web search and page extraction, Chrome DevTools automation, the cron scheduler, verified self-update, the live-preview proxy, the encrypted vault and redaction, desktop control |

Also in the box: **11** provider presets, **8** built-in skills, **19** evaluation tasks, and a terminal ↔ browser parity test that fails when a command exists on one side only. `docs/ARCHITECTURE.md` §1.1 keeps the same map with the exact counts.

---

## Install (one minute, no Node or npm needed)

Each download carries its own Node.js runtime, so nothing has to be installed first.

**Windows** (PowerShell):

```powershell
irm https://raw.githubusercontent.com/lahkiri/vara/main/install.ps1 | iex
```

**macOS (Apple Silicon) and Linux (x64):**

```bash
curl -fsSL https://raw.githubusercontent.com/lahkiri/vara/main/install.sh | sh
```

Then open a new terminal window:

```bash
vara setup     # provider + key + model
vara           # start
vara doctor    # check that everything works
```

The installer verifies the download's SHA-256 before running anything and needs no administrator rights. To update, run `vara update` (it verifies the download, keeps the old version for `vara update --rollback`, and tells you when a new release exists — switch the notice off in Settings). You get stable releases (a stable release is cut from tested betas, see [how releases work](docs/RELEASES.md)); to try development builds as they come out, set the update channel to Beta (Settings → About and updates).

Manual downloads are on the [Releases](https://github.com/lahkiri/vara/releases) page: `vara-win-x64.zip`, `vara-macos-arm64.tar.gz`, `vara-linux-x64.tar.gz`, with `SHA256SUMS.txt`. macOS on Intel and ARM builds for Windows/Linux are not published yet — use the source install below.

**Uninstall:** delete `%LOCALAPPDATA%\vara` (Windows; also remove it from your user PATH) or `~/.local/share/vara` and `~/.local/bin/vara` (macOS/Linux). Your data in `~/.vara` is separate and stays until you delete it.

Installer options (macOS/Linux): `VARA_INSTALL_DIR` (default `~/.local/share/vara`) and `VARA_BIN_DIR` (default `~/.local/bin`).

## From source (for developers)

```bash
git clone https://github.com/lahkiri/vara.git
cd vara
npm install
npm run build
npm link            # provides the `vara` command
vara setup
vara
```

After any `git pull`, run `npm run build` again — `vara` runs `dist/`. While developing, `npm run dev` runs straight from source.

Requirements: Node ≥ 20. Optional: `rg` (ripgrep) for faster search — without it a built-in engine is used; `npx` / `uvx` for MCP servers; `git` for diffs and commits.

---

## In the terminal

Type your message. For commands press `Ctrl+K` or type `/`.

| Command | What it does |
| --- | --- |
| `/providers` · `/models` · `/model [id]` · `/provider <name> [model]` | Providers and models. In the provider screens: `t` test a model · `a` test all · `r` fetch the model list · `c` edit context · `h` thinking level · `k` set the key · `n` add a model · `x` remove a model · `d` remove a provider |
| `/think [off\|low\|medium\|high]` | Thinking level for the current model, if it supports it |
| `/mcp` | MCP servers: add from a built-in list (filesystem, fetch, memory, playwright, github, context7) or any command / URL |
| `/skills` · `/skills new <name>` · `/skills proposals\|show\|approve\|reject` · `/skill <name> [about]` · `/<skill-name> [about]` | Skills (and the ones the agent proposed) |
| `/memory [add\|edit\|remove\|on\|off]` | Notes that persist between sessions ([docs/AUTOMATION.md](docs/AUTOMATION.md)) |
| `/enable <name>` · `/disable <name>` | Turn a skill or MCP server on/off for this session only |
| `y` · `a` · `n`, then `Enter` | Answer what VARA asks: allow once, always in this project, decline (`/approve` and `/deny` do the same) |
| `/settings` (`Ctrl+O`) | Theme, side panel and its sections, intent routing, default mode, verify command, cheaper model, publishing, task/goal budgets, context, skills |
| `/diff` | Every change of this session, line by line |
| `/theme <name>` | 10 themes, applied instantly |
| `/cost [details]` | The month day by day, by model and by session; `details` adds what was saved in this session |
| `/limit` | Your limit: `5000000 tokens per 5h`, `$20 per month`, `percent 37`, `eco on`; shows how long it lasts |
| `/savings` | What VARA saved (this session, 7 days, all time) with the method stated |
| `/route` | Which model handles which turn, and your quality floor |
| `/context` · `/status` · `/evidence` · `/last` | Context window · budget and progress · recorded evidence · full output of the last tool call |
| `/export [file]` | Save the conversation as markdown |
| `/new` (`Ctrl+N`) · `/sessions [--all]` · `/resume <id>` | Sessions — tabs; the start screen asks for nothing |
| `/mode plan\|build\|<your mode>` · `/kind auto\|task\|goal` · `/pause` · `/stop` · `/quit` · `/help` | |

In any message, `@src/app.ts` attaches that file (inside the working folder only, up to 120 KB, at most 6 files per message).

**Keys:** `Enter` send · `Ctrl+J` newline · `Tab` PLAN/BUILD · `Ctrl+N` new session · `Ctrl+K` find a command, setting or session · `Ctrl+O` settings · `Ctrl+B` side panel · `?` the keys · `Ctrl+W` close tab · `Alt+←/→` switch tabs · mouse wheel or `↑↓` scroll (`PgUp/PgDn` faster) · `Ctrl+G` jump to latest · `Esc Esc` interrupt the agent · `Ctrl+C` save and quit.

## Command line

| Command | What it does |
| --- | --- |
| `vara` · `vara -c` | Open the tool · reopen the latest session in this folder |
| `vara resume <id>` · `vara sessions [--all]` | Resume a saved session · list sessions (this folder, or all) |
| `vara setup` · `vara providers` · `vara settings` | Set up providers · show their status · open the settings screen |
| `vara run "<task>" [--goal] [--plan] [--cwd dir] [--verify "npm test"] [--publish] [--yes] [--trust-project] [--provider p] [--model m]` | Headless run; prints events. Risky commands are refused (nobody is there to approve them) unless you pass `--yes`. A folder's own `AGENTS.md`, `.vara/skills` and `.vara/memory.md` are used only once you trust the folder (`--trust-project`, or a yes in the terminal or web) |
| `vara send <id> "<message>"` · `vara resume <id> --headless` | Continue a saved session without the interface (a follow-up, or picking up a paused or interrupted run). Exit codes for all three: `0` done, `1` failed, `3` waiting for you (a question or an approval), `4` paused, stopped or interrupted |
| `vara ui` · `vara serve` | Browser interface · run VARA as a headless service (VPS, Docker, CI) — see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) |
| `vara ui --share` | Temporary **public** link through `cloudflared` or `ssh` — see below |
| `vara update [--check] [--rollback]` | Update this install from the latest release (SHA-256 verified) · go back |
| `vara invite` · `vara guests` | Invite someone · list and revoke guests |
| `vara secret set\|list\|delete <NAME>` | The encrypted vault |
| `vara config init\|show` | Write the default config · print it (secrets never shown) |
| `vara connectors [list\|add <id>\|remove <id>]` | Ready-made connectors (GitHub, Notion, Sentry, Supabase…); tokens go to the vault |
| `vara eval --offline` · `vara eval --provider <name> --yes` | Measure the cost engine ON vs OFF on small coding tasks: pass rate, tokens, cost, time → JSON + Markdown report ([docs/EVAL.md](docs/EVAL.md)) |
| `vara memory [list\|add\|edit\|remove]` · `vara skills [proposals\|show\|approve\|reject]` | Memory notes · skills the agent proposed (off until enabled; nothing installs until you approve) |
| `vara schedule [enable\|add\|list\|run\|logs\|tick\|daemon…]` | Recurring headless runs on an interval or cron spec — off by default, read-only unless `--build`, owner only (CLI or phone app) |
| `vara doctor [--server] [--offline]` · `vara --version` · `vara help [command]` | Check the install, including one tiny request that proves the provider accepts your key (`--offline`: skip it; `--server`: also a service setup) · print the version · every command by group, or all the flags of one |

`VARA_HOME` overrides the data folder (default `~/.vara`).

---

## In the browser

```bash
vara ui                                         # opens the interface; only this machine can reach it
vara ui --lan                                   # let devices on your network join
vara invite --preset collaborator --label Sam   # an invite link with the powers you set
vara guests                                     # who joined, what they use · vara guests revoke <id>
```

**Files, images and the running app**

- **Attach:** drag a file onto the message box, paste a screenshot, or click the paper-clip (terminal: `/attach <file>`, `@path`, or drag onto the terminal; phone app: the clip in every composer — phone, phone-Linux and computer sessions, and when starting one). Images are sent as images to models that can see them (otherwise the agent is only told one was attached); text files up to 120 KB and PDFs with readable text are attached as text. Any other file — video, zip, binary, a scanned PDF — is stored in the session's attachments folder and the agent gets its exact path for its tools (unzip, probe, extract); it is **not** sent to the model as media, so the agent must not claim to have seen or heard it unless a tool read it. Limits: 6 files per message, 8 MB per file, images up to 5 MB. On the phone's light engine the file is stored in the session folder the same way, but there is no shell there: it can list/read text, not unzip or play video — continue on Linux or the computer for that.
- **Live preview:** ask the agent to start your dev server (or `/preview start npm run dev`); the app appears in the bottom panel's *Preview* tab. The server must read the `PORT` variable. Owner only.
- **Public link:** `vara ui --share` (needs `cloudflared` or `ssh`; `--share-via`, `--share-minutes N`, `--share-preset`). It prints a read-only invite on a public address and closes when the time is up or you stop the host. **Anyone with an invite can reach this host from the internet, through a third-party tunnel provider. A guest with Build power runs commands on your machine — keep guests on Plan unless you trust them completely.**

`vara ui` opens a full app with everything the terminal has:

- **The thread:** the conversation reads as one line, from what you asked to what is proven: steps in plain words ("Changed coupons.ts +5 −5", "Ran npm test, 45 passed"), each with its output a click away. What waits for you is a card that says why, what it touches and which network it opens; `Y` allows it, `N` declines.
- **The work, beside it:** *Proof* (what must be true, what changed for it, how it was checked) · *Changes* (a real diff per file, undo one or all) · *Terminal* · *Preview* · *Files*, and under *More* the *Agents*, *Cost*, *Tools* and *Log* of the session.
- **What needs you first:** the sidebar and the home page start with the sessions that wait for you, then the work in progress, then the rest by day.
- **`Ctrl K`** finds sessions, commands and settings; `/` commands, `@file` and `@agent` in the message box; drafts kept per session; export as markdown.
- **Settings (owner):** thirteen pages in four groups, with the same names in the terminal and the app. *Agent*: Models, Permissions, How it works, Memory, Skills. *Connections*: Tools, Messaging apps, Devices, Team. *Usage*: Cost and limits, Schedule. *This computer*: Appearance (ten themes, two densities, text size, English and Arabic with right-to-left), About and updates.

Invite presets: `viewer` (watch) · `participant` (watch + write in your shared session) · `collaborator` (+ their own session beside yours). Per guest you can set a power ceiling (`plan` = read-only, or `build`), a locked model or a model list, a cap on model calls or cost, and an expiry. Your keys and provider settings are never exposed to guests, and a guest with `build` power runs commands on **your machine** — invite only people you trust. Details and the threat model are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §7.6.

---

## Documentation

English is the default; Arabic versions are in `docs/ar/` and the `*.ar.md` files.

| Document | When |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How everything works and why |
| [DESIGN.md](DESIGN.md) | How VARA looks and speaks, the values behind it, and pictures of every surface |
| [docs/MOBILE.md](docs/MOBILE.md) | The Android app: pairing, what it can do, where keys live, limits, and how to measure it on your phone |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Running VARA on a PC, a VPS, Docker or a CI box (systemd, compose, TLS proxy) |
| [docs/BENCHMARK.md](docs/BENCHMARK.md) | VARA vs Claude Code on 13 real bug fixes, Haiku / Sonnet / Opus 5.5: every run, every token, every cent of a $1 budget |
| [docs/EVAL.md](docs/EVAL.md) | `vara eval`: does the cost engine save money without lowering quality — method, results, what is not measured |
| [docs/WEB-SEARCH.md](docs/WEB-SEARCH.md) | Live web search and page reading for the agent: no paid API, runs from your machine, safety limits, what was verified |
| [docs/HERMES-COMPARISON.md](docs/HERMES-COMPARISON.md) | What we learned from Hermes Agent: what VARA has, what it lacks, and the order we will close the gaps |
| [docs/OAUTH.md](docs/OAUTH.md) | Browser sign-in for remote MCP connectors (GitHub, Notion, Sentry, Supabase) — what VARA does and what you must set up yourself |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Changing the code safely; known traps |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What is open, what is deliberately not done |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Before your first commit |
| [CHANGELOG.md](CHANGELOG.md) | What actually changed |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Ideas taken from other projects |

## License

[MIT](LICENSE) — use, modify, redistribute and embed VARA in your work, commercial or not. The licences of the libraries bundled in the release packages are in `THIRD_PARTY_LICENSES.txt`.

## Project rules

1. **No secrets in the repository** — keys live in the encrypted vault or in environment variables; the config holds only their **names**.
2. **`npm run check` is green before every push** (typecheck + tests + build). A failure is reported as it is.
3. **unknown ≠ 0** — a value that is not known stays unknown.
4. **Proof by test** — new behaviour or a fix comes with a test that fails before it and passes after.
5. **Honest interface** — no success indicator without evidence, no "done" without verification.
