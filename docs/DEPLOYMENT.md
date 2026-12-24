# Running VARA anywhere — a PC, a VPS, Docker, a CI box

**English** · [العربية](ar/DEPLOYMENT.md)

`vara serve` runs VARA as a **headless service**: no terminal, no browser on that machine. You open the web interface from wherever you are (phone, laptop) and the agent works on the server's folder. It is the same host as `vara ui`, with the things a service needs: settings from environment variables, an owner token that survives restarts, log lines for journald/Docker, a health endpoint and a clean stop.

> **What you are deploying.** An agent that runs shell commands and edits files **on that machine**. Treat the machine (or the container) as the agent's; give it a folder for the project, not your whole disk, and keep it off the open internet except behind TLS and the owner token.

| Where | How | Files |
| --- | --- | --- |
| Your own PC | `vara serve` | — |
| A Linux VPS (§6) | systemd service + a TLS reverse proxy | `deploy/vara.service`, `deploy/vara.env.example`, `deploy/Caddyfile` or `deploy/nginx.conf` |
| Docker ([its own guide](DOCKER.md)) | image + compose | `Dockerfile`, `deploy/docker-compose.yml` |
| A CI box | `vara run` (headless, one task) or a short-lived `vara serve` | environment variables below |

## 1. Five minutes on your own machine

```bash
export OPENAI_API_KEY=sk-...          # or run `vara setup` once
vara serve
```

The first start prints a **one-time owner login link**:

```
Owner login — shown ONCE. Open it (or keep the token in a password manager): only its hash is stored, so it cannot be shown again.
  http://127.0.0.1:7777/#token=…
```

Open it. The token travels in the part of the address after `#`, which browsers never send to a server. Stop with `Ctrl+C` (a clean stop: sessions are saved).

## 2. Settings

Flags win over environment variables; both win over the defaults. An **empty** variable counts as not set.

| Flag | Variable | Default | Meaning |
| --- | --- | --- | --- |
| `--port N` | `VARA_PORT` | `7777` | Port (`0` = any free port) |
| `--bind ADDR` | `VARA_BIND` | `127.0.0.1` | Address to listen on. `--lan` = `0.0.0.0` |
| `--public-host NAME` | `VARA_PUBLIC_HOST` | — | The DNS name your proxy serves (no scheme or port). Without it a browser must use an IP address on a private network |
| `--cwd DIR` | `VARA_CWD` | current folder | The folder the agent works in |
| *(none)* | `VARA_HOME` | `~/.vara` | Everything VARA keeps: config, sessions, vault, owner-token hash |
| `--token-file F` | `VARA_OWNER_TOKEN_FILE` | — | Your own owner token, from a file (≥ 24 characters) |
| `--token T` | `VARA_OWNER_TOKEN` | — | Your own owner token as a value (visible in `ps` when a flag: prefer the file) |
| `--rotate-token` | — | — | Replace the generated token (the old one stops working) |
| `--trust-proxy` | `VARA_TRUST_PROXY=1` | off | Count failed logins per real client behind a reverse proxy (§5) |
| — | `VARA_FRAME_ANCESTORS=https://panel.example.com` | none | Pages allowed to show the interface in a frame (https origins, spaces or commas). Unset = no framing (§5.1) |
| — | `VARA_LANG=ar` | — | The interface language for browsers that have not picked one (`en` or `ar`). A person's own choice still wins |
| — | `VARA_DISABLE=team,gateways,tunnel,desktop,browser,providers,mcp,connectors,folder,subagents,goals,expert,workspaces,schedule` | — | Turn features off for the whole host: `team` (guests, invite links, shared sessions), `gateways` (Telegram, Discord, Slack), `tunnel` (public share links), `desktop` (computer control), `browser` (the browser tool), `providers` (adding, editing or removing providers, keys and models; reading the list stays), `mcp` (MCP servers, also through the agent itself), `connectors` (ready-made connectors), `folder` (changing the working folder), `subagents` (the `delegate` tool), `goals` (the goal intent: a goal runs as a task), `expert` (the simple hosted interface and the hosted settings lock, §5.2), `workspaces` (the owner's workspaces), `schedule` (managing scheduled jobs from the phone app; jobs already made still run while the host is up, and the local CLI still works). The host refuses them (403) and the web interface hides them. Meant for hosted setups where a plan decides what a person gets. These shape what a plan offers; they are not a sandbox — isolate the host itself (one container per person) |
| — | `VARA_BRAND=Name` | — | Hosted: the product's name in the page title, icon letter, sidebar and sign-in page instead of VARA (40 characters) |
| — | `VARA_OPERATOR=Name`, `VARA_SUBJECT=bot` | —, `project` | Hosted: the operator's name ("managed by …", "in …'s panel") and what the person's folder is (`bot` for a bot host; anything else reads as a project), for the simple interface's words and suggestions |
| — | `VARA_THEME=midnight` | — | Hosted: the interface theme for browsers that have not picked one |
| — | `VARA_SIGNIN_URL=/path` or `https://…` | — | Hosted: where a visitor without a valid link is sent to get one (the panel page with the "open" button). The sign-in page then shows the brand and one button instead of terminal instructions |
| — | `VARA_REMEMBER_DAYS=30` | `90`; off when `VARA_BRAND` is set | After the owner's link was opened once, the browser keeps a device token of its own (never the owner token) for this many days without use, 1–365; `0` turns it off (§5.2). Signed-in browsers are listed under Settings → Devices |
| — | `VARA_FOLDER_ROOT=/data` | none | Hosted: every working folder must be inside this one; the folder picker shows nothing above it |
| — | `VARA_PLAN_URL=https://…` + `VARA_PLAN_KEY_ENV=NAME` | — | Hosted: the operator's plan endpoint (GET, sent `x-api-key` from the variable named by `VARA_PLAN_KEY_ENV`). The usage tab then shows the conversation and the plan in plan tokens instead of dollars (§5.2) |
| — | `VARA_CAP_TASK_CALLS`, `VARA_CAP_TASK_TURNS`, `VARA_CAP_TASK_MINUTES` | 300 / 60 / 60 | Hosted (`expert` off): the most one task may use. The person can lower these in Settings, never raise them |
| — | `VARA_HOST_NOTE_FILE=/path` | — | The operator's note, added to the system prompt (6000 characters at most): what this host is and how its tools are meant to be used |
| — | `VARA_ALLOW_NO_PROVIDER=1` | off | Start the host without a model key (like `vara ui`): the owner adds a provider in Settings. For hosted setups where the person brings a key after the first login |
| `--log MODE` | `VARA_LOG` | `text` (`journal` under systemd) | `text`, `json` (one object per line) or `journal` (syslog priority prefixes) |
| — | `VARA_NO_UPDATE_CHECK=1` | — | No daily "update available" request |
| — | `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, … | — | The model key (the variable your provider uses). Or store it in the vault: `vara secret set NAME` |

A start that cannot work stops with the reason (no model key, port in use, a token that is too short) instead of running half-configured.

## 3. The owner token

| You do | What happens |
| --- | --- |
| Nothing | First start: VARA makes a random 256-bit token, prints the login link **once**, and stores **only its SHA-256** in `$VARA_HOME/host/owner-token.sha256` (mode `0600`). Later starts keep accepting it and print nothing. |
| `--rotate-token` | A new token, shown once. The old one stops working immediately. This is also how you recover a lost token. |
| `--token-file` / `VARA_OWNER_TOKEN_FILE` | Your token, read at start. Never written anywhere by VARA, never printed. A file readable by other users gets a warning (`chmod 600`). |

Guests are unaffected: invites and powers work as in the rest of the docs (`vara invite`, `vara guests`).

## 4. Safe defaults

- Listens on **127.0.0.1** unless you say otherwise.
- A host always has an owner token; there is no "no token" mode.
- Any non-loopback bind prints a **warning** at start: it is plain HTTP, put TLS in front (§5).
- A domain name in the `Host` header is refused unless it is `--public-host` (defence against DNS rebinding); on a private network only private IP addresses are accepted.
- Login attempts are rate-limited (10 failures per 5 minutes per address).
- The log never contains request URLs or message text — only start/stop lines and internal-error messages. The single exception is the one-time owner link printed on the first start (§3); a token you provide yourself is never printed.
- Secrets live in the encrypted vault (`vara secret set`); the agent itself can never read a key, a token or the vault.
- Commands that can lose work (recursive deletes, `git reset --hard`, `sudo`, `curl | sh`…) wait for the owner's yes in the browser (`agent.shellApproval: risky`, ARCHITECTURE §4). A guest's session has nobody to approve them, so they are refused there. Set `"shellApproval": "off"` under `agent` in `config.json` only where the working folder is disposable (a container per customer); a hosted customer cannot change it (§5.2).

## 5. Behind a reverse proxy (TLS)

Bind VARA to `127.0.0.1`, let the proxy terminate TLS, and tell VARA its public name:

```bash
VARA_BIND=127.0.0.1 VARA_PUBLIC_HOST=vara.example.com VARA_TRUST_PROXY=1 vara serve
```

What the proxy **must** do (both example files do it):

1. **Pass the `Host` header unchanged** (`proxy_set_header Host $host`). VARA compares it with `VARA_PUBLIC_HOST`.
2. **Not buffer** the live stream. The conversation arrives over Server-Sent Events; a buffering proxy makes it stall. VARA already sends `X-Accel-Buffering: no`; also set `proxy_buffering off` (nginx) / `flush_interval -1` (Caddy), and no read timeout on quiet streams.
3. **Allow WebSocket upgrades** (the live preview relays websockets).
4. **Overwrite `X-Forwarded-For`** with the address it saw. With `VARA_TRUST_PROXY=1` VARA uses the *last* entry for the login limit. Without that flag every visitor looks like the proxy, so a stranger's failed logins could lock you out. Only turn the flag on when the proxy is the only way in (bind `127.0.0.1`, or a firewall): otherwise anyone can forge the header.

Files: [`deploy/Caddyfile`](../deploy/Caddyfile) (automatic HTTPS, shortest) and [`deploy/nginx.conf`](../deploy/nginx.conf) (with the `map` it needs for the upgrade header).

### 5.1 Behind a hosting panel (one VARA per customer)

For a service that gives each customer their own agent:

1. **One container per customer**, each with its own `vara serve`, its own data volume and CPU, memory and disk limits. `VARA_DISABLE` only shapes what a plan offers; the container is the isolation.
2. **One subdomain per customer** (for example `c123.agent.example.com`) on a wildcard certificate, proxied to that container as in §5, with `VARA_PUBLIC_HOST` set to that name. VARA's paths are absolute (`/api/...`), so serve it at the root of a host, not under a path prefix.
3. **The panel creates the owner token** (`openssl rand -base64 32`), writes it to the container's `VARA_OWNER_TOKEN_FILE`, and keeps it only server side.
4. **The panel's button opens** `https://c123.agent.example.com/#token=<token>`. The part after `#` never reaches a server or a log; the interface moves it into the tab's sessionStorage and clears it from the address bar. Show the button only to the account that owns the server.
5. **Inside the panel's own page instead of a new tab**: set `VARA_FRAME_ANCESTORS=https://panel.example.com`. Keep the panel and the agents under the same site (`*.example.com`): browsers partition the storage of a cross-site frame.
6. **The model key and the bill**: point the provider at your own metering proxy, so the real key stays out of the customer's container and every token is counted against the plan; set `VARA_DISABLE=providers` so the customer cannot swap it. The credential the container holds must be that customer's own proxy token, limited to their plan's quota: the customer owns the container and can read anything in it.

Do not authenticate by trusting a header the proxy adds: VARA always checks the owner token itself.

### 5.2 The simple hosted interface (`VARA_DISABLE=expert`)

For customers who are not developers, and for plans the operator pays for:

- **One plain interface.** No mode, model or intent pickers, no status bar or command palette; one settings page (language, read-only mode, web search, memory, the task limits, the connected tools); tool steps in plain words. The interface follows `VARA_LANG`, `VARA_BRAND` and `VARA_THEME`.
- **The hosted lock** (`src/config/hosted.ts`). The operator owns every setting that changes what the host costs or reaches: providers and the model, MCP servers, routing, the swarm and goal limits, schedules, publishing, the browser and desktop tools, updates. A change to any of them, from the interface, the API or the agent changing itself, is put back to what the host had. The person keeps the language and look, memory, skills, web search, the default mode, and the limits of one task, which they may lower but not raise past `VARA_CAP_TASK_*`.
- **Sign in once.** With `VARA_REMEMBER_DAYS`, the panel's link (`/#token=…`) is traded for a device token (`vd_…`, only its hash is kept in `devices.json`); the plain address then works in that browser. A device token expires after the given days without use, cannot create another device, ends on sign-out, and every device is signed out when the owner token changes. Without a valid token the visitor sees the brand's sign-in page, which sends them to `VARA_SIGNIN_URL`.
- **Plan usage, not dollars.** With `VARA_PLAN_URL`, `GET /api/plan` (owner only, cached 15 s) relays the operator's answer: `{ plan, balance: { total, plan, trial, topup }, limits: { daily, weekly, monthly } | null, used: { day, week, month }, weights: { input, cacheRead, cacheWrite, output } }`. The usage tab shows what is left and what this conversation used, counted with those weights.
- **Credit where it is due.** A line on the home page and an "About VARA" item in the sidebar say the agent runs on VARA, list what running it yourself adds, and link to the repository (`/api/me` → `project`).

None of this is the spending limit. The customer owns the container and can read the proxy token in it, so the limit must live in the operator's metering proxy: check each call's worst case (prompt size and `max_tokens`) against what is left before forwarding it, count calls still running, and keep a ceiling for the whole host. [FIELD-REPORT.md](FIELD-REPORT.md) describes one such proxy in production and what testing it found.

## 6. A Linux VPS with systemd

Just trying it, or no domain? `vara serve` and an SSH tunnel are enough: [INSTALL](INSTALL.md#a-server-or-vps). This is the setup that stays, on x64 Linux with systemd (Ubuntu, Debian, Fedora…).

**1. Install where a service may read it.** The plain installer puts VARA in your own home folder, which the service cannot see:

```bash
curl -fsSL https://raw.githubusercontent.com/lahkiri/vara/main/install.sh | sudo env VARA_INSTALL_DIR=/opt/vara VARA_BIN_DIR=/usr/local/bin sh
git clone --depth 1 https://github.com/lahkiri/vara.git && cd vara      # for the files in deploy/
```

**2. A user, its folders, the settings:**

```bash
sudo useradd --system --create-home --home-dir /var/lib/vara --shell /usr/sbin/nologin vara
sudo install -d -o vara -g vara -m 0750 /var/lib/vara/workspace
sudo cp deploy/vara.service /etc/systemd/system/vara.service
sudo install -d -m 0750 -o root -g vara /etc/vara
sudo cp deploy/vara.env.example /etc/vara/vara.env && sudo chgrp vara /etc/vara/vara.env && sudo chmod 640 /etc/vara/vara.env
sudo nano /etc/vara/vara.env          # VARA_PUBLIC_HOST=vara.example.com and VARA_TRUST_PROXY=1
```

**3. Start it, and read the one-time login link:**

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now vara
sudo journalctl -u vara -n 30
```

**4. HTTPS in front** (§5): point a DNS name at the server and copy [`deploy/Caddyfile`](../deploy/Caddyfile) to `/etc/caddy/Caddyfile`, or [`deploy/nginx.conf`](../deploy/nginx.conf) to `/etc/nginx/conf.d/vara.conf` with a certificate from certbot. Change `vara.example.com` in it. Open ports 80 and 443 in the firewall, never 7777. Then open `https://vara.example.com/#token=…` with the token from the link, and add a model under Settings.

The unit runs as an unprivileged user with `ProtectSystem=strict`, `NoNewPrivileges`, a private `/tmp`, no home access and **only `/var/lib/vara` writable**: add the project folders the agent must change to `ReadWritePaths=` (`sudo systemctl edit vara`). `systemctl stop vara` sends SIGTERM: sessions are saved and connections closed (up to 30 s before SIGKILL). Log lines carry `<6>`/`<4>`/`<3>` priorities, so `journalctl -p warning -u vara` shows only what matters.

The one-time link is in the journal; to keep it out, use `VARA_OWNER_TOKEN_FILE` with a token you generated (`openssl rand -base64 32 | sudo tee /etc/vara/owner-token`, `chmod 640`, group `vara`).

| Problem | What to do |
| --- | --- |
| `status=203/EXEC` | `vara` is not at `/usr/local/bin/vara`, or it is a link into a home folder: repeat step 1 |
| The page answers that the host name is not allowed | `VARA_PUBLIC_HOST` is not the name in the address bar |
| The page opens, and the conversation stands still | The proxy holds the stream back: use the files in `deploy/`, or §5 point 2 |
| "Read-only file system" when the agent writes | The folder is not in `ReadWritePaths=` |
| The login link is lost | `sudo systemctl stop vara`, then `sudo -u vara env VARA_HOME=/var/lib/vara/data vara serve --rotate-token`, note the link, `Ctrl+C`, `sudo systemctl start vara` |
| Updating | Step 1 again, then `sudo systemctl restart vara` |

## 7. Docker

It has a page of its own, from the first start to backups and problems: [DOCKER.md](DOCKER.md).

The image runs as the non-root `node` user, keeps all state in the `/data` volume (`VARA_HOME`) and works on `/workspace`. The compose file publishes the port on **127.0.0.1 only**, drops all capabilities, makes the root filesystem read-only and adds `no-new-privileges`. The image has a **healthcheck** (`GET /api/health`), so `docker ps` shows `healthy`. Inside a container the host must listen on `0.0.0.0` (the image sets it); that is safe only because the published port is loopback-only or behind your proxy.

## 8. A CI box

Two shapes:

- **One task, then exit** — no server at all: `OPENAI_API_KEY=… VARA_HOME=$RUNNER_TEMP/vara vara run "fix the failing test" --verify "npm test"` (see `vara --help`). Set `VARA_NO_UPDATE_CHECK=1`. Nobody answers questions there, so risky commands are refused; add `--yes` if the runner is disposable.
- **A short-lived host** for a review session: `vara serve --port 0 --cwd "$PWD" --token-file …` and open it through your tunnel; stop it with SIGTERM.

Use a throw-away `VARA_HOME`, a scoped API key, and never share a CI machine's host publicly.

## 9. A Windows PC that stays on

`vara serve` runs the same way. To start it at login, create a Task Scheduler task ("run whether the user is logged on or not" is **not** needed; run it as yourself, action `vara serve`, trigger "At log on"). The vault's key is protected by your Windows account (DPAPI), so it must run as that account. A service wrapper such as NSSM works too; it was not tested here.

## 10. Check before you leave it running

```bash
vara doctor --server
```

It checks: settings parse, the data folder is writable, the work folder exists, the port is free (or who holds it), how exposed the host is, the owner token setup, the model key, the web interface, and — when `--public-host` is set — that `https://<your-name>/api/health` really answers through your proxy. In a container it also catches the classic mistake (listening on `127.0.0.1` inside the container). Exit code 1 means something required is wrong.

## 11. Upgrades, backups, stopping

- **Backup:** copy `VARA_HOME` while the host is stopped. On Linux the vault's key is a `0600` file *inside* it, so one copy restores everything; on Windows/macOS the key is bound to the user account and does not move to another machine (re-enter the secrets there).
- **Upgrade:** packaged install: Settings → About and updates (it restarts itself, under the same process id), or `vara update` then restart the service. The page can only do it when the service may write to VARA's folder. A service from §6: its step 1 again, then restart it. Docker: `git pull && docker compose up -d --build` in `deploy/`; the data volume is kept.
- **Stop:** `SIGTERM`/`SIGINT` (systemd, `docker stop`, `Ctrl+C`): running agents are paused and saved, the public link is closed, connections are dropped. A second signal exits at once. A step that hangs is abandoned after 8 s and the exit code is 1.

## 12. What was verified, and what was not

Tested in this repository (`tests/daemon.test.ts`, `tests/system-privacy.test.ts`): flag/environment parsing and every refusal above, the owner-token life cycle (generate, persist as a digest, restart, rotate, provided file), log formats, the ordered/idempotent shutdown, the doctor's logic, the proxy-aware login limit, and a real `serveCommand` start → `/api/health` → owner login → restart → stop in one process.

**Run as written, on a fresh Linux machine, by [a workflow of its own](../.github/workflows/server.yml)** ([`scripts/server-check.sh`](../scripts/server-check.sh)): the Docker image, its healthcheck and `docker-compose.yml`; `vara.service` with every command of §6; and both proxy files, with a sign-in and a file of 30 MB through each. The certificates there are its own: getting one from Let's Encrypt is Caddy's and certbot's part and was not repeated.

**Not run by us:** the Windows scheduled task and NSSM (§9), Docker Desktop, and ARM servers.
