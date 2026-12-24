# VARA on your phone

**English** · [العربية](ar/MOBILE.md)

VARA Mobile is a full agent app for Android. Every session says where it runs, and that place decides what it may do:

| Place | What it is | What it can do |
| --- | --- | --- |
| **This phone** | An agent that runs on the phone itself, with your own model key. No computer needed. | Talk, plan, and read, write and search files in the session's own folder on the phone; fetch public web pages; keep notes. No commands, no git, no code execution, no local network. |
| **My computer** | VARA on your computer or server; the phone is its remote control. | Everything VARA can do there: your projects, commands, tests, MCP, workspaces, under the computer's own rules and approvals. |

A computer session can be **shared**: the computer owns it, and the phone keeps a copy of everything it has seen. That copy stays readable with no connection and is marked as a copy with the time it was saved. A phone session can be **moved to the computer** to use its tools, and a computer session can be **continued on the phone** when you are away from it. See §1b.

## 0. Install the app

Download `vara-mobile-<version>.apk` from the [latest release](https://github.com/lahkiri/vara/releases) on your phone and open it. Android asks once to allow installs from your browser or file manager. Requirements: Android 8.0 or newer.

**Updates inside the app** (Settings → Updates, from 0.8): choose the **official** channel (tested releases) or **beta** (every change merged into the project's `dev` branch is built, signed and published as a pre-release within minutes, with the same files). The app reads the channel's `update.json`, shows the version, its build number and what's new, downloads the APK over HTTPS, keeps it only if its SHA-256 matches, and opens Android's installer: you always confirm the install there (Android does not let an app install silently), and Android refuses any APK not signed with the same key. The app keeps watching for a newer build at the interval you choose in Settings → Updates — every 15 minutes (the default), 30 minutes, hourly, every 3, 6 or 12 hours, once a day, or off — in the background and while the app is open. Android does not let any app check in the background more often than every 15 minutes, and battery saving can delay a background check further; while VARA is open it keeps the interval you chose. With **Download automatically** on (the default), a newer APK is downloaded and verified as soon as a check finds it and a notification says it is ready; installing still always asks you to confirm. Turn it off to be told instead and download by hand. The Settings line says when something newer exists or is already downloaded. A beta build is never replaced by an older official one; the official channel offers itself again once it is newer. The same channel updates the VARA core in the phone's Linux (§1c): the app does that by itself when no session is running there, and stays open while it does.

Every release is signed with the same key, so a newer APK installs over the old one and keeps your pairing. Certificate SHA-256: `40:9C:EF:DC:BB:29:BC:7E:B8:6C:2E:2D:99:39:C3:F2:28:19:D2:3A:68:52:29:14:BD:C0:43:4E:C0:F8:B5:F3`.

**What the app does:**

| Screen | What you can do |
| --- | --- |
| Welcome | The two ways in: connect my computer (scan a code), or run it on this phone (add a model key). Or look around first. |
| Sessions | One list for both places: what needs you first, then today, then earlier. Each session says how it stands in the same words as the browser and the terminal ("Install decimal.js?", "Working", "Proven, 4 of 4"), and a small phone marks the ones that run here. The search icon finds a session by name. At the bottom, a box to start one: write and send. The button beside the clip says what it runs with, and opens a sheet to change it: this phone or your computer, the model, the folder, the workspace, and whether it only plans or also builds. |
| Terminal | A real terminal in the phone's Linux: bash with its colours, `vim`, `htop`, `less`, password prompts, Ctrl+C. Two rows of keys hold what a phone's keyboard lacks (Esc, Tab, Ctrl, Alt, the arrows…). Pinch for the size of the letters, hold to select and copy, scroll back through 4,000 lines. Leaving the screen does not stop what runs in it. |
| Chat | The conversation as one thread. Steps read in plain words with what they touched ("Read 6 files", "Changed coupons.ts +5 −5", "Ran npm test, 45 passed"); a long finished run folds into one line, a failed or refused step stays visible under it, and a tap shows what a step printed. An approval opens as a card at the bottom with the exact command, why, what it touches and which network it opens; **Allow once**, **Always in this project** or **Decline**, and under **More choices** the scope, the time, the rule and editing it first. A question with choices is answered with a tap. A finished session ends with its **proof**: each point, what changed for it, the check that proves it, what was not checked, then **See the changes** and **Undo all** (computer and phone Linux). While the agent works the send button is a stop button. Beside the clip, one button says what the session runs with; behind it are the model, how hard it thinks, the mode, the permissions, the folder, and the cost with its limit. "unknown" is never shown as 0. A message written with no connection waits and is sent once, in order, when the computer is back. Code, paths and amounts keep their own order in Arabic. In a computer or Linux session, typing `/` lists the skills there (name and what it is for); `/name what about` asks the agent to use that skill, the same words the web page sends. Typing `@` lists your agents there, each as a tag in its colour with what it is for (and "this chat only" for one made for that chat); a tap puts `@Name ` in the box, and `@Name` in a message shows in that colour. Agents are made and changed under Settings → your computer → Your agents, or by asking the agent. The thread follows new text only while you are at its end; if you scrolled up, a **Newest** button takes you back. A note about text that came from outside can be put away once you have read it. |
| Preview | A page or web app the session started on the computer or in phone Linux, shown inside the app. The computer's VARA reads the page from its own local address and passes it on, so nothing is opened to the network. The page runs shut off from VARA: it gets no token of yours. A page that needs a live socket may not work fully this way. |
| Browser | The agent's browser of this session, on the computer or on the phone itself: watch it, **Take control**, type and touch, **Give it back** with one press. Choose **Phone page** or **Computer page** there; it stays until you choose again |
| Commands, Agents, Cost | The other tabs of a session: every command with what it printed; every sub-agent with its task, state, cost and report, and a button to stop one; and what the session cost against its limit. Tabs with nothing in them are not shown. |
| Changes | Every file a computer or phone-Linux session changed with VARA's file tools: line by line, with the changed words marked. **Ask about this** puts the file in your next message; **Undo this file** puts it back as it was before the session. |
| Files | A real browser for a phone session's folder or the Linux `/root/work`: one folder at a time (folders first, each with its item count), a path bar to tap back up, a small search box that finds names anywhere below (build folders skipped), sizes as KB/MB. Text and pictures open inside the app; anything else offers **Open with** another app. Every file can be **shared** or **saved** where you choose (the system save dialog). Only a copy of that one file is handed to the other app; the session folder is never exposed, and no path outside it or through a link is followed. Computer sessions open the same browser on the computer's working folder, through the host (owner only; a download stops at 200 MB). |
| Needs you | Everything waiting for you, from every session on both places, answered from one screen. |
| Connection and devices | How the computer is reached, its host key, its addresses, and the devices it trusts (sign out a lost one; unpair). |
| Settings | Three groups. **This phone**: models and keys, remembered approvals, Linux (§1c), spending limit per session. **Your computers**: the computer's own settings (§1d), connection and devices. **App**: notifications, battery, language, look, cost (the month against the computer's limit, day by day, and by session), activity, offline copies, updates. |
| Notifications | Approvals and questions from phone sessions and from the computer; finished, failed or waiting sessions. Tapping opens the session. There are no approve buttons on a notification: you decide in the app, where the full action is shown. |

**Attachments:** every composer (home box, new session, and chat — phone-light, phone-Linux and computer sessions alike) has a clip button opening Android's document picker for any file, image, video or zip. Limits, said in the composer: 20 files per message, 500 MB per file (50 MB as a guest). A file is sent piece by piece from the disk, so a large one does not fill the memory. Images up to 5 MB reach models that can see them, larger ones arrive as files; text is inlined; other files are stored in the session's attachments folder and the agent gets the exact path for its tools — they are not sent to the model as media. The light engine stores them in its session folder too but has no shell, so it cannot unzip or play video and says so. Computer/Linux attachments need a connection and are not queued offline.

**Each session on the phone has its own folder** in `/root/work`, and its attached files lie in `uploads` inside it. Sessions that shared one folder are separated on the first start after the update: each takes the files it worked on, and what none of them touched stays where it was. **Other chats** in a session's menu says whether the agent may read your other sessions there, and their files.

The whole interface is in Arabic and English, and lays out right to left in Arabic.

The phone reaches the computer either **on the same network** (`--lan`) or **through its public link** (`--share`, or your own tunnel): the QR carries the local address first and the public link after it, and the app tries both. The owner still starts the pairing and says yes **on the computer**.

1. Start the host so the phone can reach it:
   ```bash
   vara ui --lan        # or: vara serve --lan
   ```
2. Show the pairing code, either:
   - in the browser: **Settings → Devices → Show pairing code**, or
   - in the terminal: `vara devices pair`
3. In the VARA app: **Pair a computer → Scan** (or type the address, the code and the host key by hand).
4. The app shows the host key it reached. It must match the one on your computer screen.
5. Accept the phone on the computer (the browser page or the terminal asks). Accept only a device you hold.

The code is 10 characters, works once, and expires after 10 minutes. Five wrong codes burn every open code.

## 1b. The light agent, before Linux is installed

The full agent runs in the phone's Linux (§1c), and once that is installed every session on this phone runs in it. Until then a light agent answers with the short list of tools below. Its sessions go on in the full agent, with their words and files, the first time you open them after installing it.

1. **Settings → Models and keys**: add Anthropic, OpenAI, OpenRouter, any other service from the list (the same list as on the computer) or any HTTPS address that speaks the OpenAI way. Paste its key and press **Check and use**: the service is asked first, nothing is kept when it refuses, and the first model that answers is in use at once. A key from a service that is not in the list goes under **Another address**, with that service's base URL. Add as many providers as you like; each keeps its own key, and each session chooses its own model.
2. Write what you want in the box on the first screen, with **This phone** chosen, and send.

The key is encrypted with an AES-256 key that lives in Android's Keystore and never leaves it. Only the ciphertext is stored. The key is sent only to the provider's address you chose, over HTTPS, and is never shown again (only its last four characters, to tell keys apart). A saved key is bound to the provider and address it was typed for: change either and the app asks for the key again, and the engine refuses to send it anywhere else. Anything shaped like a key is scrubbed from the session log.

**Tools on the phone** (a closed list):

| Tool | Approval |
| --- | --- |
| List, read and search files in the session's folder | no |
| Write, edit or delete a file in the session's folder | **every time** |
| Fetch a public web page | the first time for each site |
| Keep a note for later sessions | no (notes are shown in Settings → Activity) |
| Ask you a question | — |

Paths cannot leave the session's folder (absolute paths, `..`, symlinks and drive letters are refused). Web fetches refuse local and private addresses (localhost, 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10, fc00::/7, IPv4-mapped IPv6), check every redirect again, and stop at 1 MB. Plan mode offers no tool that changes anything. An approval not answered in 15 minutes expires as declined. The approval card (this phone, computer and phone Linux alike) shows how many approvals are waiting, a counter ticking since it was asked and the time left before it declines on its own; you choose scope (this action, this chat, this folder on a computer, everywhere), duration (once, an hour, until the end of the day, until forgotten) and the matching rule (exactly, starting with, any action of this kind), for a decline as well as an approval — a remembered decline beats a remembered approval. Where offered, the action can be edited first (a command, a file's content, a web address) and the edited text is what runs. Human-only approvals (private files, sending data out) always ask and remember nothing. Each decision lands in the chat as a proof receipt line (who, waited how long, scope/duration/rule, edited or not), with the evidence behind a finished session. Each phone session stops calling the model at its spending limit (default $0.50; in Settings choose another amount, type any amount, or choose no limit; tap the cost in a chat to change one session's limit); a model with no known price is counted as unknown, never as free.

While the agent works, a "VARA is working on this phone" notification keeps it running with the screen off. If Android stops the app anyway, the session reopens as **interrupted** (never as finished) and continues when you send a message.

**Moving between places (spec §4.3).**
- **Phone → computer**: "Move to my computer" sends the conversation's words. Tool steps travel as one-line summaries; the files stay on the phone and are listed. The computer checks it (`POST /api/sessions/import`), and only then does the phone copy become read-only with a link to the new session. If the upload fails, nothing changes on the phone. Sending again never makes a second copy.
- **Computer → phone**: "Continue on this phone" starts a phone session from the words so far. From there only the phone's tools apply, and the chat says so.

## 1c. Linux on this phone (the full VARA)

This is the agent the computer runs, on the phone. For everything it does (shell, npm, git, tests, MCP, skills, every permission mode), install a Linux system inside the app:

1. **Settings → Linux on this phone**, choose **Alpine** (small: about 4 MB to download, about 150 MB once Node.js and git are in) or **Ubuntu 24.04** (apt and glibc; roughly 400 MB with Node.js and git, not yet measured).
2. The app downloads the official files over HTTPS (Alpine's `latest-releases.yaml`, Ubuntu Base's `SHA256SUMS`, Node.js's `SHASUMS256.txt`), checks each against the SHA-256 that project publishes, and refuses to unpack anything that does not match. The archive extractor refuses absolute paths, `..`, and writing through a link that leads out of the folder.
3. It installs Node.js, npm, git, bash and curl (`apk add` on Alpine; `apt-get` plus the official Node.js 22 build on Ubuntu), then the VARA core: `vara.mjs` from the release named by your update channel's `update.json`, checked by SHA-256.
4. **Start VARA** runs `vara serve --local --port 7791` inside, as a foreground service with a notification (Stop is on it). Its sessions open in the app's own chat, like phone and computer sessions: live steps (shell, npm and git calls open to their output), messages, approvals, stop, the permission modes (ask / risky / auto / bypass) and the files in `/root/work`. A new session can start there directly ("Start in full VARA"), and a phone session can be handed over with **Continue on Linux**; the light agent knows when Linux runs and offers it instead of a computer. The model is this phone's key, shared with the Linux VARA on start, or one set inside Linux. There is no web interface inside the app: the computer's and phone Linux's settings are the native screens below.
5. **It is simply on.** Once installed, every session on this phone runs in it. It starts by itself when the app opens, after an update of the app and after the phone restarts, until you press **Stop**. While it is off or starting its sessions stay in the list, readable from a saved copy, and opening one starts it. A VARA that is still running when the app comes back is found and used. If it has no model yet and this phone has one, the app gives it the same provider, model and key over 127.0.0.1, into its own vault. While a session is at work the phone's processor is kept awake, so it goes on with the screen off; what waits for you arrives as a notification.
6. **Terminal** opens your own login shell in `/root/work`, the agent's folder, on a terminal of its own (see the table in §0). Install anything: `apk add python3`, `apt install build-essential vim htop`, `npm i -g typescript`.

**How it runs.** proot (from Termux, GPL-2.0) and its libraries ship inside the APK as `lib*.so` files, because Android only lets an app execute files from its native library folder. proot makes the system think it runs as root in its own `/`; nothing outside the app's folder changes and no root is needed. See [android/native/README.md](../android/native/README.md).

**Security.**
- The VARA inside listens on 127.0.0.1 only, until you make an invite for your network or for anywhere, and requires an owner token: 32 random bytes made on the phone, sealed by its own Android Keystore key, passed to the server through its environment (never on a command line) and to the page in the URL fragment (never sent over the network). Without it, or with a wrong one, the API answers 401.
- The in-app page stays on `http://127.0.0.1:7791` only; any other link opens in the phone's browser, which never sees the token. The page cannot read the app's files.
- The permission mode you pick for a session is enforced by the VARA engine inside, as on the computer. **Bypass** means the agent runs commands in this Linux without asking; what it can reach is this Linux and the network, not the rest of the phone.

**Limits.**
- **Used on an emulator for every change, not measured on phones.** CI drives the app on Android 14 ([`android/emulator/drive.py`](../android/emulator/drive.py)): it installs Alpine, works in the terminal (vim, htop, Ctrl C), has a session with the full agent and a scripted model, then the app is killed, updated and the phone restarted, and the session and Linux must be back each time. The emulator has an x86-64 processor and stock Android. On real arm phones only the project's owner has used it, on one with 3 GB of memory; start-up time, memory and battery there are not measured, and Ubuntu is not part of the CI run.
- proot cannot fake every kernel feature: Docker, systemd, mounting disks, and some debuggers do not work. Programs run slower than on a computer (every system call is translated).
- Debian is not offered: it publishes its root filesystem only as `.tar.xz`, which the app does not unpack yet.
- Android may stop the service on phones with strict battery rules (set VARA's battery saver to "No restrictions").

## 1d. The computer's settings, from the phone

Settings → **your computer** (or **Settings on phone Linux**) opens the settings of the paired computer (or of the VARA inside this phone's Linux) as native screens, the same settings as that VARA's page in a browser. Each change is made by that VARA, which accepts it only from the owner's devices. All of these are native:

- **Permissions.** Allow, ask or never for each kind of action (change files, ordinary commands, commands that can lose work, install, send data out, publish, private files, VARA itself), and three presets.
- **Models.** Every provider with its key state (saved, from an environment variable, none, or not needed); add one from the ready list or any OpenAI- or Anthropic-compatible address; save, replace or remove its key (the key goes only to that VARA's encrypted vault and is never shown again); fetch its model list; test all models or one; make it the default; remove it. For each model: use it for new chats, use it as the cheap model (sub-tasks and summaries) or stop using one, set its thinking level, set its context window and longest answer, remove it.

- **How it works.** What VARA does with a message (understand each message, default mode, approval wait, other chats, verify command, cheaper model, browser, web search, desktop), the sub-agent swarm limits, update check, its interval and channel, task and goal budgets (turns, minutes, model calls; each can be switched off), and context window and reserved answer length. The same rows as Settings → How it works in the browser, changed through the same route.
- **Workspaces.** Create, edit and delete the named groups of chats, with their shared instructions and folder (a folder on that machine; deleting a workspace keeps its chats).

- **Team and guests.** Who may use that VARA and what each guest may do: watch, write in shared chats, open their own chats, interrupt, plan or build power (build is warned about by name), which models, and caps on model calls and cost (empty means no limit; 0 is refused, never read as unlimited). Create an invite from a preset (viewer, participant, collaborator) or changed by hand; first choose who can open the link: **people on your network** (the app opens that VARA to the network it is on), or **anyone, from anywhere** (a temporary link through Cloudflare, closed by itself after a day at most, and checked from the internet before you get it). The first temporary link fetches Cloudflare's own program, about 40 MB. The link and its QR code are shown once, to copy or share. "How people get in" shows what is open and closes it. Revoke a guest (their agents stop at once) or an open invite. Usage per guest is shown; a cost the provider does not report says so instead of showing zero.

- **Scheduling.** Recurring headless jobs on that machine: turn scheduling on, set its limits (most jobs, longest run, shortest interval), add and edit jobs (`every 30m`, `every 2h`, `every 1d`, or a cron line, in that machine's time), run one now, pause, read its log, remove it. A job runs in plan mode unless you choose build; nobody is there to approve, so anything that needs an approval is refused and publishing never happens. Jobs run while that VARA is running; one missed while it was off runs once when it returns, not once per missed time. The same jobs as Settings → Schedule in the browser and `vara schedule` on that machine.

- **Skills.** Every skill with where it comes from (built in, yours, this project) and the scan's **Warnings** mark when its text holds hidden orders; switch one on or off; open it to read the whole file and, unless it is built in, edit and save it; create a new one for every project or this project only, then write its steps. Above the list, the skills the agent proposed: read why, what approving would replace and the steps themselves, then **Install** or **Reject** — nothing proposed is installed until you approve it. The hub marks how many are waiting. There is no delete for a skill, here or in the browser: switching it off is the removal.

- **MCP servers.** Every server with its state (connected and how many tools, connecting, failed, off), whether it is local or remote, and whether it holds a key or a sign-in; switch one on or off. Open one for where it runs — edit its command or URL (moving to another host drops its key and sign-in there, and the screen says so before you save) — its tools, reconnect, and remove (its key and sign-in go with it). A remote server that refused for want of a key or a sign-in says so in the list, with **Enter key** and **Sign in** there. Add one from the popular list or your own: a command line, or a URL with no sign-in, a key (header and value; the value goes only to that VARA's encrypted vault and is never shown again) or a browser sign-in. Signing in opens the service's own page in the phone's browser while that VARA waits for the answer; if the browser lands on an address that will not load, paste the whole address into the screen to finish. Sign out revokes and forgets it. A server added by a connector is marked and changed under Connectors, not here. A local program's own keys are still set in the terminal there (`vara secret set NAME`).

- **Memory.** Use memory on or off, when the agent may save a note (ask, save without asking, never), how many tokens of notes go into a request, and the two note files — about this project and about you — edited one note per line, exactly as they are on disk there. Secrets are refused by that VARA.

- **Connectors.** The ready-made links to services (GitHub, Notion, Sentry…), each with what was checked about it. You need not look for this screen: say "connect my GitHub" in a chat, and a card asks for the token there. Connect one with its key (kept only in that VARA's encrypted vault, never shown again), replace a key, switch it off, or remove it. The sign-in ones open the service's page in this phone's browser and finish by themselves when you approve; if the browser lands on a page that does not load, paste its whole address into the screen to finish. Sign out deletes the stored tokens there.

- **Gateways.** Reach that VARA from Telegram, Discord or Slack: paste the platform's token (checked with the platform, kept in the vault, never shown again), make a one-time pairing code and send it to your bot in a private chat, switch answering on or off, disconnect the paired chat, or remove the whole setup (off, tokens deleted, paired chat forgotten). Only the paired private chat is answered.

- **Your agents.** Make, change and remove the agents you call with `@Name`: its name, short description, role and colour, and whether it may change files or only reads.

- **Your modes.** Make and change named modes that stand on plan or build and narrow it: which tools and which commands are allowed or refused.

- **Limit and savings.** One limit over all sessions of that VARA, in dollars, tokens or a share of your plan, for a day, a week, a month or the last hours; whether VARA stops there or slows down near it; and the savings that shorten what is sent to the model.

- **About.** Its version, and what a health check found: Node.js, git, search, a browser, the encrypted keys.

If that VARA is older and has no such screen, the app says to update VARA there; if the feature is turned off there, it says so; if the computer is unreachable or Linux is stopped, it says that. What is still only in that VARA's browser page or terminal: the list of changes the agent made to its own setup (with undo), and a local MCP program's own keys (`vara secret set NAME`).

## 2. Use it from anywhere

Once paired, the phone also works through the host's public link (`vara ui --share`, or your own tunnel/domain): the app tries the local address first, then the public one.

- The **owner token never works through the public link.** Only paired devices (and invited guests) do.
- Through the public link a phone may only *ask* to pair, with the code: the code is single-use, lives 10 minutes and allows 5 wrong tries in all, the phone checks the host key it scanned, and nothing is trusted until the owner accepts on the host. Starting a pairing and accepting it are refused through the public link.

## 3. Lost phone: sign it out

```bash
vara devices                 # list paired devices and this host's key fingerprint
vara devices revoke d_…      # its token stops working now; open streams are cut
```

Or **Settings → Devices → Sign out** from any of your devices.

## 4. What is stored where

| Where | What |
| --- | --- |
| Phone (Android Keystore) | The device's private key, and the AES key that seals your model key. Neither can be exported, not even by the app. |
| Phone, app storage | Phone sessions (`phone/sessions/<id>/`: log, state, files), notes, the cost ledger and the activity log; your model key as ciphertext only; offline copies of computer sessions (`mirror/`). Uninstalling the app deletes all of it. |
| Computer, `~/.vara/host/paired.json` (mode 600) | Each device's name and **public** key; pairing codes as hashes only. |
| Computer, `~/.vara/host/host-identity.pem` (mode 600) | The host's own private key, used to prove to a phone that it reached the right computer. |
| Computer, memory only | Device session tokens (one hour), as hashes. A host restart signs devices in again automatically. |

## 5. How pairing and sign-in are checked

**Pairing.** The phone sends the code, its name, its public key and a random nonce. The host signs `vara-host-pair\n<nonce>\n<code>\n<fingerprint of the key it received>` with its P-256 key. The phone checks three things: the host key's fingerprint matches the QR, the signature verifies, and the signed fingerprint is that of *its own* key. A machine in between that swapped in its own key fails the last check.

**Sign-in.**

1. The phone asks for a challenge (`POST /api/device/challenge`, valid 60 seconds, usable once).
2. It signs `vara-device-auth\n<device id>\n<challenge>` with its key and trades it for a one-hour token (`POST /api/device/session`).
3. Every request and every live stream carries that token; streams re-check it every 5 seconds.

## 6. Limits (stated plainly)

- **What has run, and where.** Every screen is drawn in tests in Arabic and English, dark and light, and the app's own client code runs in CI against a real `vara serve`: pairing, sign-in, streams, retries, the outbox and moving a session. The phone engine is tested with scripted models and a local fake provider. Beyond that, one person has used the app daily on one phone; other phones have not been tried.
- **Not measured.** Start-up time, memory and battery use have no published numbers yet. `android/tools/measure.sh` writes a report from a phone connected by USB; if you run it, open an issue with the result.
- **No QR scanner inside the app.** The QR is a `vara://pair` link that many camera apps offer to open. If yours does not, paste the link or type the three values.
- **Notifications need a connection.** There is no push service (no Google account, no third party). A foreground service keeps one connection to your computer, with a quiet "Connected" notification. Xiaomi/Redmi may stop it unless VARA's battery saver is set to "No restrictions" (Settings → Open battery settings). When the computer is off or unreachable, nothing arrives. After the phone restarts, the app reconnects by itself (if notifications are on); if Android refuses that, it reconnects the next time you open the app.
- **One computer per phone** for now (its Linux counts apart).
- **The light agent is light on purpose.** It answers only until Linux is installed (§1c). It cannot run code, commands, git, tests or package managers, and cannot reach your local network; for that, install Linux on the phone (§1c) or move the session to your computer. It has no MCP, no skills, no images and no sub-agents.
- **Offline copies cover what the phone has seen.** A computer session you never opened on the phone has only its list entry offline. A copy is refreshed when you open the session and each time a run stops.
- **Moving a session carries words, not state.** Tool results are summarised, phone files are not copied to the computer, and the computer's tool history does not come back to the phone.
- **The cost summary** adds the phone's recorded calls (by day) to the computer's sessions (by last activity, so a long session counts on the day it was last active).

- **`vara serve --public` puts the server's public IP in the QR, over plain HTTP.** Pairing stays protected by the host-key check, but prefer a tunnel or your own HTTPS domain on a public server.
- **On the same Wi-Fi the traffic is plain HTTP.** Pairing is protected by the host-key check, but message contents on the LAN are not encrypted. Use the public link (HTTPS through your tunnel) on networks you do not trust.
- **A quick Cloudflare tunnel changes its address each time it restarts.** The app keeps the local address and asks you to update the public one; a named tunnel or your own domain avoids this.
- At most 10 paired devices per host.
- Pairing must start on the computer; a paired phone cannot pair another device.

## 7. API (for other clients)

| Route | Who | What |
| --- | --- | --- |
| `POST /api/pair/start` | owner, on the host, not via the public link | a code, the host-key fingerprint, the address and a `vara://pair?…` link |
| `POST /api/pair/complete` | anyone with the code (also via the public link; the owner still accepts on the host) | `{code, name, publicKey (SPKI DER base64), nonce}` → `{requestId, poll, hostKey, hostSignature, fingerprint}` |
| `GET /api/pair/status?r=&p=` | the device | `waiting`, `accepted` (with `deviceId`), `rejected` or `unknown` |
| `GET /api/pair/pending` · `POST /api/pair/:id/accept\|reject` | owner | decide |
| `POST /api/device/challenge` · `POST /api/device/session` | the device | sign in |
| `GET /api/devices` · `DELETE /api/devices/:id` | owner (any of their devices) | list, sign out |
| `GET /api/host` | anyone signed in | `{app, version, protocolVersion, capabilities}`; the owner also gets the machine name and host-key fingerprint |
| `GET /api/inbox/events` | owner (any of their devices) | one SSE stream for every session: `pending` (what waits now), then `item`s: approval requests and answers, questions and answers, run states worth a notification |
| `GET /api/approvals` | owner | every approval and question waiting in a running session |
| `GET /api/sessions/:id/events` | whoever can read the session | the live session; `Last-Event-ID` / `?since=` resumes from the log |
| `POST /api/sessions/import` | owner | a phone session moved here: `{uid (UUID), title, mode, history: [{role: user\|assistant, content}], costUsd, costPartial, phoneFiles}` → the new session, idle until the owner writes. Only words cross (no tool calls, system text or reasoning); at most 400 messages of 100,000 characters each; secrets are scrubbed. The same `uid` again returns the same session (`duplicate: true`). Hosts that have it list `session-import` in `capabilities` |
| `/api/manage/…` | owner (any of their devices) | the same settings routes as the browser's Settings (providers, settings, skills, MCP…). A client that cannot send `PATCH` may send `POST` with `x-http-method-override: PATCH`; no other method is taken from that header |

**Retries are safe.** `POST /api/sessions` and `POST /api/sessions/:id/messages` accept a `clientMsgId` (8-64 letters, digits, `-`, `_`). The same id again returns the first result instead of a second session or message (kept 10 minutes in memory; a message is also found in the session log after a host restart). Answering an approval again with the same answer is accepted; the opposite answer gets `409 already approved by …`.

## 8. Building the app

```bash
cd android
./gradlew test assembleDebug     # JDK 17 and the Android SDK (platform 34, build-tools 34.0.0)
```

The screens use Jetpack Compose with Material 3 (the only libraries); networking, JSON, the Keystore and notifications are what Android provides. The screens are stateless (`ui/`), so every one is rendered in a JVM test: `ANDROID_HOME=… ./gradlew :app:recordPaparazziDebug` writes them to `app/src/test/snapshots/images/` in Arabic and English, dark and light, at the size of a small phone (720×1640). The phone engine (`engine/`) is plain Kotlin with its own tests (scripted models, a local fake provider). The JVM tests check the shared [`protocol/vectors.json`](../protocol/vectors.json), and CI runs the app's own client code against a real `vara serve` host (`HostContractTest`): pairing, key sign-in, the inbox, retried messages, moving a phone session in, re-sign-in, revocation. Release APKs are built and signed by the release workflow; the signing key is a repository secret, never in the code.

