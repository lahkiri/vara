# Install and use VARA on your system

**English** · [العربية](ar/INSTALL.md)

| Your system | What runs there | Jump to |
| --- | --- | --- |
| Windows (x64) | terminal and browser | [Windows](#windows) |
| macOS (Apple silicon) | terminal and browser | [macOS](#macos) |
| Linux (x64) | terminal and browser | [Linux](#linux) |
| Android 8 or newer | an app; the full agent runs on the phone too | [Android](#android) |
| A server or VPS | a service you open from anywhere | [Server](#a-server-or-vps) |
| Docker | the same service in a container | [DOCKER.md](DOCKER.md) |
| Anything else with Node.js (Intel Mac, ARM Linux) | terminal and browser | [From source](#from-source) |

The packages bring all they need: no Node.js, no administrator rights. Two programs are worth having beside VARA: **git**, for diffs and commits, and **ripgrep**, for a faster search. It works without them.

## The first five minutes, on any computer

1. Install (your system is below) and open a **new** terminal window.
2. Go to your project's folder and run `vara ui`. Your browser opens. For the terminal interface, run `vara`.
3. Add a model: choose a provider and paste its key, or sign in ([ChatGPT plan, OpenCode and more](PROVIDERS.md)). It is stored encrypted on your machine. A model on your own computer (Ollama, LM Studio) needs no key and costs nothing.
4. Say what you want in your own words, for example "the login page is slow, find out why". VARA asks before anything risky, and ends with the proof.
5. `vara doctor` checks the install and that the model really answers.

| You want to | Type |
| --- | --- |
| Go on with the last session in this folder | `vara -c` |
| Run one task without an interface | `vara run "fix the failing test" --verify "npm test"` |
| Use it from your phone | `vara ui --lan`, then Settings → Devices |
| Update, or go back one version | Settings → About and updates, or `vara update`, `vara update --rollback` |
| See every command | `vara help`, or the [reference](REFERENCE.md) |

Your settings, sessions and encrypted keys are in the `.vara` folder of your home folder. To remove VARA, see [the front page](../README.md#get-it).

## Windows

Open **PowerShell**, paste this, press Enter:

```powershell
irm https://raw.githubusercontent.com/lahkiri/vara/main/install.ps1 | iex
```

VARA goes to `%LOCALAPPDATA%\vara` and is added to your own PATH. Windows Terminal shows it better than the old console; in the browser everything looks the same everywhere.

**Good to know.** The agent runs commands with `cmd.exe` and knows it. Your keys are protected by your Windows account, so the vault cannot be read from another account or copied to another machine.

| Problem | What to do |
| --- | --- |
| `vara` is not recognised | Open a new terminal window: PATH is read when a window opens |
| The download fails and mentions a name that cannot be resolved | Your network cannot look up GitHub's download server. Set your DNS to 1.1.1.1 or 8.8.8.8, or use another network, and run the installer again |
| Windows warns about a zip you downloaded in the browser | The package has no publisher's signature. Compare it with `SHA256SUMS.txt` first ([how](../README.md#get-it)), or use the command above, which does that for you |
| "VARA has no Windows build for ARM64" | Only x64 is packaged: [from source](#from-source) |
| The browser does not open | Copy the address that `vara ui` prints |

To keep it running on a PC that stays on, see [DEPLOYMENT §9](DEPLOYMENT.md#9-a-windows-pc-that-stays-on). Inside WSL, follow [Linux](#linux).

## macOS

For Apple silicon (M1 and newer), macOS 11 or newer. In Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/lahkiri/vara/main/install.sh | sh
```

VARA goes to `~/.local/share/vara`, the command to `~/.local/bin/vara`.

**Good to know.** The key that opens your vault is kept in the macOS login keychain, so macOS may ask once whether VARA may use it. The agent can control the desktop only if you turn that on and give the terminal its permission in System Settings.

| Problem | What to do |
| --- | --- |
| `command not found: vara` | Add the folder to your PATH, then open a new window: `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc` |
| "cannot be opened because the developer cannot be verified" | That happens to files downloaded in a browser. Use the command above, or: `xattr -dr com.apple.quarantine ~/.local/share/vara` |
| `git` asks to install developer tools | Say yes, or run `xcode-select --install` |
| "there is no prebuilt VARA for macos-x64" | An Intel Mac: [from source](#from-source) |

## Linux

For x64 with glibc 2.28 or newer: Ubuntu 20.04, Debian 10, Fedora, RHEL 8 and what came after them.

```sh
curl -fsSL https://raw.githubusercontent.com/lahkiri/vara/main/install.sh | sh
```

VARA goes to `~/.local/share/vara`, the command to `~/.local/bin/vara`. Worth adding: `sudo apt install git ripgrep`, or the same with your package manager.

| Problem | What to do |
| --- | --- |
| `vara: command not found` | Add the folder to your PATH, then open a new window: `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc` |
| "there is no prebuilt VARA for linux-arm64" | A Raspberry Pi or an ARM server: [from source](#from-source), or [Docker](DOCKER.md) |
| `GLIBC_2.28 not found`, or "not found" for a file that is there | An older system, or Alpine (musl): use [Docker](DOCKER.md), or [from source](#from-source) with the system's own Node.js |
| No browser on that machine | Copy the address that `vara ui` prints. From another computer, use [an SSH tunnel](#a-server-or-vps) |

Your vault's key is a file only your user can read, inside `~/.vara`: whoever copies that folder has your keys too.

## Android

1. On the phone, open the [latest release](https://github.com/lahkiri/vara/releases/latest), download the `.apk` and open it. Android asks once to allow installs from your browser.
2. Choose how to start:
   - **Connect my computer:** run `vara ui --lan` there, open Settings → Devices → Show pairing code, and scan it. Say yes on the computer.
   - **On this phone:** add a model, then Settings → Linux on this phone → Install. From then on the full agent works on the phone itself, with a real terminal and no root.

Everything the app does is in [MOBILE.md](MOBILE.md).

| Problem | What to do |
| --- | --- |
| Android refuses to install the file | Allow installs for the app you opened it with: Settings → Apps → that app → Install unknown apps |
| The update will not install over the old one | The old one came from another source. Uninstall it first; that removes its sessions and keys |
| The phone does not find the computer | Both on the same Wi-Fi, and the host started with `--lan`. Some guest networks keep devices apart: use `vara ui --share` |
| Linux or the connection stops in the background | Give VARA "No restrictions" in the battery settings. Xiaomi and Redmi phones need it most |
| Docker or systemd inside the phone's Linux | They cannot run there: Android has no such rights to give |

## A server or VPS

The quickest way needs no domain and opens no port. On the server:

```sh
curl -fsSL https://raw.githubusercontent.com/lahkiri/vara/main/install.sh | sh
cd ~/my-project && VARA_ALLOW_NO_PROVIDER=1 ~/.local/bin/vara serve
```

It prints a login link **once**. On your own computer, open a tunnel, then that link:

```sh
ssh -L 7777:127.0.0.1:7777 you@your-server
```

For something that stays:

- **As a service that starts by itself, with your domain and HTTPS:** [DEPLOYMENT §5 and §6](DEPLOYMENT.md#6-a-linux-vps-with-systemd).
- **In a container:** [DOCKER.md](DOCKER.md).
- **With your phone:** give it a domain with HTTPS first, then `vara devices pair` on the server ([MOBILE.md](MOBILE.md)).

Do not publish port 7777 itself: it speaks plain HTTP, and behind it is an agent that runs commands on that machine.

## From source

With Node.js 20 or newer and git, on any system Node.js runs on:

```sh
git clone https://github.com/lahkiri/vara.git && cd vara
npm ci && npm run build
npm link            # may need sudo; or run: node dist/cli.js
```

To update: `git pull && npm ci && npm run build`.

## Problems that are the same everywhere

| You see | It means |
| --- | --- |
| The key was refused | Copy it again, without spaces, and check it belongs to that provider |
| No credit, or a limit was reached | That is your account at the provider. Add credit, or choose another model under Settings → Models |
| `vara doctor` says "not sure" about the provider | It did not answer in time. It may only be slow or busy: try once more |
| The port is busy | `vara ui` takes the next free one by itself. For `vara serve`, choose one with `--port` |
| VARA refuses to work in your home folder | On purpose. Start it in the folder of one project |
| Something else | `vara doctor`, then [tell us](https://github.com/lahkiri/vara/issues/new/choose) what it printed |

## Where this has been checked

Every official release is installed with these same commands on fresh Windows, macOS and Linux machines before it counts as done, and the full test suite runs on all three. The app is installed and used on an Android emulator for every change. The server and Docker guides are run as they are written by [a check of their own](../.github/workflows/server.yml). ARM Linux, Intel Macs and WSL should work and have not been tried by us: tell us how it went.
