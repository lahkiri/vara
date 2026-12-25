<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/banners/readme-dark.png">
    <img src="docs/brand/banners/readme-light.png" alt="VARA, the coding agent that proves its work" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/lahkiri/vara/releases/latest"><img alt="Latest version" src="https://img.shields.io/github/v/release/lahkiri/vara?label=version&color=1FA366"></a>
  <a href="https://github.com/lahkiri/vara/actions/workflows/ci.yml"><img alt="Checks" src="https://img.shields.io/github/actions/workflow/status/lahkiri/vara/ci.yml?branch=main&label=checks"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-8B8E93"></a>
  <img alt="Windows, macOS, Linux, Android" src="https://img.shields.io/badge/runs%20on-Windows%20%C2%B7%20macOS%20%C2%B7%20Linux%20%C2%B7%20Android-8B8E93">
</p>

<p align="center"><b>English</b> · <a href="README.ar.md">العربية</a></p>

VARA is a coding agent you run yourself. Say what you want in your own words: it reads the project, makes the change, runs the checks, and shows you which of them really passed. It works with the model provider you choose, on your own key, and it is free and open source.

<p align="center"><img src="docs/img/demo.gif?v=6" alt="VARA in the browser: a bug is described, the agent reads, writes a failing test, fixes it, asks before installing a package, and shows the proof" width="100%"></p>

## Get it

**Windows.** Open PowerShell, paste this, press Enter:

```powershell
irm https://raw.githubusercontent.com/lahkiri/vara/main/install.ps1 | iex
```

**macOS** (Apple silicon) **and Linux** (x64). In a terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/lahkiri/vara/main/install.sh | sh
```

**Android 8 or newer.** Open the [latest release](https://github.com/lahkiri/vara/releases/latest) on the phone and install the `.apk`.

**A server, a VPS or Docker.** One command and a login link you open from anywhere: [server](docs/INSTALL.md#a-server-or-vps), [Docker](docs/DOCKER.md).

Something in the way? [The guide for your system](docs/INSTALL.md) has the known problems and what to do: [Windows](docs/INSTALL.md#windows), [macOS](docs/INSTALL.md#macos), [Linux](docs/INSTALL.md#linux), [Android](docs/INSTALL.md#android), [from source](docs/INSTALL.md#from-source).

<details>
<summary><b>Read the installer first, check the download, or remove VARA</b></summary>

**Read it.** [install.sh](install.sh) and [install.ps1](install.ps1) are short: they download the package from this repository's releases, compare its SHA-256 with `SHA256SUMS.txt`, unpack it into your own folder and add the `vara` command. They never ask for administrator rights.

**Check it yourself.** Download the package and `SHA256SUMS.txt` from the [latest release](https://github.com/lahkiri/vara/releases/latest) into one folder, then run `sha256sum --ignore-missing -c SHA256SUMS.txt` (macOS: `shasum -a 256 vara-*`, Windows: `Get-FileHash vara-win-x64.zip`). This finds a damaged or swapped file. The list comes from the same place as the package, so it cannot vouch for the project itself: for that, read the code or [build it](docs/DEVELOPMENT.md).

**Remove it.** On macOS and Linux:

```sh
rm -rf ~/.local/share/vara ~/.local/bin/vara
```

On Windows, in PowerShell:

```powershell
Remove-Item -Recurse "$env:LOCALAPPDATA\vara"
$app = "$env:LOCALAPPDATA\vara\vara"
$left = [Environment]::GetEnvironmentVariable('Path', 'User') -split ';' | Where-Object { $_ -ne $app }
[Environment]::SetEnvironmentVariable('Path', ($left -join ';'), 'User')
```

On Android, uninstall the app: its sessions, keys and Linux go with it. On a computer, your sessions, settings and encrypted keys stay in the `.vara` folder of your home folder; delete that too only if you want nothing left.

</details>

Nothing else to install: the package brings what it needs. Then, in a new terminal window:

```bash
vara ui        # opens VARA in your browser and helps you add a model
```

You need a key from a model provider (Anthropic, OpenAI, OpenRouter, DeepSeek, Gemini and others), or a model on your own computer through Ollama or LM Studio, which costs nothing.

## What you get

<p align="center"><img src="docs/brand/banners/part-proof.png" alt="Done means proven: what had to be true, what changed for it, and the check that shows it" width="100%"></p>

An agent that says "done" is easy to build. VARA writes down at the start what must be true, and at the end compares each point with its own record: did that command really run, did it pass, did it fail before the fix? A point without such a record is shown as not proven, and so is what nobody checked.

<p align="center"><img src="docs/brand/banners/part-places.png" alt="Start here, go on there: one agent in the terminal, the browser and on Android" width="100%"></p>

- **In the terminal,** for people who live there: `vara`.
- **In the browser,** with the changes line by line, the running app, the files and the cost beside the conversation: `vara ui`.
- **On Android,** as a full app: follow your computer's sessions, answer what they ask and start new ones from the sofa. Or need no computer at all: the full agent runs on the phone itself, in a Linux inside the app, with a real terminal and no root.

<p align="center"><img src="docs/img/app.png?v=4" alt="The Android app: what needs you, an approval with its reasons, agents at work, and the proof" width="100%"></p>

<p align="center"><img src="docs/brand/banners/part-yours.png" alt="You decide what it may do: allow, ask or never, for each kind of action" width="100%"></p>

Changing files, risky commands, installing packages, publishing, opening private files: each has its own rule, and each card says what will run, why, and what it touches. Every edit it makes to a file can be undone. Your keys are stored encrypted, and are taken out of what its commands see and of everything sent to the model.

**And also**

- **It watches your bill.** The cost of every session, a limit for the month, and an engine that avoids sending the same thing twice.
- **A team when the work is big.** Up to 32 agents side by side, with one report at the end; and agents of your own, called by name with `@`.
- **It learns your ways.** 22 built-in skills, from proving a fix to releasing, and your own in plain text files.
- **It connects.** GitHub, Notion, Sentry, Supabase and any MCP server; Telegram, Discord and Slack.
- **Others can join.** Invite someone to watch or to work, with exactly the powers you give them.
- **English and Arabic,** on every screen.

## Measured against others

Real bugs from a real project, the same model for both sides, and hidden tests that decide. December 2026:

| | VARA | OpenCode |
| --- | ---: | ---: |
| **Bugs solved** | **17 of 18** | 15 of 18 |
| Said it was done, and was not | **1** | 3 |
| Cost per solved bug | $0.016 | **$0.013** |
| Minutes per bug, median | 8.7 | **5.6** |

VARA solved more and claimed less; OpenCode was cheaper and faster. Against **Claude Code**, in 13 paired runs on three Claude models, both solved everything and VARA cost 12% less at list prices.

These are small tests, and we lost the round before this one. Every run is published, the lost ones too, with what the numbers cannot say: [OpenCode](docs/BENCHMARK-OPENCODE.md), [Claude Code](docs/BENCHMARK.md).

**Where it runs.** Every official release is installed on fresh Windows, macOS and Linux machines before it counts as done. The app is used on an Android emulator, and Docker and a Linux server are set up from their guides, whenever something they depend on changes.

## Good to know before you start

- The quality of the work depends mostly on the model you choose. VARA checks the work; it does not make a weak model strong.
- There are ready packages for Windows and Linux (x64) and for Apple silicon. ARM Linux and Intel Macs run it [from source](docs/INSTALL.md#from-source).
- It has not reached 1.0: daily use is what it is made for, and things still change. New versions reach the [beta channel](docs/RELEASES.md) first.

## Documentation

| Start | Go further | Understand |
| --- | --- | --- |
| [Install and use it on your system](docs/INSTALL.md) | [In Docker](docs/DOCKER.md) | [How it works inside](docs/ARCHITECTURE.md) |
| [Every command, key and setting](docs/REFERENCE.md) | [As a service, behind a proxy](docs/DEPLOYMENT.md) | [Compared with other agents](docs/BENCHMARK-OPENCODE.md) |
| [Models: a key, an account, or your OpenCode](docs/PROVIDERS.md) | [VARA inside other tools](docs/INTEGRATIONS.md) | [What it may do, and what it asks](SECURITY.md) |
| [The Android app](docs/MOBILE.md) | [Memory, skills and scheduled work](docs/AUTOMATION.md) | [How it saves money](docs/COST.md) |
| [Telegram, Discord and Slack](docs/GATEWAY.md) | [Signing in to connected services](docs/OAUTH.md) | [How it looks and speaks](DESIGN.md) |
| [Versions: official and beta](docs/RELEASES.md) | [Web search without a paid service](docs/WEB-SEARCH.md) | [What comes next](docs/ROADMAP.md) |

What changed, version by version: [CHANGELOG](CHANGELOG.md). Everything is also in [Arabic](README.ar.md).

## Take part

Something broken or missing? [Tell us](https://github.com/lahkiri/vara/issues/new/choose). Want to change the code? Start with [CONTRIBUTING](CONTRIBUTING.md) and the [development guide](docs/DEVELOPMENT.md). Found a security hole? [Report it privately](SECURITY.md).

The pictures above are the real interfaces, with a scripted model so that they can be taken again. A run with a real model, on Android, is in [this 34-second video](https://raw.githubusercontent.com/lahkiri/vara/media/film/vara-real-run-en.mp4).

[MIT licence](LICENSE): use it, change it, build on it, for work or for fun. The name and the logo have [a page of their own](docs/brand/README.md); what it carries or learned from other projects is [listed with its licence](THIRD_PARTY_NOTICES.md).
