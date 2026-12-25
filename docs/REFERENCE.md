# Reference

**English** · [العربية](ar/REFERENCE.md)

Every command, key and environment variable. A test compares this page with the code (`tests/reference-doc.test.ts`), so nothing here is missing or invented.

## In the terminal interface

Type your message, or `/` for a command. The browser has the same commands. `@file` adds a file, `@Name` calls one of your agents, `/name` uses a skill.

| Command | What it does |
| --- | --- |
| `/new [message]` | Start a new session in its own tab |
| `/palette` | Find a command, a setting or a session (`Ctrl K`) |
| `/sessions [--all]` | Sessions of this folder, or of every folder |
| `/resume <id>` | Open a saved session |
| `/mode plan\|build\|<custom>` | Plan (reads only), build, or a mode of your own |
| `/permissions ask\|risky\|auto\|bypass` | Ask before every command, only risky ones, none, or bypass (nothing asks; your responsibility) |
| `/kind auto\|task\|goal` | Let VARA read each message (auto), or fix it to a task or a goal |
| `/providers` | Providers and their keys |
| `/provider <name> [model]` | Use another provider |
| `/model [model-id]` | Use another model |
| `/models` | The models of every provider, and which ones work |
| `/context` | How full the conversation is |
| `/settings` | All settings (`Ctrl O`) |
| `/theme <name>` | Change the colours |
| `/mcp` | MCP servers: tools from other programs |
| `/agents [cancel <id\|all> \| report \| list]` | The agents of this session; stop one or all |
| `/connectors [add <id>]` | Ready-made connections: GitHub, Notion, Sentry and others |
| `/think [off\|low\|medium\|high]` | How hard the model thinks, if it lets you choose |
| `/gateway [telegram\|discord\|slack] [pair\|unpair]` | Telegram, Discord and Slack: state and pairing |
| `/undo [n]` | Put back the last changes to files |
| `/diff` | Every change of this session, line by line; `U` undoes the chosen file |
| `/checkpoints` | The changes `/undo` can put back |
| `/compact` | Shorten the conversation now; you may say what to keep |
| `/autocompact` | Shorten by itself near the end of the window, and from which share |
| `/cost [details]` | What the month and this session cost |
| `/limit [5000000 tokens per 5h \| $20 per month \| percent 37 \| eco on\|off \| off]` | Your limit: see it, or set it |
| `/savings` | What VARA saved, and how it is counted |
| `/route [floor <tier> \| <tier> <model> [provider] \| on\|off]` | Which model does which work, and the least you accept |
| `/attach <file>` | Add a picture, PDF or text file to the next message |
| `/preview [start <command> \| stop \| logs]` | Run the project and see it |
| `/export [file]` | Save the conversation as a file |
| `/skills [new <name> \| proposals \| show\|approve\|reject <id>]` | Your skills, new ones, and the ones VARA proposed |
| `/memory [add\|edit\|remove\|on\|off]` | Notes kept between sessions |
| `/skill <name> [about]` | Use a skill now |
| `/status` | Progress and limits of this run |
| `/evidence` | The checks VARA recorded |
| `/last` | All the output of the last step |
| `/pause` | Pause the work (`Esc`) |
| `/enable <skill\|server>` | Turn a skill or MCP server on for this session |
| `/disable <skill\|server>` | Turn it off for this session |
| `/approve [id]` | Say yes to what waits (`y`) |
| `/deny [id]` | Say no (`n`) |
| `/stop` | End the session |
| `/quit` | Save and leave |
| `/help [word]` | Commands and keys; a word narrows them down |

### Keys

| Key | What it does |
| --- | --- |
| `Enter` | Send |
| `Ctrl` `J` | New line |
| `Tab` | Plan or build |
| `Esc` | Pause the work, or go back |
| `Ctrl` `K` | Find anything |
| `Ctrl` `N` | New session |
| `Ctrl` `O` | Settings |
| `Ctrl` `B` | Side panel |
| `Alt` `←` `→` | Previous or next tab |
| `Ctrl` `W` | Close the tab |
| `PgUp` `PgDn` | Scroll |
| `Ctrl` `G` | To the newest line |
| `?` | All the keys |

In the browser: `Ctrl K` finds anything, `Ctrl .` shows or hides the work beside the conversation, `Y` and `N` answer what waits.

## On the command line

| Command | What it does |
| --- | --- |
| `vara` | Open VARA in this folder; `-c` reopens the last session |
| `vara ui` | Open it in the browser. `--lan`: also for devices on your network. `--share`: a temporary public link |
| `vara setup` | Add a provider and choose a model |
| `vara run "<task>"` | One task without an interface. `--plan`, `--goal`, `--cwd <folder>`, `--verify "<command>"`, `--publish`, `--yes` (allow risky commands), `--trust-project`, `--provider`, `--model` |
| `vara send <id> "<message>"` | Go on with a saved session, without an interface |
| `vara sessions` | Sessions of this folder; `--all`: every folder |
| `vara resume <id>` | Reopen a session; `--headless`: without the interface |
| `vara acp` | VARA inside an editor or another program that speaks the Agent Client Protocol ([setup](INTEGRATIONS.md)) |
| `vara mcp-serve` | VARA as tools for a program that speaks MCP ([setup](INTEGRATIONS.md)) |
| `vara outside` | Coding agents of other makers, for work you give them ([more](INTEGRATIONS.md)) |
| `vara serve` | Run as a service on a server ([more](DEPLOYMENT.md)) |
| `vara settings` | The settings screen |
| `vara providers` | Providers, keys and which models work |
| `vara providers price <model> <in> <out>` | What a model costs, in dollars per million tokens, when nobody published it. `off` forgets it |
| `vara secret set\|list\|delete <NAME>` | Keys and tokens in the encrypted vault |
| `vara config show\|init` | Print the settings file, or write a default one |
| `vara connectors list\|add\|remove` | Ready-made connections |
| `vara gateway <name> setup` | Telegram, Discord or Slack ([more](GATEWAY.md)) |
| `vara skills proposals\|show\|approve\|reject` | The skills VARA proposed |
| `vara memory list\|add\|edit\|remove` | Notes kept between sessions |
| `vara schedule` | Work that repeats ([more](AUTOMATION.md)) |
| `vara invite --preset <role>` | A link for someone: `viewer`, `participant` or `collaborator` |
| `vara guests` | Who has access; `revoke <id>` ends it |
| `vara github` | Connect GitHub for the repositories you choose; `connect`, `close`, `disconnect` |
| `vara devices` | Paired phones; `pair` adds one |
| `vara doctor` | Check the installation and that your key works |
| `vara update` | Install the newest version. `--check`, `--beta`, `--rollback` |
| `vara eval` | Measure the cost engine ([more](EVAL.md)) |
| `vara help <command>` | Everything about one command |

`vara run`, `vara send` and `vara resume --headless` end with `0` done, `1` failed, `3` waiting for you, `4` paused, stopped or cut off. Without an interface nobody can say yes, so risky commands are refused unless you pass `--yes`, and a folder's own instructions are used only with `--trust-project` or after you trusted it.

## Environment variables

Your model key goes in the vault (`vara setup`) or in the variable your provider uses, such as `ANTHROPIC_API_KEY`.

| Variable | Without it | What it does |
| --- | --- | --- |
| `VARA_HOME` | `~/.vara` | Where VARA keeps settings, sessions and the vault |
| `VARA_CHATS` | `~/vara-chats` | Folders for sessions started where VARA may not work (a home or system folder) |
| `VARA_OPENCODE` | found by itself | The OpenCode program whose models VARA uses, by its path |
| `VARA_BROWSER` | found by itself | The browser the agent and the pictures use, by its path |
| `VARA_BROWSER_DOOR` | off | Set by the phone app for the VARA in its Linux: the address of the phone's own web engine, used in place of Chrome |
| `VARA_BROWSER_HEADED` | off | `1`: the agent's browser has a window of its own on this machine's screen |
| `VARA_NO_UPDATE_CHECK` | off | `1`: never ask whether a newer version exists |
| `VARA_NO_PACKAGE_CHECK` | off | `1`: do not check packages against the list of known malicious ones before installing |
| `VARA_REPO` | `lahkiri/vara` | Where updates and the installer look, for a fork |
| `VARA_VERSION` | newest | The installer: this version instead |
| `VARA_INSTALL_DIR` | `~/.local/share/vara` | The installer: where the program goes |
| `VARA_BIN_DIR` | `~/.local/bin` | The installer: where the `vara` command goes |

### For a server

Used by `vara serve`; most have a flag of the same meaning ([running VARA anywhere](DEPLOYMENT.md)).

| Variable | Without it | What it does |
| --- | --- | --- |
| `VARA_PORT` | 7777 | Port |
| `VARA_BIND` | `127.0.0.1` | Address to listen on |
| `VARA_CWD` | this folder | The folder it works in |
| `VARA_FOLDER_ROOT` | none | No session may work outside this folder |
| `VARA_PUBLIC_HOST` | none | The name your proxy serves |
| `VARA_TRUST_PROXY` | off | `1`: believe the proxy about who is asking |
| `VARA_GITHUB_CLIENT_ID` | VARA's own | Your own GitHub App for signing in by code (its client id) |
| `VARA_GITHUB_APP` | VARA's own | The name of that app in its address, for the page where repositories are chosen |
| `VARA_GITHUB_API` | set by VARA | In a session's commands: GitHub's API for the opened repositories, without a key |
| `VARA_FRAME_ANCESTORS` | none | Pages that may show VARA in a frame |
| `VARA_OWNER_TOKEN` | made for you | Your own secret, as a value |
| `VARA_OWNER_TOKEN_FILE` | none | The same, from a file (better) |
| `VARA_REMEMBER_DAYS` | 90 | How long a browser stays signed in without use; `0`: never |
| `VARA_LANG` | the browser's | `en` or `ar`, for browsers that have not chosen |
| `VARA_THEME` | `vara` | The theme, in the same way |
| `VARA_DISABLE` | none | Features to leave out: `team`, `gateways`, `tunnel`, `desktop`, `browser`, `providers`, `mcp`, `connectors`, `folder`, `subagents`, `goals`, `expert`, `workspaces`, `schedule` |
| `VARA_ALLOW_NO_PROVIDER` | off | `1`: start without a model key and add it in the browser |
| `VARA_LOG` | `text` | `text`, `json` or `journal` |
| `VARA_HOST_NOTE_FILE` | none | A note about this host, added to what the agent is told |
| `VARA_RUNTIME` | found by itself | Where this VARA runs (the Android app sets it for its Linux) |

### For offering VARA inside another product

| Variable | Without it | What it does |
| --- | --- | --- |
| `VARA_BRAND` | none | The product's name instead of VARA |
| `VARA_OPERATOR` | none | Who runs it |
| `VARA_SUBJECT` | `project` | What the person's folder is called |
| `VARA_SIGNIN_URL` | none | Where a visitor without a link goes |
| `VARA_PLAN_URL` | none | The address that says what is left of the plan |
| `VARA_PLAN_KEY_ENV` | none | The name of the variable that holds its key |
| `VARA_CAP_TASK_CALLS` | 300 | Most model requests of one task |
| `VARA_CAP_TASK_TURNS` | 60 | Most steps |
| `VARA_CAP_TASK_MINUTES` | 60 | Longest time |

## Files

| Where | What |
| --- | --- |
| `~/.vara/config.json` | Settings; never a key, only the names of keys |
| `~/.vara/sessions/` | Every session: its conversation, its numbered log, the files as they were before each change |
| `~/.vara/skills/`, `.vara/skills/` | Your skills: everywhere, or in one project |
| `~/.vara/memory/`, `.vara/memory.md` | Notes: about you, or about one project |
| `AGENTS.md`, `VARA.md`, `CLAUDE.md` | A project's own instructions, used after you have trusted the folder |
